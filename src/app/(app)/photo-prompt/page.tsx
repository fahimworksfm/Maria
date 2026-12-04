import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Camera, Clock } from "lucide-react";
import { requireCoupled } from "@/lib/couple";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { BUCKET, signedUrl, userScopedPath } from "@/lib/media";
import { sendToUser, pushEnabled } from "@/lib/push";
import { partnerNameFor } from "@/lib/authorship";
import { friendlyDate } from "@/lib/dates";
import { loadReactions } from "@/lib/reactions";
import Reactions from "@/components/Reactions";
import SubmitButton from "@/components/SubmitButton";
import NeedsUpdate, { tableMissing } from "../letters/NeedsUpdate";

const TITLE = "Photo Prompt";
const BLURB = "Same prompt, two photos, revealed together.";

const PROMPTS = [
  "Your view right now",
  "What you're eating",
  "Something blue",
  "Your shoes today",
  "The last thing that made you smile",
  "Where you're sitting",
  "Something you'd show me if I were there",
  "The sky above you",
  "Your favourite mug",
  "Something green",
  "What's on your desk",
  "A window near you",
  "Your hands, doing something",
  "The light right now",
  "Something that reminds you of me",
  "Your walk today",
  "The book or screen in front of you",
  "Something soft",
  "A door you went through today",
  "Your reflection somewhere unexpected",
  "Something red",
  "What you're drinking",
  "A small thing you'd normally ignore",
  "Your bedside table",
  "Something round",
  "The best thing you saw outside",
  "Your current mood, as an object",
  "Something old",
  "What's in your bag or pocket",
  "Your favourite corner of the room",
];

