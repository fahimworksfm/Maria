// Small window events that let Home's client pieces talk without a shared
// context: the composer, the history, the long-press menu and the Customize
// panel each live in their own component.

/** The composer sent a note; the history shows it straight away. */
export const NOTE_SENT = "tether:note-sent";
export type NoteSent = { id: string; message: string | null; at: string };

/** Something asked the composer to take focus (e.g. "Reply"). */
export const COMPOSE_FOCUS = "tether:compose-focus";

/** An item was deleted; the history hides it before the refresh lands. */
export const ITEM_REMOVED = "tether:item-removed";
export type ItemRemoved = { key: string };

/** Home's layout settings changed in the Customize panel. */
export const HOME_LAYOUT_CHANGED = "tether:home-layout-changed";
export const HOME_LAYOUT_KEY = "tether:home-layout";

/** Pinned spaces were reordered in the Customize panel. */
export const PINS_CHANGED = "tether:pins-changed";
export const PIN_KEY = "tether:pinned";

export const HOME_SECTIONS = [
  { key: "now", label: "Now status" },
  { key: "nudge", label: "Reconnect nudge" },
  { key: "onThisDay", label: "On this day" },
  { key: "firstWeek", label: "First-week checklist" },
  { key: "history", label: "History" },
  { key: "spaces", label: "Spaces" },
] as const;
export type HomeSection = (typeof HOME_SECTIONS)[number]["key"];
export type HomeLayout = Record<HomeSection, boolean>;

export const DEFAULT_LAYOUT: HomeLayout = {
  now: true,
  nudge: true,
  onThisDay: true,
  firstWeek: true,
  history: true,
  spaces: true,
};

export function readLayout(): HomeLayout {
  try {
    const raw = window.localStorage.getItem(HOME_LAYOUT_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<HomeLayout>) : {};
    const out = { ...DEFAULT_LAYOUT };
    for (const s of HOME_SECTIONS) if (typeof parsed[s.key] === "boolean") out[s.key] = parsed[s.key]!;
    return out;
  } catch {
    return { ...DEFAULT_LAYOUT };
  }
}

export function writeLayout(layout: HomeLayout) {
  try {
    window.localStorage.setItem(HOME_LAYOUT_KEY, JSON.stringify(layout));
  } catch {
    // Storage blocked: the change applies for this visit only.
  }
  window.dispatchEvent(new Event(HOME_LAYOUT_CHANGED));
}

export function emit<T>(name: string, detail?: T) {
  window.dispatchEvent(new CustomEvent(name, { detail }));
}
