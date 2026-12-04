"use client";

import { useEffect, useRef, useState } from "react";
import { SmilePlus } from "lucide-react";
import { REACTION_EMOJI, type ReactionSummary, type ReactionTarget } from "@/lib/reactions";

// A row of reaction chips under a bubble or card, plus an "add reaction" button.
// One reaction per person: picking a new emoji replaces yours, picking your
// current one removes it. Updates optimistically and rolls back on failure.
export default function Reactions({
  type,
  id,
  initial,
  align = "start",
}: {
  type: ReactionTarget;
  id: string;
  initial: ReactionSummary[];
  /** Right-align under your own bubbles. */
  align?: "start" | "end";
}) {
  const [list, setList] = useState<ReactionSummary[]>(initial);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => setList(initial), [initial]);

  // Close the picker on an outside tap or Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Temporary ids (optimistic rows not yet saved) can't be reacted to.
  if (!id || id.startsWith("temp-")) return null;

  const mineNow = list.find((r) => r.mine)?.emoji ?? null;

  function applyLocal(next: string | null): ReactionSummary[] {
    const out = list
      .map((r) => (r.mine ? { ...r, count: r.count - 1, mine: false } : r))
      .filter((r) => r.count > 0);
    if (next) {
      const hit = out.find((r) => r.emoji === next);
      if (hit) {
        hit.count += 1;
        hit.mine = true;
      } else {
        out.push({ emoji: next, count: 1, mine: true, partner: false });
      }
    }
    const order = (e: string) => (REACTION_EMOJI as readonly string[]).indexOf(e);
    return out.sort((a, b) => order(a.emoji) - order(b.emoji));
  }

  async function choose(emoji: string) {
    if (busy) return;
    const next = mineNow === emoji ? null : emoji;
    const before = list;
    setList(applyLocal(next));
    setOpen(false);
    setBusy(true);
    try {
      const res = await fetch("/api/reactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, id, emoji: next }),
      });
      const data = (await res.json().catch(() => null)) as { reactions?: ReactionSummary[] } | null;
      if (!res.ok || !data?.reactions) throw new Error("save failed");
      setList(data.reactions);
    } catch {
      setList(before);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      ref={wrap}
      className={`relative flex flex-wrap items-center gap-1 ${align === "end" ? "self-end justify-end" : "self-start"}`}
    >
      {list.map((r) => (
        <button
          key={r.emoji}
          type="button"
          onClick={() => choose(r.emoji)}
          aria-pressed={r.mine}
          aria-label={`${r.emoji} ${r.count}${r.mine ? ", yours. Tap to remove" : ""}`}
          className={`inline-flex items-center gap-1 min-h-[32px] px-2 rounded-full border text-sm transition ${
            r.mine ? "border-accentInk bg-panel" : "border-line bg-panel2"
          }`}
        >
          <span aria-hidden>{r.emoji}</span>
          {r.count > 1 && <span className="text-xs font-semibold tabular-nums">{r.count}</span>}
        </button>
      ))}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Add reaction"
        aria-expanded={open}
        className="inline-grid place-items-center w-11 h-11 -my-1.5 rounded-full text-muted hover:text-ink hover:bg-panel2 transition"
      >
        <SmilePlus size={17} aria-hidden />
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Pick a reaction"
          className={`absolute z-20 bottom-full mb-1 flex gap-0.5 p-1 rounded-full bg-panel border border-line shadow-lift ${
            align === "end" ? "right-0" : "left-0"
          }`}
        >
          {REACTION_EMOJI.map((e) => (
            <button
              key={e}
              type="button"
              role="menuitemradio"
              aria-checked={mineNow === e}
              onClick={() => choose(e)}
              className={`w-11 h-11 rounded-full text-xl grid place-items-center transition hover:bg-panel2 ${
                mineNow === e ? "bg-panel2" : ""
              }`}
            >
              <span aria-hidden>{e}</span>
              <span className="sr-only">{e === mineNow ? `Remove ${e}` : `React ${e}`}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
