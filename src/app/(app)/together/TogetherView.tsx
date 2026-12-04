"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { MapPin, Plane, Heart, Moon } from "lucide-react";
import SubmitButton from "@/components/SubmitButton";
import { tempIn, type TempUnit, type Weather } from "@/lib/weather";

// MapLibre is ~270KB gzipped, so it loads only when there is actually a globe
// to draw — the same treatment PlacesMap gets.
const TogetherGlobe = dynamic(() => import("./TogetherGlobe"), { ssr: false });
import {
  DEFAULT_RHYTHM, type Rhythm, inferStatus, bothFreeHint, haversineMiles,
  activeNow, lastSeenLabel, countdownTo, clockLabel, utcToZonedInput,
} from "@/lib/presence";

export type Person = {
  userId: string;
  name: string | null;
  city: string | null;
  lat: number | null;
  lng: number | null;
  timezone: string | null;
  wakeHour: number | null;
  sleepHour: number | null;
  workStartHour: number | null;
  workEndHour: number | null;
  lastActiveAt: string | null;
};

type Action = (formData: FormData) => Promise<void>;

function rhythmOf(p: Person): Rhythm {
  return {
    timezone: p.timezone || DEFAULT_RHYTHM.timezone,
    wakeHour: p.wakeHour ?? DEFAULT_RHYTHM.wakeHour,
    sleepHour: p.sleepHour ?? DEFAULT_RHYTHM.sleepHour,
    workStartHour: p.workStartHour ?? DEFAULT_RHYTHM.workStartHour,
    workEndHour: p.workEndHour ?? DEFAULT_RHYTHM.workEndHour,
  };
}

