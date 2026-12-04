"use client";

import { useState } from "react";
import { CalendarDays, MailOpen } from "lucide-react";
import SubmitButton from "@/components/SubmitButton";

const PRESETS = ["you can't sleep", "you miss me", "you've had a hard day", "you need a laugh", "it's our anniversary"];

function tomorrowUtc(): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

// The writing form. Works as a plain form; the client part only switches
// between "opens on a date" and "open when…" and fills the preset text.
export default function LetterComposer({
  action,
  partnerName,
}: {
  action: (formData: FormData) => Promise<void>;
  partnerName: string;
}) {
  const [mode, setMode] = useState<"date" | "when">("when");
  const [when, setWhen] = useState(PRESETS[0]!);
  const min = tomorrowUtc();

  return (
    <form action={action} className="card p-4 space-y-3" encType="multipart/form-data">
      <h2 className="label !mb-0">Write a letter to {partnerName}</h2>

      <div>
        <label className="label" htmlFor="letter-title">Title</label>
        <input id="letter-title" className="input" name="title" required maxLength={120} placeholder="For the long flight" />
      </div>
      <div>
        <label className="label" htmlFor="letter-body">Letter</label>
        <textarea id="letter-body" className="input" name="body" rows={6} required maxLength={10000} placeholder={`Dear ${partnerName},`} />
      </div>
      <div>
        <label className="label" htmlFor="letter-photo">Photo (optional)</label>
        <input id="letter-photo" className="input" name="photo" type="file" accept="image/*" />
      </div>

      <fieldset className="space-y-2">
        <legend className="label">When can it be opened?</legend>
        <div className="grid grid-cols-2 gap-2">
          <label className={`chip justify-center cursor-pointer ${mode === "when" ? "!border-transparent" : ""}`} style={mode === "when" ? { background: "rgb(var(--c-prim-bg))", color: "rgb(var(--c-prim-fg))" } : undefined}>
            <input type="radio" name="mode" value="when" checked={mode === "when"} onChange={() => setMode("when")} className="sr-only" />
            <MailOpen size={15} aria-hidden /> Open when…
          </label>
          <label className={`chip justify-center cursor-pointer ${mode === "date" ? "!border-transparent" : ""}`} style={mode === "date" ? { background: "rgb(var(--c-prim-bg))", color: "rgb(var(--c-prim-fg))" } : undefined}>
            <input type="radio" name="mode" value="date" checked={mode === "date"} onChange={() => setMode("date")} className="sr-only" />
            <CalendarDays size={15} aria-hidden /> On a date
          </label>
        </div>

        {mode === "when" ? (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  className="chip"
                  aria-pressed={when === p}
                  onClick={() => setWhen(p)}
                  style={when === p ? { borderColor: "rgb(var(--c-prim-bg))", color: "var(--c-accent-ink)" } : undefined}
                >
                  {p}
                </button>
              ))}
            </div>
            <label className="label" htmlFor="letter-when">Open when…</label>
            <input id="letter-when" className="input" name="open_when" value={when} onChange={(e) => setWhen(e.target.value)} maxLength={120} required />
          </div>
        ) : (
          <div>
            <label className="label" htmlFor="letter-date">Opens on</label>
            <input id="letter-date" className="input" name="unlock_on" type="date" min={min} defaultValue={min} required />
          </div>
        )}
      </fieldset>

      <SubmitButton className="btn btn-primary w-full" pendingLabel="Sealing…">Seal and send</SubmitButton>
      <p className="muted text-xs">{partnerName} sees the envelope straight away. The letter itself stays sealed until it can be opened.</p>
    </form>
  );
}
