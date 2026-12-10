import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getEffectiveKpiItems, getEffectiveKdiItems } from "@/lib/templates";
import { assignSavedValues, assignSavedProjections } from "@/lib/kpi-values";
import { reportingMonthWeek, reportingMonth, yearMonth, addMonthStr, jstNow, weekLabel } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { ReportSetup, type StoreOpt } from "./report-setup";
import { ReportForm } from "./report-form";
import { INFLOW_CHANNELS, BUSINESS_TYPES, label } from "@/lib/constants";

// DBを読む画面は毎回サーバーで最新を描画する
export const dynamic = "force-dynamic";

export default async function NewReportPage({
  searchParams,
}: {
  searchParams: Promise<{ storeId?: string; departmentId?: string; type?: string; period?: string }>;
}) {
  const sp = await searchParams;
  const user = await requireUser();

  const stores = await prisma.store.findMany({
    where: { status: "ACTIVE" },
    include: { departments: { orderBy: { sortOrder: "asc" } } },
    orderBy: { sortOrder: "asc" },
  });

  const isAdmin = user.role === "AREA_MANAGER";
  const isDept = user.role === "DEPARTMENT_MANAGER";

  // スコープ解決
  const storeId = isAdmin ? sp.storeId ?? null : user.storeId;
  const departmentId = isDept ? user.departmentId : sp.departmentId ?? null;
  const type = (sp.type as "WEEKLY" | "MONTHLY") ?? "WEEKLY";
  // デフォルトは「直近で終わった週／先月」（終わった期間の報告を提出する運用のため）
  const period = sp.period ?? (type === "WEEKLY" ? reportingMonthWeek(jstNow()) : reportingMonth(jstNow()));

  const storeOpts: StoreOpt[] = stores.map((s) => ({
    id: s.id,
    name: s.name,
    businessType: s.businessType,
    departments: s.departments.map((d) => ({ id: d.id, name: d.name })),
  }));

  const store = storeId ? stores.find((s) => s.id === storeId) : null;
  const needsDepartment = store?.businessType === "COMPLEX" && store.departments.length > 0;
  const resolved = !!store && (!needsDepartment || !!departmentId);

  return (
    <div>
      <PageHeader title="報告を作成" description="店舗・部門のテンプレートに沿って入力フォームが自動生成されます。" />

      <Card className="mb-6">
        <CardContent className="pt-5">
          <ReportSetup
            stores={storeOpts}
            canPickStore={isAdmin}
            canPickDepartment={!isDept}
            storeId={storeId}
            departmentId={departmentId}
            type={type}
            period={period}
          />
        </CardContent>
      </Card>

      {!resolved ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            {!store ? "店舗を選択してください。" : "この複合店舗では部門を選択してください。"}
          </CardContent>
        </Card>
      ) : (
        <ResolvedForm storeId={store!.id} departmentId={departmentId} type={type} period={period} storeName={store!.name} businessType={store!.businessType} />
      )}
    </div>
  );
}