const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "am" : "pm"}`;
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const TZS = ["America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Phoenix", "Europe/London"];

export default function TogetherView({
  me, partner, nextVisit, weather, tempUnit, saveVisit, saveRhythm, calendar,
}: {
  me: Person;
  partner: Person | null;
  nextVisit: { at: string | null; label: string | null; traveler: string | null };
  weather: { me: Weather | null; partner: Weather | null };
  // The viewer's unit: both cards are shown in it, wherever each person lives.
  tempUnit: TempUnit;
  saveVisit: Action;
  saveRhythm: Action;
  /** The shared 7-day strip, rendered by the page (absent until its table exists). */
  calendar?: React.ReactNode;
}) {
  const [now, setNow] = useState<Date>(() => new Date());
  const [activity, setActivity] = useState({ me: me.lastActiveAt, partner: partner?.lastActiveAt ?? null });

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const r = await fetch("/api/presence");
        if (!r.ok) return;
        const j = (await r.json()) as { me: string | null; partner: string | null };
        if (alive) setActivity({ me: j.me ?? null, partner: j.partner ?? null });
      } catch {
        /* ignore */
      }
    };
    const id = window.setInterval(poll, 45_000);
    return () => { alive = false; window.clearInterval(id); };
  }, []);

  const myRhythm = rhythmOf(me);
  const myName = me.name ?? "You";
  const partnerName = partner?.name ?? "Your partner";

  const distance =
    me.lat != null && me.lng != null && partner?.lat != null && partner?.lng != null
      ? Math.round(haversineMiles(me.lat, me.lng, partner.lat, partner.lng))
      : null;

  const cd = countdownTo(nextVisit.at, now);

  // When the day count drops (midnight), the number gives one small tick.
  // Keyed so the animation replays; never on first render.
  const lastDays = useRef<number | null>(null);
  const [tick, setTick] = useState(0);
  const daysLeft = cd && !cd.done ? cd.days : null;
  useEffect(() => {
    if (daysLeft == null) return;
    if (lastDays.current != null && daysLeft !== lastDays.current) setTick((n) => n + 1);
    lastDays.current = daysLeft;
  }, [daysLeft]);
  const hint = partner ? bothFreeHint(now, myRhythm, rhythmOf(partner)) : null;

  const travelerLine = (() => {
    if (!nextVisit.traveler || !partner) return null;
    if (nextVisit.traveler === me.userId) return `You're heading to ${partner.city ?? partnerName}`;
    if (nextVisit.traveler === partner.userId) return `${partnerName} is coming to ${me.city ?? "you"}`;
    return null;
  })();

  // How far through the wait the arc on the globe is drawn: nothing two months
  // out or more, the whole way on the day. (Only the visit date is stored, not
  // when it was set, so the wait is measured against that fixed window.)
  const WAIT_WINDOW_MS = 60 * 86_400_000;
  const visitProgress = nextVisit.at
    ? Math.max(0, Math.min(1, 1 - (new Date(nextVisit.at).getTime() - now.getTime()) / WAIT_WINDOW_MS))
    : 0;

  const globePoints =
    me.lat != null && me.lng != null && partner?.lat != null && partner.lng != null
      ? { me: { name: myName, lat: me.lat, lng: me.lng }, partner: { name: partnerName, lat: partner.lat, lng: partner.lng } }
      : null;

  return (
    <div className="space-y-5">
      {/* Where each of you is right now: yours on the right in the accent,
          theirs on the left in grey, like the two sides of the thread. */}
      <section className="thread">
        {distance != null ? (
          <p className="day-mark flex items-center gap-1.5">
            <MapPin size={13} aria-hidden />
            {me.city ?? "You"} and {partner?.city ?? partnerName} · <span className="text-ink font-semibold">{distance.toLocaleString()} miles apart</span>
          </p>
        ) : (
          <p className="day-mark text-center">Set both your cities below to see the distance between you.</p>
        )}
        <div className={`grid gap-2.5 ${partner ? "grid-cols-2" : "grid-cols-1"}`}>
          {partner && <PersonCard person={partner} rhythm={rhythmOf(partner)} now={now} lastActive={activity.partner} labelOverride={partnerName} weather={weather.partner} tempUnit={tempUnit} />}
          <PersonCard person={me} rhythm={myRhythm} now={now} lastActive={activity.me} labelOverride={myName} weather={weather.me} tempUnit={tempUnit} isMe />
        </div>
        {!partner && <p className="muted text-center">{partnerName} hasn&apos;t joined yet — presence will light up once they&apos;re in.</p>}
      </section>

      <style>{`@media (prefers-reduced-motion: no-preference) {
        .day-tick { animation: day-tick 0.7s cubic-bezier(0.3, 1.4, 0.5, 1) both; }
        @keyframes day-tick { 0% { transform: translateY(-12px) scale(0.92); opacity: 0.2; } 60% { transform: translateY(2px) scale(1.04); opacity: 1; } 100% { transform: none; } }
      }`}</style>
      {/* The countdown: one big number, the rest in a line beneath it. */}
      <section className="card p-5 space-y-4">
        {cd && !cd.done ? (
          <div className="space-y-2">
            <p className="label !mb-0">Next visit{nextVisit.label ? ` · ${nextVisit.label}` : ""}</p>
            <div className="flex items-baseline gap-2.5" suppressHydrationWarning>
              <span key={tick} className={`display text-[5.5rem] leading-[0.9] tabular-nums tracking-[-0.04em] inline-block ${tick ? "day-tick" : ""}`}>{cd.days}</span>
              <span className="font-semibold text-lg leading-tight">{cd.days === 1 ? "day" : "days"} until you&apos;re together</span>
            </div>
            <p className="muted tabular-nums" suppressHydrationWarning>
              {String(cd.hours).padStart(2, "0")}h {String(cd.mins).padStart(2, "0")}m {String(cd.secs).padStart(2, "0")}s
            </p>
            {travelerLine && <p className="text-[15px] flex items-center gap-1.5"><Plane size={14} className="text-accentInk" aria-hidden /> {travelerLine}</p>}
          </div>
        ) : cd?.done ? (
          <p className="display text-3xl">You&apos;re together right now.</p>
        ) : (
          <p className="muted">No visit on the calendar yet — add one below and watch it count down.</p>
        )}
        {globePoints && <TogetherGlobe me={globePoints.me} partner={globePoints.partner} progress={visitProgress} now={now.getTime()} />}
      </section>

      {hint && <p className="card px-4 py-3 text-[15px] leading-snug">{hint}</p>}

      {partner && (
        <Link href="/pulse" className="btn btn-primary w-full gap-2">
          <Heart size={16} fill="currentColor" aria-hidden /> Send {partnerName} a pulse
        </Link>
      )}

      {calendar}

      {/* Setup — one-time; the rest runs itself */}
      <details className="card p-4">
        <summary className="cursor-pointer font-semibold">Next visit</summary>
        <form action={saveVisit} className="space-y-3 mt-3">
          <input type="hidden" name="tz" value={myRhythm.timezone} />
          <div>
            <label className="label">When</label>
            <input className="input" type="datetime-local" name="at" defaultValue={utcToZonedInput(nextVisit.at, myRhythm.timezone)} />
          </div>
          <div>
            <label className="label">What to call it</label>
            <input className="input" name="label" defaultValue={nextVisit.label ?? ""} placeholder="e.g. Maria's visit, our weekend" />
          </div>
          {partner && (
            <div>
              <label className="label">Who's traveling</label>
              <select className="input" name="traveler" defaultValue={nextVisit.traveler ?? ""}>
                <option value="">—</option>
                <option value={me.userId}>You visit {partnerName}</option>
                <option value={partner.userId}>{partnerName} visits you</option>
              </select>
            </div>
          )}
          <SubmitButton className="btn btn-primary w-full">Save visit</SubmitButton>
        </form>
      </details>

      <details className="card p-4">
        <summary className="cursor-pointer font-semibold flex items-center gap-2"><Moon size={15} aria-hidden /> Your city & daily rhythm</summary>
        <p className="muted text-xs mt-2">Set once. We use it to show whether it&apos;s a good time to reach out — no daily check-ins.</p>
        <form action={saveRhythm} className="space-y-3 mt-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="rhythm-city">Your city</label>
              <input id="rhythm-city" className="input" name="city" defaultValue={me.city ?? ""} placeholder="e.g. Lisbon" autoComplete="address-level2" />
            </div>
            <TimezoneField saved={me.timezone} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <HourSelect name="wake_hour" label="Usually wake" value={me.wakeHour ?? DEFAULT_RHYTHM.wakeHour} />
            <HourSelect name="sleep_hour" label="Usually sleep" value={me.sleepHour ?? DEFAULT_RHYTHM.sleepHour} />
            <HourSelect name="work_start_hour" label="Work starts" value={me.workStartHour ?? DEFAULT_RHYTHM.workStartHour} allowNone />
            <HourSelect name="work_end_hour" label="Work ends" value={me.workEndHour ?? DEFAULT_RHYTHM.workEndHour} allowNone />
          </div>
          <SubmitButton className="btn btn-primary w-full">Save rhythm</SubmitButton>
        </form>
      </details>
    </div>
  );
}

