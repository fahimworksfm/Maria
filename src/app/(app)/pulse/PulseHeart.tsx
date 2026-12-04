"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Heart } from "lucide-react";
import Scene3D from "@/components/Scene3D";
import type { SceneHandlers, Stage } from "@/lib/three/stage";
import { PULSE_EVENT, type PulseFrom } from "./pulseEvent";

// A small 3D heart that beats when a pulse passes between you.
//
// It beats on the window event "tether:pulse" (see ./pulseEvent.ts) ({ detail: { from: "me" | "partner" } }),
// so anything can make it beat: PulseHeartPanel fires it when your partner's
// pulse arrives live, and PulseButton / QuickPulse fire it when you send one.
// A preview can do the same with sample data.

/** Heart outline, the classic two-lobe bezier, drawn point-down. */
function heartShape(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0, -1.0);
  s.bezierCurveTo(-0.25, -0.75, -1.15, -0.25, -1.15, 0.38);
  s.bezierCurveTo(-1.15, 0.86, -0.78, 1.12, -0.46, 1.12);
  s.bezierCurveTo(-0.2, 1.12, -0.04, 0.96, 0, 0.78);
  s.bezierCurveTo(0.04, 0.96, 0.2, 1.12, 0.46, 1.12);
  s.bezierCurveTo(0.78, 1.12, 1.15, 0.86, 1.15, 0.38);
  s.bezierCurveTo(1.15, -0.25, 0.25, -0.75, 0, -1.0);
  return s;
}

// Keyframes for one beat: [seconds, scale]. "Lub-dub" for a full beat.
const LUB_DUB: [number, number][] = [
  [0, 1],
  [0.12, 1.18],
  [0.26, 1.02],
  [0.4, 1.12],
  [0.7, 1],
];
// With reduce-motion: one small, brief swell.
const CALM_BEAT: [number, number][] = [
  [0, 1],
  [0.15, 1.07],
  [0.4, 1],
];

function sample(keys: [number, number][], t: number): number {
  if (t <= keys[0]![0]) return keys[0]![1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1] = keys[i]!;
    const [t0, v0] = keys[i - 1]!;
    if (t <= t1) {
      const u = (t - t0) / (t1 - t0);
      const e = u * u * (3 - 2 * u); // smoothstep, so each swell eases
      return v0 + (v1 - v0) * e;
    }
  }
  return keys[keys.length - 1]![1];
}

type Beat = { start: number; amp: number; ring: boolean };

