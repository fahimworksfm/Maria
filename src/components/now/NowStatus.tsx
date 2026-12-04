import { supabaseServer } from "@/lib/supabase/server";
import NowEditor, { type NowView } from "./NowEditor";

// Shared "Now" status at the top of Thread: yours (editable) and your partner's.
// Reads now_status (migration 0015). Until that table exists it renders
// nothing, rather than a button that can't save.
export default async function NowStatus({ meId, coupleId, partnerName }: { meId: string; coupleId: string; partnerName: string }) {
  let mine: NowView = null;
  let theirs: NowView = null;
  try {
    const supabase = await supabaseServer();
    const { data, error } = await supabase
      .from("now_status")
      .select("user_id, text, expires_at")
      .eq("couple_id", coupleId)
      .gt("expires_at", new Date().toISOString());
    if (error) return null;
    if (data) {
      for (const r of data as { user_id: string; text: string; expires_at: string }[]) {
        const v = { text: r.text, expiresAt: r.expires_at };
        if (r.user_id === meId) mine = v;
        else theirs = v;
      }
    }
  } catch {
    return null;
  }
  return <NowEditor coupleId={coupleId} partnerName={partnerName} mine={mine} theirs={theirs} />;
}
