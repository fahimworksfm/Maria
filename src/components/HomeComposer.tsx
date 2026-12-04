"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Dices, Heart, Images, MailOpen, Plus, SendHorizontal } from "lucide-react";
import { tap, HAPTIC } from "@/lib/haptic";
import { play } from "@/lib/sound";
import { emitPulse } from "@/app/(app)/pulse/pulseEvent";
import { COMPOSE_FOCUS, NOTE_SENT, emit, type NoteSent } from "./homeEvents";

const MAX = 60; // the pulse message limit

const QUICK = [
  { href: "/memories", label: "Add a memory", Icon: Images },
  { href: "/date-roulette", label: "Spin a date", Icon: Dices },
  { href: "/letters", label: "Write a letter", Icon: MailOpen },
  { href: "/photo-prompt", label: "Photo prompt", Icon: Camera },
] as const;

/**
 * The bar at the bottom of Home, where a chat app puts its composer. A note
 * goes out as a pulse with that message; an empty send is a wordless pulse.
 * The "+" opens the other things you can send.
 *
 * It sits just above the bottom nav and respects the iPhone home indicator;
 * Home adds matching space at the end so nothing hides behind it.
 */
export default function HomeComposer({ partnerName }: { partnerName: string }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const plus = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const focus = () => input.current?.focus();
    window.addEventListener(COMPOSE_FOCUS, focus);
    return () => window.removeEventListener(COMPOSE_FOCUS, focus);
  }, []);

  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector<HTMLElement>("a")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenu(false);
        plus.current?.focus();
      }
    };
    const onDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node) && e.target !== plus.current) setMenu(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [menu]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const message = text.trim().slice(0, MAX) || null;
    setBusy(true);
    setStatus(null);
    tap(HAPTIC.pulse);
    play("pulse");
    try {
      const res = await fetch("/api/pulse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
      });
      const data = (await res.json().catch(() => null)) as { id?: string | null; created_at?: string | null } | null;
      if (!res.ok) throw new Error();
      emitPulse("me");
      emit<NoteSent>(NOTE_SENT, {
        id: data?.id ?? `temp-${Date.now()}`,
        message,
        at: data?.created_at ?? new Date().toISOString(),
      });
      setText("");
      setStatus(message ? "Sent." : "Pulse sent.");
      router.refresh();
    } catch {
      setStatus("Couldn't send. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const label = text.trim() ? "Send note" : "Send a pulse";

  return (
    <div
      className="fixed left-0 right-0 z-30 px-3 bottom-[calc(env(safe-area-inset-bottom,0px)+4.9rem)]"
      data-no-swipe
    >
      <div className="max-w-3xl mx-auto relative">
        {menu && (
          <div
            ref={menuRef}
            role="menu"
            aria-label="More to send"
            className="absolute bottom-full mb-2 left-0 card p-1.5 shadow-lift w-56"
          >
            {QUICK.map(({ href, label: l, Icon }) => (
              <Link
                key={href}
                href={href}
                role="menuitem"
                onClick={() => setMenu(false)}
                className="flex items-center gap-3 min-h-[44px] px-3 rounded-xl2 hover:bg-panel2 font-semibold"
              >
                <Icon size={16} className="text-accentInk" aria-hidden /> {l}
              </Link>
            ))}
          </div>
        )}
        <form onSubmit={send} className="flex items-center gap-2 bg-panel/95 backdrop-blur border border-line rounded-full p-1.5 shadow-soft">
          <button
            ref={plus}
            type="button"
            onClick={() => setMenu((m) => !m)}
            aria-label="More to send"
            aria-haspopup="menu"
            aria-expanded={menu}
            className="shrink-0 grid place-items-center w-11 h-11 rounded-full bg-panel2 text-ink hover:opacity-90 transition"
          >
            <Plus size={18} aria-hidden />
          </button>
          <label htmlFor="home-composer" className="sr-only">
            A note to {partnerName}
          </label>
          <input
            ref={input}
            id="home-composer"
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, MAX))}
            maxLength={MAX}
            placeholder="Send a note…"
            autoComplete="off"
            enterKeyHint="send"
            className="flex-1 min-w-0 bg-transparent border-0 outline-none text-base px-1 min-h-[44px] placeholder:text-muted"
          />
          {text.length > MAX - 15 && (
            <span className="text-xs text-muted tabular-nums shrink-0" aria-live="polite">
              {MAX - text.length}
            </span>
          )}
          <button
            type="submit"
            disabled={busy}
            aria-label={label}
            className="shrink-0 grid place-items-center w-11 h-11 rounded-full disabled:opacity-50 transition"
            style={{ background: "rgb(var(--c-prim-bg))", color: "rgb(var(--c-prim-fg))" }}
          >
            {text.trim() ? <SendHorizontal size={18} aria-hidden /> : <Heart size={18} fill="currentColor" aria-hidden />}
          </button>
        </form>
        <p className="sr-only" role="status">
          {status ?? ""}
        </p>
        {status && status.startsWith("Couldn't") && (
          <p className="text-xs font-semibold text-accentInk text-center mt-1" aria-hidden>
            {status}
          </p>
        )}
      </div>
    </div>
  );
}
