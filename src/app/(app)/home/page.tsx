import Link from "next/link";
import { Compass, HeartPulse, Mail, NotebookPen, Sprout, type LucideIcon } from "lucide-react";
import { requireCoupled } from "@/lib/couple";
import { supabaseServer } from "@/lib/supabase/server";
import InstallPrompt from "@/components/InstallPrompt";
import RealtimeRefresh from "@/components/RealtimeRefresh";
import StreakLine from "@/components/StreakLine";
import ModuleDirectory from "./ModuleDirectory";
import FirstWeek from "./FirstWeek";
import HomeHistory, { type HistoryItem } from "./HomeHistory";
import HomeComposer from "@/components/HomeComposer";
import CustomizeHome, { HomeSectionGate } from "@/components/CustomizeHome";
import NowStatus from "@/components/now/NowStatus";
import OnThisDay from "@/components/OnThisDay";
import ReconnectNudge from "@/components/ReconnectNudge";
import { loadReactions } from "@/lib/reactions";
import { getTogetherStreak } from "@/lib/streak";

const MOOD_EMOJI = ["😞", "😕", "🙂", "😊", "🤩"];

/** How far back the conversation on Home reaches, and how much of it shows. */
const HISTORY_DAYS = 14;
const HISTORY_CAP = 60;

function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return "Still up";
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

