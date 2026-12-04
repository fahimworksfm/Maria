import { DatabaseZap } from "lucide-react";

/** True when a query failed because migration 0015's tables don't exist yet. */
export function tableMissing(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    /does not exist|could not find the table|schema cache/i.test(error.message ?? "")
  );
}

/** Shown instead of a page whose tables haven't been created yet. */
export default function NeedsUpdate({ title, blurb }: { title: string; blurb: string }) {
  return (
    <div className="space-y-6">
      <header>
        <h1 className="h1">{title}</h1>
        <p className="muted">{blurb}</p>
      </header>
      <div className="card p-6 text-center space-y-2">
        <span className="mark-box"><DatabaseZap size={20} aria-hidden /></span>
        <p className="font-bold pt-1">This needs a quick database update.</p>
        <p className="muted">
          Run <code className="font-mono text-[13px]">supabase/migrations/0015_features.sql</code> in the Supabase SQL editor, then reload.
        </p>
      </div>
    </div>
  );
}