function PersonCard({
  person, rhythm, now, lastActive, labelOverride, weather, tempUnit, isMe,
}: {
  person: Person; rhythm: Rhythm; now: Date; lastActive: string | null; labelOverride: string;
  weather: Weather | null; tempUnit: TempUnit; isMe?: boolean;
}) {
  const status = inferStatus(now, rhythm);
  const online = activeNow(lastActive, now);
  const configured = person.timezone != null;
  // Your own card sits on the accent, so its secondary text can't use the grey
  // meant for the light ground.
  const soft = isMe ? "opacity-85" : "text-muted";
  return (
    <div className={`bubble !max-w-none !self-stretch space-y-1 ${isMe ? "bubble-me" : "bubble-them"}`}>
      <div className="flex items-center gap-2">
        <span className="text-[13px] font-semibold truncate">{isMe ? "You" : labelOverride}</span>
        {online && <span className="relative inline-flex shrink-0"><span className="absolute inline-flex h-2 w-2 rounded-full bg-emerald-400 opacity-75 animate-ping" /><span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" /></span>}
      </div>
      <div className="text-[1.7rem] font-bold leading-none tracking-[-0.02em] tabular-nums" suppressHydrationWarning>
        {clockLabel(now, rhythm.timezone)}
      </div>
      <div className="flex items-baseline gap-1.5 text-[15px] leading-tight" suppressHydrationWarning>
        <span aria-hidden>{status.emoji}</span>
        <span>{status.label}</span>
      </div>
      <p className={`text-[13px] ${soft}`} suppressHydrationWarning>
        {person.city ?? ""}
        {weather && (
          <>
            {person.city ? " · " : ""}
            <span aria-label={`${weather.label}, ${tempIn(weather.tempF, tempUnit)} degrees ${tempUnit === "C" ? "Celsius" : "Fahrenheit"}`}>
              <span aria-hidden>{weather.emoji}</span> {tempIn(weather.tempF, tempUnit)}°{tempUnit}
            </span>
          </>
        )}
        {!configured && !isMe ? " · typical hours" : ""}
      </p>
      <p className={`text-xs ${soft}`} suppressHydrationWarning>
        {online ? "Here now" : lastSeenLabel(lastActive, now)}
      </p>
    </div>
  );
}

// The timezone picker. Starts with a short list so it renders on the server,
// then swaps in every zone the device knows about. With nothing saved it
// preselects the device's own zone, which is right far more often than a
// fixed default.
function TimezoneField({ saved }: { saved: string | null }) {
  const [zones, setZones] = useState<string[]>(() => (saved && !TZS.includes(saved) ? [saved, ...TZS] : TZS));
  const [value, setValue] = useState<string>(saved ?? DEFAULT_RHYTHM.timezone);
  const [device, setDevice] = useState<string | null>(null);

  useEffect(() => {
    let dev: string | null = null;
    try {
      dev = Intl.DateTimeFormat().resolvedOptions().timeZone || null;
    } catch {
      dev = null;
    }
    let all: string[] = TZS;
    try {
      const supported = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone");
      if (supported && supported.length > 0) all = supported;
    } catch {
      all = TZS;
    }
    // Keep the saved and device zones selectable even if the list lacks them.
    const extra = [saved, dev].filter((z): z is string => Boolean(z) && !all.includes(z as string));
    setZones([...extra, ...all]);
    setDevice(dev);
    if (!saved && dev) setValue(dev);
  }, [saved]);

  return (
    <div>
      <label className="label" htmlFor="rhythm-timezone">Timezone</label>
      <select id="rhythm-timezone" className="input" name="timezone" value={value} onChange={(e) => setValue(e.target.value)}>
        {zones.map((tz) => <option key={tz} value={tz}>{tz.replace(/_/g, " ")}</option>)}
      </select>
      {device && device !== value && (
        <button type="button" className="text-accentInk text-[13px] font-semibold underline underline-offset-2 min-h-[44px] text-left" onClick={() => setValue(device)}>
          Use this device&apos;s timezone
        </button>
      )}
    </div>
  );
}

function HourSelect({ name, label, value, allowNone }: { name: string; label: string; value: number; allowNone?: boolean }) {
  return (
    <div>
      <label className="label">{label}</label>
      <select className="input" name={name} defaultValue={String(value)}>
        {allowNone && <option value="">—</option>}
        {HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
      </select>
    </div>
  );
}
