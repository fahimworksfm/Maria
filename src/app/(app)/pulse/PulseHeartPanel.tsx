"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { tap } from "@/lib/haptic";
import { emitPulse, PULSE_EVENT, type PulseFrom } from "./pulseEvent";

// three.js loads only on this screen, after the page has appeared.
const PulseHeart = dynamic(() => import("./PulseHeart"), {
  ssr: false,
  loading: () => <div className="h-[180px]" aria-hidden />,
});

/**
 * The heart plus its caption, wired to live pulses: your partner's arrive over
 * Realtime and make it beat (and buzz, where the phone supports it).
 */
export default function PulseHeartPanel({
  meId,
  partnerName,
  unread,
}: {
  meId: string | null;
  partnerName: string;
  unread: number;
}) {
  const [caption, setCaption] = useState(`${partnerName}'s pulse arrives here`);
  const reset = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Caption follows the beats, for sighted and screen-reader users alike.
  useEffect(() => {
    const onPulse = (e: Event) => {
      const from: PulseFrom = (e as CustomEvent<{ from?: PulseFrom }>).detail?.from === "partner" ? "partner" : "me";
      setCaption(from === "partner" ? `${partnerName} sent a pulse` : "Your pulse is on its way");
      if (reset.current) clearTimeout(reset.current);
      reset.current = setTimeout(() => setCaption(`${partnerName}'s pulse arrives here`), 6000);
    };
    window.addEventListener(PULSE_EVENT, onPulse);
    return () => {
      window.removeEventListener(PULSE_EVENT, onPulse);
      if (reset.current) clearTimeout(reset.current);
    };
  }, [partnerName]);

  // Live: a new pulse addressed to me. RLS limits what Realtime delivers to
  // rows this user may read, same as the rest of the app's live updates.
  useEffect(() => {
    if (!meId) return;
    const supabase = supabaseBrowser();
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.access_token) await supabase.realtime.setAuth(session.access_token);
      if (!active) return;
      channel = supabase
        .channel(`pulse-heart:${meId}`)
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "nudges", filter: `to_user=eq.${meId}` },
          (payload) => {
            const row = payload.new as { from_user?: string } | null;
            if (row?.from_user === meId) return;
            emitPulse("partner");
            tap([60, 80, 60]);
          },
        )
        .subscribe();
    })();
    return () => {
      active = false;
      if (channel) supabase.removeChannel(channel);
    };
  }, [meId]);

  return (
    <section className="flex flex-col items-center gap-1" aria-label="Pulse heart">
      <PulseHeart unread={unread} />
      <p className="stamp text-center" aria-live="polite">{caption}</p>
    </section>
  );
}
