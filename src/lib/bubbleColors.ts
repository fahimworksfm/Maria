// Each person's own bubble colour, chosen under Me and stored in
// profiles.prefs.bubbleColor as one of these keys (never a raw colour, so the
// value that ends up in CSS always comes from this list).
//
// Every colour is deep enough to carry white text at 4.5:1 or better (the
// lowest, Ember, is 4.8:1). The first six match the couple themes' deep
// colours in themes.ts; Navy and Plum are extra.

export type BubbleColor = { key: string; label: string; rgb: string };

export const BUBBLE_COLORS: BubbleColor[] = [
  { key: "iris", label: "Iris", rgb: "75 63 228" },
  { key: "coral", label: "Coral", rgb: "200 62 74" },
  { key: "tide", label: "Tide", rgb: "13 124 112" },
  { key: "lilac", label: "Lilac", rgb: "126 58 201" },
  { key: "sage", label: "Sage", rgb: "46 125 74" },
  { key: "ember", label: "Ember", rgb: "194 77 34" },
  { key: "navy", label: "Navy", rgb: "31 78 158" },
  { key: "plum", label: "Plum", rgb: "138 42 94" },
];

const BY_KEY = new Map(BUBBLE_COLORS.map((c) => [c.key, c]));

export function isBubbleColorKey(v: unknown): v is string {
  return typeof v === "string" && BY_KEY.has(v);
}

/** The colour saved in a profile's prefs, or null when none (or an unknown one) is set. */
export function bubbleColorFrom(prefs: unknown): BubbleColor | null {
  if (!prefs || typeof prefs !== "object" || Array.isArray(prefs)) return null;
  const key = (prefs as { bubbleColor?: unknown }).bubbleColor;
  return isBubbleColorKey(key) ? BY_KEY.get(key)! : null;
}
