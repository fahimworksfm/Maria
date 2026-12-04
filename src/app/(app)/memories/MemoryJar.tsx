"use client";

import { useRef } from "react";
import * as THREE from "three";
import Scene3D from "@/components/Scene3D";
import { loadModel, loadTexture, type SceneHandlers, type Stage } from "@/lib/three/stage";

export type Mote = { id: string; withPhoto: boolean; photo: string | null };

const MAX_MOTES = 60;
// Each photo is its own draw call, so this is capped well below MAX_MOTES. The
// rest stay as lights.
const MAX_PHOTOS = 18;

// The jar, as modelled in Blender (scripts/blender/memory-jar.py): base at
// y = -1.25, rim at about 1.26, inner radius just under 0.8. Contents stay
// inside this box so nothing pokes through the glass.
const INNER = { bottom: -1.0, top: 0.72, radius: 0.56 };
const CARD = 0.38;

/** Same id, same place, every visit: placement comes from a hash, not Math.random. */
function hash(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967295;
}

/** Soft radial dot, drawn once into a canvas and tinted per sprite. */
function glowTexture(dark: boolean): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  if (dark) {
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.25, "rgba(255,255,255,0.75)");
    grad.addColorStop(0.55, "rgba(255,255,255,0.18)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
  } else {
    // On a light ground a halo vanishes; a solid dot with a short feather reads.
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.36, "rgba(255,255,255,1)");
    grad.addColorStop(0.5, "rgba(255,255,255,0.5)");
    grad.addColorStop(0.62, "rgba(255,255,255,0)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A soft "studio" to reflect in the glass: a bright band above, a darker floor. */
function studioTexture(dark: boolean): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, dark ? "#3a4050" : "#ffffff");
  grad.addColorStop(0.5, dark ? "#1c2029" : "#e6e9ef");
  grad.addColorStop(1, dark ? "#0b0d11" : "#b9bfcb");
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 128);
  // Two softboxes: they become the long highlights down the glass.
  g.fillStyle = dark ? "rgba(255,255,255,0.85)" : "rgba(255,255,255,1)";
  g.fillRect(52, 22, 26, 44);
  g.fillRect(176, 28, 14, 34);
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function roundRectPath(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.lineTo(x + w - r, y);
  g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r);
  g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r);
  g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}

/**
 * A keepsake card: the photo cropped square, rounded, with a thin border in
 * your accent. Drawn into one canvas so each card is a single draw call.
 * Returns null if the photo can't be drawn (it stays a light instead).
 */
function keepsakeTexture(photo: THREE.Texture, border: string): THREE.CanvasTexture | null {
  const img = photo.image as CanvasImageSource & { width?: number; height?: number };
  const iw = Number(img?.width) || 0;
  const ih = Number(img?.height) || 0;
  if (!iw || !ih) return null;
  const S = 256;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  if (!g) return null;
  g.fillStyle = border;
  roundRectPath(g, 0, 0, S, S, 30);
  g.fill();
  const inset = 10;
  g.save();
  roundRectPath(g, inset, inset, S - inset * 2, S - inset * 2, 22);
  g.clip();
  const side = Math.min(iw, ih);
  try {
    g.drawImage(img, (iw - side) / 2, (ih - side) / 2, side, side, inset, inset, S - inset * 2, S - inset * 2);
  } catch {
    return null;
  }
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** If the model can't be loaded, a revolved silhouette keeps the scene working. */
function fallbackJar(): THREE.Group {
  const pts = [
    [0.0, -1.25], [0.62, -1.25], [0.78, -1.05], [0.82, -0.2], [0.8, 0.55],
    [0.66, 0.92], [0.5, 1.05], [0.5, 1.22], [0.56, 1.26], [0.5, 1.26], [0.5, 1.1],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const group = new THREE.Group();
  const glass = new THREE.Mesh(new THREE.LatheGeometry(pts, 64));
  glass.name = "Glass";
  const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.49, 0.46, 0.3, 40));
  cork.name = "Cork";
  cork.position.y = 1.28;
  group.add(glass, cork);
  return group;
}

type Item = {
  id: string;
  obj: THREE.Object3D;
  base: THREE.Vector3;
  phase: number;
  scale: number;
  tilt: number;
  isCard: boolean;
};

