"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setCalendarDay, type DayKind } from "./calendarActions";

export type DayEntry = { kind: DayKind; note: string | null };
type Week = Record<string, DayEntry>;

// The next seven days, you and your partner, one cell each. Every state has a
// word as well as a colour, so it reads without telling colours apart. Days
// where you're both free are marked, since that's what you're looking for.

const KIND_LABEL: Record<DayKind, string> = { work: "Work", travel: "Away", free: "Free", busy: "Busy" };
const OPTIONS: { kind: DayKind | null; label: string }[] = [
  { kind: "free", label: "Free" },
  { kind: "work", label: "Work" },
  { kind: "busy", label: "Busy" },
  { kind: "travel", label: "Away" },
  { kind: null, label: "Clear" },
];

function cellStyle(kind: DayKind | undefined): React.CSSProperties {
  switch (kind) {
    case "free":
      return { background: "rgb(var(--c-prim-bg))", color: "rgb(var(--c-prim-fg))" };
    case "travel":
      return { background: "rgb(232 146 12 / 0.22)", color: "rgb(var(--c-ink))" };
    case "busy":
      return { background: "rgb(var(--c-ink) / 0.14)", color: "rgb(var(--c-ink))" };
    case "work":
      return { background: "rgb(var(--c-panel-2))", color: "rgb(var(--c-ink))" };
    default:
      return { background: "transparent", color: "rgb(var(--c-muted))", border: "1px dashed rgb(var(--c-line))" };
  }
}

function dayName(date: string, i: number): { short: string; long: string } {
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  const wd = dt.toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" });
  const long = dt.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  return { short: i === 0 ? "Today" : wd, long };
}

export default function CalendarStrip({
  days,
  mine,
  theirs,
  partnerName,
}: {
  days: string[];
  mine: Week;
  theirs: Week;
  partnerName: string;
}) {
  const router = useRouter();
  const [local, setLocal] = useState<Week>(mine);
  const [editing, setEditing] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState(false);
  const [pending, start] = useTransition();

  const bothFree = days.filter((d) => local[d]?.kind === "free" && theirs[d]?.kind === "free");

  function pick(date: string, kind: DayKind | null) {
    const before = local;
    const next = { ...local };
    if (kind) next[date] = { kind, note: note.trim() || null };
    else delete next[date];
    setLocal(next);
    setError(false);
    start(async () => {
      const r = await setCalendarDay(date, kind, note);
      if (!r.ok) {
        setLocal(before);
        setError(true);
        return;
      }
      setEditing(null);
      router.refresh();
    });
  }

  return (
    <section className="card p-4 space-y-3" aria-labelledby="week-heading">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="week-heading" className="label !mb-0">The next 7 days</h2>
        <span className="text-xs text-muted">Tap one of your days to set it</span>
      </div>

      <div className="grid grid-cols-[auto_repeat(7,minmax(0,1fr))] gap-1 items-center text-center">
        <span />
        {days.map((d, i) => (
          <span key={d} className={`text-[11px] font-semibold ${bothFree.includes(d) ? "text-accentInk" : "text-muted"}`}>
            {dayName(d, i).short}
          </span>
        ))}

        <span className="text-xs font-semibold text-left pr-1">You</span>
        {days.map((d, i) => {
          const e = local[d];
          return (
            <button
              key={d}
              type="button"
              onClick={() => {
                setEditing(editing === d ? null : d);
                setNote(local[d]?.note ?? "");
              }}
              aria-expanded={editing === d}
              aria-label={`You, ${dayName(d, i).long}: ${e ? KIND_LABEL[e.kind] : "not set"}${e?.note ? `, ${e.note}` : ""}. Change`}
              className={`h-11 rounded-lg text-[11px] font-semibold leading-tight px-0.5 transition ${editing === d ? "ring-2 ring-accent" : ""}`}
              style={cellStyle(e?.kind)}
            >
              {e ? KIND_LABEL[e.kind] : "–"}
            </button>
          );
        })}

        <span className="text-xs font-semibold text-left pr-1 truncate max-w-[4.5rem]">{partnerName}</span>
        {days.map((d, i) => {
          const e = theirs[d];
          return (
            <span
              key={d}
              className="h-11 rounded-lg text-[11px] font-semibold leading-tight grid place-items-center px-0.5"
              style={cellStyle(e?.kind)}
              title={e?.note ?? undefined}
              aria-label={`${partnerName}, ${dayName(d, i).long}: ${e ? KIND_LABEL[e.kind] : "not set"}${e?.note ? `, ${e.note}` : ""}`}
            >
              {e ? KIND_LABEL[e.kind] : "–"}
            </span>
          );
        })}
      </div>

      <p className="text-sm" aria-live="polite">
        {bothFree.length > 0
          ? `You're both free ${bothFree.map((d) => dayName(d, days.indexOf(d)).long.split(",")[0]).join(", ")}.`
          : "No day where you're both free yet."}
      </p>

      {editing && (
        <div className="rounded-xl2 bg-panel2 p-3 space-y-2.5">
          <p className="text-sm font-semibold">{dayName(editing, days.indexOf(editing)).long}</p>
          <div>
            <label htmlFor="cal-note" className="label">Note (optional)</label>
            <input
              id="cal-note"
              className="input"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={80}
              placeholder="e.g. late shift, flight at 6"
            />
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="What you have on">
            {OPTIONS.map((o) => (
              <button
                key={o.label}
                type="button"
                className={`chip ${o.kind && local[editing]?.kind === o.kind ? "!border-accentInk" : ""}`}
                disabled={pending}
                onClick={() => pick(editing, o.kind)}
              >
                {o.label}
              </button>
            ))}
          </div>
          {error && <p className="text-accentInk text-sm font-semibold" role="alert">Couldn&apos;t save that. Try again.</p>}
        </div>
      )}
    </section>
  );
}
