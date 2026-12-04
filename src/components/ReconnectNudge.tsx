import { supabaseServer } from "@/lib/supabase/server";
import ReconnectNudgeView from "./now/ReconnectNudgeView";

// A gentle suggestion in Thread after a few quiet days. Never a warning, never
// about streaks: one line and one easy thing to do.
//
// "Quiet" means neither of you has answered a journal prompt, sent a pulse or
// added a gratitude in the last four days. If anything can't be checked, it
// stays silent rather than nudging by mistake.

const QUIET_DAYS = 4;

export default async function ReconnectNudge({ coupleId, partnerName }: { meId: string; coupleId: string; partnerName: string }) {
  const since = new Date(Date.now() - QUIET_DAYS * 86_400_000).toISOString();
  try {
    const supabase = await supabaseServer();
    const [j, p, g] = await Promise.all([
      supabase.from("journal_entries").select("id", { count: "exact", head: true }).eq("couple_id", coupleId).gte("created_at", since),
      supabase.from("nudges").select("id", { count: "exact", head: true }).eq("couple_id", coupleId).gte("created_at", since),
      supabase.from("gratitudes").select("id", { count: "exact", head: true }).eq("couple_id", coupleId).gte("created_at", since),
    ]);
    if (j.error || p.error || g.error) return null;
    if ((j.count ?? 0) + (p.count ?? 0) + (g.count ?? 0) > 0) return null;
  } catch {
    return null;
  }
  return <ReconnectNudgeView partnerName={partnerName} />;
}
