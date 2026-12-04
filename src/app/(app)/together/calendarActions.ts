"use server";

import { revalidatePath } from "next/cache";
import { requireCoupled } from "@/lib/couple";
import { supabaseServer } from "@/lib/supabase/server";

export type DayKind = "work" | "travel" | "free" | "busy";
const KINDS: DayKind[] = ["work", "travel", "free", "busy"];

/** Set (or clear, with kind null) what you have on for one day. */
export async function setCalendarDay(date: string, kind: DayKind | null, note: string): Promise<{ ok: boolean }> {
  const me = await requireCoupled();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false };
  try {
    const supabase = await supabaseServer();
    if (kind === null) {
      const { error } = await supabase.from("calendar_entries").delete().eq("user_id", me.userId).eq("on_date", date);
      if (error) return { ok: false };
    } else {
      if (!KINDS.includes(kind)) return { ok: false };
      const clean = note.trim().slice(0, 80) || null;
      const { error } = await supabase
        .from("calendar_entries")
        .upsert({ couple_id: me.coupleId, user_id: me.userId, on_date: date, kind, note: clean }, { onConflict: "user_id,on_date" });
      if (error) return { ok: false };
    }
  } catch {
    return { ok: false };
  }
  revalidatePath("/together");
  return { ok: true };
}
