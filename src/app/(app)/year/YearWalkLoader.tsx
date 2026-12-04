"use client";

import dynamic from "next/dynamic";
import type { Print } from "./YearWalk";

// three.js only downloads on this page, and only in the browser.
const YearWalk = dynamic(() => import("./YearWalk"), {
  ssr: false,
  loading: () => <div className="h-[340px] w-full rounded-xl3 border border-line bg-panel2 motion-safe:animate-pulse" aria-hidden />,
});

export default function YearWalkLoader({ prints }: { prints: Print[] }) {
  return <YearWalk prints={prints} />;
}