async function ResolvedForm({
  storeId,
  departmentId,
  type,
  period,
  storeName,
  businessType,
}: {
  storeId: string;
  departmentId: string | null;
  type: "WEEKLY" | "MONTHLY";
  period: string;
  storeName: string;
  businessType: string;
}) {
  // 「月初の目標・着地を反映」用: 提出日ではなく“対象期間”で判断する。
  // 対象が2026-07なら、いつ提出されたかに関係なく 2026-07 の最初の週次報告を参照する。
  const targetMonth = period.slice(0, 7);

  // 独立したクエリはまとめて並列実行（往復回数を減らして表示を速くする）
  const [kpiItems, kdiItems, existing, prevReport, monthStartReport, dept, store] = await Promise.all([
    getEffectiveKpiItems({ storeId, departmentId }),
    getEffectiveKdiItems({ storeId, departmentId }),
    prisma.report.findFirst({
      where: {
        storeId,
        departmentId: departmentId ?? null,
        reportType: type,
        ...(type === "WEEKLY" ? { targetWeek: period } : { targetMonth: period }),
      },
    }),
    // 「前回」は提出日ではなく対象期間で選ぶ。提出が前後しても、必ず対象より前の直近の報告になる。
    prisma.report.findFirst({
      where: {
        storeId,
        departmentId: departmentId ?? null,
        reportType: type,
        status: "SUBMITTED",
        ...(type === "WEEKLY" ? { targetWeek: { lt: period } } : { targetMonth: { lt: period } }),
      },
      orderBy: type === "WEEKLY" ? { targetWeek: "desc" } : { targetMonth: "desc" },
      include: { kpiValues: { orderBy: { id: "asc" } }, actions: true, projections: { orderBy: { id: "asc" } } },
    }),
    prisma.report.findFirst({
      where: {
        storeId,
        departmentId: departmentId ?? null,
        status: "SUBMITTED",
        reportType: "WEEKLY",
        targetWeek: { startsWith: `${targetMonth}-W`, ...(type === "WEEKLY" ? { lt: period } : {}) },
      },
      orderBy: { targetWeek: "asc" },
      include: { kpiValues: { orderBy: { id: "asc" } } },
    }),
    departmentId ? prisma.department.findUnique({ where: { id: departmentId } }) : Promise.resolve(null),
    prisma.store.findUnique({ where: { id: storeId } }),
  ]);

  const prevKpiByName = new Map((prevReport?.kpiValues ?? []).map((v) => [v.kpiName, v.current]));
  const previousActions = (prevReport?.actions ?? []).map((a) => ({
    id: a.id,
    content: a.content,
    relatedKpiName: a.relatedKpiName,
    assignee: a.assignee,
    deadline: a.deadline,
    frequency: a.frequency,
    expectedEffect: a.expectedEffect,
    successCondition: a.successCondition,
    prevKpiValue: a.relatedKpiName ? prevKpiByName.get(a.relatedKpiName) ?? null : null,
  }));

  // 前回報告のKPI値（着地の変化色付け用）
  // 同名KPIの取り違えを防ぐため KPI項目ID で割り当てる（IDが今の項目に無い旧データだけ名前で割り当て）
  const kpiPrev: Record<string, { target: number | null; current: number | null; forecast: number | null }> = {};
  for (const [id, v] of assignSavedValues(kpiItems, prevReport?.kpiValues ?? [])) {
    kpiPrev[id] = { target: v.target, current: v.current, forecast: v.forecast };
  }

  // 当月の最初の報告（月初の目標・着地を反映ボタン用）
  const kpiMonthStart: Record<string, { target: number | null; forecast: number | null }> = {};
  for (const [id, v] of assignSavedValues(kpiItems, monthStartReport?.kpiValues ?? [])) {
    kpiMonthStart[id] = { target: v.target, forecast: v.forecast };
  }

  const unitLabel = `${storeName}${dept ? ` ${dept.name}` : ""}・${label(BUSINESS_TYPES, dept?.businessType ?? businessType)}`;

  // この店舗/部門で「使わない」KPIの非表示リスト
  const hiddenSource = dept ? dept.hiddenKpis : store?.hiddenKpis;
  let hiddenKpis: string[] = [];
  try {
    const parsed = hiddenSource ? JSON.parse(hiddenSource) : [];
    if (Array.isArray(parsed)) hiddenKpis = parsed.filter((x): x is string => typeof x === "string");
  } catch {
    hiddenKpis = [];
  }

  // 月次：来月以降3ヶ月＋過去に立てた予測の引き継ぎ
  const forwardMonths = type === "MONTHLY" ? [1, 2, 3].map((n) => addMonthStr(period, n)) : [];
  const kpiCarry: Record<string, { budget: string; forecast: string }> = {};
  const projCarry: Record<string, Record<string, { budget: string; forecast: string }>> = {};
  let carryFromMonth: string | null = null;
  if (type === "MONTHLY") {
    // 前月が未提出でも取り込めるように、対象月より前の月次報告を新しい順に遡り、
    // 「対象月ぶんの予測」を持っている最初の報告を取り込み元にする。
    const candidates = await prisma.report.findMany({
      where: {
        storeId,
        departmentId: departmentId ?? null,
        reportType: "MONTHLY",
        status: "SUBMITTED",
        targetMonth: { lt: period },
      },
      orderBy: { targetMonth: "desc" },
      take: 6,
      select: { targetMonth: true, projections: { orderBy: { id: "asc" } } },
    });
    const wanted = [period, ...forwardMonths];
    const source =
      candidates.find((c) => c.projections.some((p) => p.targetMonth === period)) ??
      candidates.find((c) => c.projections.some((p) => wanted.includes(p.targetMonth))) ??
      null;

    if (source) {
      carryFromMonth = source.targetMonth;
      const sv = (n: number | null) => (n != null ? String(n) : "");
      for (const [id, months] of assignSavedProjections(kpiItems, source.projections)) {
        for (const [month, p] of months) {
          if (month === period) {
            // 過去に立てた「対象月の予測」→ 対象月の予算・着地予測
            kpiCarry[id] = { budget: sv(p.budget), forecast: sv(p.forecast) };
          }
          if (forwardMonths.includes(month)) {
            projCarry[id] = projCarry[id] ?? {};
            projCarry[id][month] = { budget: sv(p.budget), forecast: sv(p.forecast) };
          }
        }
      }
    }
  }

  if (kpiItems.length === 0) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          この店舗/部門に適用されるKPIテンプレートがありません。先にKPIテンプレートを設定してください。
        </CardContent>
      </Card>
    );
  }

  // 同じ対象期間の「下書き」が既にあれば、その続きの入力へ誘導（二重作成を防ぐ）
  if (existing && existing.status === "DRAFT") {
    redirect(`/reports/${existing.id}/edit`);
  }

  return (
    <div>
      {existing && (
        <div className="mb-4 rounded-md border border-yellow-300 bg-yellow-50 px-4 py-2 text-sm text-yellow-800">
          ※ この対象期間（{period}）には既に報告があります。提出すると別の報告として追加されます。
        </div>
      )}
      <ReportForm
        storeId={storeId}
        departmentId={departmentId}
        unitLabel={unitLabel}
        reportType={type}
        period={period}
        kpiItems={kpiItems.map((k, i) => ({
          id: k.id,
          no: i + 1,
          name: k.name,
          category: k.category,
          unit: k.unit,
          inputType: k.inputType,
          goodDirection: k.goodDirection,
          hasTarget: k.hasTarget,
          hasCurrent: k.hasCurrent,
          hasForecast: k.hasForecast,
          hasComparison: k.hasComparison,
          required: k.required,
        }))}
        kdiTemplates={kdiItems.map((k) => ({ id: k.id, name: k.name, category: k.category, relatedKpiName: k.relatedKpiName, recommendedFrequency: k.recommendedFrequency }))}
        previousActions={previousActions}
        channels={[...INFLOW_CHANNELS]}
        kpiPrev={kpiPrev}
        kpiMonthStart={kpiMonthStart}
        hiddenKpis={hiddenKpis}
        forwardMonths={forwardMonths}
        kpiCarry={kpiCarry}
        projCarry={projCarry}
        carryFromMonth={carryFromMonth}
        monthStartLabel={monthStartReport?.targetWeek ? weekLabel(monthStartReport.targetWeek, { short: true }) : null}
        prevPeriodLabel={
          type === "WEEKLY" && prevReport?.targetWeek ? weekLabel(prevReport.targetWeek, { short: true }) : null
        }
      />
    </div>
  );
}
