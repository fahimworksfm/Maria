"use client";

import type { ReactionSummary, ReactionTarget } from "@/lib/reactions";

// A row of reaction chips under a bubble or card, plus an "add reaction" button.
// PLACEHOLDER: the props are fixed; the features work fills in the behaviour.
export default function Reactions(_props: {
  type: ReactionTarget;
  id: string;
  initial: ReactionSummary[];
  /** Right-align under your own bubbles. */
  align?: "start" | "end";
}) {
  return null;
}
