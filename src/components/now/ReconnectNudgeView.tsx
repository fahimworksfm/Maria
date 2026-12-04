"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { HeartPulse, X } from "lucide-react";

const KEY = "tether:nudge-dismissed";
const today = () => new Date().toISOString().slice(0, 10);

// The client half of ReconnectNudge: hidden for the rest of the day once
// dismissed. Starts hidden until storage has been checked, so a dismissed
// nudge never flashes up on load.
export default function ReconnectNudgeView({ partnerName }: { partnerName: string }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    try {
      setShow(window.localStorage.getItem(KEY) !== today());
    } catch {
      setShow(true);
    }
  }, []);
  if (!show) return null;

  return (
    <div className="card px-4 py-3 flex items-center gap-3">
      <p className="flex-1 text-[15px] leading-snug">It&apos;s been a quiet few days. Send {partnerName} a pulse?</p>
      <Link href="/pulse" className="btn btn-primary shrink-0 gap-1.5">
        <HeartPulse size={15} aria-hidden /> Pulse
      </Link>
      <button
        type="button"
        onClick={() => {
          try {
            window.localStorage.setItem(KEY, today());
          } catch {
            // Without storage it just reappears next visit.
          }
          setShow(false);
        }}
        aria-label="Dismiss for today"
        className="w-11 h-11 -mr-2 shrink-0 grid place-items-center rounded-full text-muted hover:text-ink hover:bg-panel2"
      >
        <X size={16} aria-hidden />
      </button>
    </div>
  );
}
