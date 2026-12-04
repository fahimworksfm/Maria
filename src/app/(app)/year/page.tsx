import Link from "next/link";
import { BookOpen } from "lucide-react";
import { requireCoupled } from "@/lib/couple";
import { supabaseServer } from "@/lib/supabase/server";
import { aiEnabled, chat } from "@/lib/groq";
import SubmitButton from "@/components/SubmitButton";
import { SEASONS, seasonOfISODate, shortDate } from "@/lib/seasons";
import YearChapters, { type Chapter } from "./YearChapters";
import YearWalkLoader from "./YearWalkLoader";
import type { Print } from "./YearWalk";
import { signedUrl } from "@/lib/media";

export default async function YearPage({ searchParams }: { searchParams: Promise<{ year?: string; generate?: string }> }) {
  const me = await requireCoupled();
  const sp = await searchParams;
  const year = Number(sp.year || new Date().getFullYear());
  const start = `${year}-01-01`;
  const end = `${year}-12-31`;
  const supabase = await supabaseServer();

  const [{ data: mem }, { data: jrn }, { data: buc }, { data: dt }, { data: photoRows }] = await Promise.all([
    supabase.from("memories").select("title, body, happened_on, location_name").eq("couple_id", me.coupleId).gte("happened_on", start).lte("happened_on", end).order("happened_on"),
    supabase.from("journal_entries").select("prompt_date, prompt, body, author_id").eq("couple_id", me.coupleId).gte("prompt_date", start).lte("prompt_date", end).order("prompt_date"),
    supabase.from("bucket_items").select("title, completed_at").eq("couple_id", me.coupleId).gte("completed_at", start).lte("completed_at", end),
    supabase.from("date_ideas").select("title, done").eq("couple_id", me.coupleId).eq("done", true),
    // Photo memories for the walk: dated this year, or undated but added this year.
    supabase
      .from("memories")
      .select("id, title, happened_on, created_at, media_url, media_type")
      .eq("couple_id", me.coupleId)
      .eq("media_type", "image")
      .not("media_url", "is", null)
      .or(`and(happened_on.gte.${start},happened_on.lte.${end}),and(happened_on.is.null,created_at.gte.${start}T00:00:00Z,created_at.lte.${end}T23:59:59Z)`)
      .limit(60),
  ]);

  // Chronological, capped; the links are signed for long enough to walk through.
  const photoMemories = (photoRows ?? [])
    .map((m) => ({ ...m, date: (m.happened_on ?? m.created_at).slice(0, 10) }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .slice(0, 24);
  const prints: Print[] = (
    await Promise.all(
      photoMemories.map(async (m) => {
        const url = m.media_url ? await signedUrl(supabase, m.media_url, 60 * 60 * 6) : null;
        return url ? { id: m.id, title: m.title ?? "", date: m.date, url } : null;
      }),
    )
  ).filter((p): p is Print => p !== null);

  let narrative: string | null = null;
  if (sp.generate === "1" && aiEnabled()) {
    narrative = await chat({
      system: "Write a warm, specific year-in-review narrative for a couple based on JSON data. ~250 words. Use months as anchors. Pull concrete moments — names, places. Never schmaltzy. End with one line of forward-looking.",
      user: `Year ${year}\nMemories: ${JSON.stringify(mem ?? [])}\nJournal: ${JSON.stringify(jrn ?? [])}\nBucket items completed: ${JSON.stringify(buc ?? [])}\nDates done: ${JSON.stringify(dt ?? [])}`,
      maxTokens: 800,
    });
  }

  const chapters: Chapter[] = SEASONS.map((s) => ({
    key: s.key,
    label: s.label,
    plate: s.plate,
    memories: (mem ?? [])
      .filter((m) => seasonOfISODate(m.happened_on) === s.key)
      .map((m) => ({ title: m.title, date: shortDate(m.happened_on), place: m.location_name ?? null })),
    journalCount: (jrn ?? []).filter((j) => seasonOfISODate(j.prompt_date) === s.key).length,
  }));

  return (
    <div className="space-y-6">
      <header className="space-y-3">
        <div>
          <h1 className="h1">Year in Review</h1>
          <p className="muted">Auto-pulled from everything you logged.</p>
        </div>
        <form className="flex gap-2 items-center">
          <label htmlFor="year-input" className="sr-only">Year</label>
          <input id="year-input" className="input !w-28 !rounded-full" name="year" type="number" defaultValue={year} />
          <button className="btn !rounded-full" type="submit">Load</button>
        </form>
      </header>

      {/* Only worth a walk with a few photos to walk past. */}
      {prints.length >= 3 && (
        <section className="space-y-3" aria-labelledby="year-walk-heading">
          <h2 id="year-walk-heading" className="h2">Walk through {year}</h2>
          <YearWalkLoader prints={prints} />
        </section>
      )}

      <section className="card p-4 space-y-3">
        <p className="label !mb-0">{year}, counted</p>
        <div className="grid grid-cols-2 gap-x-3 gap-y-4">
          <Stat label="Memories" value={mem?.length ?? 0} />
          <Stat label="Journal entries" value={jrn?.length ?? 0} />
          <Stat label="Bucket items done" value={buc?.length ?? 0} />
          <Stat label="Dates done" value={dt?.length ?? 0} />
        </div>
      </section>

      <form>
        <input type="hidden" name="year" value={year} />
        <input type="hidden" name="generate" value="1" />
        <SubmitButton className="btn btn-primary w-full" disabled={!aiEnabled()} pendingLabel="Generating…">{aiEnabled() ? "Generate narrative" : "Set GROQ_API_KEY to enable"}</SubmitButton>
      </form>

      {narrative && (
        <article className="card p-4 space-y-2">
          <p className="label !mb-0">Tether · your {year}</p>
          <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{narrative}</p>
        </article>
      )}

      <YearChapters chapters={chapters} year={year} />

      <Link href={`/year/book?year=${year}`} className="card card-hover p-5 block text-center">
        <div className="mark-box mb-2"><BookOpen size={22} aria-hidden /></div>
        <div className="font-bold text-lg">Make the book</div>
        <div className="muted mt-1">Lay {year} out as a printable A5 keepsake — memories, photos, and journal entries. Save it as a PDF.</div>
      </Link>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="display text-[2.4rem] leading-none tabular-nums">{value}</div>
      <div className="text-muted text-[13px] mt-1">{label}</div>
    </div>
  );
}
