"use client";

import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { FilterTabs } from "@/components/filter-tabs";
import { StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { NO_SERIES_LABEL, POSITIONS, POSITION_ORDER, QUIZ_ENABLED, label } from "@/lib/constants";
import { fmtDueDate } from "@/lib/time";
import type { ProgressMatrix } from "@/lib/progress";

/** ブランド／店舗／役職の絞り込み（進捗表と未完了者リストで共用） */
export function useStaffFilter(users: ProgressMatrix["users"], showStoreTabs: boolean) {
  const [brand, setBrand] = useState("");
  const [storeId, setStoreId] = useState("");
  const [position, setPosition] = useState("");

  const brands = useMemo(() => [...new Set(users.map((u) => u.brand))], [users]);
  const stores = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of users) if (u.storeId && (!brand || u.brand === brand)) map.set(u.storeId, u.storeName);
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [users, brand]);
  const positions = POSITION_ORDER.filter((p) => users.some((u) => u.position === p));

  const filtered = users.filter(
    (u) => (!brand || u.brand === brand) && (!storeId || u.storeId === storeId) && (!position || u.position === position)
  );

  const tabs = (
    <>
      {showStoreTabs && (
        <>
          <FilterTabs
            title="ブランド"
            value={brand}
            onChange={(v) => {
              setBrand(v);
              setStoreId("");
            }}
            options={[{ value: "", label: "すべて", count: users.length }, ...brands.map((b) => ({ value: b, label: b, count: users.filter((u) => u.brand === b).length }))]}
          />
          {brand ? (
            <FilterTabs
              title="店舗"
              value={storeId}
              onChange={setStoreId}
              options={[{ value: "", label: "すべて" }, ...stores.map((s) => ({ value: s.id, label: s.name, count: users.filter((u) => u.storeId === s.id).length }))]}
            />
          ) : (
            <div className="flex items-center gap-2">
              <div className="w-14 shrink-0 text-xs font-medium text-muted-foreground">店舗</div>
              <div className="text-xs text-muted-foreground">ブランドを選ぶと、店舗で絞り込めます。</div>
            </div>
          )}
        </>
      )}
      <FilterTabs
        title="役職"
        value={position}
        onChange={setPosition}
        options={[{ value: "", label: "すべて" }, ...positions.map((p) => ({ value: p, label: POSITIONS[p] }))]}
      />
    </>
  );
  return { filtered, tabs, storeId };
}

/** 2026-11-12 → 11/12 */
const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

/** 最終ログインの表示（スタッフ名の下に出す） */
function LastLogin({ on }: { on: string | null }) {
  return on ? <span>最終ログイン {md(on)}</span> : <span className="text-amber-700">未ログイン</span>;
}

