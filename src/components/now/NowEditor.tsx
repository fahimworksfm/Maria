"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil, X } from "lucide-react";
import { useRealtime } from "@/lib/useRealtime";
import { clearNowStatus, setNowStatus, type NowDuration } from "./actions";

export type NowView = { text: string; expiresAt: string } | null;

const PRESETS = ["On my way home", "In a meeting", "Missing you", "Busy today", "Free to talk"];
const DURATIONS: { key: NowDuration; label: string }[] = [
  { key: "1h", label: "1 hour" },
  { key: "3h", label: "3 hours" },
  { key: "morning", label: "Until morning" },
];

function untilLabel(iso: string): string {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return sameDay ? `until ${time}` : `until tomorrow ${time}`;
}

export default function NowEditor({
  coupleId,
  partnerName,
  mine,
  theirs,
}: {
  coupleId: string;
  partnerName: string;
  mine: NowView;
  theirs: NowView;
}) {
  useRealtime("now_status", coupleId);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [duration, setDuration] = useState<NowDuration>("3h");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function save(value: string) {
    setError(null);
    start(async () => {
      const r = await setNowStatus(value, duration, new Date().getTimezoneOffset());
      if (!r.ok) {
        setError(r.error ?? "Couldn't save that.");
        return;
      }
      setOpen(false);
      setText("");
      router.refresh();
    });
  }

  function clear() {
    start(async () => {
      await clearNowStatus();
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <section className="thread" aria-label="Now">
      <div aria-live="polite" className="contents">
        {theirs && (
          <>
            <p className="bubble bubble-them">
              <span className="sr-only">{partnerName} now: </span>
              {theirs.text}
            </p>
            <span className="stamp">
              {partnerName} · now · {untilLabel(theirs.expiresAt)}
            </span>
          </>
        )}
      </div>

      {!open ? (
        <div className="self-end flex items-center gap-1.5">
          {mine ? (
            <>
              <button type="button" className="chip" onClick={() => setOpen(true)} aria-label={`Your status: ${mine.text}. Change it`}>
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: "rgb(var(--c-prim-bg))" }} aria-hidden />
                <span className="max-w-[14rem] truncate">{mine.text}</span>
                <span className="text-muted font-normal text-xs">{untilLabel(mine.expiresAt)}</span>
              </button>
              <button type="button" className="chip !px-0 w-11 justify-center" onClick={clear} disabled={pending} aria-label="Clear your status">
                <X size={15} aria-hidden />
              </button>
            </>
          ) : (
            <button type="button" className="chip text-muted" onClick={() => setOpen(true)}>
              <Pencil size={14} aria-hidden /> Set a status for {partnerName}
            </button>
          )}
        </div>
      ) : (
        <div className="card p-3.5 space-y-3">
          <p className="label !mb-0">Your status now</p>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button key={p} type="button" className="chip" disabled={pending} onClick={() => save(p)}>
                {p}
              </button>
            ))}
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              save(text);
            }}
          >
            <label htmlFor="now-custom" className="sr-only">Your own words</label>
            <input
              id="now-custom"
              className="input !rounded-full min-w-0"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={80}
              placeholder="Or say it your way"
            />
            <button type="submit" className="btn btn-primary shrink-0" disabled={pending || !text.trim()}>
              Set
            </button>
          </form>
          <fieldset className="flex flex-wrap items-center gap-2">
            <legend className="sr-only">How long</legend>
            <span className="text-sm text-muted mr-1" aria-hidden>For</span>
            {DURATIONS.map((d) => (
              <label key={d.key} className={`chip cursor-pointer ${duration === d.key ? "!border-accentInk" : ""}`}>
                <input
                  type="radio"
                  name="now-duration"
                  value={d.key}
                  checked={duration === d.key}
                  onChange={() => setDuration(d.key)}
                  className="sr-only"
                />
                {d.label}
              </label>
            ))}
          </fieldset>
          {error && <p className="text-accentInk text-sm font-semibold" role="alert">{error}</p>}
          <div className="flex justify-end gap-2">
            {mine && (
              <button type="button" className="btn btn-ghost" onClick={clear} disabled={pending}>
                Clear mine
              </button>
            )}
            <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
