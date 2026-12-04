import { NextResponse, type NextRequest } from "next/server";
import { requireCoupled } from "@/lib/couple";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { sendToUser, pushEnabled } from "@/lib/push";

export const dynamic = "force-dynamic";

const MAX_MESSAGE = 60;

// A pulse from Home: the one-tap chip (no body) or the composer, which sends
// a short note with it ({ message }). Mirrors the Pulse page's own send: one
// row in nudges, then a push if it's configured.
export async function POST(req: NextRequest) {
  const me = await requireCoupled();
  let message: string | null = null;
  try {
    const body = (await req.json()) as { message?: unknown } | null;
    if (body && typeof body.message === "string") {
      const t = body.message.trim().slice(0, MAX_MESSAGE);
      message = t.length > 0 ? t : null;
    }
  } catch {
    // No body (the one-tap chip): a wordless pulse.
  }

  const supabase = await supabaseServer();
  const { data: p } = await supabase
    .from("profiles")
    .select("user_id, display_name")
    .neq("user_id", me.userId)
    .limit(1)
    .maybeSingle();
  if (!p?.user_id) return NextResponse.json({ error: "No partner yet" }, { status: 400 });

  const { data: row, error } = await supabase
    .from("nudges")
    .insert({
      couple_id: me.coupleId,
      from_user: me.userId,
      to_user: p.user_id,
      kind: "pulse",
      message,
    })
    .select("id, created_at")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (pushEnabled()) {
    try {
      await sendToUser(p.user_id, {
        title: `${me.displayName ?? "Your partner"} sent a pulse`,
        body: message ?? "Thinking of you. 💗",
        url: "/pulse",
        vibrate: [180, 80, 180, 80, 180],
      });
    } catch {
      // The pulse is saved either way; a failed push shouldn't fail the send.
    }
  }
  return NextResponse.json({ ok: true, id: row?.id ?? null, created_at: row?.created_at ?? null });
}

// Delete one of your own pulses (from the long-press menu on Home).
//
// nudges has no delete policy, so this uses the server-only admin client. That
// bypasses row security, so the scoping is done here, from the signed-in
// session: only a pulse you sent, in your couple. Anything else matches no row.
export async function DELETE(req: NextRequest) {
  const me = await requireCoupled();
  const body = (await req.json().catch(() => null)) as { id?: unknown } | null;
  const id = typeof body?.id === "string" ? body.id : "";
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });
  const { data, error } = await supabaseAdmin()
    .from("nudges")
    .delete()
    .eq("id", id)
    .eq("couple_id", me.coupleId)
    .eq("from_user", me.userId)
    .select("id");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data || data.length === 0) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
