"use client";

import { useEffect } from "react";

// A very slight seasonal and time-of-day tint on the page background.
//
// Sets two colours (as RGB channels) on <html>:
//   --ambient-season  a faint hue for the season, by month
//   --ambient-hour    warm in the evening, cool and dim at night; unset by day
// globals.css mixes them a few percent into the page background only, so cards
// and bubbles stay neutral and readable. It updates every 10 minutes and when
// the app comes back to the foreground. No animation.

const SEASON: Array<[months: number[], rgb: string]> = [
  [[11, 0, 1], "120 160 220"], // winter: cool blue
  [[2, 3, 4], "140 205 165"], // spring: fresh green
  [[5, 6, 7], "250 205 120"], // summer: warm gold
  [[8, 9, 10], "220 140 90"], // autumn: amber
];

function hourTint(h: number): string | null {
  if (h >= 17 && h < 22) return "255 165 100"; // evening: warm
  if (h >= 22 || h < 6) return "55 65 140"; // night: cool and a touch dimmer
  return null; // daytime: neutral
}

function apply() {
  const now = new Date();
  const root = document.documentElement;
  const season = SEASON.find(([m]) => m.includes(now.getMonth()))![1];
  root.style.setProperty("--ambient-season", season);
  const hour = hourTint(now.getHours());
  if (hour) root.style.setProperty("--ambient-hour", hour);
  else root.style.removeProperty("--ambient-hour");
}

export default function AmbientTint() {
  useEffect(() => {
    apply();
    const id = window.setInterval(apply, 10 * 60 * 1000);
    const onVisible = () => {
      if (document.visibilityState === "visible") apply();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return null;
}
