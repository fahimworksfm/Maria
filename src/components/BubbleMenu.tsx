"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { REACTION_EMOJI, type ReactionTarget } from "@/lib/reactions";
import { tap, HAPTIC } from "@/lib/haptic";
import { COMPOSE_FOCUS, ITEM_REMOVED, emit } from "./homeEvents";

const HOLD_MS = 450;
const MOVE_CANCEL_PX = 8;

/**
 * Actions for one bubble: react, reply, copy, and delete (your own pulses).
 *
 * Opens on a long press (touch or mouse) or right-click, and from a visible
 * "…" button so it's reachable by keyboard and screen readers. Escape or a tap
 * outside closes it, and focus goes back to the "…" button.
 */
export default function BubbleMenu({
  children,
  text,
  itemKey,
  react,
  deleteUrl,
  deleteId,
  align = "start",
}: {
  children: React.ReactNode;
  /** Plain text of the bubble, for "Copy text". */
  text: string;
  /** Stable key of this item in the history, for hiding it on delete. */
  itemKey: string;
  /** What reactions attach to; omit for items that can't take reactions. */
  react?: { type: ReactionTarget; id: string };
  /** DELETE endpoint for your own items, called with { id: deleteId }. */
  deleteUrl?: string;
  deleteId?: string;
  align?: "start" | "end";
}) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const hold = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const suppressClick = useRef(false);

  const close = useCallback((returnFocus = true) => {
    setOpen(false);
    setNote(null);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  const show = useCallback(() => {
    tap(HAPTIC.tap);
    setOpen(true);
  }, []);

  // Escape and outside taps close it; focus moves into the sheet on open.
  useEffect(() => {
    if (!open) return;
    const first = sheetRef.current?.querySelector<HTMLElement>("button");
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
    };
    const onDown = (e: PointerEvent) => {
      if (sheetRef.current && !sheetRef.current.contains(e.target as Node) && e.target !== triggerRef.current) close(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open, close]);

  function cancelHold() {
    if (hold.current) clearTimeout(hold.current.timer);
    hold.current = null;
  }

  function onPointerDown(e: React.PointerEvent) {
    if (e.button !== 0) return;
    cancelHold();
    hold.current = {
      x: e.clientX,
      y: e.clientY,
      timer: setTimeout(() => {
        hold.current = null;
        suppressClick.current = true; // the release shouldn't also follow a link
        show();
      }, HOLD_MS),
    };
  }

  function onPointerMove(e: React.PointerEvent) {
    const h = hold.current;
    if (h && Math.hypot(e.clientX - h.x, e.clientY - h.y) > MOVE_CANCEL_PX) cancelHold();
  }

  async function reactWith(emoji: string) {
    if (!react) return;
    try {
      const res = await fetch("/api/reactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: react.type, id: react.id, emoji }),
      });
      if (!res.ok) throw new Error();
      tap(HAPTIC.pop);
      close();
    } catch {
      setNote("Couldn't add that reaction. Try again in a moment.");
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setNote("Copied.");
      setTimeout(() => close(), 700);
    } catch {
      setNote("Copying isn't allowed here.");
    }
  }

  function reply() {
    close(false);
    emit(COMPOSE_FOCUS);
  }

  async function remove() {
    if (!deleteUrl || !deleteId) return;
    try {
      const res = await fetch(deleteUrl, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: deleteId }),
      });
      if (!res.ok) throw new Error();
      emit(ITEM_REMOVED, { key: itemKey });
      close(false);
    } catch {
      setNote("Couldn't delete that. Try again in a moment.");
    }
  }

  return (
    <div className={`relative flex items-center gap-1 max-w-full ${align === "end" ? "self-end flex-row-reverse" : "self-start"}`}>
      <div
        className="min-w-0 flex flex-col [-webkit-touch-callout:none] select-none sm:select-text"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={cancelHold}
        onPointerCancel={cancelHold}
        onPointerLeave={cancelHold}
        onContextMenu={(e) => {
          e.preventDefault();
          cancelHold();
          show();
        }}
        onClickCapture={(e) => {
          if (suppressClick.current) {
            suppressClick.current = false;
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      >
        {children}
      </div>
      <button
        ref={triggerRef}
        type="button"
        aria-label="Message actions"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? close() : show())}
        className="shrink-0 grid place-items-center w-11 h-11 rounded-full text-muted hover:bg-panel2 hover:text-ink transition"
      >
        <MoreHorizontal size={16} aria-hidden />
      </button>

      {open && (
        <div
          ref={sheetRef}
          id={menuId}
          role="dialog"
          aria-label="Message actions"
          className={`absolute z-40 top-full mt-1 w-64 max-w-[85vw] card p-2 shadow-lift space-y-1 ${align === "end" ? "right-0" : "left-0"}`}
        >
          {react && (
            <div className="flex justify-between px-1 pb-1 border-b border-line" role="group" aria-label="React">
              {REACTION_EMOJI.map((e) => (
                <button
                  key={e}
                  type="button"
                  onClick={() => reactWith(e)}
                  className="grid place-items-center w-11 h-11 rounded-full text-xl hover:bg-panel2 transition"
                  aria-label={`React with ${e}`}
                >
                  {e}
                </button>
              ))}
            </div>
          )}
          <button type="button" onClick={reply} className="w-full text-left min-h-[44px] px-3 rounded-xl2 hover:bg-panel2 font-semibold">
            Reply
          </button>
          <button type="button" onClick={copy} className="w-full text-left min-h-[44px] px-3 rounded-xl2 hover:bg-panel2 font-semibold">
            Copy text
          </button>
          {deleteUrl && deleteId && (
            <button type="button" onClick={remove} className="w-full text-left min-h-[44px] px-3 rounded-xl2 hover:bg-panel2 font-semibold text-accentInk">
              Delete
            </button>
          )}
          {note && (
            <p className="text-sm text-muted px-3 pb-1" role="status">
              {note}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
