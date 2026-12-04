"use client";

// Shared groundwork for every 3D scene in the app.
//
// One job: give a scene a renderer and a well-behaved loop, so each scene only
// has to describe what it draws. Every scene gets the same phone manners:
//
// - WebGL by default: it is the path verified end to end. WebGPU is opt-in for
//   testing (see WEBGPU_FLAG); on a real phone it reported success and drew
//   nothing, and these scenes gain nothing visible from it. Its build is only
//   downloaded when the flag is on.
// - The loop stops while the scene is off screen or the app is in the
//   background, and runs at a gentle rate with "reduce motion" on.
// - If the graphics chip resets or a renderer can't be created, the scene
//   reports failure so the caller can show its plain fallback.
//
// RULE for scenes: use three.js's built-in materials only (MeshStandardMaterial,
// MeshPhysicalMaterial, MeshBasicMaterial, SpriteMaterial, PointsMaterial,
// LineBasicMaterial…). Hand-written GLSL (ShaderMaterial / RawShaderMaterial)
// only works on WebGL and silently draws nothing under WebGPU.

import * as THREE from "three";

export type RendererKind = "webgpu" | "webgl";

/**
 * Turn WebGPU on for this device only, for testing:
 *   localStorage.setItem("tether:webgpu", "on")   then reload
 * Remove the key to go back to WebGL.
 */
export const WEBGPU_FLAG = "tether:webgpu";

function webgpuOptedIn(): boolean {
  try {
    return window.localStorage.getItem(WEBGPU_FLAG) === "on";
  } catch {
    return false;
  }
}

/** A scene that hasn't drawn by then shows its plain fallback instead. */
const START_TIMEOUT_MS = 10_000;

/** The renderer surface scenes are allowed to use; both renderers provide it. */
export type StageRenderer = {
  domElement: HTMLCanvasElement;
  setPixelRatio(r: number): void;
  setSize(w: number, h: number, updateStyle?: boolean): void;
  setClearColor(c: THREE.ColorRepresentation, alpha?: number): void;
  render(scene: THREE.Object3D, camera: THREE.Camera): unknown;
  dispose(): void;
  toneMapping: THREE.ToneMapping;
  outputColorSpace: string;
};

export type Stage = {
  renderer: StageRenderer;
  kind: RendererKind;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** Current size of the host in CSS pixels. */
  size: { width: number; height: number };
  /** True when the person asked their device to reduce motion. */
  calm: boolean;
  /** Light or dark, read from the app's theme. */
  dark: boolean;
  /** The app's theme colours, read from its CSS variables. */
  theme: StageTheme;
};

export type StageTheme = {
  surface: THREE.Color;
  panel: THREE.Color;
  ink: THREE.Color;
  muted: THREE.Color;
  /** Your accent: the deep colour of your bubbles. */
  prim: THREE.Color;
  /** The bright couple accent. */
  accent: THREE.Color;
  accent2: THREE.Color;
};

export type SceneHandlers = {
  /** Called every frame while visible. `dt` and `t` are in seconds. */
  tick?: (dt: number, t: number) => void;
  /** Called after the host is resized; the camera aspect is already updated. */
  resize?: (width: number, height: number) => void;
  /** Free anything the scene created that isn't in the scene graph. */
  dispose?: () => void;
};

export type MountOptions = {
  /** Field of view and camera distance, before the scene moves it. */
  fov?: number;
  /** Transparent canvas, so the page shows through. Default true. */
  transparent?: boolean;
  /** Frames per second ceiling. Default 60; 24 with reduce-motion. */
  maxFps?: number;
  /** Force WebGL even where WebGPU exists (debugging, or a scene that needs it). */
  forceWebGL?: boolean;
  /** Called once, with which renderer was chosen. */
  onReady?: (kind: RendererKind) => void;
  /** Called if no renderer could be created or the GPU context was lost. */
  onFail?: (reason: string) => void;
};

function cssColor(name: string, fallback: string): THREE.Color {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  // The app stores colours as space-separated RGB channels: "75 63 228".
  const ch = raw.split(/\s+/).map(Number);
  if (ch.length === 3 && ch.every((n) => Number.isFinite(n))) {
    return new THREE.Color(ch[0]! / 255, ch[1]! / 255, ch[2]! / 255).convertSRGBToLinear();
  }
  return new THREE.Color(fallback).convertSRGBToLinear();
}

/** The theme at this moment; the couple accent lives on the app shell. */
export function readTheme(from: Element = document.getElementById("app-shell") ?? document.documentElement): StageTheme {
  const get = (name: string, fallback: string) => {
    const raw = getComputedStyle(from).getPropertyValue(name).trim();
    const ch = raw.split(/\s+/).map(Number);
    if (ch.length === 3 && ch.every((n) => Number.isFinite(n))) {
      return new THREE.Color(ch[0]! / 255, ch[1]! / 255, ch[2]! / 255).convertSRGBToLinear();
    }
    return cssColor(name, fallback);
  };
  return {
    surface: get("--c-surface", "#f7f8fa"),
    panel: get("--c-panel", "#ffffff"),
    ink: get("--c-ink", "#15171c"),
    muted: get("--c-muted", "#5a6170"),
    prim: get("--c-prim-bg", "#4b3fe4"),
    accent: get("--accent", "#6c63ff"),
    accent2: get("--accent-2", "#8e86f0"),
  };
}

export const isDark = () => document.documentElement.getAttribute("data-mode") === "dark";
export const prefersCalm = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

