import type { SupabaseClient } from "@supabase/supabase-js";

// Reactions on anything with an id (table `reactions`, migration 0015).
// PLACEHOLDER: types and signatures are fixed; the implementation is filled in
// by the features work. Other screens import from here.

export type ReactionTarget =
  | "memory" | "journal" | "gratitude" | "pulse" | "bucket" | "watch" | "song" | "letter" | "photo_prompt";

/** One emoji on one thing, with who used it. */
export type ReactionSummary = { emoji: string; count: number; mine: boolean; partner: boolean };

/** The emoji people can pick from. */
export const REACTION_EMOJI = ["❤️", "😂", "😮", "🥹", "👏"] as const;

/**
 * Reactions for many targets of one type in one query, keyed by target id.
 * Tolerates the table being absent (returns an empty map).
 */
export async function loadReactions(
  _supabase: SupabaseClient,
  _type: ReactionTarget,
  _ids: string[],
  _meId: string,
): Promise<Map<string, ReactionSummary[]>> {
  return new Map();
}
