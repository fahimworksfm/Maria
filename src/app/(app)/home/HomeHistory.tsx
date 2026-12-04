"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Heart, Images, NotebookPen, Sprout } from "lucide-react";
import BubbleMenu from "@/components/BubbleMenu";
import Reactions from "@/components/Reactions";
import LocalTime from "@/components/LocalTime";
import type { ReactionSummary } from "@/lib/reactions";
import { ITEM_REMOVED, NOTE_SENT, type ItemRemoved, type NoteSent } from "@/components/homeEvents";

export type HistoryKind = "pulse" | "memory" | "journal" | "gratitude";

export type HistoryItem = {
  /** Unique across kinds, e.g. "pulse:<id>". */
  key: string;
  kind: HistoryKind;
  /** Who it came from; "system" for things you did together. */
  side: "me" | "them" | "system";
  text: string;
  href: string;
  at: string;
  /** Pulses only: the nudge id, for reactions and deleting your own. */
  pulseId?: string;
  unread?: boolean;
  reactions?: ReactionSummary[];
};

const ICON = { pulse: Heart, memory: Images, journal: NotebookPen, gratitude: Sprout } as const;

function dayKey(iso: string, local: boolean): string {
  if (!local) return iso.slice(0, 10);
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function dayLabel(iso: string, local: boolean): string {
  const d = new Date(iso);
  if (!local) return d.toUTCString().slice(0, 11);
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(new Date()) - start(d)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
}

/**
 * What passed between you over the last couple of weeks, oldest at the top
 * and newest at the bottom, like a chat. It scrolls in its own area and opens
 * at the newest, so the top of Home stays where it is.
 */
export default function HomeHistory({
  items,
  partnerName,
  children,
}: {
  items: HistoryItem[];
  partnerName: string;
  /** The "today" card, shown last, under the newest message. */
  children?: React.ReactNode;
}) {
  const [sent, setSent] = useState<HistoryItem[]>([]);
  const [removed, setRemoved] = useState<Set<string>>(() => new Set());
  // Day grouping uses the server's clock until the browser takes over, so the
  // first render matches the server's; then it switches to local days.
  const [local, setLocal] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => setLocal(true), []);

  useEffect(() => {
    const onSent = (e: Event) => {
      const d = (e as CustomEvent<NoteSent>).detail;
      if (!d) return;
      setSent((prev) => [
        ...prev,
        { key: `pulse:${d.id}`, kind: "pulse", side: "me", text: d.message ?? "You sent a pulse", href: "/pulse", at: d.at, pulseId: d.id },
      ]);
    };
    const onRemoved = (e: Event) => {
      const d = (e as CustomEvent<ItemRemoved>).detail;
      if (d?.key) setRemoved((prev) => new Set(prev).add(d.key));
    };
    window.addEventListener(NOTE_SENT, onSent);
    window.addEventListener(ITEM_REMOVED, onRemoved);
    return () => {
      window.removeEventListener(NOTE_SENT, onSent);
      window.removeEventListener(ITEM_REMOVED, onRemoved);
    };
  }, []);

  // Server items win once the refresh brings the real row back.
  const all = useMemo(() => {
    const keys = new Set(items.map((i) => i.key));
    return [...items, ...sent.filter((s) => !keys.has(s.key))]
      .filter((i) => !removed.has(i.key))
      .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  }, [items, sent, removed]);

  const groups = useMemo(() => {
    const out: { key: string; label: string; items: HistoryItem[] }[] = [];
    for (const it of all) {
      const k = dayKey(it.at, local);
      const last = out[out.length - 1];
      if (last && last.key === k) last.items.push(it);
      else out.push({ key: k, label: dayLabel(it.at, local), items: [it] });
    }
    return out;
  }, [all, local]);

  // Open at the newest, and follow new messages down.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    el.scrollTo({ top: el.scrollHeight, behavior: calm || !local ? "auto" : "smooth" });
  }, [all.length, local]);

  return (
    <section aria-label="Your conversation" className="card !p-0 overflow-hidden">
      <div ref={scroller} className="max-h-[62vh] overflow-y-auto overscroll-contain px-3 py-3" tabIndex={0} aria-label="History, newest at the bottom">
        <div className="thread" aria-live="polite" aria-relevant="additions">
          {groups.length === 0 && (
            <p className="day-mark text-center px-4">
              Nothing in the last two weeks yet. Send a note below and it starts here.
            </p>
          )}
          {groups.map((g) => (
            <div key={g.key} className="contents">
              <p className="day-mark" suppressHydrationWarning>{g.label}</p>
              {g.items.map((it) => {
                const Icon = ICON[it.kind];
                if (it.side === "system") {
                  return (
                    <Link key={it.key} href={it.href} className="self-center stamp inline-flex items-center gap-1.5 min-h-[44px] text-center hover:text-ink">
                      <Icon size={13} aria-hidden className="shrink-0" />
                      <span>{it.text}</span>
                    </Link>
                  );
                }
                const mine = it.side === "me";
                return (
                  <div key={it.key} className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
                    <BubbleMenu
                      text={it.text}
                      itemKey={it.key}
                      align={mine ? "end" : "start"}
                      react={it.kind === "pulse" && it.pulseId ? { type: "pulse", id: it.pulseId } : undefined}
                      deleteUrl={mine && it.kind === "pulse" ? "/api/pulse" : undefined}
                      deleteId={mine && it.kind === "pulse" ? it.pulseId : undefined}
                    >
                      <Link
                        href={it.href}
                        className={`bubble !max-w-full flex items-start gap-2 ${mine ? "bubble-me" : "bubble-them"} ${it.unread ? "bubble-new" : ""}`}
                      >
                        <Icon size={15} className="shrink-0 mt-0.5" aria-hidden fill={it.kind === "pulse" ? "currentColor" : "none"} />
                        <span>{it.text}</span>
                      </Link>
                    </BubbleMenu>
                    <span className={`stamp ${mine ? "text-right" : ""}`}>
                      <span className="sr-only">{mine ? "You" : partnerName}, </span>
                      <LocalTime iso={it.at} mode="relative" />
                      {it.unread ? " · new" : ""}
                    </span>
                    {it.kind === "pulse" && it.pulseId && (
                      <Reactions type="pulse" id={it.pulseId} initial={it.reactions ?? []} align={mine ? "end" : "start"} />
                    )}
                  </div>
                );
              })}
            </div>
          ))}
          {children}
        </div>
      </div>
    </section>
  );
}
