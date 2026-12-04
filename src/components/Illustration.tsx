// A decorative ink drawing, painted in the current ink colour.
//
// The drawings in public/illustrations/ are masks (made by
// scripts/illustrations.py from the ink sketches in AiImages/), so they take
// on the text colour in light and dark mode with no second file. They are
// decoration: hidden from screen readers, so the text beside them must say
// what matters.

export const ILLUSTRATIONS = {
  blossom: { w: 487, h: 334 },
  meadow: { w: 416, h: 339 },
  wildflowers: { w: 409, h: 337 },
  branch: { w: 463, h: 312 },
  jar: { w: 361, h: 511 },
  book: { w: 432, h: 349 },
  chair: { w: 291, h: 469 },
  knot: { w: 346, h: 317 },
  border: { w: 600, h: 206 },
} as const;

export type IllustrationName = keyof typeof ILLUSTRATIONS;

export default function Illustration({
  name,
  size = 120,
  className = "",
}: {
  name: IllustrationName;
  /** Width in CSS pixels; the height follows the drawing's proportions. */
  size?: number;
  className?: string;
}) {
  const { w, h } = ILLUSTRATIONS[name];
  return (
    <span
      aria-hidden
      className={`ink-art mx-auto ${className}`}
      style={{ ["--art" as string]: `url(/illustrations/${name}.png)`, width: size, maxWidth: "100%", aspectRatio: `${w} / ${h}` }}
    />
  );
}
