import type { SupabaseClient } from "@supabase/supabase-js";

// Reactions on anything with an id (table `reactions`, migration 0015).
// One reaction per person per thing. Reading tolerates the table being absent,
// so screens keep working on a database that hasn't been migrated.

export type ReactionTarget =
  | "memory" | "journal" | "gratitude" | "pulse" | "bucket" | "watch" | "song" | "letter" | "photo_prompt";

/** One emoji on one thing, with who used it. */
export type ReactionSummary = { emoji: string; count: number; mine: boolean; partner: boolean };

/** The emoji people can pick from. */
export const REACTION_EMOJI = ["❤️", "😂", "😮", "🥹", "👏"] as const;

export const REACTION_TARGETS: readonly ReactionTarget[] = [
  "memory", "journal", "gratitude", "pulse", "bucket", "watch", "song", "letter", "photo_prompt",
];

export function isReactionTarget(v: unknown): v is ReactionTarget {
  return typeof v === "string" && (REACTION_TARGETS as readonly string[]).includes(v);
}

/** Turn raw rows (one per person) into per-emoji summaries, in picker order. */
export function summarise(rows: { emoji: string; user_id: string }[], meId: string): ReactionSummary[] {
  const by = new Map<string, ReactionSummary>();
  for (const r of rows) {
    const s = by.get(r.emoji) ?? { emoji: r.emoji, count: 0, mine: false, partner: false };
    s.count += 1;
    if (r.user_id === meId) s.mine = true;
    else s.partner = true;
    by.set(r.emoji, s);
  }
  const order = (e: string) => {
    const i = (REACTION_EMOJI as readonly string[]).indexOf(e);
    return i < 0 ? 99 : i;
  };
  return Array.from(by.values()).sort((a, b) => order(a.emoji) - order(b.emoji));
}

/**
 * Reactions for many targets of one type in one query, keyed by target id.
 * Tolerates the table being absent (returns an empty map).
 */
export async function loadReactions(
  supabase: SupabaseClient,
  type: ReactionTarget,
  ids: string[],
  meId: string,
): Promise<Map<string, ReactionSummary[]>> {
  const out = new Map<string, ReactionSummary[]>();
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (unique.length === 0) return out;
  try {
    const { data, error } = await supabase
      .from("reactions")
      .select("target_id, emoji, user_id")
      .eq("target_type", type)
      .in("target_id", unique.slice(0, 500));
    if (error || !data) return out;
    const grouped = new Map<string, { emoji: string; user_id: string }[]>();
    for (const r of data as { target_id: string; emoji: string; user_id: string }[]) {
      const list = grouped.get(r.target_id) ?? [];
      list.push(r);
      grouped.set(r.target_id, list);
    }
    for (const [id, rows] of grouped) out.set(id, summarise(rows, meId));
  } catch {
    // Table missing or network trouble: no reactions, page still renders.
  }
  return out;
}