async function webgpuUsable(): Promise<boolean> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (!gpu) return false;
  try {
    return Boolean(await gpu.requestAdapter());
  } catch {
    return false;
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("Timed out starting 3D")), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

async function createRenderer(transparent: boolean, forceWebGL: boolean): Promise<{ renderer: StageRenderer; kind: RendererKind }> {
  if (!forceWebGL && webgpuOptedIn() && (await webgpuUsable())) {
    try {
      const { WebGPURenderer } = await import("three/webgpu");
      const r = new WebGPURenderer({ antialias: true, alpha: transparent, powerPreference: "low-power" });
      await withTimeout(r.init(), START_TIMEOUT_MS / 2);
      return { renderer: r as unknown as StageRenderer, kind: "webgpu" };
    } catch {
      // Fall through to WebGL: an adapter can exist and still refuse a device.
    }
  }
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: transparent, powerPreference: "low-power" });
  return { renderer: r as unknown as StageRenderer, kind: "webgl" };
}

/**
 * Mount a 3D scene into `host`. `build` receives the stage and adds its objects
 * to `stage.scene`; it returns the scene's handlers. Returns an unmount
 * function that stops the loop and frees GPU memory.
 */
export function mountStage(
  host: HTMLElement,
  build: (stage: Stage) => SceneHandlers | Promise<SceneHandlers>,
  options: MountOptions = {},
): () => void {
  const { fov = 40, transparent = true, forceWebGL = false, onReady, onFail } = options;
  let disposed = false;
  let cleanup: (() => void) | null = null;

  (async () => {
    let created: { renderer: StageRenderer; kind: RendererKind };
    try {
      created = await createRenderer(transparent, forceWebGL);
    } catch (e) {
      onFail?.(e instanceof Error ? e.message : "No 3D support");
      return;
    }
    if (disposed) {
      created.renderer.dispose();
      return;
    }
    const { renderer, kind } = created;
    const calm = prefersCalm();
    const maxFps = options.maxFps ?? (calm ? 24 : 60);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    if (transparent) renderer.setClearColor(0x000000, 0);
    const canvas = renderer.domElement;
    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.touchAction = "pan-y";
    host.appendChild(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(fov, 1, 0.05, 200);
    const size = { width: host.clientWidth || 1, height: host.clientHeight || 1 };
    const stage: Stage = { renderer, kind, scene, camera, size, calm, dark: isDark(), theme: readTheme() };

    let handlers: SceneHandlers;
    try {
      handlers = await withTimeout(Promise.resolve(build(stage)), START_TIMEOUT_MS);
    } catch (e) {
      renderer.dispose();
      canvas.remove();
      onFail?.(e instanceof Error ? e.message : "Scene failed to build");
      return;
    }
    if (disposed) {
      handlers.dispose?.();
      disposeScene(scene);
      renderer.dispose();
      canvas.remove();
      return;
    }

    const applySize = () => {
      const w = Math.max(1, host.clientWidth);
      const h = Math.max(1, host.clientHeight);
      size.width = w;
      size.height = h;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      handlers.resize?.(w, h);
    };
    applySize();

    // Run only while on screen and in the foreground.
    let onScreen = true;
    let raf = 0;
    let last = performance.now();
    let elapsed = 0;
    const minFrame = 1000 / maxFps;
    const frame = (now: number) => {
      raf = 0;
      if (!running()) return;
      const delta = now - last;
      if (delta >= minFrame - 1) {
        const dt = Math.min(delta / 1000, 0.1); // never jump after a pause
        last = now;
        elapsed += dt;
        handlers.tick?.(dt, elapsed);
        renderer.render(scene, camera);
      }
      raf = requestAnimationFrame(frame);
    };
    const running = () => onScreen && document.visibilityState === "visible" && !disposed;
    const wake = () => {
      if (running() && !raf) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };

    const io = new IntersectionObserver((entries) => {
      onScreen = entries.some((e) => e.isIntersecting);
      wake();
    });
    io.observe(host);
    const ro = new ResizeObserver(() => {
      applySize();
      if (!raf) renderer.render(scene, camera); // keep a still frame correct
    });
    ro.observe(host);
    document.addEventListener("visibilitychange", wake);

    const lost = (e: Event) => {
      e.preventDefault();
      onFail?.("The graphics context was lost");
    };
    canvas.addEventListener("webglcontextlost", lost);

    // Draw once straight away so there is never an empty box.
    renderer.render(scene, camera);
    onReady?.(kind);
    wake();

    cleanup = () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", wake);
      canvas.removeEventListener("webglcontextlost", lost);
      handlers.dispose?.();
      disposeScene(scene);
      renderer.dispose();
      canvas.remove();
    };
  })();

  return () => {
    disposed = true;
    cleanup?.();
  };
}

/** Free every geometry, material and texture under `root`. */
export function disposeScene(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    mesh.geometry?.dispose?.();
    const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const m of mats) {
      for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
      m.dispose();
    }
  });
}

/** Load a texture without throwing; resolves null on failure (expired link, CORS). */
export function loadTexture(url: string): Promise<THREE.Texture | null> {
  return new Promise((resolve) => {
    new THREE.TextureLoader().load(
      url,
      (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        resolve(t);
      },
      undefined,
      () => resolve(null),
    );
  });
}

/** Load a .glb model from /public/models. Resolves null on failure. */
export async function loadModel(url: string): Promise<THREE.Group | null> {
  try {
    const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
    const gltf = await new GLTFLoader().loadAsync(url);
    return gltf.scene;
  } catch {
    return null;
  }
}
