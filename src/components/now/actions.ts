"use server";

import { revalidatePath } from "next/cache";
import { requireCoupled } from "@/lib/couple";
import { supabaseServer } from "@/lib/supabase/server";

export type NowDuration = "1h" | "3h" | "morning";

/** When a status set now should expire. "morning" = 8am tomorrow, local to the device that sent it. */
function expiry(duration: NowDuration, tzOffsetMin: number): Date {
  const now = Date.now();
  if (duration === "1h") return new Date(now + 3_600_000);
  if (duration === "3h") return new Date(now + 3 * 3_600_000);
  // Shift into the sender's local time, find 8am tomorrow, shift back.
  const local = new Date(now - tzOffsetMin * 60_000);
  const t = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + 1, 8, 0, 0);
  return new Date(t + tzOffsetMin * 60_000);
}

export async function setNowStatus(text: string, duration: NowDuration, tzOffsetMin: number): Promise<{ ok: boolean; error?: string }> {
  const me = await requireCoupled();
  const clean = text.trim().replace(/\s+/g, " ").slice(0, 80);
  if (!clean) return { ok: false, error: "Write a few words first." };
  const d: NowDuration = duration === "1h" || duration === "3h" || duration === "morning" ? duration : "3h";
  const offset = Number.isFinite(tzOffsetMin) && Math.abs(tzOffsetMin) <= 14 * 60 ? tzOffsetMin : 0;
  try {
    const supabase = await supabaseServer();
    const { error } = await supabase.from("now_status").upsert(
      {
        user_id: me.userId,
        couple_id: me.coupleId,
        text: clean,
        expires_at: expiry(d, offset).toISOString(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    );
    if (error) return { ok: false, error: "Couldn't save that right now." };
  } catch {
    return { ok: false, error: "Couldn't save that right now." };
  }
  revalidatePath("/home");
  return { ok: true };
}

export async function clearNowStatus(): Promise<{ ok: boolean }> {
  const me = await requireCoupled();
  try {
    const supabase = await supabaseServer();
    // Expire rather than delete: the live channel listens for updates, and
    // deletes don't carry the couple filter it subscribes with.
    await supabase.from("now_status").update({ expires_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("user_id", me.userId);
  } catch {
    return { ok: false };
  }
  revalidatePath("/home");
  return { ok: true };
}
