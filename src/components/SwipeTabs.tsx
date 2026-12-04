"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";

// The five bottom-nav screens, in nav order.
const TABS = ["/home", "/journal", "/pulse", "/together", "/profile"];

const MIN_DX = 70;
const RATIO = 2.2;

/** True if the touch began somewhere a sideways swipe means something else. */
function ignoreTarget(target: EventTarget | null): boolean {
  let el = target instanceof Element ? target : null;
  if (!el) return true;
  if (el.closest("input, textarea, select, canvas, [contenteditable='true'], [data-no-swipe]")) return true;
  // Anything that scrolls sideways (photo strips, chip rows, wide tables).
  for (; el && el !== document.body; el = el.parentElement) {
    const s = getComputedStyle(el);
    if ((s.overflowX === "auto" || s.overflowX === "scroll") && el.scrollWidth > el.clientWidth + 1) return true;
  }
  return false;
}

/**
 * Swipe left or right to move between the bottom-nav tabs, like a native app.
 *
 * Only a deliberate sideways swipe counts (long, and much more horizontal than
 * vertical), so vertical scrolling is untouched. Swipes that start on a text
 * field, a 3D canvas, a sideways-scrolling area or anything marked
 * data-no-swipe are left alone.
 */
export default function SwipeTabs() {
  const pathname = usePathname();
  const router = useRouter();
  const start = useRef<{ x: number; y: number; t: number } | null>(null);

  useEffect(() => {
    const index = TABS.indexOf(pathname);
    if (index < 0) return;

    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || ignoreTarget(e.target)) {
        start.current = null;
        return;
      }
      const t = e.touches[0]!;
      start.current = { x: t.clientX, y: t.clientY, t: Date.now() };
    };
    const onEnd = (e: TouchEvent) => {
      const s = start.current;
      start.current = null;
      if (!s) return;
      const t = e.changedTouches[0];
      if (!t) return;
      const dx = t.clientX - s.x;
      const dy = t.clientY - s.y;
      if (Date.now() - s.t > 800) return; // a slow drag isn't a swipe
      if (Math.abs(dx) < MIN_DX || Math.abs(dx) < RATIO * Math.abs(dy)) return;
      // Something on the page already handled it (a carousel, a drag).
      if (e.defaultPrevented) return;
      const next = dx < 0 ? index + 1 : index - 1;
      if (next < 0 || next >= TABS.length) return;
      router.push(TABS[next]!);
    };

    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchend", onEnd, { passive: true });
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchend", onEnd);
    };
  }, [pathname, router]);

  return null;
}
