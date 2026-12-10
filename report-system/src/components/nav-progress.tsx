"use client";

import { useEffect, useRef, useState } from "react";

/**
 * 画面遷移中に画面上端へ細いバーを出す。
 * 読み込み中の表示を loading.tsx で出すと、router.refresh() / revalidatePath の結果が画面に
 * 反映されないことがある（CLAUDE.md 参照）ため、Suspense を使わずリンクのクリックを見て出す。
 * 速い遷移でちらつかないよう、少し待ってから表示する。
 */
export function NavProgress() {
  const [visible, setVisible] = useState(false);
  const timers = useRef<{ show?: number; poll?: number; giveUp?: number }>({});

  useEffect(() => {
    const t = timers.current;
    const stop = () => {
      window.clearTimeout(t.show);
      window.clearInterval(t.poll);
      window.clearTimeout(t.giveUp);
      setVisible(false);
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;

      stop();
      const from = window.location.href;
      t.show = window.setTimeout(() => setVisible(true), 150);
      // 遷移が終わるとURLが切り替わるので、それを見て消す（念のため一定時間で必ず消す）
      t.poll = window.setInterval(() => {
        if (window.location.href !== from) stop();
      }, 50);
      t.giveUp = window.setTimeout(stop, 20000);
    };
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", stop);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", stop);
      stop();
    };
  }, []);

  if (!visible) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-1 overflow-hidden bg-navy/10" role="progressbar" aria-label="読み込み中">
      <div className="h-full w-1/3 bg-navy" style={{ animation: "nav-progress 1s ease-in-out infinite" }} />
    </div>
  );
}
