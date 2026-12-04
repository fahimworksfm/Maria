"use client";

import { useEffect, useRef, useState } from "react";
import { mountStage, type MountOptions, type RendererKind, type SceneHandlers, type Stage } from "@/lib/three/stage";

// A box that holds a 3D scene, with the plain version underneath it.
//
// The fallback is real content, not a "your device can't do this" notice: it is
// rendered first, stays for screen readers, and is what people see if the scene
// can't start. Once the scene draws, the fallback is visually hidden but kept in
// the page.
//
// The scene is rebuilt when light/dark mode or the couple theme changes, so its
// colours always match the app.
export default function Scene3D({
  build,
  deps = [],
  className = "",
  label,
  fallback,
  options,
  children,
}: {
  build: (stage: Stage) => SceneHandlers | Promise<SceneHandlers>;
  /** Rebuild the scene when any of these change (its data). */
  deps?: unknown[];
  className?: string;
  /** What the scene shows, for screen readers. */
  label: string;
  /** Plain content shown when 3D isn't available, and kept for screen readers. */
  fallback?: React.ReactNode;
  options?: Omit<MountOptions, "onReady" | "onFail">;
  /** Overlay content drawn above the canvas (buttons, captions). */
  children?: React.ReactNode;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const buildRef = useRef(build);
  buildRef.current = build;
  const [state, setState] = useState<"loading" | RendererKind | "failed">("loading");
  const [themeTick, setThemeTick] = useState(0);

  useEffect(() => {
    const bump = () => setThemeTick((n) => n + 1);
    const ob = new MutationObserver(bump);
    ob.observe(document.documentElement, { attributes: true, attributeFilter: ["data-mode"] });
    const shell = document.getElementById("app-shell");
    if (shell) ob.observe(shell, { attributes: true, attributeFilter: ["style"] });
    return () => ob.disconnect();
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    setState("loading");
    return mountStage(host, (stage) => buildRef.current(stage), {
      ...options,
      onReady: (kind) => setState(kind),
      onFail: () => setState("failed"),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeTick, ...deps]);

  const drawn = state === "webgl" || state === "webgpu";
  return (
    <div className={`relative ${className}`} data-renderer={drawn ? state : undefined}>
      <div
        ref={hostRef}
        role="img"
        aria-label={label}
        className={`absolute inset-0 transition-opacity duration-500 ${drawn ? "opacity-100" : "opacity-0"} ${state === "failed" ? "hidden" : ""}`}
      />
      {fallback && <div className={drawn ? "sr-only" : "relative"}>{fallback}</div>}
      {children}
    </div>
  );
}
