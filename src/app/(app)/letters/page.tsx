import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Lock, MailOpen } from "lucide-react";
import { requireCoupled } from "@/lib/couple";
import { supabaseServer } from "@/lib/supabase/server";
import { BUCKET, signedUrl, userScopedPath } from "@/lib/media";
import { sendToUser, pushEnabled } from "@/lib/push";
import { partnerNameFor } from "@/lib/authorship";
import { friendlyDate } from "@/lib/dates";
import { loadReactions } from "@/lib/reactions";
import Reactions from "@/components/Reactions";
import SubmitButton from "@/components/SubmitButton";
import LetterComposer from "./LetterComposer";
import NeedsUpdate, { tableMissing } from "./NeedsUpdate";

type Letter = {
  id: string;
  author_id: string;
  title: string;
  unlock_on: string | null;
  open_when: string | null;
  opened_at: string | null;
  created_at: string;
};

const TITLE = "Open-when Letters";
const BLURB = "Sealed until a date, or until they need it.";

/** Today as a UTC date string, the same clock the database uses to unlock. */
const todayUtc = () => new Date().toISOString().slice(0, 10);

export default async function LettersPage({ searchParams }: { searchParams: Promise<{ error?: string; open?: string }> }) {
  const sp = await searchParams;
  const me = await requireCoupled();
  const supabase = await supabaseServer();

  const { data: rows, error } = await supabase
    .from("letters")
    .select("id, author_id, title, unlock_on, open_when, opened_at, created_at")
    .eq("couple_id", me.coupleId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (tableMissing(error)) return <NeedsUpdate title={TITLE} blurb={BLURB} />;

  const letters = (rows ?? []) as Letter[];
  const partnerName = await partnerNameFor(supabase, me.userId);
  const today = todayUtc();

  // Row security only returns a body you are allowed to read: always your own,
  // and your partner's once it has unlocked.
  const ids = letters.map((l) => l.id);
  const bodies = new Map<string, { body: string; photo: string | null }>();
  if (ids.length > 0) {
    const { data: bodyRows } = await supabase.from("letter_bodies").select("letter_id, body, media_url").in("letter_id", ids);
    await Promise.all(
      (bodyRows ?? []).map(async (b) => {
        bodies.set(b.letter_id as string, {
          body: b.body as string,
          photo: b.media_url ? await signedUrl(supabase, b.media_url as string, 60 * 60 * 6) : null,
        });
      }),
    );
  }

  const forYou = letters.filter((l) => l.author_id !== me.userId);
  const fromYou = letters.filter((l) => l.author_id === me.userId);
  const reactions = await loadReactions(supabase, "letter", letters.filter((l) => l.opened_at).map((l) => l.id), me.userId);

  async function writeLetter(formData: FormData) {
    "use server";
    const me = await requireCoupled();
    const supabase = await supabaseServer();
    const fail = (msg: string) => redirect(`/letters?error=${encodeURIComponent(msg)}`);

    const title = String(formData.get("title") || "").trim().slice(0, 120);
    const body = String(formData.get("body") || "").trim().slice(0, 10000);
    const mode = String(formData.get("mode") || "when");
    const openWhen = String(formData.get("open_when") || "").trim().slice(0, 120);
    const unlockOn = String(formData.get("unlock_on") || "");
    if (!title || !body) fail("A letter needs a title and something written in it.");
    if (mode === "when" && !openWhen) fail("Say when it should be opened.");
    if (mode === "date" && !(/^\d{4}-\d{2}-\d{2}$/.test(unlockOn) && unlockOn > todayUtc())) fail("Pick a date from tomorrow onwards.");

    let mediaUrl: string | null = null;
    const file = formData.get("photo") as File | null;
    if (file && typeof file === "object" && file.size > 0) {
      if (!file.type.startsWith("image/")) fail("The attachment has to be a photo.");
      const path = userScopedPath(me.userId, file.name || "letter-photo");
      const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
      if (upErr) fail("The photo couldn't be uploaded. Try again, or send it without one.");
      mediaUrl = path;
    }

    const { data: letter, error } = await supabase
      .from("letters")
      .insert({
        couple_id: me.coupleId,
        author_id: me.userId,
        title,
        unlock_on: mode === "date" ? unlockOn : null,
        open_when: mode === "when" ? openWhen : null,
      })
      .select("id")
      .single();
    if (error || !letter) fail(tableMissing(error) ? "The letters table isn't set up yet." : "The letter couldn't be saved.");

    const { error: bodyErr } = await supabase.from("letter_bodies").insert({ letter_id: letter!.id, body, media_url: mediaUrl });
    if (bodyErr) {
      // Never leave an empty envelope behind.
      await supabase.from("letters").delete().eq("id", letter!.id);
      fail("The letter couldn't be saved.");
    }

    // Tell them there's a letter, never what it says or when it opens.
    if (pushEnabled()) {
      try {
        const { data: p } = await supabase.from("profiles").select("user_id").neq("user_id", me.userId).limit(1).maybeSingle();
        if (p?.user_id) {
          await sendToUser(p.user_id, { title: `${me.displayName ?? "Your partner"} wrote you a letter`, url: "/letters" });
        }
      } catch {
        // The letter is saved either way.
      }
    }
    revalidatePath("/letters");
    redirect("/letters");
  }

  async function openLetter(formData: FormData) {
    "use server";
    const me = await requireCoupled();
    const supabase = await supabaseServer();
    const id = String(formData.get("id") || "");
    if (!id) return;
    // Only the recipient can set this (row security and a column grant), and
    // only once.
    await supabase
      .from("letters")
      .update({ opened_at: new Date().toISOString() })
      .eq("id", id)
      .eq("couple_id", me.coupleId)
      .neq("author_id", me.userId)
      .is("opened_at", null);
    revalidatePath("/letters");
    redirect(`/letters?open=${encodeURIComponent(id)}#letter-${id}`);
  }

  async function deleteLetter(formData: FormData) {
    "use server";
    const me = await requireCoupled();
    const supabase = await supabaseServer();
    const id = String(formData.get("id") || "");
    if (!id) return;
    await supabase.from("letters").delete().eq("id", id).eq("author_id", me.userId);
    revalidatePath("/letters");
  }

  const whenLine = (l: Letter) => (l.open_when ? `Open when ${l.open_when}` : `Opens ${friendlyDate(l.unlock_on)}`);
  const openable = (l: Letter) => Boolean(l.open_when) || (l.unlock_on !== null && l.unlock_on <= today);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="h1">{TITLE}</h1>
        <p className="muted">{BLURB}</p>
      </header>

      {sp.error && <p className="card px-4 py-3 text-sm font-semibold text-accentInk" role="alert">{sp.error}</p>}

      <section className="space-y-3" aria-labelledby="for-you">
        <h2 id="for-you" className="label">For you</h2>
        {forYou.length === 0 ? (
          <div className="card p-6 text-center space-y-2">
            <span className="mark-box"><MailOpen size={20} aria-hidden /></span>
            <p className="font-bold pt-1">No letters from {partnerName} yet.</p>
            <p className="muted">Something like “Open when you can&apos;t sleep” will wait here, sealed, until you need it.</p>
          </div>
        ) : (
          forYou.map((l) => {
            const content = bodies.get(l.id);
            const canOpen = openable(l);
            return (
              <article key={l.id} id={`letter-${l.id}`} className="space-y-2 scroll-mt-24">
                <Envelope title={l.title} line={whenLine(l)} sealed={!l.opened_at} />
                {l.opened_at && content ? (
                  <div className="thread">
                    <div className="bubble bubble-them !max-w-full w-full space-y-2" aria-live={sp.open === l.id ? "polite" : undefined}>
                      {content.photo && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={content.photo} alt="" className="w-full max-h-80 object-cover rounded-2xl" />
                      )}
                      <p className="whitespace-pre-wrap leading-relaxed">{content.body}</p>
                    </div>
                    <span className="stamp">From {partnerName} · opened {friendlyDate(l.opened_at)}</span>
                    <Reactions type="letter" id={l.id} initial={reactions.get(l.id) ?? []} />
                  </div>
                ) : canOpen ? (
                  <form action={openLetter}>
                    <input type="hidden" name="id" value={l.id} />
                    <SubmitButton className="btn btn-primary w-full gap-2" pendingLabel="Opening…">
                      <MailOpen size={16} aria-hidden /> Open it
                    </SubmitButton>
                  </form>
                ) : (
                  <p className="stamp flex items-center gap-1.5"><Lock size={12} aria-hidden /> Sealed until {friendlyDate(l.unlock_on)}</p>
                )}
              </article>
            );
          })
        )}
      </section>

      <LetterComposer action={writeLetter} partnerName={partnerName} />

      <section className="space-y-3" aria-labelledby="from-you">
        <h2 id="from-you" className="label">From you</h2>
        {fromYou.length === 0 ? (
          <p className="muted">Letters you write appear here, with whether {partnerName} has opened them.</p>
        ) : (
          fromYou.map((l) => {
            const content = bodies.get(l.id);
            return (
              <article key={l.id} className="space-y-2">
                <Envelope title={l.title} line={whenLine(l)} sealed={!l.opened_at} mine />
                <details className="card px-4 py-2">
                  <summary className="cursor-pointer font-semibold min-h-[44px] flex items-center">Read what you wrote</summary>
                  <div className="pb-2 space-y-2">
                    {content?.photo && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={content.photo} alt="" className="w-full max-h-64 object-cover rounded-xl2" />
                    )}
                    <p className="whitespace-pre-wrap leading-relaxed">{content?.body ?? ""}</p>
                  </div>
                </details>
                <div className="flex items-center justify-between gap-3">
                  <span className="stamp">{l.opened_at ? `Opened ${friendlyDate(l.opened_at)}` : "Not opened yet"}</span>
                  {!l.opened_at && (
                    <form action={deleteLetter}>
                      <input type="hidden" name="id" value={l.id} />
                      <button type="submit" className="btn btn-ghost text-sm">Take back</button>
                    </form>
                  )}
                </div>
                {l.opened_at && <Reactions type="letter" id={l.id} initial={reactions.get(l.id) ?? []} align="end" />}
              </article>
            );
          })
        )}
      </section>
    </div>
  );
}

/** A sealed (or opened) envelope: a card with the flap drawn in. */
function Envelope({ title, line, sealed, mine }: { title: string; line: string; sealed: boolean; mine?: boolean }) {
  return (
    <div className={`card relative overflow-hidden pt-12 pb-4 px-4 ${mine ? "side-me" : ""}`}>
      <svg
        aria-hidden
        viewBox="0 0 100 30"
        preserveAspectRatio="none"
        className="absolute inset-x-0 top-0 h-11 w-full"
      >
        <path
          d={sealed ? "M0 0 L50 26 L100 0" : "M0 30 L50 4 L100 30"}
          fill="none"
          stroke="rgb(var(--c-line))"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {sealed && (
        <span
          aria-hidden
          className="absolute left-1/2 top-[30px] -translate-x-1/2 w-5 h-5 rounded-full"
          style={{ background: "rgb(var(--c-prim-bg))" }}
        />
      )}
      <p className="font-bold leading-snug">{title}</p>
      <p className="text-muted text-[15px] leading-snug mt-0.5">{line}</p>
      <span className="sr-only">{sealed ? "Sealed" : "Opened"}</span>
    </div>
  );
}
