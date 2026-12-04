"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, SlidersHorizontal, X } from "lucide-react";
import { MODULES } from "@/lib/modules";
import {
  DEFAULT_LAYOUT, HOME_LAYOUT_CHANGED, HOME_SECTIONS, PINS_CHANGED, PIN_KEY,
  readLayout, writeLayout, type HomeLayout, type HomeSection,
} from "./homeEvents";

function readPins(): string[] {
  try {
    const raw = window.localStorage.getItem(PIN_KEY);
    const p = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(p) ? p.filter((h): h is string => typeof h === "string" && MODULES.some((m) => m.href === h)) : [];
  } catch {
    return [];
  }
}

function writePins(pins: string[]) {
  try {
    window.localStorage.setItem(PIN_KEY, JSON.stringify(pins));
  } catch {
    // Storage blocked: the order applies for this visit only.
  }
  window.dispatchEvent(new Event(PINS_CHANGED));
}

/**
 * Choose which parts of Home show, and the order of pinned spaces. Saved on
 * this device only.
 */
export default function CustomizeHome() {
  const [open, setOpen] = useState(false);
  const [layout, setLayout] = useState<HomeLayout>(DEFAULT_LAYOUT);
  const [pins, setPins] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setLayout(readLayout());
    setPins(readPins());
  }, [open]);

  function toggle(key: HomeSection) {
    const next = { ...layout, [key]: !layout[key] };
    setLayout(next);
    writeLayout(next);
  }

  function move(i: number, d: -1 | 1) {
    const j = i + d;
    if (j < 0 || j >= pins.length) return;
    const next = [...pins];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setPins(next);
    writePins(next);
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="customize-home"
        className="btn btn-ghost gap-2 text-sm"
      >
        <SlidersHorizontal size={15} aria-hidden /> Customize
      </button>
      {open && (
        <section id="customize-home" aria-label="Customize Home" className="card p-4 mt-2 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold">Customize Home</h2>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="grid place-items-center w-11 h-11 rounded-full hover:bg-panel2">
              <X size={16} aria-hidden />
            </button>
          </div>

          <fieldset className="space-y-1">
            <legend className="label">Show on Home</legend>
            {HOME_SECTIONS.map((s) => (
              <label key={s.key} className="flex items-center justify-between gap-3 min-h-[44px] cursor-pointer">
                <span className="font-semibold text-[15px]">{s.label}</span>
                <input
                  type="checkbox"
                  checked={layout[s.key]}
                  onChange={() => toggle(s.key)}
                  className="w-5 h-5 accent-[rgb(var(--c-prim-bg))]"
                />
              </label>
            ))}
          </fieldset>

          <div className="space-y-1">
            <p className="label">Pinned spaces</p>
            {pins.length === 0 ? (
              <p className="muted">Pin spaces from the list below with the pin button; they show here to reorder.</p>
            ) : (
              <ol className="space-y-1">
                {pins.map((href, i) => {
                  const m = MODULES.find((x) => x.href === href)!;
                  return (
                    <li key={href} className="flex items-center gap-2 min-h-[44px]">
                      <span className="flex-1 font-semibold text-[15px]">{m.title}</span>
                      <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${m.title} up`} className="grid place-items-center w-11 h-11 rounded-full hover:bg-panel2 disabled:opacity-30">
                        <ArrowUp size={16} aria-hidden />
                      </button>
                      <button type="button" onClick={() => move(i, 1)} disabled={i === pins.length - 1} aria-label={`Move ${m.title} down`} className="grid place-items-center w-11 h-11 rounded-full hover:bg-panel2 disabled:opacity-30">
                        <ArrowDown size={16} aria-hidden />
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

/**
 * Wraps one Home section and hides it when switched off in Customize. Every
 * section shows until the device's saved layout has been read, so nothing
 * disappears for someone who never changed it.
 */
export function HomeSectionGate({ name, children }: { name: HomeSection; children: React.ReactNode }) {
  const [on, setOn] = useState(true);
  useEffect(() => {
    const sync = () => setOn(readLayout()[name]);
    sync();
    window.addEventListener(HOME_LAYOUT_CHANGED, sync);
    return () => window.removeEventListener(HOME_LAYOUT_CHANGED, sync);
  }, [name]);
  if (!on) return null;
  return <>{children}</>;
}
