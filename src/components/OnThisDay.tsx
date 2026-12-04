import Link from "next/link";
import { History } from "lucide-react";
import { supabaseServer } from "@/lib/supabase/server";

// "On this day": something from the same date in an earlier year, shown in
// Thread. One pick per day, chosen deterministically so it doesn't change on
// every visit. Renders nothing when there is nothing to remember yet.
//
// Journal days only count once revealed (both of you answered), so this never
// shows a sealed answer.

type Pick = { years: number; kind: string; text: string; href: string };

const md = (iso: string) => iso.slice(5, 10);
const year = (iso: string) => Number(iso.slice(0, 4));

function dayHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return Math.abs(h);
}

function snip(t: string | null | undefined, n = 120): string {
  const s = (t ?? "").trim().replace(/\s+/g, " ");
  return s.length > n ? `${s.slice(0, n).trimEnd()}…` : s;
}

export default async function OnThisDay({ meId, coupleId, partnerName }: { meId: string; coupleId: string; partnerName: string }) {
  const today = new Date().toISOString().slice(0, 10);
  const thisYear = year(today);
  // Anything from before roughly the last 11 months can share today's date.
  const cutoff = new Date(Date.now() - 330 * 86_400_000).toISOString();
  const supabase = await supabaseServer();

  const safe = async <T,>(run: () => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> => {
    try {
      const { data, error } = await run();
      return error ? [] : (data ?? []);
    } catch {
      return [];
    }
  };

  const [mems, journal, pulses, grats] = await Promise.all([
    safe<{ title: string | null; body: string | null; happened_on: string | null; created_at: string; author_id: string }>(() =>
      supabase.from("memories").select("title, body, happened_on, created_at, author_id").eq("couple_id", coupleId).lt("created_at", cutoff).limit(2000)),
    safe<{ prompt: string; author_id: string; prompt_date: string }>(() =>
      supabase.from("journal_entries").select("prompt, author_id, prompt_date").eq("couple_id", coupleId).lt("prompt_date", cutoff.slice(0, 10)).limit(4000)),
    safe<{ message: string | null; from_user: string; created_at: string }>(() =>
      supabase.from("nudges").select("message, from_user, created_at").eq("couple_id", coupleId).not("message", "is", null).lt("created_at", cutoff).limit(2000)),
    safe<{ text: string; author_id: string; created_at: string }>(() =>
      supabase.from("gratitudes").select("text, author_id, created_at").eq("couple_id", coupleId).lt("created_at", cutoff).limit(2000)),
  ]);

  const who = (id: string) => (id === meId ? "You" : partnerName);
  const picks: Pick[] = [];
  const add = (iso: string, kind: string, text: string, href: string) => {
    if (md(iso) !== md(today)) return;
    const years = thisYear - year(iso);
    if (years < 1 || !text) return;
    picks.push({ years, kind, text, href });
  };

  for (const m of mems) {
    const when = m.happened_on ?? m.created_at.slice(0, 10);
    add(when, `${who(m.author_id)} kept a memory`, snip(m.title || m.body) || "A moment", "/memories");
  }

  // Journal: only days both of you answered.
  const days = new Map<string, { prompt: string; authors: Set<string> }>();
  for (const j of journal) {
    const d = days.get(j.prompt_date) ?? { prompt: j.prompt, authors: new Set<string>() };
    d.authors.add(j.author_id);
    days.set(j.prompt_date, d);
  }
  for (const [date, d] of days) if (d.authors.size >= 2) add(date, "You both answered", snip(d.prompt), "/journal");

  for (const p of pulses) add(p.created_at.slice(0, 10), `${who(p.from_user)} sent a pulse`, snip(p.message), "/pulse");
  for (const g of grats) add(g.created_at.slice(0, 10), `${who(g.author_id)} said thanks`, snip(g.text), "/gratitude");

  if (picks.length === 0) return null;
  // Stable order, then one pick for today.
  picks.sort((a, b) => a.years - b.years || a.kind.localeCompare(b.kind) || a.text.localeCompare(b.text));
  const pick = picks[dayHash(today) % picks.length]!;

  return (
    <Link href={pick.href} className="card card-hover block p-4 space-y-1.5">
      <span className="label !mb-0 flex items-center gap-1.5">
        <History size={13} aria-hidden /> On this day, {pick.years} {pick.years === 1 ? "year" : "years"} ago
      </span>
      <span className="block text-sm text-muted">{pick.kind}</span>
      <span className="block font-semibold leading-snug">{pick.text}</span>
    </Link>
  );
}
