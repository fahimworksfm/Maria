"use client";

import { useRef, useState } from "react";
import * as THREE from "three";
import Scene3D from "@/components/Scene3D";
import type { SceneHandlers, Stage } from "@/lib/three/stage";
import type { Pin } from "./PlacesMap";

// Places as standing pins on a small tilted board: a stylised, at-a-glance
// view beside the real 2D map. Positions come from a simple equirectangular
// projection fitted to your places, so the board always frames them all.
// Built-in materials only (see src/lib/three/stage.ts).

const BOARD = 5; // board width and depth, in scene units
const FIT = 3.6; // the pins' spread fits inside this

type PinObj = { id: string; group: THREE.Group; head: THREE.Mesh; base: number; visited: boolean };

function project(pins: Pin[]): Map<string, { x: number; z: number }> {
  const out = new Map<string, { x: number; z: number }>();
  if (pins.length === 0) return out;
  const lats = pins.map((p) => p.lat);
  const lngs = pins.map((p) => p.lng);
  const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const midLng = (Math.min(...lngs) + Math.max(...lngs)) / 2;
  const k = Math.cos((midLat * Math.PI) / 180);
  const raw = pins.map((p) => ({ id: p.id, x: (p.lng - midLng) * k, z: -(p.lat - midLat) }));
  const extent = Math.max(1e-6, ...raw.map((r) => Math.max(Math.abs(r.x), Math.abs(r.z))));
  // A single place (or several in one spot) sits in the middle.
  const s = extent < 1e-5 ? 0 : FIT / 2 / extent;
  for (const r of raw) out.set(r.id, { x: r.x * s, z: r.z * s });
  return out;
}

function buildBoard(stage: Stage, pins: Pin[], onPick: (id: string) => void, pickedRef: { current: string | null }): SceneHandlers {
  const { scene, camera, theme, dark, calm, renderer } = stage;
  camera.position.set(0, 5.4, 6.2);
  camera.lookAt(0, 0, 0.3);

  scene.add(new THREE.HemisphereLight(0xffffff, theme.ink.clone().multiplyScalar(0.5), dark ? 1.4 : 1.9 * Math.PI * 0.5));
  const key = new THREE.DirectionalLight(0xffffff, dark ? 1.6 : 2.2);
  key.position.set(3, 6, 4);
  scene.add(key);

  const world = new THREE.Group();
  scene.add(world);

  // The board: a thin slab with rounded feel from a slightly darker rim.
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(BOARD, 0.14, BOARD),
    new THREE.MeshStandardMaterial({ color: theme.panel.clone().lerp(theme.prim, dark ? 0.12 : 0.05), roughness: 0.9 }),
  );
  slab.position.y = -0.07;
  world.add(slab);
  const grid = new THREE.GridHelper(BOARD, 10, theme.muted, theme.muted);
  const gridMat = grid.material as THREE.LineBasicMaterial;
  gridMat.transparent = true;
  gridMat.opacity = dark ? 0.22 : 0.16;
  grid.position.y = 0.002;
  world.add(grid);

  const toGo = theme.prim;
  const been = theme.muted.clone().lerp(theme.accent2, 0.4);
  const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: dark ? 0.35 : 0.14, depthWrite: false });
  const shadowGeo = new THREE.CircleGeometry(0.16, 24);
  const coneGeo = new THREE.ConeGeometry(0.08, 0.46, 18);
  const headGeo = new THREE.SphereGeometry(0.15, 24, 16);

  const where = project(pins);
  const objs: PinObj[] = [];
  for (const p of pins) {
    const at = where.get(p.id);
    if (!at) continue;
    const color = p.visited ? been : toGo;
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.05 });
    const group = new THREE.Group();
    const cone = new THREE.Mesh(coneGeo, mat);
    cone.rotation.x = Math.PI; // point down
    cone.position.y = 0.23;
    const head = new THREE.Mesh(headGeo, mat);
    head.position.y = 0.52;
    group.add(cone, head);
    group.position.set(at.x, 0, at.z);
    group.userData.id = p.id;
    cone.userData.id = p.id;
    head.userData.id = p.id;
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(at.x + 0.05, 0.004, at.z + 0.04);
    world.add(shadow, group);
    objs.push({ id: p.id, group, head, base: 0, visited: p.visited });
  }

  // Drag turns the board a little; a tap picks the nearest pin.
  const canvas = renderer.domElement;
  let turn = 0;
  let target = 0;
  let down: { x: number; y: number; turn: number } | null = null;
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const tmp = new THREE.Vector3();

  const pick = (clientX: number, clientY: number) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(objs.flatMap((o) => o.group.children), false)[0];
    let id = (hit?.object.userData.id as string | undefined) ?? null;
    if (!id) {
      // Forgiving: the closest pin head on screen within ~28px.
      let best = 28;
      for (const o of objs) {
        o.head.getWorldPosition(tmp).project(camera);
        const dx = ((tmp.x + 1) / 2) * r.width - (clientX - r.left);
        const dy = ((1 - tmp.y) / 2) * r.height - (clientY - r.top);
        const d = Math.hypot(dx, dy);
        if (d < best) {
          best = d;
          id = o.id;
        }
      }
    }
    if (id) {
      pickedRef.current = id;
      onPick(id);
    }
  };

  const onDown = (e: PointerEvent) => {
    down = { x: e.clientX, y: e.clientY, turn: target };
  };
  const onMove = (e: PointerEvent) => {
    if (!down) return;
    const dx = e.clientX - down.x;
    target = Math.max(-0.7, Math.min(0.7, down.turn + dx * 0.006));
  };
  const onUp = (e: PointerEvent) => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved < 6) pick(e.clientX, e.clientY);
  };
  const onCancel = () => {
    down = null;
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onCancel);

  return {
    tick: (dt, t) => {
      turn += (target - turn) * Math.min(1, dt * (calm ? 30 : 8));
      world.rotation.y = turn;
      for (const o of objs) {
        const on = pickedRef.current === o.id;
        const lift = on ? 0.18 + (calm ? 0 : Math.sin(t * 3) * 0.04) : 0;
        const scale = on ? 1.35 : 1;
        o.group.position.y += (lift - o.group.position.y) * Math.min(1, dt * 10);
        const s = o.group.scale.x + (scale - o.group.scale.x) * Math.min(1, dt * 10);
        o.group.scale.setScalar(s);
      }
    },
    dispose: () => {
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onCancel);
    },
  };
}

export default function Places3D({ pins, onPick }: { pins: Pin[]; onPick?: (id: string) => void }) {
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const pickedRef = useRef<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const key = pins.map((p) => `${p.id}:${p.visited ? 1 : 0}`).join(",");
  const name = pins.find((p) => p.id === picked)?.name;

  return (
    <div className="space-y-1.5">
      <Scene3D
        className="w-full aspect-[4/3] max-h-[340px] rounded-xl3 overflow-hidden border border-line bg-panel"
        deps={[key]}
        label={`A 3D board with ${pins.length} ${pins.length === 1 ? "place" : "places"} as pins`}
        build={(stage) =>
          buildBoard(
            stage,
            pins,
            (id) => {
              setPicked(id);
              pickRef.current?.(id);
            },
            pickedRef,
          )
        }
        fallback={<p className="px-4 pt-[30%] text-center text-muted text-sm">3D isn&apos;t available on this device. Switch back to Map.</p>}
      />
      <p className="stamp text-center" aria-live="polite">
        {name ? name : "Drag to turn · tap a pin to find it"}
      </p>
    </div>
  );
}
