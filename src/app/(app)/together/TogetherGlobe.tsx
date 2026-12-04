"use client";

import { useRef } from "react";
import * as THREE from "three";
import Scene3D from "@/components/Scene3D";
import type { SceneHandlers, Stage } from "@/lib/three/stage";
import { latLngToVec, loadLandDots } from "./landDots";

export type GlobePoint = { name: string; lat: number; lng: number };

// The Together globe: the planet as a field of dots, lit by where the sun
// actually is right now, with the two of you as glowing points and an arc
// between you that draws itself further as the next visit gets closer.
//
// Built only from three.js's standard materials, so it renders the same under
// WebGPU and WebGL (see src/lib/three/stage.ts).

const R = 1; // globe radius

const v3 = (lat: number, lng: number, r = R) => {
  const [x, y, z] = latLngToVec(lat, lng);
  return new THREE.Vector3(x * r, y * r, z * r);
};

/** Where the sun is overhead at `t`, as latitude/longitude (good to ~1°). */
export function subsolarPoint(t: number): { lat: number; lng: number } {
  const d = new Date(t);
  const start = Date.UTC(d.getUTCFullYear(), 0, 0);
  const dayOfYear = (t - start) / 86_400_000;
  const lat = -23.44 * Math.cos(((2 * Math.PI) / 365) * (dayOfYear + 10));
  const hours = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
  let lng = -15 * (hours - 12);
  if (lng < -180) lng += 360;
  if (lng > 180) lng -= 360;
  return { lat, lng };
}

/** A soft round glow, drawn once; tinted per sprite through its material colour. */
function glowTexture(): THREE.Texture {
  const size = 64;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.22, "rgba(255,255,255,0.95)");
  grad.addColorStop(0.45, "rgba(255,255,255,0.35)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The arc: the great circle between the two of you, lifted off the surface. */
function arcCurve(a: THREE.Vector3, b: THREE.Vector3): THREE.CatmullRomCurve3 {
  const angle = a.angleTo(b);
  const lift = 0.06 + 0.28 * (angle / Math.PI);
  const ua = a.clone().normalize();
  const ub = b.clone().normalize();
  const pts: THREE.Vector3[] = [];
  const steps = 48;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    // Spherical interpolation, so the path follows the globe's curve.
    const p = angle < 1e-4 ? ua.clone() : new THREE.Vector3()
      .addScaledVector(ua, Math.sin((1 - t) * angle) / Math.sin(angle))
      .addScaledVector(ub, Math.sin(t * angle) / Math.sin(angle));
    pts.push(p.normalize().multiplyScalar(R * (1.004 + lift * Math.sin(Math.PI * t))));
  }
  return new THREE.CatmullRomCurve3(pts);
}

/** Your partner's marker and caption dot. */
const PARTNER_HEX = "#e8920c";

