"use client";

import dynamic from "next/dynamic";
import { Gem, Gift, KeyRound, Star, type LucideIcon } from "lucide-react";
import type { Keepsake } from "./KeepsakeShelf3D";

// The keepsake shelf above the list of dates. This file stays light: the 3D
// shelf (and three.js) only downloads after the page has loaded, and until
// then, or on a device without working 3D, a plain row of the same keepsakes
// as icons stands in.

const KeepsakeShelf3D = dynamic(() => import("./KeepsakeShelf3D"), { ssr: false, loading: () => null });

const MAX = 24;

const ICON: Record<string, LucideIcon> = {
  anniversary: Gem,
  birthday: Gift,
  milestone: Star,
};

function Flat({ items, onPick }: { items: Keepsake[]; onPick: (id: string) => void }) {
  return (
    <div className="flex flex-wrap justify-center gap-2 px-4 py-6">
      {items.map((it) => {
        const Icon = ICON[it.kind] ?? KeyRound;
        return (
          <button
            key={it.id}
            type="button"
            onClick={() => onPick(it.id)}
            className="grid place-items-center w-12 h-12 rounded-full bg-panel2 text-accentInk hover:bg-line transition"
            aria-label={`${it.name}: find it in the list`}
          >
            <Icon size={20} aria-hidden />
          </button>
        );
      })}
    </div>
  );
}

export default function KeepsakeShelf({ items }: { items: Keepsake[] }) {
  const shown = items.slice(0, MAX);
  if (shown.length === 0) return null;

  // Bring the matching row into view and ring it briefly.
  const find = (id: string) => {
    const el = document.getElementById(`anniv-${id}`);
    if (!el) return;
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    el.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "center" });
    el.classList.add("memory-flash");
    window.setTimeout(() => el.classList.remove("memory-flash"), 1800);
  };

  return (
    <section className="space-y-1.5" aria-label="Keepsake shelf">
      <KeepsakeShelf3D items={shown} onPick={find} fallback={<Flat items={shown} onPick={find} />} />
      <p className="stamp text-center">
        {items.length > MAX ? `The next ${MAX} dates · ` : ""}Tap a keepsake to find its date
      </p>
    </section>
  );
}