function buildHeart(stage: Stage, beatOnStart: boolean): SceneHandlers {
  const { scene, camera, theme, calm } = stage;
  camera.position.set(0, 0, 5.2);
  camera.lookAt(0, 0, 0);

  // Lights: a soft sky/ground wash plus a key from upper right and a cool rim
  // from behind, so the bevel catches a highlight on both lobes.
  const hemi = new THREE.HemisphereLight(0xffffff, theme.prim.clone().multiplyScalar(0.6), 1.3);
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(2.2, 3, 4);
  const rim = new THREE.DirectionalLight(0xffffff, 1.2);
  rim.position.set(-3, 1.5, -3);
  scene.add(hemi, key, rim);

  const geometry = new THREE.ExtrudeGeometry(heartShape(), {
    depth: 0.38,
    bevelEnabled: true,
    bevelThickness: 0.28,
    bevelSize: 0.22,
    bevelSegments: 10,
    curveSegments: 40,
  });
  geometry.center();
  geometry.computeVertexNormals();

  const material = new THREE.MeshPhysicalMaterial({
    color: theme.prim,
    roughness: 0.32,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.18,
    sheen: 0.5,
    sheenRoughness: 0.6,
    sheenColor: new THREE.Color(0xffffff),
  });
  const heart = new THREE.Mesh(geometry, material);
  const holder = new THREE.Group();
  holder.add(heart);
  holder.scale.setScalar(0.92);
  scene.add(holder);

  // A soft ring that spreads out behind the heart on a beat.
  const ringMat = new THREE.MeshBasicMaterial({
    color: theme.prim,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.15, 1.3, 96), ringMat);
  ring.position.z = -0.6;
  scene.add(ring);

  const beats: Beat[] = [];
  let now = 0;
  const RING_LEN = 1.1;

  const queue = (from: PulseFrom, delay = 0) => {
    // Your own pulse gets a lighter beat; your partner's is the full one.
    const amp = from === "partner" ? 1 : 0.55;
    beats.push({ start: now + delay, amp, ring: !calm });
    if (beats.length > 4) beats.shift();
  };

  const onPulse = (e: Event) => {
    const from = (e as CustomEvent<{ from?: PulseFrom }>).detail?.from === "partner" ? "partner" : "me";
    queue(from);
  };
  window.addEventListener(PULSE_EVENT, onPulse);
  if (beatOnStart) queue("partner", 0.45);

  return {
    tick(dt) {
      now += dt;
      let scale = 1;
      let ringT = -1;
      let ringAmp = 0;
      for (let i = beats.length - 1; i >= 0; i--) {
        const b = beats[i]!;
        const t = now - b.start;
        if (t < 0) continue;
        const keys = calm ? CALM_BEAT : LUB_DUB;
        const len = keys[keys.length - 1]![0];
        if (t <= len) scale = Math.max(scale, 1 + (sample(keys, t) - 1) * b.amp);
        if (b.ring && t <= RING_LEN) {
          ringT = t / RING_LEN;
          ringAmp = b.amp;
        }
        if (t > Math.max(len, RING_LEN)) beats.splice(i, 1);
      }

      // Idle: a slow breath and a slight turn, so it reads as alive. Still
      // with reduce-motion.
      const breathe = calm ? 1 : 1 + 0.022 * Math.sin(now * 1.6);
      holder.scale.setScalar(0.92 * scale * breathe);
      if (!calm) {
        heart.rotation.y = 0.32 * Math.sin(now * 0.5);
        heart.rotation.x = 0.06 * Math.sin(now * 0.37);
      }

      if (ringT >= 0) {
        const ease = 1 - Math.pow(1 - ringT, 2);
        ring.scale.setScalar(1 + ease * 1.1);
        ringMat.opacity = 0.45 * ringAmp * (1 - ringT);
        ring.visible = true;
      } else {
        ring.visible = false;
      }
    },
    dispose() {
      window.removeEventListener(PULSE_EVENT, onPulse);
    },
  };
}

/**
 * The heart on its own: 3D where possible, a plain Heart icon otherwise. Both
 * beat on the "tether:pulse" event. Plain props only, so a preview can mount it
 * with sample data and fire the event itself.
 */
export default function PulseHeart({ unread = 0, className = "" }: { unread?: number; className?: string }) {
  // Beat once for unread pulses on the first mount only, not every time the
  // scene is rebuilt for a theme change.
  const firstBuild = useRef(true);
  const [flat, setFlat] = useState(false);

  // The fallback icon beats with a CSS scale.
  useEffect(() => {
    let off: ReturnType<typeof setTimeout> | null = null;
    const onPulse = () => {
      setFlat(true);
      if (off) clearTimeout(off);
      off = setTimeout(() => setFlat(false), 260);
    };
    window.addEventListener(PULSE_EVENT, onPulse);
    return () => {
      window.removeEventListener(PULSE_EVENT, onPulse);
      if (off) clearTimeout(off);
    };
  }, []);

  return (
    <Scene3D
      className={`h-[180px] w-full max-w-[260px] mx-auto ${className}`}
      label="A heart that beats when a pulse arrives"
      build={(stage) => {
        const beatOnStart = firstBuild.current && unread > 0;
        firstBuild.current = false;
        return buildHeart(stage, beatOnStart);
      }}
      fallback={
        <div className="h-[180px] grid place-items-center">
          <Heart
            size={72}
            fill="currentColor"
            aria-hidden
            className={`motion-safe:transition-transform duration-200 ${flat ? "scale-110" : "scale-100"}`}
            style={{ color: "rgb(var(--c-prim-bg))" }}
          />
        </div>
      }
    />
  );
}
