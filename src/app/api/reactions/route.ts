import { NextResponse, type NextRequest } from "next/server";
import { requireCoupled } from "@/lib/couple";
import { supabaseServer } from "@/lib/supabase/server";
import { REACTION_EMOJI, isReactionTarget, summarise } from "@/lib/reactions";

export const dynamic = "force-dynamic";

// Set or clear your reaction on one thing. The client sends only what it is
// reacting to and the emoji; who you are and which couple come from the session.
// Returns the fresh summary for that thing.
export async function POST(req: NextRequest) {
  const me = await requireCoupled();
  const body = (await req.json().catch(() => null)) as { type?: unknown; id?: unknown; emoji?: unknown } | null;
  if (!body || !isReactionTarget(body.type) || typeof body.id !== "string" || !body.id || body.id.length > 100) {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const emoji = body.emoji;
  if (emoji !== null && !(typeof emoji === "string" && (REACTION_EMOJI as readonly string[]).includes(emoji))) {
    return NextResponse.json({ error: "Unknown reaction" }, { status: 400 });
  }

  const supabase = await supabaseServer();
  const target = { couple_id: me.coupleId, user_id: me.userId, target_type: body.type, target_id: body.id };

  const write =
    emoji === null
      ? await supabase.from("reactions").delete().match(target)
      : await supabase.from("reactions").upsert({ ...target, emoji }, { onConflict: "user_id,target_type,target_id" });
  if (write.error) return NextResponse.json({ error: write.error.message }, { status: 500 });

  const { data } = await supabase
    .from("reactions")
    .select("emoji, user_id")
    .eq("target_type", body.type)
    .eq("target_id", body.id);
  return NextResponse.json({ reactions: summarise((data ?? []) as { emoji: string; user_id: string }[], me.userId) });
}
