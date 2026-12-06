"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { punchForm, setBreakForm, type PunchResult } from "./actions";
import { Button } from "@/components/ui/button";
import { BREAK_PRESETS } from "@/lib/constants";
import { cn } from "@/lib/utils";

export function PunchButtons({
  canClockIn,
  canClockOut,
  clockedIn,
  breakMinutes,
}: {
  canClockIn: boolean;
  canClockOut: boolean;
  clockedIn: boolean;
  breakMinutes: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<PunchResult>(null);

  const run = (fn: (fd: FormData) => Promise<PunchResult>) => (formData: FormData) => {
    startTransition(async () => {
      const result = await fn(formData);
      setState(result);
      // サーバーの最新状態（本日の打刻・履歴）を取り直す
      router.refresh();
    });
  };

  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        <form action={run(punchForm)}>
          <input type="hidden" name="action" value="clock_in" />
          <Button type="submit" size="lg" className="h-16 w-full text-lg" disabled={!canClockIn || pending}>
            {pending ? "処理中..." : "出勤"}
          </Button>
        </form>
        <form action={run(punchForm)}>
          <input type="hidden" name="action" value="clock_out" />
          <Button type="submit" size="lg" variant="destructive" className="h-16 w-full text-lg" disabled={!canClockOut || pending}>
            {pending ? "処理中..." : "退勤"}
          </Button>
        </form>
      </div>

      <div className="mt-5 rounded-lg border bg-muted/30 p-4">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <span className="font-medium">休憩時間を選ぶ</span>
          <span className="text-xs text-muted-foreground">
            {clockedIn ? "とった休憩の時間を押してください（あとから選び直せます）" : "出勤後に選べます"}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-3">
          {BREAK_PRESETS.map((m) => {
            const selected = clockedIn && breakMinutes === m;
            return (
              <form key={m} action={run(setBreakForm)}>
                <input type="hidden" name="minutes" value={m} />
                <button
                  type="submit"
                  disabled={!clockedIn || pending}
                  aria-pressed={selected}
                  className={cn(
                    "h-14 w-full rounded-md border text-lg font-medium transition-colors disabled:pointer-events-none disabled:opacity-50",
                    selected ? "border-navy bg-navy text-white" : "border-input bg-background hover:bg-muted"
                  )}
                >
                  {m}分
                </button>
              </form>
            );
          })}
        </div>
        {clockedIn && breakMinutes === 0 && <p className="mt-2 text-sm text-amber-700">休憩時間がまだ選ばれていません。</p>}
      </div>

      {state && (
        <div
          className={`mt-4 rounded-md border px-4 py-3 text-sm ${
            state.ok ? "border-green-200 bg-green-50 text-green-800" : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          {state.message}
        </div>
      )}
    </div>
  );
}