/** 進捗表：スタッフ×動画 */
export function ProgressTable({ matrix, showStoreTabs }: { matrix: ProgressMatrix; showStoreTabs: boolean }) {
  // 全員分のアカウントがあるが、一度もログインしていない人は見る必要が薄いので、既定はログインした人だけ。
  // 並びは最終ログインが新しい順（店舗も、いちばん最近ログインした人がいる店舗から）。
  // ブランド・店舗の件数もこの絞り込みに合わせるため、先にログインで絞ってから店舗などで絞る
  const [login, setLogin] = useState<"in" | "never" | "">("in");
  const loggedInCount = matrix.users.filter((u) => u.lastLoginAt).length;
  const neverCount = matrix.users.length - loggedInCount;
  const loginUsers = useMemo(
    () =>
      matrix.users
        .filter((u) => (login === "in" ? !!u.lastLoginAt : login === "never" ? !u.lastLoginAt : true))
        .sort((a, b) => (b.lastLoginAt ?? "").localeCompare(a.lastLoginAt ?? "")),
    [matrix.users, login]
  );
  const { filtered, tabs, storeId } = useStaffFilter(loginUsers, showStoreTabs);
  const loginTabs = (
    <FilterTabs
      title="ログイン"
      value={login}
      onChange={(v) => setLogin(v as typeof login)}
      options={[
        { value: "in", label: "ログインした人", count: loggedInCount },
        { value: "never", label: "未ログイン", count: neverCount },
        { value: "", label: "すべて", count: matrix.users.length },
      ]}
    />
  );
  // シリーズ（KPI・問診など）で動画をまとめる。2種類以上あるときだけタブを出す
  const [series, setSeries] = useState("");
  const seriesList = useMemo(() => [...new Set(matrix.videos.map((v) => v.series || NO_SERIES_LABEL))], [matrix.videos]);
  const allVideos = useMemo(
    () => (series ? matrix.videos.filter((v) => (v.series || NO_SERIES_LABEL) === series) : matrix.videos),
    [matrix.videos, series]
  );
  const [pickedVideoId, setVideoId] = useState("");
  const videoId = allVideos.some((v) => v.id === pickedVideoId) ? pickedVideoId : "";
  const videos = videoId ? allVideos.filter((v) => v.id === videoId) : allVideos;
  const seriesTabs =
    seriesList.length > 1 ? (
      <FilterTabs
        title="シリーズ"
        value={series}
        onChange={(v) => {
          setSeries(v);
          setVideoId("");
        }}
        options={[{ value: "", label: "すべて", count: matrix.videos.length }, ...seriesList.map((sr) => ({ value: sr, label: sr, count: matrix.videos.filter((v) => (v.series || NO_SERIES_LABEL) === sr).length }))]}
      />
    ) : null;
  // 動画で絞ったときは、その動画が対象の人だけ表示
  const rows = videoId ? filtered.filter((u) => matrix.cells[u.id][videoId]?.target) : filtered;

  // 店舗を1つに絞っていないときは、店舗ごとにまとめて表示する（店舗名の行を押すとスタッフが開く）
  const grouped = showStoreTabs && !storeId;
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const groups = useMemo(() => {
    const map = new Map<string, { key: string; name: string; users: typeof rows }>();
    for (const u of rows) {
      const key = u.storeId ?? "none";
      if (!map.has(key)) map.set(key, { key, name: u.storeName, users: [] });
      map.get(key)!.users.push(u);
    }
    return [...map.values()];
  }, [rows]);
  const allOpen = groups.length > 0 && groups.every((g) => opened.has(g.key));
  const toggle = (key: string) =>
    setOpened((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // ----- スマホ用（動画を1本だけ表示）。動画を選んでいなければ先頭の動画 -----
  const mv = allVideos.find((v) => v.id === videoId) ?? allVideos[0] ?? null;
  const mUsers = mv ? filtered.filter((u) => matrix.cells[u.id][mv.id].target) : [];
  const mGroups = (() => {
    const map = new Map<string, { key: string; name: string; users: typeof mUsers }>();
    for (const u of mUsers) {
      const key = u.storeId ?? "none";
      if (!map.has(key)) map.set(key, { key, name: u.storeName, users: [] });
      map.get(key)!.users.push(u);
    }
    return [...map.values()];
  })();
  const mDone = mv ? mUsers.filter((u) => matrix.cells[u.id][mv.id].done).length : 0;
  const mReqLeft = mv ? mUsers.filter((u) => matrix.cells[u.id][mv.id].required && !matrix.cells[u.id][mv.id].done).length : 0;
  const mAllOpen = mGroups.length > 0 && mGroups.every((g) => opened.has(g.key));
  const hiddenStores = new Set(filtered.map((u) => u.storeId ?? "none")).size - mGroups.length;

  const mobileStaff = (u: (typeof rows)[number]) => {
    const c = matrix.cells[u.id][mv!.id];
    return (
      <div key={u.id} className="flex items-start gap-3 bg-card px-3 py-2.5" data-testid="mobile-staff">
        <div className="min-w-0 flex-1">
          <div className="font-medium">{u.name}</div>
          <div className="text-xs text-muted-foreground">
            {label(POSITIONS, u.position)}・<LastLogin on={u.lastLoginOn} />
            {c.viewCount > 0 && (
              <>
                ・視聴 {c.viewCount}回{c.lastViewedOn && <>（最終 {md(c.lastViewedOn)}）</>}
              </>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <div className="flex flex-wrap justify-end gap-1">
            {c.required && !c.done && <Badge variant="bad">必修</Badge>}
            <StatusBadge status={c.status} percent={c.percent} />
          </div>
          {QUIZ_ENABLED && c.bestScore !== null && (
            <div className="text-xs text-muted-foreground">
              最高 <span className={`font-semibold ${c.status === "PASSED" ? "text-green-700" : "text-red-600"}`}>{c.bestScore}点</span>（{c.attempts}回）
            </div>
          )}
          {c.status === "COMPLETED" && !mv!.hasQuiz && <div className="text-xs font-medium text-blue-700">フィードバック未提出</div>}
          {c.feedbackOn && <div className="text-xs text-muted-foreground">フィードバック {md(c.feedbackOn)}</div>}
          {c.assigned && <Badge className="border-transparent bg-purple-100 text-purple-800">個人指定</Badge>}
        </div>
      </div>
    );
  };

  const staffRow = (u: (typeof rows)[number]) => (
    <tr key={u.id} className="border-b last:border-0" data-testid="progress-row">
      <td className={`sticky left-0 z-10 max-w-[11rem] bg-card py-2.5 pr-3 align-top ${grouped ? "pl-9" : "pl-3"}`}>
        <div className="font-medium">{u.name}</div>
        <div className="text-xs text-muted-foreground">{label(POSITIONS, u.position)}</div>
        <div className="text-xs text-muted-foreground" data-testid="last-login">
          <LastLogin on={u.lastLoginOn} />
        </div>
      </td>
      {videos.map((v) => {
        const c = matrix.cells[u.id][v.id];
        if (!c.target) {
          return (
            <td key={v.id} className="bg-muted/30 px-3 py-2.5 text-center text-xs text-muted-foreground">
              対象外
            </td>
          );
        }
        return (
          <td key={v.id} className="px-3 py-2.5 align-top">
            <div className="flex flex-wrap items-center gap-1">
              <StatusBadge status={c.status} percent={c.percent} />
              {c.required && !c.done && <Badge variant="bad">必修</Badge>}
              {c.assigned && <Badge className="border-transparent bg-purple-100 text-purple-800">個人指定</Badge>}
            </div>
            {QUIZ_ENABLED && c.bestScore !== null && (
              <div className="mt-1 text-xs text-muted-foreground">
                最高 <span className={`font-semibold ${c.status === "PASSED" ? "text-green-700" : "text-red-600"}`}>{c.bestScore}点</span>（{c.attempts}回）
              </div>
            )}
            {c.status === "COMPLETED" && !v.hasQuiz && <div className="mt-1 text-xs font-medium text-blue-700">フィードバック未提出</div>}
            {c.completedOn && <div className="text-xs text-muted-foreground">視聴完了 {md(c.completedOn)}</div>}
            {c.feedbackOn && <div className="text-xs text-muted-foreground">フィードバック {md(c.feedbackOn)}</div>}
            {c.viewCount > 0 && (
              <div className="text-xs text-muted-foreground" data-testid="view-info">
                視聴 <span className={`font-semibold ${c.viewCount >= 2 ? "text-navy" : ""}`}>{c.viewCount}回</span>
                {c.lastViewedOn && <>・最終 {md(c.lastViewedOn)}</>}
              </div>
            )}
          </td>
        );
      })}
    </tr>
  );

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        {loginTabs}
        {tabs}
        {seriesTabs}
        {/* 動画はチップだと本数が増えるほど何行も場所を取るので、PCはプルダウンで選ぶ */}
        <div className="hidden items-center gap-2 md:flex">
          <div className="w-14 shrink-0 text-xs font-medium text-muted-foreground">動画</div>
          <select
            value={videoId}
            onChange={(e) => setVideoId(e.target.value)}
            className="h-11 min-w-[18rem] max-w-full rounded-lg border border-input bg-background px-3 text-sm"
            data-testid="video-select"
          >
            <option value="">すべて（{allVideos.length}本）</option>
            {allVideos.map((v) => (
              <option key={v.id} value={v.id}>
                {v.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* ===== スマホ用: 動画を1本選んで、縦に並べる（横スクロールなし・動画の選択は上に固定） ===== */}
      <div className="md:hidden" data-testid="mobile-progress">
        {mv ? (
          <>
            <div className="sticky top-[57px] z-20 -mx-5 border-y bg-card px-5 pb-2 pt-2 shadow-sm">
              <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5">
                {allVideos.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    aria-pressed={mv.id === v.id}
                    onClick={() => setVideoId(v.id)}
                    className={`h-10 shrink-0 whitespace-nowrap rounded-lg border px-3 text-sm font-medium ${
                      mv.id === v.id ? "border-navy bg-navy text-white" : "border-input bg-background"
                    }`}
                  >
                    {v.title}
                  </button>
                ))}
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <div className="min-w-0 text-xs text-muted-foreground" data-testid="mobile-summary">
                  <span className="font-semibold text-navy">
                    完了 {mDone} / {mUsers.length}名
                  </span>
                  {mReqLeft > 0 && <span className="ml-2 font-medium text-red-600">必修の未完了 {mReqLeft}名</span>}
                  {mv.dueDate && <span className="ml-2">期限 {fmtDueDate(mv.dueDate)}</span>}
                </div>
                {grouped && mGroups.length > 0 && (
                  <button
                    type="button"
                    className="h-8 shrink-0 rounded-md border border-input bg-background px-2.5 text-xs font-medium"
                    onClick={() => setOpened(mAllOpen ? new Set() : new Set(mGroups.map((g) => g.key)))}
                  >
                    {mAllOpen ? "すべて閉じる" : "すべて開く"}
                  </button>
                )}
              </div>
            </div>

            {mUsers.length === 0 ? (
              <div className="mt-3 rounded-lg border p-6 text-center text-sm text-muted-foreground">この動画が対象のスタッフはいません。</div>
            ) : grouped ? (
              <div className="mt-3 space-y-2">
                {mGroups.map((g) => {
                  const open = opened.has(g.key);
                  const done = g.users.filter((u) => matrix.cells[u.id][mv.id].done).length;
                  const reqLeft = g.users.filter((u) => matrix.cells[u.id][mv.id].required && !matrix.cells[u.id][mv.id].done).length;
                  const all = done === g.users.length;
                  return (
                    <div key={g.key} className="overflow-hidden rounded-lg border">
                      <button
                        type="button"
                        onClick={() => toggle(g.key)}
                        aria-expanded={open}
                        data-testid="mobile-store"
                        className="flex w-full items-center gap-2 bg-slate-50 px-3 py-3 text-left"
                      >
                        {open ? <ChevronDown className="h-4 w-4 shrink-0 text-navy" /> : <ChevronRight className="h-4 w-4 shrink-0 text-navy" />}
                        <span className="min-w-0 flex-1">
                          <span className="block font-semibold leading-snug text-navy">{g.name}</span>
                          {reqLeft > 0 && <span className="text-xs font-medium text-red-600">必修の未完了 {reqLeft}名</span>}
                        </span>
                        <span className="shrink-0 text-right">
                          <span className={`block text-sm font-semibold tabular-nums ${all ? "text-green-700" : "text-navy"}`}>
                            {done} / {g.users.length}名
                          </span>
                          <span className="mt-1 block h-1.5 w-16 overflow-hidden rounded-full bg-slate-200">
                            <span className={`block h-full rounded-full ${all ? "bg-green-500" : "bg-navy"}`} style={{ width: `${(done / g.users.length) * 100}%` }} />
                          </span>
                        </span>
                      </button>
                      {open && <div className="divide-y">{g.users.map((u) => mobileStaff(u))}</div>}
                    </div>
                  );
                })}
                {hiddenStores > 0 && <p className="px-1 text-xs text-muted-foreground">この動画の対象者がいない店舗（{hiddenStores}店舗）は表示していません。</p>}
              </div>
            ) : (
              <div className="mt-3 divide-y rounded-lg border">{mUsers.map((u) => mobileStaff(u))}</div>
            )}
          </>
        ) : (
          <div className="rounded-lg border p-6 text-center text-sm text-muted-foreground">公開中の動画がありません。</div>
        )}
      </div>

      <div className="hidden flex-wrap items-center justify-between gap-2 md:flex">
        <div className="text-sm text-muted-foreground" data-testid="progress-count">
          表示 {rows.length}名{rows.length !== matrix.users.length ? ` / 全${matrix.users.length}名` : ""}
          {grouped && groups.length > 0 && <span>（{groups.length}店舗。店舗名を押すとスタッフが開きます）</span>}
          {login === "in" && neverCount > 0 && <span className="ml-1">・未ログインの{neverCount}名は非表示</span>}
        </div>
        {grouped && groups.length > 0 && (
          <button
            type="button"
            className="h-9 rounded-md border border-input bg-background px-3 text-sm font-medium hover:bg-muted"
            onClick={() => setOpened(allOpen ? new Set() : new Set(groups.map((g) => g.key)))}
          >
            {allOpen ? "すべて閉じる" : "すべて開く"}
          </button>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="hidden rounded-lg border p-8 text-center text-sm text-muted-foreground md:block">
          {login === "in" && neverCount > 0 ? "まだ誰もログインしていません。「ログイン」の「すべて」で全員を表示できます。" : "該当するスタッフはいません。"}
        </div>
      ) : (
        <div className="hidden overflow-x-auto rounded-lg border md:block">
          <table className="w-full min-w-max border-collapse text-sm">
            <thead>
              <tr className="border-b bg-muted/50 text-left">
                <th className="sticky left-0 z-10 bg-muted px-3 py-2.5 font-medium">{grouped ? "店舗 / スタッフ" : "スタッフ"}</th>
                {videos.map((v) => (
                  <th key={v.id} className="min-w-[9.5rem] max-w-[13rem] px-3 py-2.5 align-top font-medium">
                    <div className="whitespace-normal leading-snug">{v.title}</div>
                    {v.dueDate && <div className="mt-0.5 text-xs font-normal text-muted-foreground">期限 {fmtDueDate(v.dueDate)}</div>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {!grouped && rows.map(staffRow)}
              {grouped &&
                groups.map((g) => {
                  const open = opened.has(g.key);
                  return (
                    <Fragment key={g.key}>
                      <tr
                        className="cursor-pointer border-b bg-slate-50 hover:bg-slate-100"
                        onClick={() => toggle(g.key)}
                        data-testid="store-row"
                        aria-expanded={open}
                      >
                        <td className="sticky left-0 z-10 max-w-[13rem] bg-slate-50 px-3 py-3 align-middle">
                          <div className="flex items-center gap-1.5 font-semibold text-navy">
                            {open ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />}
                            <span className="leading-snug">{g.name}</span>
                          </div>
                          <div className="pl-[1.375rem] text-xs text-muted-foreground">{g.users.length}名</div>
                        </td>
                        {videos.map((v) => {
                          const targets = g.users.filter((u) => matrix.cells[u.id][v.id].target);
                          const done = targets.filter((u) => matrix.cells[u.id][v.id].done).length;
                          const reqLeft = targets.filter((u) => matrix.cells[u.id][v.id].required && !matrix.cells[u.id][v.id].done).length;
                          if (targets.length === 0) {
                            return (
                              <td key={v.id} className="px-3 py-3 text-center text-xs text-muted-foreground">
                                対象なし
                              </td>
                            );
                          }
                          const all = done === targets.length;
                          return (
                            <td key={v.id} className="px-3 py-3 align-middle">
                              <div className={`text-sm font-semibold tabular-nums ${all ? "text-green-700" : "text-navy"}`}>
                                完了 {done} / {targets.length}名
                              </div>
                              <div className="mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-slate-200">
                                <div className={`h-full rounded-full ${all ? "bg-green-500" : "bg-navy"}`} style={{ width: `${(done / targets.length) * 100}%` }} />
                              </div>
                              {reqLeft > 0 && <div className="mt-1 text-xs font-medium text-red-600">必修の未完了 {reqLeft}名</div>}
                            </td>
                          );
                        })}
                      </tr>
                      {open && g.users.map(staffRow)}
                    </Fragment>
                  );
                })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** 必修動画の未完了者リスト（期限切れは赤） */
export function IncompleteList({ matrix, showStoreTabs, today }: { matrix: ProgressMatrix; showStoreTabs: boolean; today: string }) {
  const { filtered, tabs } = useStaffFilter(matrix.users, showStoreTabs);
  const [videoId, setVideoId] = useState("");

  const requiredVideos = matrix.videos.filter((v) => matrix.users.some((u) => matrix.cells[u.id][v.id].required));
  const rows = filtered
    .flatMap((u) =>
      matrix.videos
        .filter((v) => (!videoId || v.id === videoId) && matrix.cells[u.id][v.id].required && !matrix.cells[u.id][v.id].done)
        .map((v) => {
          const c = matrix.cells[u.id][v.id];
          return { u, v, c, due: c.dueDate, overdue: !!c.dueDate && c.dueDate < today };
        })
    )
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || (a.due ?? "9999").localeCompare(b.due ?? "9999"));
  const overdueCount = rows.filter((r) => r.overdue).length;

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        {tabs}
        <FilterTabs
          title="動画"
          value={videoId}
          onChange={setVideoId}
          options={[{ value: "", label: "すべて" }, ...requiredVideos.map((v) => ({ value: v.id, label: v.title }))]}
        />
      </div>
      <div className="text-sm text-muted-foreground" data-testid="incomplete-count">
        未完了 {rows.length}件{overdueCount > 0 && <span className="ml-2 font-semibold text-red-600">うち期限切れ {overdueCount}件</span>}
      </div>
      {rows.length === 0 ? (
        <div className="rounded-lg border p-8 text-center text-sm text-muted-foreground">必修動画の未完了者はいません。</div>
      ) : (
        <>
        {/* スマホ用: カードで縦に並べる（横スクロールなし） */}
        <div className="divide-y rounded-lg border md:hidden">
          {rows.map(({ u, v, c, due, overdue }) => (
            <div key={`${u.id}:${v.id}`} className={`px-3 py-2.5 ${overdue ? "bg-red-50" : "bg-card"}`} data-testid="incomplete-card">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium">{u.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {showStoreTabs ? `${u.storeName} / ` : ""}
                    {label(POSITIONS, u.position)}
                  </div>
                </div>
                <StatusBadge status={c.status} percent={c.percent} className="shrink-0" />
              </div>
              <div className="mt-1 text-sm leading-snug">{v.title}</div>
              <div className={`mt-0.5 text-xs ${overdue ? "font-bold text-red-600" : "text-muted-foreground"}`}>
                {due ? `期限 ${fmtDueDate(due)}` : "期限なし"}
                {overdue && "　期限切れ"}
                {c.status === "COMPLETED" && <span className="ml-2 font-normal text-muted-foreground">{!v.hasQuiz ? "フィードバック未提出" : c.attempts > 0 ? `テスト未合格（最高${c.bestScore}点）` : "テスト未受験"}</span>}
              </div>
            </div>
          ))}
        </div>
        <div className="hidden overflow-x-auto rounded-lg border md:block">
          <table className="w-full min-w-[40rem] text-sm">
            <thead>
              <tr className="border-b bg-muted/50 text-left">
                <th className="px-3 py-2.5 font-medium">スタッフ</th>
                <th className="px-3 py-2.5 font-medium">動画</th>
                <th className="px-3 py-2.5 font-medium">期限</th>
                <th className="px-3 py-2.5 font-medium">状態</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ u, v, c, due, overdue }) => (
                <tr key={`${u.id}:${v.id}`} className={`border-b last:border-0 ${overdue ? "bg-red-50" : ""}`} data-testid="incomplete-row">
                  <td className="px-3 py-2.5">
                    <div className="font-medium">{u.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {showStoreTabs ? `${u.storeName} / ` : ""}
                      {label(POSITIONS, u.position)}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    {v.title}
                    {c.assigned && <Badge className="ml-1.5 border-transparent bg-purple-100 text-purple-800">個人指定</Badge>}
                  </td>
                  <td className={`whitespace-nowrap px-3 py-2.5 ${overdue ? "font-bold text-red-600" : ""}`}>
                    {due ? fmtDueDate(due) : "期限なし"}
                    {overdue && <span className="block text-xs">期限切れ</span>}
                  </td>
                  <td className="px-3 py-2.5">
                    <StatusBadge status={c.status} percent={c.percent} />
                    {c.status === "COMPLETED" && (
                      <div className="mt-1 text-xs text-muted-foreground">
                        {!v.hasQuiz ? "フィードバック未提出" : c.attempts > 0 ? `テスト未合格（最高${c.bestScore}点）` : "テスト未受験"}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </div>
  );
}
