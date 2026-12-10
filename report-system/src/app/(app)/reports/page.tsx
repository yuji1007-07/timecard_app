import Link from "next/link";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { fmt, weekLabel } from "@/lib/utils";
import { REPORT_TYPES, BUSINESS_TYPES, STORE_STATUS, label } from "@/lib/constants";
import { DeleteReportButton } from "./delete-report-button";
import type { Prisma } from "@prisma/client";

// DBを読む画面は毎回サーバーで最新を描画する
export const dynamic = "force-dynamic";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; type?: string; storeId?: string; draft?: string; inactive?: string }>;
}) {
  const sp = await searchParams;
  const user = await requireUser();
  const isAdmin = user.role === "AREA_MANAGER";

  const where: Prisma.ReportWhereInput = {};
  if (!isAdmin) {
    where.storeId = user.storeId ?? "__none__";
    if (user.role === "DEPARTMENT_MANAGER") where.departmentId = user.departmentId;
  } else if (sp.storeId) {
    where.storeId = sp.storeId;
  }
  // 使わなくなった店舗（休止中・閉院）の報告は既定で隠す。店舗管理でステータスを変えると反映される。
  const showInactive = sp.inactive === "1";
  if (isAdmin && !sp.storeId && !showInactive) {
    where.store = { status: "ACTIVE" };
  }
  if (sp.type === "WEEKLY" || sp.type === "MONTHLY") where.reportType = sp.type;
  if (sp.q) {
    where.OR = [
      { store: { name: { contains: sp.q } } },
      { reporter: { name: { contains: sp.q } } },
      { targetWeek: { contains: sp.q } },
      { targetMonth: { contains: sp.q } },
      { kdis: { some: { name: { contains: sp.q } } } },
      { actions: { some: { content: { contains: sp.q } } } },
    ];
  }

  const reports = await prisma.report.findMany({
    where,
    include: { store: true, department: true, reporter: true, kpiValues: true, feedback: true },
    orderBy: { submittedAt: "desc" },
    take: 100,
  });

  const stores = isAdmin ? await prisma.store.findMany({ orderBy: { sortOrder: "asc" } }) : [];
  const inactiveCount = isAdmin ? await prisma.store.count({ where: { status: { not: "ACTIVE" } } }) : 0;

  const selectClass = "flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm";

  return (
    <div>
      <PageHeader
        title="報告一覧"
        description="提出済の週次/月次報告を検索・確認できます。下書きはここから続きを入力できます。"
        action={
          <Link href="/reports/new">
            <Button>報告を作成</Button>
          </Link>
        }
      />

      {sp.draft === "saved" && (
        <div className="mb-4 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">
          下書きを保存しました。下の一覧の「続きを入力」からいつでも再開できます（提出するまで未提出扱いです）。
        </div>
      )}

      <Card className="mb-4">
        <CardContent className="pt-5">
          <form className="flex flex-wrap items-end gap-3" method="get">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">キーワード</label>
              <input name="q" defaultValue={sp.q} placeholder="店舗 / 報告者 / 週 / KDI / Action" className={selectClass + " w-64"} />
            </div>
            {isAdmin && (
              <div className="space-y-1.5">
                <label className="text-sm font-medium">店舗</label>
                <select name="storeId" defaultValue={sp.storeId ?? ""} className={selectClass}>
                  <option value="">すべて（稼働中）</option>
                  {stores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}{s.status !== "ACTIVE" ? `（${label(STORE_STATUS, s.status)}）` : ""}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="space-y-1.5">
              <label className="text-sm font-medium">区分</label>
              <select name="type" defaultValue={sp.type ?? ""} className={selectClass}>
                <option value="">すべて</option>
                <option value="WEEKLY">週次</option>
                <option value="MONTHLY">月次</option>
              </select>
            </div>
            <Button type="submit" variant="outline">検索</Button>
            {isAdmin && inactiveCount > 0 && (
              <label className="flex cursor-pointer items-center gap-2 pb-2 text-sm">
                <input type="checkbox" name="inactive" value="1" defaultChecked={showInactive} className="h-4 w-4" />
                <span>休止・閉院した店舗も表示（{inactiveCount}店舗）</span>
              </label>
            )}
          </form>
          {isAdmin && (
            <p className="mt-2 text-xs text-muted-foreground">
              ※ 使わなくなった店舗は<Link href="/stores" className="text-navy underline">店舗管理</Link>でステータスを「休止中」または「閉院」にすると、この一覧から隠れます。
            </p>
          )}
        </CardContent>
      </Card>

      {/* PDFバックアップ（印刷→PDF保存） */}
      <Card className="mb-4 border-navy/20">
        <CardContent className="pt-5">
          <div className="mb-2 text-sm font-medium">📄 PDFバックアップ（ローカル保存用）</div>
          <form className="flex flex-wrap items-end gap-3" action="/print" target="_blank" method="get">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">月で選ぶ</label>
              <input type="month" name="month" className={selectClass} />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">年で選ぶ</label>
              <input type="number" name="year" placeholder="例: 2026" className={selectClass + " w-28"} />
            </div>
            {isAdmin && (
              <div className="space-y-1.5">
                <label className="text-sm font-medium">店舗</label>
                <select name="storeId" defaultValue="" className={selectClass}>
                  <option value="">すべて</option>
                  {stores.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
            )}
            <div className="space-y-1.5">
              <label className="text-sm font-medium">区分</label>
              <select name="type" defaultValue="" className={selectClass}>
                <option value="">すべて</option>
                <option value="WEEKLY">週次</option>
                <option value="MONTHLY">月次</option>
              </select>
            </div>
            <Button type="submit">印刷用ページを開く</Button>
          </form>
          <p className="mt-2 text-xs text-muted-foreground">
            月・年を空のままにすると全期間。開いたページで「印刷 / PDFで保存」ボタン（または Cmd/Ctrl+P → 送信先「PDFに保存」）でローカルに保存できます。店舗ごとに保存したい場合は店舗を選んでから開いてください。
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>区分</TableHead>
                <TableHead>店舗 / 部門</TableHead>
                <TableHead>業態</TableHead>
                <TableHead>対象</TableHead>
                <TableHead>報告者</TableHead>
                <TableHead>提出日</TableHead>
                <TableHead className="text-right">売上</TableHead>
                <TableHead>FB</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {reports.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="py-8 text-center text-muted-foreground">該当する報告がありません。</TableCell>
                </TableRow>
              ) : (
                reports.map((r) => (
                  <TableRow key={r.id} className={r.status === "DRAFT" ? "bg-yellow-50/60" : undefined}>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Badge variant={r.reportType === "WEEKLY" ? "secondary" : "default"}>{label(REPORT_TYPES, r.reportType)}</Badge>
                        {r.status === "DRAFT" && <Badge variant="warn">下書き</Badge>}
                      </div>
                    </TableCell>
                    <TableCell className="font-medium">{r.store.name}{r.department ? ` ${r.department.name}` : ""}</TableCell>
                    <TableCell>{label(BUSINESS_TYPES, r.department?.businessType ?? r.store.businessType)}</TableCell>
                    <TableCell className="whitespace-nowrap">{r.targetWeek ? weekLabel(r.targetWeek, { withYear: true }) : r.targetMonth}</TableCell>
                    <TableCell className="text-muted-foreground">{r.reporter.name}</TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">
                      {new Date(r.submittedAt).toLocaleDateString("ja-JP", { month: "numeric", day: "numeric", timeZone: "Asia/Tokyo" })}
                      <span className="ml-1 text-xs">{new Date(r.submittedAt).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tokyo" })}</span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{fmt(r.kpiValues.find((v) => v.kpiName === "売上")?.current, { suffix: "円" })}</TableCell>
                    <TableCell>
                      {r.status === "DRAFT" ? (
                        <Badge variant="muted">-</Badge>
                      ) : r.feedback?.sendStatus === "SENT" ? (
                        <Badge variant="good">送信済</Badge>
                      ) : r.feedback?.aiContent || r.feedback?.editedContent ? (
                        <Badge variant="warn">下書き</Badge>
                      ) : (
                        <Badge variant="muted">未</Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-1">
                        {r.status === "DRAFT" ? (
                          <Link href={`/reports/${r.id}/edit`}><Button size="sm">続きを入力</Button></Link>
                        ) : (
                          <Link href={`/reports/${r.id}`}><Button variant="outline" size="sm">詳細</Button></Link>
                        )}
                        <DeleteReportButton
                          id={r.id}
                          label={`${r.store.name}${r.department ? ` ${r.department.name}` : ""} ${r.targetWeek ? weekLabel(r.targetWeek, { withYear: true }) : r.targetMonth}`}
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