export default async function Home() {
  const me = await requireCoupled();
  const supabase = await supabaseServer();
  const today = new Date().toISOString().slice(0, 10);

  // Started, not awaited: it runs alongside the second batch below.
  const firstBatch = Promise.all([
    supabase.from("memories").select("id", { count: "exact", head: true }).eq("couple_id", me.coupleId),
    supabase.from("journal_entries").select("author_id").eq("couple_id", me.coupleId).eq("prompt_date", today),
    supabase.from("bucket_items").select("id", { count: "exact", head: true }).eq("couple_id", me.coupleId).is("completed_at", null),
    supabase.from("nudges").select("id", { count: "exact", head: true }).eq("to_user", me.userId).is("read_at", null),
    supabase.from("anniversaries").select("name, on_date, recurring").eq("couple_id", me.coupleId),
    supabase.from("profiles").select("display_name").neq("user_id", me.userId).limit(1).maybeSingle(),
    supabase.from("mood_signals").select("mood, from_user").eq("couple_id", me.coupleId).eq("on_date", today).neq("from_user", me.userId).maybeSingle(),
  ]);

  // The conversation: what passed between you over the last two weeks. Each
  // query stands alone, so a missing table only drops its own items.
  const since = new Date(Date.now() - HISTORY_DAYS * 86_400_000).toISOString();
  const rows = async <T,>(run: () => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> => {
    try {
      const { data, error } = await run();
      return error ? [] : (data ?? []);
    } catch {
      return [];
    }
  };
  const historyBatch = Promise.all([
    rows<{ id: string; from_user: string; message: string | null; read_at: string | null; created_at: string }>(() =>
      supabase.from("nudges").select("id, from_user, message, read_at, created_at").eq("couple_id", me.coupleId).gte("created_at", since).order("created_at", { ascending: false }).limit(HISTORY_CAP)),
    rows<{ id: string; title: string | null; body: string | null; author_id: string; created_at: string }>(() =>
      supabase.from("memories").select("id, title, body, author_id, created_at").eq("couple_id", me.coupleId).gte("created_at", since).order("created_at", { ascending: false }).limit(20)),
    rows<{ prompt: string; prompt_date: string; author_id: string }>(() =>
      supabase.from("journal_entries").select("prompt, prompt_date, author_id").eq("couple_id", me.coupleId).gte("prompt_date", since.slice(0, 10)).limit(HISTORY_CAP)),
    rows<{ id: string; text: string; author_id: string; created_at: string }>(() =>
      supabase.from("gratitudes").select("id, text, author_id, created_at").eq("couple_id", me.coupleId).gte("created_at", since).order("created_at", { ascending: false }).limit(20)),
  ]);

  // Newest thing your partner added to each space, for the "new" dots in the
  // directory. Each lookup stands alone: an older database without an author
  // column on a list just yields nothing for that space.
  const newestFromPartner = async (table: string, href: string): Promise<[string, string | null]> => {
    try {
      const q = supabase.from(table).select("created_at").eq("couple_id", me.coupleId);
      const scoped = table === "nudges" ? q.eq("to_user", me.userId) : q.neq("author_id", me.userId);
      const { data, error } = await scoped.order("created_at", { ascending: false }).limit(1).maybeSingle();
      return [href, error ? null : ((data as { created_at?: string } | null)?.created_at ?? null)];
    } catch {
      return [href, null];
    }
  };

  const secondBatch = Promise.all([
    Promise.all([
      newestFromPartner("memories", "/memories"),
      newestFromPartner("gratitudes", "/gratitude"),
      newestFromPartner("postcards", "/postcards"),
      newestFromPartner("voice_letters", "/voice-letters"),
      newestFromPartner("journal_entries", "/journal"),
      newestFromPartner("date_ideas", "/date-roulette"),
      newestFromPartner("nudges", "/pulse"),
      newestFromPartner("bucket_items", "/bucket-list"),
      newestFromPartner("watchlist", "/watchlist"),
      newestFromPartner("places", "/places"),
      newestFromPartner("songs", "/songs"),
      newestFromPartner("travel_pins", "/travel"),
      newestFromPartner("recipes", "/recipes"),
    ]),
    // What the getting-started list needs to know.
    supabase.from("profiles").select("home_city, timezone").eq("user_id", me.userId).maybeSingle(),
    supabase.from("couples").select("next_visit_at").eq("id", me.coupleId).maybeSingle(),
    supabase.from("memories").select("id", { count: "exact", head: true }).eq("couple_id", me.coupleId).eq("author_id", me.userId),
    supabase.from("journal_entries").select("id", { count: "exact", head: true }).eq("couple_id", me.coupleId).eq("author_id", me.userId),
    getTogetherStreak(supabase, me.coupleId),
  ]);

  const [
    [    { count: memoriesCount },
    { data: todaysJournal },
    { count: bucketOpen },
    { count: unreadPulses },
    { data: annivs },
    { data: partner },
    { data: partnerSignal },
    ],
    [latestPairs, { data: myProfile }, { data: coupleRow }, { count: myMemories }, { count: myEntries }, streak],
    [pulseRows, memoryRows, journalRows, gratitudeRows],
  ] = await Promise.all([firstBatch, secondBatch, historyBatch]);
  const latest: Record<string, string> = {};
  for (const [href, at] of latestPairs) if (at) latest[href] = at;

  const firstWeek = {
    city: Boolean(myProfile?.home_city),
    visit: Boolean(coupleRow?.next_visit_at),
    memory: (myMemories ?? 0) > 0,
    prompt: (myEntries ?? 0) > 0,
  };

  const journalAnswered = todaysJournal?.length ?? 0;
  const youAnswered = (todaysJournal ?? []).some((e) => e.author_id === me.userId);
  const partnerName = partner?.display_name ?? "your partner";
  const partnerHeavyDay = Boolean(partnerSignal);
  const partnerMoodEmoji = partnerSignal && typeof partnerSignal.mood === "number" ? MOOD_EMOJI[partnerSignal.mood - 1] : null;

  const card = pickToday({ unreadPulses: unreadPulses ?? 0, youAnswered, journalAnswered, annivs: annivs ?? [], partnerName, partnerHeavyDay, partnerMoodEmoji });
  const HeroIcon = card.Icon;

  // Build the conversation, oldest first; the newest HISTORY_CAP items win.
  const snippet = (t: string | null | undefined, n = 90) => {
    const x = (t ?? "").trim().replace(/\s+/g, " ");
    return x.length > n ? `${x.slice(0, n).trimEnd()}…` : x;
  };
  const sideOf = (author: string) => (author === me.userId ? "me" : "them") as "me" | "them";
  const history: HistoryItem[] = [];
  for (const n of pulseRows) {
    const mine = n.from_user === me.userId;
    history.push({
      key: `pulse:${n.id}`,
      kind: "pulse",
      side: mine ? "me" : "them",
      text: n.message ?? (mine ? "You sent a pulse" : `${partnerName} sent a pulse`),
      href: "/pulse",
      at: n.created_at,
      pulseId: n.id,
      unread: !mine && !n.read_at,
    });
  }
  for (const m of memoryRows) {
    const what = snippet(m.title) || snippet(m.body, 70) || "a moment";
    history.push({ key: `memory:${m.id}`, kind: "memory", side: sideOf(m.author_id), text: `Added a memory: ${what}`, href: "/memories", at: m.created_at });
  }
  for (const g of gratitudeRows) {
    history.push({ key: `gratitude:${g.id}`, kind: "gratitude", side: sideOf(g.author_id), text: `Grateful for ${snippet(g.text, 80)}`, href: "/gratitude", at: g.created_at });
  }
  // Journal days: only the fact that someone answered, never what they wrote.
  // A day both of you answered becomes one quiet "revealed" line.
  const byDay = new Map<string, { prompt: string; authors: Set<string> }>();
  for (const j of journalRows) {
    if (!byDay.has(j.prompt_date)) byDay.set(j.prompt_date, { prompt: j.prompt, authors: new Set() });
    byDay.get(j.prompt_date)!.authors.add(j.author_id);
  }
  for (const [day, info] of byDay) {
    const at = `${day}T20:00:00.000Z`;
    if (info.authors.size >= 2) {
      history.push({ key: `journal:${day}`, kind: "journal", side: "system", text: `You both answered: ${snippet(info.prompt, 70)}`, href: "/journal", at });
    } else if (day === today) {
      const who = [...info.authors][0]!;
      history.push({
        key: `journal:${day}`,
        kind: "journal",
        side: sideOf(who),
        text: who === me.userId ? "You answered today's prompt." : `${partnerName} answered today's prompt. Your turn.`,
        href: "/journal",
        at,
      });
    }
  }
  history.sort((x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : 0));
  const shown = history.slice(-HISTORY_CAP);

  const pulseIds = shown.filter((i) => i.pulseId).map((i) => i.pulseId!);
  const reactions = pulseIds.length ? await loadReactions(supabase, "pulse", pulseIds, me.userId).catch(() => new Map()) : new Map();
  for (const it of shown) if (it.pulseId) it.reactions = reactions.get(it.pulseId) ?? [];

  const who = { meId: me.userId, coupleId: me.coupleId, partnerName };

  return (
    // Bottom space so the pinned composer never covers the last thing on Home.
    <div className="space-y-5 pb-24">
      <RealtimeRefresh table="mood_signals" coupleId={me.coupleId} />
      <RealtimeRefresh table="nudges" coupleId={me.coupleId} />
      <InstallPrompt variant="banner" />

      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted flex items-center gap-2 min-w-0">
          <span className="truncate">{greeting()}{me.displayName ? `, ${me.displayName}` : ""}</span>
          <StreakLine days={streak} className="before:content-['·'] before:mr-2 shrink-0" />
        </p>
        <div className="flex items-center shrink-0">
          <a href="#spaces" className="btn btn-ghost text-sm">All spaces</a>
          <CustomizeHome />
        </div>
      </div>

      <HomeSectionGate name="now">
        <NowStatus {...who} />
      </HomeSectionGate>
      <HomeSectionGate name="nudge">
        <ReconnectNudge {...who} />
      </HomeSectionGate>
      <HomeSectionGate name="onThisDay">
        <OnThisDay {...who} />
      </HomeSectionGate>
      <HomeSectionGate name="firstWeek">
        <FirstWeek done={firstWeek} />
      </HomeSectionGate>

      <HomeSectionGate name="history">
        <HomeHistory items={shown} partnerName={partnerName}>
          {partnerHeavyDay && card.kind !== "heavy" && (
            <Link href="/pulse" className="bubble bubble-them">
              {partnerName} is having a heavy day{partnerMoodEmoji ? ` ${partnerMoodEmoji}` : ""}.
            </Link>
          )}
          {/* The one thing Tether has to say today, under the newest message. */}
          <div className="card p-4 mt-2 space-y-2.5">
            <p className="label !mb-0">Tether</p>
            <h1 className="display text-[1.4rem]">{card.headline}</h1>
            <p className="text-muted text-[15px] leading-snug">{card.subtext}</p>
            <Link href={card.href} className="btn btn-primary w-full gap-2">
              <HeroIcon size={16} aria-hidden /> {card.cta}
            </Link>
          </div>
          <p className="day-mark">
            <Link href="/memories" className="hover:text-ink">{memoriesCount ?? 0} memories kept</Link>
            {" · "}
            <Link href="/bucket-list" className="hover:text-ink">{bucketOpen ?? 0} open dreams</Link>
          </p>
        </HomeHistory>
      </HomeSectionGate>

      <HomeSectionGate name="spaces">
        <section id="spaces" className="space-y-3 scroll-mt-24">
          <h2 className="h2">All spaces</h2>
          <ModuleDirectory latest={latest} />
        </section>
      </HomeSectionGate>

      <HomeComposer partnerName={partnerName} />
    </div>
  );
}

type Anniv = { name: string; on_date: string; recurring: boolean };
type Card = { kind: "anniversary" | "heavy" | "pulses" | "prompt" | "gratitude" | "waiting"; Icon: LucideIcon; headline: string; subtext: string; cta: string; href: string };

function pickToday(input: {
  unreadPulses: number; youAnswered: boolean; journalAnswered: number;
  annivs: Anniv[]; partnerName: string; partnerHeavyDay: boolean; partnerMoodEmoji: string | null;
}): Card {
  const today = new Date();
  const todayMD = `${today.getMonth() + 1}-${today.getDate()}`;
  const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const upcoming = input.annivs
    .map((a) => {
      const [, m, d] = a.on_date.split("-").map(Number);
      const md = `${m}-${d}`;
      let occurs = new Date(today.getFullYear(), m! - 1, d!);
      let days = Math.round((occurs.getTime() - startToday) / 86_400_000);
      if (days < 0 && a.recurring) { occurs = new Date(today.getFullYear() + 1, m! - 1, d!); days = Math.round((occurs.getTime() - startToday) / 86_400_000); }
      return { name: a.name, days, md };
    })
    .filter((a) => a.days >= 0)
    .sort((a, b) => a.days - b.days);

  const todays = upcoming.filter((a) => a.md === todayMD);
  if (todays.length > 0) return { kind: "anniversary", Icon: Compass, headline: `It's ${todays[0]!.name}.`, subtext: "Today is the day. Make it count.", cta: "Open Anniversaries", href: "/anniversaries" };
  if (input.partnerHeavyDay) return { kind: "heavy", Icon: HeartPulse, headline: `${input.partnerName} is having a heavy day.`, subtext: input.partnerMoodEmoji ? `Feeling ${input.partnerMoodEmoji} today. A pulse might help — no pressure to fix it.` : "A pulse might help — no pressure to fix it.", cta: "Send a pulse", href: "/pulse" };
  if (input.unreadPulses > 0) return { kind: "pulses", Icon: HeartPulse, headline: `${input.partnerName} sent ${input.unreadPulses} pulse${input.unreadPulses > 1 ? "s" : ""}.`, subtext: "Open Pulse to see and reply.", cta: "View pulses", href: "/pulse" };
  if (!input.youAnswered) return { kind: "prompt", Icon: NotebookPen, headline: "Today's prompt is waiting.", subtext: input.journalAnswered === 1 ? `${input.partnerName} already answered. Your turn.` : "Both of you answer, then it's revealed together.", cta: "Answer the prompt", href: "/journal" };
  if (input.journalAnswered === 2) {
    const soon = upcoming.find((a) => a.days <= 7);
    if (soon) return { kind: "anniversary", Icon: Compass, headline: `${soon.name} in ${soon.days} day${soon.days === 1 ? "" : "s"}.`, subtext: "Plan something small. They'll remember.", cta: "Open Anniversaries", href: "/anniversaries" };
    return { kind: "gratitude", Icon: Sprout, headline: "Plant a leaf?", subtext: "Both of you answered today's prompt. Round out the day with a small gratitude.", cta: "Open Gratitude Tree", href: "/gratitude" };
  }
  return { kind: "waiting", Icon: Mail, headline: `Waiting on ${input.partnerName}.`, subtext: "Your answer is locked in. Drop a memory or send a pulse while you wait.", cta: "Send a pulse", href: "/pulse" };
}
