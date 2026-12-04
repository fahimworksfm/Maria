"use client";

import { useEffect, useRef, useState } from "react";
import { PULSE_EVENT, type PulseFrom } from "./pulseEvent";

// The flat (SVG) Pulse heart. It is the fallback for the 3D heart, which means
// it is what phones without working 3D see, so it is drawn to stand on its own:
// a shaded heart that breathes slowly, beats "lub-dub" when a pulse passes,
// and sends out a ring when the pulse is your partner's.
//
// It listens for the same "tether:pulse" window event as the 3D heart. All
// movement sits behind prefers-reduced-motion: with it on, a beat is a brief
// brightening instead.

// One smooth, symmetric heart in a 100×100 box, point down.
const HEART =
  "M50 88C48.6 88 47.2 87.5 46.1 86.6 30.4 73.5 12 58.7 12 39.6 12 27.3 21.6 17.5 33.6 17.5 40.4 17.5 46.4 20.9 50 26.2 53.6 20.9 59.6 17.5 66.4 17.5 78.4 17.5 88 27.3 88 39.6 88 58.7 69.6 73.5 53.9 86.6 52.8 87.5 51.4 88 50 88Z";

const CSS = `
.ph2d { position: relative; width: 132px; height: 132px; margin: 0 auto; }
.ph2d svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.ph2d .ph2d-body { transform-origin: 50% 55%; transform-box: view-box; }
.ph2d .ph2d-ring { transform-origin: 50% 55%; transform-box: view-box; opacity: 0; }
.ph2d.is-beat .ph2d-glow { animation: ph2d-flash 0.6s ease-out; }
@keyframes ph2d-flash { 0% { opacity: 0.55; } 100% { opacity: 0; } }
@media (prefers-reduced-motion: no-preference) {
  .ph2d .ph2d-body { animation: ph2d-breathe 4.8s ease-in-out infinite; }
  .ph2d.is-beat .ph2d-body { animation: ph2d-lubdub 0.72s cubic-bezier(0.3, 0.7, 0.4, 1); }
  .ph2d.is-beat.is-soft .ph2d-body { animation: ph2d-soft 0.5s ease-out; }
  .ph2d.is-beat.is-ring .ph2d-ring { animation: ph2d-ring 1.1s ease-out; }
}
@keyframes ph2d-breathe { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.035); } }
@keyframes ph2d-lubdub {
  0% { transform: scale(1); }
  16% { transform: scale(1.18); }
  34% { transform: scale(1.02); }
  52% { transform: scale(1.12); }
  100% { transform: scale(1); }
}
@keyframes ph2d-soft { 0% { transform: scale(1); } 35% { transform: scale(1.08); } 100% { transform: scale(1); } }
@keyframes ph2d-ring {
  0% { opacity: 0.55; transform: scale(1); stroke-width: 3; }
  100% { opacity: 0; transform: scale(1.75); stroke-width: 0.5; }
}
`;

export default function PulseHeart2D({ beatOnMount = false }: { beatOnMount?: boolean }) {
  // Changing `beat` restarts the CSS animation (the key remounts the svg).
  const [beat, setBeat] = useState<{ n: number; from: PulseFrom } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const fire = (from: PulseFrom) => {
      setBeat((b) => ({ n: (b?.n ?? 0) + 1, from }));
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setBeat(null), 1200);
    };
    const onPulse = (e: Event) => fire(((e as CustomEvent).detail?.from as PulseFrom) ?? "partner");
    window.addEventListener(PULSE_EVENT, onPulse);
    if (beatOnMount) fire("partner");
    return () => {
      window.removeEventListener(PULSE_EVENT, onPulse);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [beatOnMount]);

  const partner = beat?.from === "partner";
  const cls = ["ph2d", beat ? "is-beat" : "", beat && !partner ? "is-soft" : "", partner ? "is-ring" : ""].join(" ");

  return (
    <div className={cls} aria-hidden>
      <style>{CSS}</style>
      <svg key={beat?.n ?? 0} viewBox="0 0 100 100">
        <defs>
          {/* The accent, lit from the top left: a lighter tone where the
              lobes catch the light, deepening toward the point. */}
          <radialGradient id="ph2d-fill" cx="36%" cy="30%" r="75%">
            <stop offset="0%" stopColor="color-mix(in srgb, rgb(var(--c-prim-bg)) 55%, white)" />
            <stop offset="55%" stopColor="rgb(var(--c-prim-bg))" />
            <stop offset="100%" stopColor="color-mix(in srgb, rgb(var(--c-prim-bg)) 78%, black)" />
          </radialGradient>
          <radialGradient id="ph2d-shine" cx="34%" cy="28%" r="22%">
            <stop offset="0%" stopColor="white" stopOpacity="0.45" />
            <stop offset="100%" stopColor="white" stopOpacity="0" />
          </radialGradient>
        </defs>
        {/* Soft shadow under the heart */}
        <ellipse cx="50" cy="96" rx="22" ry="3.2" fill="rgb(var(--c-ink) / 0.1)" />
        <path className="ph2d-ring" d={HEART} fill="none" stroke="rgb(var(--c-prim-bg))" strokeWidth="3" />
        <g className="ph2d-body">
          <path d={HEART} fill="url(#ph2d-fill)" />
          <path d={HEART} fill="url(#ph2d-shine)" />
          {/* A brief brightening on every beat; with reduce-motion this is
              the whole beat. */}
          <path className="ph2d-glow" d={HEART} fill="white" opacity="0" />
        </g>
      </svg>
    </div>
  );
}