/** Monday of this week, as a UTC date. */
function mondayUtc(now = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = d.getUTCDay(); // 0 Sunday
  d.setUTCDate(d.getUTCDate() - ((day + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** The same prompt for both of you all week; it changes week to week. */
function promptFor(coupleId: string, weekOf: string): string {
  let h = 2166136261;
  for (const c of coupleId + weekOf) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return PROMPTS[(h >>> 0) % PROMPTS.length]!;
}

type Entry = { id: string; author_id: string; week_of: string; media_url: string; caption: string | null; created_at: string };

export default async function PhotoPromptPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  const me = await requireCoupled();
  const supabase = await supabaseServer();
  const weekOf = mondayUtc();

  // Get or create this week's prompt. Both of you may arrive at once, so a
  // conflicting insert is simply ignored and the row read back.
  const { error: promptErr } = await supabase
    .from("photo_prompts")
    .upsert({ couple_id: me.coupleId, week_of: weekOf, prompt: promptFor(me.coupleId, weekOf) }, { onConflict: "couple_id,week_of", ignoreDuplicates: true });
  if (tableMissing(promptErr)) return <NeedsUpdate title={TITLE} blurb={BLURB} />;
  const { data: promptRow } = await supabase.from("photo_prompts").select("prompt").eq("couple_id", me.coupleId).eq("week_of", weekOf).maybeSingle();
  const prompt = (promptRow?.prompt as string | undefined) ?? promptFor(me.coupleId, weekOf);

  const partnerName = await partnerNameFor(supabase, me.userId);
  const { data: partnerRow } = await supabase.from("profiles").select("user_id").neq("user_id", me.userId).limit(1).maybeSingle();
  const partnerId = (partnerRow?.user_id as string | undefined) ?? null;

  // Row security returns your partner's photo only for weeks you have posted.
  const { data: rows, error: entriesErr } = await supabase
    .from("photo_prompt_entries")
    .select("id, author_id, week_of, media_url, caption, created_at")
    .eq("couple_id", me.coupleId)
    .order("week_of", { ascending: false })
    .limit(60);
  if (tableMissing(entriesErr)) return <NeedsUpdate title={TITLE} blurb={BLURB} />;
  const entries = (rows ?? []) as Entry[];

  const mine = entries.find((e) => e.week_of === weekOf && e.author_id === me.userId) ?? null;
  const theirs = entries.find((e) => e.week_of === weekOf && e.author_id !== me.userId) ?? null;

  // Before you post, their photo is hidden from you, so ask (server-side, a
  // yes/no only) whether they have posted at all.
  let partnerPosted = Boolean(theirs);
  if (!mine && partnerId) {
    try {
      const { count } = await supabaseAdmin()
        .from("photo_prompt_entries")
        .select("id", { count: "exact", head: true })
        .eq("couple_id", me.coupleId)
        .eq("week_of", weekOf)
        .eq("author_id", partnerId);
      partnerPosted = (count ?? 0) > 0;
    } catch {
      partnerPosted = false;
    }
  }

  // Earlier weeks where both of you posted, newest first.
  const byWeek = new Map<string, { me?: Entry; them?: Entry }>();
  for (const e of entries) {
    if (e.week_of === weekOf) continue;
    const w = byWeek.get(e.week_of) ?? {};
    if (e.author_id === me.userId) w.me = e;
    else w.them = e;
    byWeek.set(e.week_of, w);
  }
  const pastPairs = [...byWeek.entries()].filter(([, w]) => w.me && w.them).slice(0, 12);

  const sign = (path: string) => signedUrl(supabase, path, 60 * 60 * 6);
  const [mineUrl, theirsUrl] = await Promise.all([mine ? sign(mine.media_url) : null, theirs ? sign(theirs.media_url) : null]);
  const pastSigned = await Promise.all(
    pastPairs.map(async ([week, w]) => ({
      week,
      prompt: promptFor(me.coupleId, week),
      me: { ...w.me!, url: await sign(w.me!.media_url) },
      them: { ...w.them!, url: await sign(w.them!.media_url) },
    })),
  );
  const { data: pastPrompts } = await supabase
    .from("photo_prompts")
    .select("week_of, prompt")
    .eq("couple_id", me.coupleId)
    .in("week_of", pastSigned.map((p) => p.week).concat(weekOf));
  const promptByWeek = new Map((pastPrompts ?? []).map((p) => [p.week_of as string, p.prompt as string]));

  const revealedIds = [mine && theirs ? [mine.id, theirs.id] : [], ...pastSigned.map((p) => [p.me.id, p.them.id])].flat();
  const reactions = await loadReactions(supabase, "photo_prompt", revealedIds, me.userId);

  async function post(formData: FormData) {
    "use server";
    const me = await requireCoupled();
    const supabase = await supabaseServer();
    const fail = (msg: string) => redirect(`/photo-prompt?error=${encodeURIComponent(msg)}`);
    const week = mondayUtc();
    const caption = String(formData.get("caption") || "").trim().slice(0, 200) || null;
    const file = formData.get("photo") as File | null;

    const { data: existing } = await supabase
      .from("photo_prompt_entries")
      .select("id, media_url")
      .eq("couple_id", me.coupleId)
      .eq("week_of", week)
      .eq("author_id", me.userId)
      .maybeSingle();

    let mediaUrl = (existing?.media_url as string | undefined) ?? null;
    if (file && typeof file === "object" && file.size > 0) {
      if (!file.type.startsWith("image/")) fail("That has to be a photo.");
      const path = userScopedPath(me.userId, file.name || "photo-prompt");
      const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
      if (upErr) fail("The photo couldn't be uploaded. Try again.");
      mediaUrl = path;
    }
    if (!mediaUrl) fail("Add a photo first.");

    const { error } = await supabase
      .from("photo_prompt_entries")
      .upsert(
        { couple_id: me.coupleId, week_of: week, author_id: me.userId, media_url: mediaUrl, caption },
        { onConflict: "couple_id,week_of,author_id" },
      );
    if (error) fail("Your photo couldn't be saved.");

    // Replaced a photo: tidy up the old file (best effort).
    if (existing?.media_url && existing.media_url !== mediaUrl) {
      await supabase.storage.from(BUCKET).remove([existing.media_url as string]).catch(() => undefined);
    }

    // First post this week only. Now that yours is in, theirs is visible to
    // you, which says whether this completes the pair. No content in the push.
    if (!existing && pushEnabled()) {
      try {
        const { data: p } = await supabase.from("profiles").select("user_id").neq("user_id", me.userId).limit(1).maybeSingle();
        if (p?.user_id) {
          const { count } = await supabase
            .from("photo_prompt_entries")
            .select("id", { count: "exact", head: true })
            .eq("couple_id", me.coupleId)
            .eq("week_of", week)
            .eq("author_id", p.user_id);
          const name = me.displayName ?? "Your partner";
          await sendToUser(p.user_id, (count ?? 0) > 0
            ? { title: "Both photos are in", body: "Tap to see them side by side.", url: "/photo-prompt" }
            : { title: `${name} posted this week's photo`, body: "Add yours to see it.", url: "/photo-prompt" });
        }
      } catch {
        // Saved either way.
      }
    }
    revalidatePath("/photo-prompt");
    redirect("/photo-prompt");
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="h1">{TITLE}</h1>
        <p className="muted">{BLURB}</p>
      </header>

      {sp.error && <p className="card px-4 py-3 text-sm font-semibold text-accentInk" role="alert">{sp.error}</p>}

      <section className="card p-4 space-y-1">
        <p className="label !mb-0">This week · from {friendlyDate(weekOf)}</p>
        <h2 className="display text-[1.5rem]">{prompt}</h2>
      </section>

      <section aria-label="This week's photos" aria-live="polite" className="space-y-3">
        {mine && theirs && mineUrl && theirsUrl ? (
          <Pair
            them={{ id: theirs.id, url: theirsUrl, caption: theirs.caption, name: partnerName }}
            me={{ id: mine.id, url: mineUrl, caption: mine.caption }}
            reactions={reactions}
          />
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            <div className="card p-3 flex flex-col items-center justify-center text-center gap-2 aspect-[3/4]">
              {partnerPosted ? (
                <>
                  <span className="mark-box"><Camera size={20} aria-hidden /></span>
                  <p className="text-sm font-semibold">{partnerName} has posted</p>
                  <p className="text-xs text-muted">{mine ? "Loading…" : "Add yours to see it."}</p>
                </>
              ) : (
                <>
                  <span className="mark-box"><Clock size={20} aria-hidden /></span>
                  <p className="text-sm font-semibold">Waiting for {partnerName}</p>
                </>
              )}
            </div>
            <div className="card p-1.5 overflow-hidden aspect-[3/4] flex items-center justify-center side-me !ml-0">
              {mine && mineUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={mineUrl} alt="Your photo this week" className="w-full h-full object-cover rounded-[14px]" />
              ) : (
                <p className="text-sm text-muted text-center px-2">Your photo goes here</p>
              )}
            </div>
          </div>
        )}
      </section>

      <form action={post} className="card p-4 space-y-3" encType="multipart/form-data">
        <div>
          <label className="label" htmlFor="pp-photo">{mine ? "Replace your photo" : "Your photo"}</label>
          <input id="pp-photo" className="input" name="photo" type="file" accept="image/*" capture="environment" required={!mine} />
        </div>
        <div>
          <label className="label" htmlFor="pp-caption">Caption (optional)</label>
          <input id="pp-caption" className="input" name="caption" maxLength={200} defaultValue={mine?.caption ?? ""} placeholder="The good chair by the window" />
        </div>
        <SubmitButton className="btn btn-primary w-full gap-2" pendingLabel="Uploading…">
          <Camera size={16} aria-hidden /> {mine ? "Update my photo" : "Post my photo"}
        </SubmitButton>
      </form>

      <section className="space-y-4" aria-labelledby="past-weeks">
        <h2 id="past-weeks" className="label">Earlier weeks</h2>
        {pastSigned.length === 0 ? (
          <div className="card p-6 text-center space-y-2">
            <span className="mark-box"><Camera size={20} aria-hidden /></span>
            <p className="font-bold pt-1">Nothing here yet.</p>
            <p className="muted">Weeks you both post land here, like “Something blue”, side by side.</p>
          </div>
        ) : (
          pastSigned.map((p) =>
            p.me.url && p.them.url ? (
              <div key={p.week} className="space-y-2">
                <p className="day-mark text-center">{promptByWeek.get(p.week) ?? p.prompt} · {friendlyDate(p.week)}</p>
                <Pair
                  them={{ id: p.them.id, url: p.them.url, caption: p.them.caption, name: partnerName }}
                  me={{ id: p.me.id, url: p.me.url, caption: p.me.caption }}
                  reactions={reactions}
                />
              </div>
            ) : null,
          )
        )}
      </section>
    </div>
  );
}

/** Two photos side by side: theirs left, yours right. */
function Pair({
  them,
  me,
  reactions,
}: {
  them: { id: string; url: string; caption: string | null; name: string };
  me: { id: string; url: string; caption: string | null };
  reactions: Map<string, import("@/lib/reactions").ReactionSummary[]>;
}) {
  return (
    <div className="grid grid-cols-2 gap-2.5">
      <figure className="space-y-1 min-w-0">
        <div className="card p-1.5 overflow-hidden aspect-[3/4]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={them.url} alt={`${them.name}'s photo`} className="w-full h-full object-cover rounded-[14px]" />
        </div>
        <figcaption className="stamp">{them.name}{them.caption ? ` · ${them.caption}` : ""}</figcaption>
        <Reactions type="photo_prompt" id={them.id} initial={reactions.get(them.id) ?? []} />
      </figure>
      <figure className="space-y-1 min-w-0">
        <div className="card p-1.5 overflow-hidden aspect-[3/4] side-me !ml-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={me.url} alt="Your photo" className="w-full h-full object-cover rounded-[14px]" />
        </div>
        <figcaption className="stamp text-right">You{me.caption ? ` · ${me.caption}` : ""}</figcaption>
        <Reactions type="photo_prompt" id={me.id} initial={reactions.get(me.id) ?? []} align="end" />
      </figure>
    </div>
  );
}