export default function TogetherGlobe({
  me,
  partner,
  progress = 0,
  now,
}: {
  me: GlobePoint;
  partner: GlobePoint;
  /** 0..1, how far through the wait for the next visit. Draws the arc that far. */
  progress?: number;
  /** Current time (ms); positions the sun. Defaults to the time the scene starts. */
  now?: number;
}) {
  // The page re-renders every second for its clock; these change without
  // rebuilding the scene, and the scene reads them each frame.
  const progressRef = useRef(progress);
  progressRef.current = Math.max(0, Math.min(1, progress));
  const nowRef = useRef(now);
  nowRef.current = now;

  const build = async (stage: Stage): Promise<SceneHandlers> => {
    const { scene, camera, theme, dark, calm, renderer } = stage;
    camera.position.set(0, 0, 3.35);
    camera.lookAt(0, 0, 0);

    const globe = new THREE.Group();
    scene.add(globe);

    // Light: dim everywhere, bright where the sun is. Parented to the globe so
    // day and night stay put on the planet as it turns.
    // In light mode night only greys the ocean a little, so the page stays
    // light; in dark mode the night side falls away properly.
    // three.js divides surface lighting by π, so light-mode values are scaled
    // up by it: night lands at about 85% of the ocean colour, day at full.
    scene.add(new THREE.AmbientLight(0xffffff, dark ? 0.3 : 0.85 * Math.PI));
    const sun = new THREE.DirectionalLight(0xffffff, dark ? 2.4 : 1.15 * Math.PI);
    globe.add(sun);
    globe.add(sun.target);

    // Ocean.
    const oceanColor = dark ? theme.panel.clone().lerp(theme.prim, 0.22) : theme.panel.clone().lerp(theme.prim, 0.07);
    const ocean = new THREE.Mesh(
      new THREE.SphereGeometry(R * 0.995, 64, 48),
      // In light mode the filmic tone curve turns white into grey, so the ocean
      // skips it and stays as light as the page around it.
      new THREE.MeshStandardMaterial({ color: oceanColor, roughness: 0.85, metalness: 0, toneMapped: dark }),
    );
    globe.add(ocean);

    // Atmosphere: two faint shells, larger and fainter, so the edge glows
    // without a custom shader.
    for (const [scale, opacity] of [[1.045, dark ? 0.16 : 0.1], [1.1, dark ? 0.07 : 0.045]] as const) {
      globe.add(new THREE.Mesh(
        new THREE.SphereGeometry(R * scale, 48, 32),
        new THREE.MeshBasicMaterial({
          color: theme.accent,
          transparent: true,
          opacity,
          side: THREE.BackSide,
          depthWrite: false,
          blending: dark ? THREE.AdditiveBlending : THREE.NormalBlending,
        }),
      ));
    }

    // Land dots, coloured per dot by daylight (unlit points can't take the
    // light, so the shading is baked in and refreshed as the sun moves).
    const dotsPositions = await loadLandDots();
    let dots: THREE.Points | null = null;
    const dayColor = dark ? theme.ink.clone().lerp(theme.accent2, 0.25) : theme.ink.clone().lerp(theme.prim, 0.25);
    const nightColor = dark ? theme.muted.clone().multiplyScalar(0.4) : theme.muted.clone().lerp(theme.prim, 0.15);
    if (dotsPositions) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(dotsPositions.map((v) => v * R * 1.002), 3));
      geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(dotsPositions.length), 3));
      dots = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.022, sizeAttenuation: true, vertexColors: true }));
      globe.add(dots);
    }

    const sunDir = new THREE.Vector3();
    const shade = (t: number) => {
      const s = subsolarPoint(t);
      sunDir.copy(v3(s.lat, s.lng)).normalize();
      sun.position.copy(sunDir).multiplyScalar(5);
      if (!dots) return;
      const pos = dots.geometry.getAttribute("position") as THREE.BufferAttribute;
      const col = dots.geometry.getAttribute("color") as THREE.BufferAttribute;
      const c = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        const d = (pos.getX(i) * sunDir.x + pos.getY(i) * sunDir.y + pos.getZ(i) * sunDir.z) / R;
        // A soft terminator: twilight over roughly 10° either side of it.
        const day = THREE.MathUtils.smoothstep(d, -0.18, 0.18);
        c.copy(nightColor).lerp(dayColor, day);
        col.setXYZ(i, c.r, c.g, c.b);
      }
      col.needsUpdate = true;
    };
    let lastShade = nowRef.current ?? Date.now();
    shade(lastShade);

    // The two of you.
    const glow = glowTexture();
    const pMe = v3(me.lat, me.lng, R * 1.01);
    const pThem = v3(partner.lat, partner.lng, R * 1.01);
    const marker = (at: THREE.Vector3, color: THREE.Color, scale: number) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color, transparent: true, depthWrite: false }));
      s.position.copy(at);
      s.scale.setScalar(scale);
      globe.add(s);
      return s;
    };
    const markMe = marker(pMe, theme.prim, 0.13);
    // Your partner in warm amber. Every couple accent is a cool or saturated
    // hue, so a second shade of it read as the same dot; amber stays distinct
    // from all of them on both a light and a dark globe. It matches the dot in
    // the caption below.
    const partnerColor = new THREE.Color(PARTNER_HEX).convertSRGBToLinear();
    const markThem = marker(pThem, partnerColor, 0.13);

    // The arc: a faint full route, and the part already "travelled" on top.
    const curve = arcCurve(pMe, pThem);
    const TUBULAR = 96;
    const RADIAL = 6;
    globe.add(new THREE.Mesh(
      new THREE.TubeGeometry(curve, TUBULAR, 0.004, RADIAL, false),
      new THREE.MeshBasicMaterial({ color: theme.muted, transparent: true, opacity: dark ? 0.35 : 0.3, depthWrite: false }),
    ));
    const drawnGeo = new THREE.TubeGeometry(curve, TUBULAR, 0.009, RADIAL, false);
    const drawn = new THREE.Mesh(drawnGeo, new THREE.MeshBasicMaterial({ color: theme.prim }));
    globe.add(drawn);
    let shownProgress = -1;
    const setProgress = (p: number) => {
      if (Math.abs(p - shownProgress) < 0.002) return;
      shownProgress = p;
      const segs = Math.round(p * TUBULAR);
      drawnGeo.setDrawRange(0, segs * RADIAL * 6);
      drawn.visible = segs > 0;
    };
    setProgress(progressRef.current);

    // A small light travelling along the drawn part.
    const traveller = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: theme.prim, transparent: true, depthWrite: false }));
    traveller.scale.setScalar(0.09);
    traveller.visible = !calm;
    globe.add(traveller);

    // Face the point midway between you, tilted so that latitude is centred.
    const mid = pMe.clone().add(pThem);
    if (mid.lengthSq() < 1e-6) mid.copy(pMe); // opposite sides of the planet
    mid.normalize();
    const baseYaw = Math.atan2(-mid.x, mid.z);
    const flat = Math.hypot(mid.x, mid.z);
    const basePitch = Math.atan2(mid.y, flat) * 0.9;
    globe.rotation.order = "XYZ";
    globe.rotation.set(basePitch, baseYaw, 0);

    // Drag to spin; let go and it eases back to facing the two of you.
    const canvas = renderer.domElement;
    let dragging = false;
    let lastX = 0;
    let dragYaw = 0;
    const down = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      canvas.setPointerCapture?.(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!dragging) return;
      dragYaw += ((e.clientX - lastX) / Math.max(1, stage.size.width)) * Math.PI * 1.6;
      lastX = e.clientX;
    };
    const up = (e: PointerEvent) => {
      dragging = false;
      canvas.releasePointerCapture?.(e.pointerId);
    };
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);

    return {
      tick: (dt, t) => {
        // Ease the drag offset home when released, plus a slow sway when idle.
        if (!dragging) dragYaw *= Math.pow(0.08, dt);
        const sway = calm ? 0 : Math.sin(t * 0.25) * 0.12;
        globe.rotation.y = baseYaw + dragYaw + sway;

        setProgress(progressRef.current);

        if (!calm && shownProgress > 0) {
          const u = ((t * 0.18) % 1) * shownProgress;
          traveller.position.copy(curve.getPointAt(u));
          traveller.visible = true;
        } else {
          traveller.visible = false;
        }

        // Pulse the two markers gently, out of step with each other.
        if (!calm) {
          markMe.scale.setScalar(0.13 * (1 + 0.12 * Math.sin(t * 2.2)));
          markThem.scale.setScalar(0.13 * (1 + 0.12 * Math.sin(t * 2.2 + 1.6)));
        }

        // The sun moves about a degree every four minutes; reshade each minute.
        const clock = nowRef.current ?? Date.now();
        if (Math.abs(clock - lastShade) > 60_000) {
          lastShade = clock;
          shade(clock);
        }
      },
      dispose: () => {
        canvas.removeEventListener("pointerdown", down);
        canvas.removeEventListener("pointermove", move);
        canvas.removeEventListener("pointerup", up);
        canvas.removeEventListener("pointercancel", up);
        glow.dispose();
      },
    };
  };

  return (
    <figure className="space-y-2">
      <Scene3D
        build={build}
        deps={[me.lat, me.lng, partner.lat, partner.lng]}
        className="w-full max-w-[360px] mx-auto aspect-square"
        label={`A globe with ${me.name} in one city and ${partner.name} in the other, and an arc between you showing how close the next visit is.`}
        fallback={
          // A plain stand-in while the globe loads, or if 3D isn't available.
          <div className="flex h-full items-center justify-center p-6" aria-hidden>
            <div className="w-full aspect-square max-w-[280px] rounded-full border border-line bg-panel2/60" />
          </div>
        }
      />
      <figcaption className="flex justify-center gap-4 text-[13px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: "rgb(var(--c-prim-bg))" }} aria-hidden />
          {me.name}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: PARTNER_HEX }} aria-hidden />
          {partner.name}
        </span>
      </figcaption>
    </figure>
  );
}
