// The beat signal shared by the Pulse heart and everything that sends a pulse.
// Kept in its own file so importing it never pulls three.js into a page.

export type PulseFrom = "me" | "partner";
export const PULSE_EVENT = "tether:pulse";

/** Make the heart beat. `from` is whose pulse it was. Does nothing during SSR. */
export function emitPulse(from: PulseFrom) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(PULSE_EVENT, { detail: { from } }));
}
