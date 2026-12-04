import { supabaseServer } from "@/lib/supabase/server";
import { bubbleColorFrom } from "@/lib/bubbleColors";

// Each person's own bubble colour, as CSS variables on the app shell:
//   --c-me-bg    your colour (unset: the couple theme's --c-prim-bg is used)
//   --c-them-bg  your partner's colour (unset: their bubbles stay neutral grey)
// globals.css reads both, with those fallbacks. Values come from the curated
// list in bubbleColors.ts, never from the database as raw text.
export default async function PersonColors({ meId, coupleId }: { meId: string; coupleId: string }) {
  let mine: string | null = null;
  let theirs: string | null = null;
  try {
    const supabase = await supabaseServer();
    const { data } = await supabase.from("profiles").select("user_id, prefs").eq("couple_id", coupleId);
    for (const row of data ?? []) {
      const c = bubbleColorFrom(row.prefs);
      if (!c) continue;
      if (row.user_id === meId) mine = c.rgb;
      else theirs = c.rgb;
    }
  } catch {
    return null;
  }
  if (!mine && !theirs) return null;
  const decls = [mine ? `--c-me-bg: ${mine};` : "", theirs ? `--c-them-bg: ${theirs};` : ""].join(" ");
  return <style>{`#app-shell { ${decls} }`}</style>;
}