async function buildJar(stage: Stage, motes: Mote[], select: (id: string) => void): Promise<SceneHandlers> {
  const { scene, camera, theme, dark, calm, renderer } = stage;
  let disposed = false;
  const owned: { dispose(): void }[] = [];
  const timers: ReturnType<typeof setTimeout>[] = [];

  // Light: a sky/ground fill plus one key light, both from the theme.
  const sky = theme.panel.clone().lerp(new THREE.Color(1, 1, 1), 0.5);
  const ground = theme.prim.clone().multiplyScalar(dark ? 0.35 : 0.6);
  scene.add(new THREE.HemisphereLight(sky, ground, dark ? 0.9 : 1.3));
  const key = new THREE.DirectionalLight(0xffffff, dark ? 1.4 : 1.8);
  key.position.set(2, 3, 4);
  scene.add(key);

  const studio = studioTexture(dark);
  owned.push(studio);
  scene.environment = studio;

  // Everything that turns together hangs off this pivot.
  const jar = new THREE.Group();
  scene.add(jar);

  // ---- The jar itself -----------------------------------------------------
  const model = (await loadModel("/models/memory-jar.glb")) ?? fallbackJar();

  const glassTint = dark ? theme.accent.clone().lerp(new THREE.Color(1, 1, 1), 0.6) : theme.prim.clone().lerp(new THREE.Color(1, 1, 1), 0.78);
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: glassTint,
    transparent: true,
    opacity: dark ? 0.28 : 0.18,
    roughness: 0.06,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    envMapIntensity: dark ? 1.1 : 1.4,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const corkMat = new THREE.MeshStandardMaterial({ color: new THREE.Color("#b98a5e"), roughness: 0.85, metalness: 0 });
  const twineMat = new THREE.MeshStandardMaterial({ color: new THREE.Color("#d9c3a0"), roughness: 0.92, metalness: 0 });

  const materialFor = (name: string): THREE.Material | null => {
    if (/glass/i.test(name)) return glassMat;
    if (/cork/i.test(name)) return corkMat;
    if (/twine/i.test(name)) return twineMat;
    return null;
  };
  // Model nodes may be meshes themselves or groups holding meshes.
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    let named: THREE.Object3D | null = mesh;
    let mat: THREE.Material | null = null;
    while (named && !mat) {
      mat = materialFor(named.name);
      named = named.parent;
    }
    const old = mesh.material;
    for (const m of Array.isArray(old) ? old : [old]) m?.dispose?.();
    mesh.material = mat ?? corkMat;
    // Glass draws last so the keepsakes show through it.
    if (mat === glassMat) mesh.renderOrder = 10;
  });
  jar.add(model);

  // ---- Contents -----------------------------------------------------------
  const shown = motes.slice(0, MAX_MOTES);
  const glow = glowTexture(dark);
  owned.push(glow);
  const palette = [theme.prim, theme.accent, theme.accent2];
  const cardGeom = new THREE.PlaneGeometry(CARD, CARD);
  owned.push(cardGeom);

  const items: Item[] = [];
  // Photos and plain memories each get their own spiral. On one shared spiral,
  // photos (often every few memories) stepped round by a multiple of the golden
  // angle and lined up in a single helix up one side of the glass.
  const isPhoto = (m: Mote) => Boolean(m.withPhoto && m.photo);
  const photoIdx = new Map<string, number>();
  const dotIdx = new Map<string, number>();
  for (const m of shown) {
    if (isPhoto(m) && photoIdx.size < MAX_PHOTOS) photoIdx.set(m.id, photoIdx.size);
    else dotIdx.set(m.id, dotIdx.size);
  }
  shown.forEach((m, i) => {
    const h = hash(m.id);
    const own = photoIdx.has(m.id);
    const k = own ? photoIdx.get(m.id)! : dotIdx.get(m.id)!;
    const count = own ? photoIdx.size : dotIdx.size;
    // A loose spiral up the jar: even spacing, no clumps, stable per memory.
    // The photo spiral is offset half a turn so the two interleave.
    const y = INNER.bottom + ((k + 0.5) / Math.max(count, 1)) * (INNER.top - INNER.bottom);
    const angle = k * 2.39996 + (own ? Math.PI : 0) + h * 0.8;
    const r = 0.18 + h * (INNER.radius - 0.18);
    const base = new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r);

    const mat = new THREE.SpriteMaterial({
      map: glow,
      color: palette[i % palette.length]!.clone(),
      transparent: true,
      depthWrite: false,
      blending: dark ? THREE.AdditiveBlending : THREE.NormalBlending,
      toneMapped: false,
    });
    const sprite = new THREE.Sprite(mat);
    const scale = dark ? 0.26 : 0.15;
    sprite.scale.setScalar(scale);
    sprite.position.copy(base);
    sprite.userData.id = m.id;
    jar.add(sprite);
    items.push({ id: m.id, obj: sprite, base, phase: h * Math.PI * 2, scale, tilt: (h - 0.5) * 0.5, isCard: false });
  });

  // Photos load after the first frame; until then (or if one fails) the memory
  // stays a light, so every memory is always in the jar.
  const photoItems = shown
    .map((m, i) => ({ m, item: items[i]! }))
    .filter((x) => x.m.withPhoto && x.m.photo)
    .slice(0, MAX_PHOTOS);
  const borderCss = `#${theme.prim.getHexString(THREE.SRGBColorSpace)}`;
  for (const { m, item } of photoItems) {
    loadTexture(m.photo!).then((tex) => {
      if (!tex) return;
      const card = disposed ? null : keepsakeTexture(tex, borderCss);
      tex.dispose();
      if (!card || disposed) {
        card?.dispose();
        return;
      }
      const mesh = new THREE.Mesh(
        cardGeom,
        new THREE.MeshBasicMaterial({ map: card, transparent: true, alphaTest: 0.05, side: THREE.DoubleSide, toneMapped: false }),
      );
      mesh.position.copy(item.obj.position);
      mesh.userData.id = m.id;
      jar.remove(item.obj);
      (item.obj as THREE.Sprite).material.dispose();
      jar.add(mesh);
      item.obj = mesh;
      item.scale = 1;
      item.isCard = true;
    });
  }

  // ---- Interaction --------------------------------------------------------
  const canvas = renderer.domElement;
  canvas.style.cursor = "grab";
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let spin = 0; // radians/second, from a flick
  let lastInput = -10;
  let elapsed = 0;
  let down: { x: number; y: number; id: number; dragging: boolean; lastX: number; lastT: number } | null = null;

  // A picked-up keepsake: lifts toward you, then settles back.
  let picked: { item: Item; start: number } | null = null;
  const PICK_TIME = 1.3;

  const onDown = (e: PointerEvent) => {
    down = { x: e.clientX, y: e.clientY, id: e.pointerId, dragging: false, lastX: e.clientX, lastT: performance.now() };
  };
  const onMove = (e: PointerEvent) => {
    if (!down || e.pointerId !== down.id) return;
    const dx = e.clientX - down.x;
    const dy = e.clientY - down.y;
    if (!down.dragging) {
      // Only a mostly-horizontal gesture turns the jar; vertical stays a scroll.
      if (Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy)) {
        down.dragging = true;
        canvas.style.cursor = "grabbing";
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
      } else return;
    }
    const now = performance.now();
    const step = (e.clientX - down.lastX) * 0.01;
    jar.rotation.y += step;
    spin = (step / Math.max((now - down.lastT) / 1000, 0.008)) * 0.6;
    down.lastX = e.clientX;
    down.lastT = now;
    lastInput = elapsed;
  };
  const onUp = (e: PointerEvent) => {
    if (!down || e.pointerId !== down.id) return;
    const wasDrag = down.dragging;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    canvas.style.cursor = "grab";
    if (wasDrag || moved > 8) return;

    const rect = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    // Lights are small targets on a phone; give them a more forgiving hit.
    const hits = raycaster.intersectObjects(items.map((it) => it.obj), false);
    let hit: THREE.Object3D | undefined = hits[0]?.object;
    if (!hit) {
      let best: { obj: THREE.Object3D; d: number } | null = null;
      const p = new THREE.Vector3();
      for (const it of items) {
        it.obj.getWorldPosition(p).project(camera);
        const d = Math.hypot(p.x - ndc.x, p.y - ndc.y);
        if (d < 0.09 && (!best || d < best.d)) best = { obj: it.obj, d };
      }
      hit = best?.obj;
    }
    const item = hit ? items.find((it) => it.obj === hit) : undefined;
    if (!item) return;
    lastInput = elapsed;
    if (calm) {
      select(item.id);
      return;
    }
    picked = { item, start: elapsed };
    // Let the lift be seen before the page scrolls to that memory.
    timers.push(setTimeout(() => !disposed && select(item.id), 450));
  };
  const onCancel = () => {
    down = null;
    canvas.style.cursor = "grab";
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onCancel);

  // ---- Frame --------------------------------------------------------------
  const camQ = new THREE.Quaternion();
  const invJar = new THREE.Quaternion();
  const tiltQ = new THREE.Quaternion();
  const zAxis = new THREE.Vector3(0, 0, 1);
  const towardCam = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  jar.rotation.y = 0.35;

  const place = (width: number, height: number) => {
    // Back off far enough that the whole jar fits, whatever the box's shape.
    const half = THREE.MathUtils.degToRad(camera.fov / 2);
    const aspect = width / height;
    const d = Math.max(1.62 / Math.tan(half), 1.08 / (Math.tan(half) * aspect));
    camera.position.set(0, 0.18, d);
    camera.lookAt(0, 0.08, 0);
  };
  place(stage.size.width, stage.size.height);

  const tick = (dt: number, t: number) => {
    elapsed = t;
    // A flick keeps turning and slows down; when idle, a slow turn on its own.
    if (!down?.dragging) {
      jar.rotation.y += spin * dt;
      spin *= Math.pow(0.04, dt);
      if (!calm && Math.abs(spin) < 0.02 && t - lastInput > 2.5) jar.rotation.y += 0.12 * dt;
    }

    camera.getWorldQuaternion(camQ);
    invJar.copy(jar.quaternion).invert();

    for (const it of items) {
      const p = it.obj.position;
      if (calm) p.copy(it.base);
      else
        p.set(
          it.base.x + Math.sin(t * 0.35 + it.phase) * 0.035,
          it.base.y + Math.sin(t * 0.5 + it.phase * 1.3) * 0.05,
          it.base.z + Math.cos(t * 0.3 + it.phase) * 0.035,
        );
      let s = it.scale;

      if (picked && picked.item === it) {
        const k = (t - picked.start) / PICK_TIME;
        if (k >= 1) picked = null;
        else {
          // Up fast, hold, then settle back: a sine bump eased at the start.
          const lift = Math.sin(Math.min(k, 1) * Math.PI) * (1 - Math.pow(1 - Math.min(k * 2, 1), 3));
          jar.localToWorld(towardCam.copy(p));
          tmp.copy(camera.position).sub(towardCam).multiplyScalar(0.45 * lift);
          towardCam.add(tmp);
          p.copy(jar.worldToLocal(towardCam));
          s = it.scale * (1 + 0.9 * lift);
        }
      }

      if (it.isCard) {
        // Cards face you, each with its own small lean.
        tiltQ.setFromAxisAngle(zAxis, it.tilt);
        it.obj.quaternion.copy(invJar).multiply(camQ).multiply(tiltQ);
        it.obj.scale.setScalar(s);
      } else {
        it.obj.scale.setScalar(s);
      }
    }
  };

  return {
    tick,
    resize: place,
    dispose: () => {
      disposed = true;
      for (const id of timers) clearTimeout(id);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onCancel);
      scene.environment = null;
      for (const o of owned) o.dispose();
    },
  };
}

export default function MemoryJar({ motes, onSelect }: { motes: Mote[]; onSelect: (id: string) => void }) {
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;
  const shown = motes.slice(0, MAX_MOTES);
  const motesRef = useRef(shown);
  motesRef.current = shown;
  // Rebuild only when what's in the jar actually changes.
  const key = shown.map((m) => `${m.id}:${m.photo ? 1 : 0}`).join(",");
  const count = motes.length;

  return (
    <Scene3D
      className="w-full aspect-[4/5] max-h-[420px] rounded-xl3 overflow-hidden border border-line bg-panel"
      deps={[key]}
      label={`A glass jar holding ${count} ${count === 1 ? "memory" : "memories"}. Each memory is listed below.`}
      build={(stage) => buildJar(stage, motesRef.current, (id) => selectRef.current(id))}
      fallback={
        <p className="px-4 pt-[42%] text-center text-muted text-sm">
          {count} {count === 1 ? "memory" : "memories"} in the jar
        </p>
      }
    />
  );
}
