"use client";

import { useEffect, useRef, useState } from "react";
import { Copy, Play } from "lucide-react";

// A "3D check" under Me, for diagnosing 3D screens on a device we can't test
// directly (an iPhone, say). It runs only when asked: collects what the device
// reports, draws one plain spinning cube through the same code path every 3D
// screen uses, and produces a short text report to copy and paste.
//
// Nothing personal goes in the report: no names, no data, only device and
// renderer details.

type Line = [label: string, value: string];

const BUILD = process.env.NEXT_PUBLIC_BUILD_SHA ?? "local";

function glInfo(): Line[] {
  const out: Line[] = [];
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2") as WebGL2RenderingContext | null;
    out.push(["WebGL 2", gl ? "yes" : "NO"]);
    if (gl) {
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      out.push(["GPU", String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER))]);
      out.push(["Max texture", String(gl.getParameter(gl.MAX_TEXTURE_SIZE))]);
      // Clear to a known colour and read it back: proves the GPU can draw at
      // all, independent of three.js.
      c.width = c.height = 4;
      gl.viewport(0, 0, 4, 4);
      gl.clearColor(1, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const px = new Uint8Array(4);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      out.push(["Raw draw test", px[0]! > 200 && px[1]! < 50 ? "ok" : `FAILED (${Array.from(px).join(",")})`]);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
  } catch (e) {
    out.push(["WebGL 2", `error: ${e instanceof Error ? e.message : String(e)}`]);
  }
  return out;
}

export default function ThreeDiagnostics() {
  const hostRef = useRef<HTMLDivElement>(null);
  const unmountRef = useRef<(() => void) | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [running, setRunning] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => () => unmountRef.current?.(), []);

  async function run() {
    unmountRef.current?.();
    unmountRef.current = null;
    setRunning(true);
    setCopied(false);
    const add = (l: Line) => setLines((prev) => [...prev, l]);
    setLines([]);

    const errors: string[] = [];
    const onErr = (e: ErrorEvent) => errors.push(e.message);
    const onRej = (e: PromiseRejectionEvent) => errors.push(String((e.reason as Error)?.message ?? e.reason));
    window.addEventListener("error", onErr);
    window.addEventListener("unhandledrejection", onRej);

    const nav = navigator as Navigator & { gpu?: unknown; standalone?: boolean };
    add(["App version", BUILD.slice(0, 7)]);
    add(["Device", navigator.userAgent.replace(/^Mozilla\/5\.0 /, "").slice(0, 140)]);
    add(["Installed app", nav.standalone || window.matchMedia("(display-mode: standalone)").matches ? "yes" : "no"]);
    add(["Screen", `${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio}x`]);
    add(["Reduce motion", window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "on" : "off"]);
    add(["WebGPU offered", nav.gpu ? "yes" : "no"]);
    try {
      add(["WebGPU switch", localStorage.getItem("tether:webgpu") === "on" ? "ON" : "off"]);
    } catch {
      add(["WebGPU switch", "storage blocked"]);
    }
    for (const l of glInfo()) add(l);

    try {
      const keys = "caches" in window ? await caches.keys() : [];
      add(["Offline cache", keys.join(", ") || "none"]);
      add(["Service worker", navigator.serviceWorker?.controller ? "active" : "none"]);
    } catch {
      add(["Offline cache", "unreadable"]);
    }

    try {
      const t0 = performance.now();
      const r = await fetch("/models/memory-jar.glb", { cache: "no-store" });
      const size = (await r.arrayBuffer()).byteLength;
      // A redirect to the login page also answers 200, so the type and size
      // are what show whether the real model arrived (about 113 KB).
      const type = (r.headers.get("content-type") ?? "?").split(";")[0];
      add(["Jar model", `${r.status} · ${type} · ${Math.round(size / 1024)} KB · ${Math.round(performance.now() - t0)} ms${r.redirected ? " · REDIRECTED" : ""}`]);
    } catch (e) {
      add(["Jar model", `failed: ${e instanceof Error ? e.message : String(e)}`]);
    }

    // The same path every 3D screen uses.
    const host = hostRef.current;
    if (!host) return;
    const t0 = performance.now();
    try {
      const [THREE, { mountStage }] = await Promise.all([import("three"), import("@/lib/three/stage")]);
      add(["three.js", `r${THREE.REVISION} loaded`]);
      await new Promise<void>((resolve) => {
        let settled = false;
        const settle = (l: Line) => {
          if (settled) return;
          settled = true;
          add(l);
          resolve();
        };
        unmountRef.current = mountStage(
          host,
          (stage) => {
            stage.camera.position.set(0, 0, 4);
            stage.scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 2));
            const cube = new THREE.Mesh(
              new THREE.BoxGeometry(1.2, 1.2, 1.2),
              new THREE.MeshStandardMaterial({ color: stage.theme.prim }),
            );
            cube.rotation.set(0.5, 0.6, 0);
            stage.scene.add(cube);
            return {
              tick: (dt) => {
                cube.rotation.y += dt * 0.8;
              },
            };
          },
          {
            onReady: (kind) => settle(["Test scene", `${kind} · started in ${Math.round(performance.now() - t0)} ms`]),
            onFail: (reason) => settle(["Test scene", `FAILED: ${reason}`]),
          },
        );
        setTimeout(() => settle(["Test scene", "no answer after 12 s"]), 12_000);
      });
    } catch (e) {
      add(["Test scene", `error: ${e instanceof Error ? e.message : String(e)}`]);
    }

    await new Promise((r) => setTimeout(r, 800));
    window.removeEventListener("error", onErr);
    window.removeEventListener("unhandledrejection", onRej);
    add(["Errors", errors.length ? errors.slice(0, 4).join(" | ").slice(0, 300) : "none"]);
    setRunning(false);
  }

  const report = lines.map(([k, v]) => `${k}: ${v}`).join("\n");

  return (
    <div className="space-y-3">
      <p className="muted">
        If a 3D screen stays blank, run this and send the report. It shares only device and graphics details.
      </p>
      <div
        ref={hostRef}
        className={`relative h-40 rounded-xl2 border border-line bg-bg overflow-hidden ${lines.length ? "" : "hidden"}`}
        aria-label="Test scene: a spinning cube should appear here"
        role="img"
      />
      {lines.length > 0 && (
        <p className="text-sm font-semibold">Do you see a spinning cube in the box above? Mention it in your message.</p>
      )}
      {lines.length > 0 && (
        <pre className="text-xs whitespace-pre-wrap break-words bg-panel2 rounded-xl2 p-3 font-mono" aria-live="polite">
          {report}
        </pre>
      )}
      <div className="flex gap-2 flex-wrap">
        <button type="button" className="btn gap-2" onClick={run} disabled={running}>
          <Play size={15} aria-hidden /> {running ? "Checking…" : lines.length ? "Run again" : "Run 3D check"}
        </button>
        {lines.length > 0 && !running && (
          <button
            type="button"
            className="btn gap-2"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(report);
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
          >
            <Copy size={15} aria-hidden /> {copied ? "Copied" : "Copy report"}
          </button>
        )}
      </div>
    </div>
  );
}
