"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Pause, Play } from "lucide-react";
import Scene3D from "@/components/Scene3D";
import { loadTexture, prefersCalm, type SceneHandlers, type Stage } from "@/lib/three/stage";
import { friendlyDate } from "@/lib/dates";

// A short walk through the year's photos: framed prints hung either side of a
// gently curving corridor, fading into fog. The person drives it — Play, the
// slider, or a sideways drag on the scene. Nothing moves on its own.

export type Print = { id: string; title: string; date: string; url: string };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SPACING = 2.4; // world units between prints along the corridor
const KEEP = 6; // prints holding a texture at once (nearest to the camera)
const RELEASE = 8; // a texture is freed once it is this far (in prints) away
const PLAY_SPEED = 0.4; // prints per second while playing
const CALM_STEP_MS = 2500; // with reduce-motion, Play jumps one print at a time

const monthOf = (date: string) => {
  const m = Number(/^\d{4}-(\d{2})/.exec(date)?.[1]);
  return Number.isFinite(m) && m >= 1 ? m - 1 : -1;
};

/** A month name drawn into a canvas, for a label hung in the corridor. */
function labelTexture(text: string, ink: THREE.Color): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = `#${ink.clone().convertLinearToSRGB().getHexString()}`;
  g.font = `700 72px "Figtree Variable", Figtree, system-ui, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, c.width / 2, c.height / 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

type Slot = {
  photo: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  frame: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  texture: THREE.Texture | null;
  loading: boolean;
  wanted: boolean;
};

export default function YearWalk({ prints }: { prints: Print[] }) {
  const n = prints.length;
  const last = Math.max(1, n - 1);

  // Shared with the scene, so a rebuild (theme or mode change) keeps your place.
  const targetRef = useRef(0); // where you asked to be, in prints (0..n-1)
  const playingRef = useRef(false);
  const calmRef = useRef(false);
  const onProgressRef = useRef<(v: number) => void>(() => {});
  const onIndexRef = useRef<(i: number) => void>(() => {});
  const onEndRef = useRef<() => void>(() => {});

  const [value, setValue] = useState(0);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    calmRef.current = prefersCalm();
  }, []);

  // The slider follows the walk, but no more than ~12 times a second.
  const lastPushRef = useRef(0);
  onProgressRef.current = (v: number) => {
    const now = performance.now();
    if (now - lastPushRef.current < 80) return;
    lastPushRef.current = now;
    setValue(v);
  };
  onIndexRef.current = (i: number) => setIndex(i);
  onEndRef.current = () => {
    playingRef.current = false;
    setPlaying(false);
  };

  const togglePlay = () => {
    const next = !playing;
    if (next && targetRef.current >= last - 0.01) targetRef.current = 0; // from the start again
    playingRef.current = next;
    setPlaying(next);
  };

  const onSlide = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = Number(e.target.value);
    targetRef.current = v;
    setValue(v);
  };

  const build = useCallback(
    async (stage: Stage): Promise<SceneHandlers> => {
      const { scene, camera, theme } = stage;
      calmRef.current = stage.calm;

      // The corridor: one point per print plus a lead-in and a tail, swinging
      // gently left and right as it goes.
      const pts: THREE.Vector3[] = [];
      for (let i = -1; i <= n; i++) {
        const z = -i * SPACING;
        pts.push(new THREE.Vector3(Math.sin(i * 0.55) * 1.1, 0, z));
      }
      const curve = new THREE.CatmullRomCurve3(pts, false, "catmullrom", 0.5);
      const length = curve.getLength();
      const paramOf = (i: number) => (i + 1) / (n + 1); // where print i sits on the curve
      const back = 2.3 / length; // how far behind a print the camera stands

      scene.fog = new THREE.Fog(theme.surface, 3.5, 12);

      // A floor just darker than the page, so the corridor has somewhere to stand.
      const floorColor = theme.surface.clone().lerp(theme.muted, 0.08);
      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(14, n * SPACING + 24),
        new THREE.MeshBasicMaterial({ color: floorColor, toneMapped: false }),
      );
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(0, -1.1, -(n * SPACING) / 2);
      scene.add(floor);

      const placeholder = theme.surface.clone().lerp(theme.muted, 0.22);
      const photoGeo = new THREE.PlaneGeometry(1, 1);
      const slots: Slot[] = [];
      const anchors: THREE.Vector3[] = [];
      const up = new THREE.Vector3(0, 1, 0);

      prints.forEach((p, i) => {
        const u = paramOf(i);
        const at = curve.getPointAt(u);
        const tangent = curve.getTangentAt(u);
        const side = new THREE.Vector3().crossVectors(tangent, up).normalize(); // to the right
        const dir = i % 2 === 0 ? -1 : 1;
        const pos = at.clone().addScaledVector(side, dir * 0.95);
        pos.y = 0.15;

        const group = new THREE.Group();
        group.position.copy(pos);
        // Turned to face someone walking up the corridor towards it.
        const facing = curve.getPointAt(Math.max(0, u - back * 1.1));
        facing.y = pos.y;
        group.lookAt(facing);

        const frame = new THREE.Mesh(photoGeo, new THREE.MeshBasicMaterial({ color: theme.prim, toneMapped: false }));
        frame.position.z = -0.004;
        const photo = new THREE.Mesh(photoGeo, new THREE.MeshBasicMaterial({ color: placeholder, toneMapped: false }));
        group.add(frame, photo);
        scene.add(group);

        slots.push({ photo, frame, texture: null, loading: false, wanted: false });
        anchors.push(pos);
        fit(slots[i]!, 4 / 3);
      });

      // Month labels, hung over the corridor where the month changes.
      const labels: THREE.Mesh[] = [];
      await (document.fonts?.ready ?? Promise.resolve());
      prints.forEach((p, i) => {
        const m = monthOf(p.date);
        if (m < 0 || (i > 0 && monthOf(prints[i - 1]!.date) === m)) return;
        const u = Math.max(0.0001, paramOf(i) - back * 0.6);
        const at = curve.getPointAt(u);
        const label = new THREE.Mesh(
          new THREE.PlaneGeometry(1.6, 0.4),
          new THREE.MeshBasicMaterial({ map: labelTexture(MONTHS[m]!, theme.ink), transparent: true, toneMapped: false, depthWrite: false }),
        );
        label.position.set(at.x, 1.05, at.z);
        const look = curve.getPointAt(Math.max(0, u - back));
        look.y = 1.05;
        label.lookAt(look);
        scene.add(label);
        labels.push(label);
      });

      function fit(slot: Slot, aspect: number) {
        const max = 1.3;
        const w = aspect >= 1 ? max : max * aspect;
        const h = aspect >= 1 ? max / aspect : max;
        slot.photo.scale.set(w, h, 1);
        slot.frame.scale.set(w + 0.08, h + 0.08, 1);
      }

      async function ensureTexture(i: number) {
        const slot = slots[i]!;
        slot.wanted = true;
        if (slot.texture || slot.loading) return;
        slot.loading = true;
        const tex = await loadTexture(prints[i]!.url);
        slot.loading = false;
        if (!tex) return;
        if (!slot.wanted || disposed) {
          tex.dispose();
          return;
        }
        slot.texture = tex;
        slot.photo.material.map = tex;
        slot.photo.material.color.set(0xffffff);
        slot.photo.material.needsUpdate = true;
        const img = tex.image as { width?: number; height?: number } | undefined;
        if (img?.width && img?.height) fit(slot, img.width / img.height);
      }

      function releaseTexture(i: number) {
        const slot = slots[i]!;
        slot.wanted = false;
        if (!slot.texture) return;
        slot.photo.material.map = null;
        slot.photo.material.color.copy(placeholder);
        slot.photo.material.needsUpdate = true;
        slot.texture.dispose();
        slot.texture = null;
      }

      // Only the prints nearest the camera hold a photo.
      let lastWindow = -1;
      function updateTextures(s: number) {
        const centre = Math.round(s);
        if (centre === lastWindow) return;
        lastWindow = centre;
        const order = slots.map((_, i) => i).sort((a, b) => Math.abs(a - s) - Math.abs(b - s));
        order.slice(0, KEEP).forEach((i) => void ensureTexture(i));
        slots.forEach((_, i) => {
          if (Math.abs(i - s) > RELEASE) releaseTexture(i);
        });
      }

      let disposed = false;
      const camPos = new THREE.Vector3();
      const lookAt = new THREE.Vector3();
      function place(s: number) {
        const i0 = Math.floor(s);
        const i1 = Math.min(n - 1, i0 + 1);
        const f = s - i0;
        const u = THREE.MathUtils.clamp(THREE.MathUtils.lerp(paramOf(i0), paramOf(i1), f) - back, 0, 1);
        curve.getPointAt(u, camPos);
        camPos.y = 0.25;
        camera.position.copy(camPos);
        const e = f * f * (3 - 2 * f); // the gaze turns smoothly from one print to the next
        lookAt.lerpVectors(anchors[i0]!, anchors[i1]!, e);
        camera.lookAt(lookAt);
      }

      // Drag sideways on the scene to walk; vertical drags still scroll the page.
      const canvas = stage.renderer.domElement;
      let dragX: number | null = null;
      const down = (e: PointerEvent) => {
        dragX = e.clientX;
        playingRef.current = false;
        onEndRef.current();
      };
      const move = (e: PointerEvent) => {
        if (dragX == null) return;
        const dx = e.clientX - dragX;
        dragX = e.clientX;
        const perPx = 2.2 / Math.max(1, stage.size.width); // a full-width swipe ≈ two prints
        targetRef.current = THREE.MathUtils.clamp(targetRef.current - dx * perPx, 0, last);
        onProgressRef.current(targetRef.current);
      };
      const up2 = () => {
        dragX = null;
      };
      canvas.addEventListener("pointerdown", down);
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up2);
      window.addEventListener("pointercancel", up2);

      let s = targetRef.current;
      let shownIndex = -1;
      let calmClock = 0;
      place(s);
      updateTextures(s);

      return {
        tick(dt) {
          if (playingRef.current) {
            if (calmRef.current) {
              calmClock += dt * 1000;
              if (calmClock >= CALM_STEP_MS) {
                calmClock = 0;
                targetRef.current = Math.min(last, Math.floor(targetRef.current) + 1);
              }
            } else {
              targetRef.current = Math.min(last, targetRef.current + dt * PLAY_SPEED);
            }
            onProgressRef.current(targetRef.current);
            if (targetRef.current >= last) onEndRef.current();
          } else {
            calmClock = 0;
          }

          const t = targetRef.current;
          // With reduce-motion the camera jumps; otherwise it eases into place.
          s = calmRef.current ? t : s + (t - s) * (1 - Math.exp(-dt * 6));
          if (Math.abs(t - s) < 0.0005) s = t;
          place(s);
          updateTextures(s);

          const i = Math.round(s);
          if (i !== shownIndex) {
            shownIndex = i;
            onIndexRef.current(i);
          }
        },
        dispose() {
          disposed = true;
          canvas.removeEventListener("pointerdown", down);
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up2);
          window.removeEventListener("pointercancel", up2);
          slots.forEach((slot) => {
            slot.wanted = false;
            slot.texture?.dispose();
            slot.texture = null;
          });
          for (const l of labels) (l.material as THREE.MeshBasicMaterial).map?.dispose();
          setReady(false);
        },
      };
    },
    // Rebuild only when the set of prints changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [prints],
  );

  // The scene calls this once it has drawn; marks controls and caption usable.
  const buildAndMark = useCallback(
    async (stage: Stage) => {
      const handlers = await build(stage);
      setReady(true);
      return handlers;
    },
    [build],
  );

  const current = prints[Math.min(n - 1, Math.max(0, index))];

  return (
    <div className="space-y-2">
      <Scene3D
        build={buildAndMark}
        deps={[prints]}
        className="h-[340px] w-full rounded-xl3 overflow-hidden border border-line"
        label={`A walk past ${n} photos from the year. Use the slider or Play to move along it.`}
        options={{ fov: 50 }}
        fallback={
          <ul className="flex gap-3 overflow-x-auto p-3 h-[340px] items-center" aria-label="This year's photos">
            {prints.map((p) => (
              <li key={p.id} className="shrink-0 w-48 space-y-1.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt={p.title || `A photo from ${friendlyDate(p.date)}`} loading="lazy" className="w-48 h-48 object-cover rounded-2xl" />
                <p className="text-[13px] leading-snug">
                  <span className="font-semibold">{p.title || "A moment"}</span>
                  <span className="text-muted block">{friendlyDate(p.date)}</span>
                </p>
              </li>
            ))}
          </ul>
        }
      >
        {ready && (
          <div className="absolute left-2 right-2 bottom-2 flex items-center gap-2 rounded-full bg-panel/90 backdrop-blur border border-line px-2">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={playing ? "Pause the walk" : "Play the walk"}
              aria-pressed={playing}
              className="grid place-items-center w-11 h-11 shrink-0 rounded-full"
              style={{ background: "rgb(var(--c-prim-bg))", color: "rgb(var(--c-prim-fg))" }}
            >
              {playing ? <Pause size={18} aria-hidden /> : <Play size={18} aria-hidden />}
            </button>
            <label htmlFor="year-walk-slider" className="sr-only">Position in the walk</label>
            <input
              id="year-walk-slider"
              type="range"
              min={0}
              max={last}
              step={0.001}
              value={value}
              onChange={onSlide}
              aria-valuetext={current ? `${current.title || "A moment"}, ${friendlyDate(current.date)}` : undefined}
              className="flex-1 h-11 min-w-0 cursor-pointer"
              style={{ accentColor: "rgb(var(--c-prim-bg))" }}
            />
            <span className="text-xs text-muted tabular-nums pr-2 shrink-0">
              {Math.min(n, index + 1)} / {n}
            </span>
          </div>
        )}
      </Scene3D>
      {ready && current && (
        <p className="text-[15px] leading-snug px-1" aria-live="polite">
          <span className="font-semibold">{current.title || "A moment"}</span>
          <span className="text-muted"> · {friendlyDate(current.date)}</span>
        </p>
      )}
    </div>
  );
}
