"use client";

import { useRef } from "react";
import * as THREE from "three";
import Scene3D from "@/components/Scene3D";
import type { SceneHandlers, Stage } from "@/lib/three/stage";

// A wooden shelf of keepsakes, one per date that matters: a ring for an
// anniversary, a wrapped gift for a birthday, a star for a milestone, a key for
// anything else. All procedural, built-in materials only (see
// src/lib/three/stage.ts). The soonest date's keepsake turns slowly.

export type Keepsake = { id: string; name: string; kind: string };

export const PER_SHELF = 4;
// Box proportions by number of shelves, so each keepsake stays a useful size.
// Written out in full so Tailwind sees every class.
const ASPECT = ["aspect-[4/1.75]", "aspect-[4/2.8]", "aspect-[4/3.85]", "aspect-[4/4.9]", "aspect-[4/5.95]", "aspect-[4/7]"];
const CELL = 1.05; // horizontal spacing
const SHELF_GAP = 1.15; // vertical spacing

/** A small "studio" to reflect, so metals read as metal rather than black. */
function studio(theme: Stage["theme"]): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d")!;
  const top = `#${theme.panel.clone().convertLinearToSRGB().getHexString()}`;
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(0.45, top);
  grad.addColorStop(0.55, "#8a7f74");
  grad.addColorStop(1, "#3a3430");
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 128);
  // Two soft "windows" for long highlights.
  g.fillStyle = "rgba(255,255,255,0.9)";
  g.fillRect(40, 20, 50, 30);
  g.fillRect(170, 24, 40, 26);
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function ring(gold: THREE.Material, gem: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.045, 18, 48), gold);
  band.rotation.x = 0.25;
  band.position.y = 0.22;
  const stone = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), gem);
  stone.position.set(0, 0.46, 0.05);
  stone.scale.set(1, 1.15, 1);
  const setting = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.05, 12), gold);
  setting.position.set(0, 0.405, 0.05);
  g.add(band, setting, stone);
  return g;
}

function gift(box: THREE.Material, ribbon: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const s = 0.36;
  const body = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), box);
  body.position.y = s / 2;
  const r1 = new THREE.Mesh(new THREE.BoxGeometry(s + 0.01, s + 0.01, 0.06), ribbon);
  r1.position.y = s / 2;
  const r2 = new THREE.Mesh(new THREE.BoxGeometry(0.06, s + 0.01, s + 0.01), ribbon);
  r2.position.y = s / 2;
  const bowGeo = new THREE.TorusGeometry(0.06, 0.018, 10, 24);
  const b1 = new THREE.Mesh(bowGeo, ribbon);
  b1.position.set(-0.05, s + 0.04, 0);
  b1.rotation.set(0, 0, 0.6);
  const b2 = new THREE.Mesh(bowGeo, ribbon);
  b2.position.set(0.05, s + 0.04, 0);
  b2.rotation.set(0, 0, -0.6);
  g.add(body, r1, r2, b1, b2);
  return g;
}

function star(gold: THREE.Material): THREE.Group {
  const shape = new THREE.Shape();
  const points = 5;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? 0.24 : 0.1;
    const a = (i / (points * 2)) * Math.PI * 2 + Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.02, bevelSegments: 3 });
  geo.center();
  const m = new THREE.Mesh(geo, gold);
  m.position.y = 0.27;
  const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.04, 20), gold);
  stand.position.y = 0.02;
  const g = new THREE.Group();
  g.add(stand, m);
  return g;
}

function key(brass: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const bow = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.025, 12, 32), brass);
  bow.position.y = 0.46;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.32, 12), brass);
  shaft.position.y = 0.23;
  const t1 = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.03, 0.025), brass);
  t1.position.set(0.04, 0.1, 0);
  const t2 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.025), brass);
  t2.position.set(0.03, 0.16, 0);
  g.add(bow, shaft, t1, t2);
  // Leaning slightly, as a key would against the back of a shelf.
  g.rotation.z = 0.12;
  return g;
}

function buildShelf(stage: Stage, items: Keepsake[], onPick: (id: string) => void): SceneHandlers {
  const { scene, camera, theme, dark, calm, renderer } = stage;
  const rows = Math.max(1, Math.ceil(items.length / PER_SHELF));
  const width = PER_SHELF * CELL;
  const height = rows * SHELF_GAP;

  const env = studio(theme);
  scene.environment = env;

  scene.add(new THREE.HemisphereLight(0xffffff, 0x5a4636, dark ? 1.2 : 1.7));
  const keyLight = new THREE.DirectionalLight(0xfff4e6, dark ? 1.6 : 2.1);
  keyLight.position.set(2.5, 4, 5);
  scene.add(keyLight);

  // Fit the whole case in view.
  const fov = (camera.fov * Math.PI) / 180;
  const fitH = (height + 0.6) / 2 / Math.tan(fov / 2);
  const fitW = (width + 0.4) / 2 / Math.tan(fov / 2) / Math.max(0.5, camera.aspect);
  const dist = Math.max(fitH, fitW) + 0.15;
  camera.position.set(0, height / 2 + 0.2, dist);
  camera.lookAt(0, height / 2 - 0.05, 0);

  const wood = new THREE.MeshStandardMaterial({ color: new THREE.Color(dark ? "#8a6448" : "#a47a58").convertSRGBToLinear(), roughness: 0.75 });
  const back = new THREE.MeshStandardMaterial({ color: new THREE.Color(dark ? "#3d3027" : "#e9dccd").convertSRGBToLinear(), roughness: 0.95 });

  const caseGroup = new THREE.Group();
  scene.add(caseGroup);
  const backPanel = new THREE.Mesh(new THREE.BoxGeometry(width + 0.3, height + 0.3, 0.05), back);
  backPanel.position.set(0, height / 2, -0.42);
  caseGroup.add(backPanel);
  for (let r = 0; r <= rows; r++) {
    const plank = new THREE.Mesh(new THREE.BoxGeometry(width + 0.3, 0.07, 0.86), wood);
    plank.position.set(0, r * SHELF_GAP - 0.035, 0);
    caseGroup.add(plank);
  }
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, height + 0.07, 0.86), wood);
    post.position.set(side * (width / 2 + 0.15), height / 2 - 0.035, 0);
    caseGroup.add(post);
  }

  // Warm yellow gold; a lower metalness keeps it gold rather than copper under
  // the small studio reflection.
  const gold = new THREE.MeshStandardMaterial({ color: new THREE.Color("#f2c24e").convertSRGBToLinear(), metalness: 0.55, roughness: 0.3 });
  const brass = new THREE.MeshStandardMaterial({ color: new THREE.Color("#d4a85c").convertSRGBToLinear(), metalness: 0.5, roughness: 0.4 });
  const gem = new THREE.MeshStandardMaterial({ color: theme.accent2, metalness: 0.1, roughness: 0.08, emissive: theme.accent2, emissiveIntensity: 0.15 });
  const box = new THREE.MeshStandardMaterial({ color: theme.prim, roughness: 0.6 });
  const ribbon = new THREE.MeshStandardMaterial({ color: new THREE.Color("#f4f1ea").convertSRGBToLinear(), roughness: 0.5 });

  type Obj = { id: string; group: THREE.Group };
  const objs: Obj[] = [];
  items.forEach((item, i) => {
    const row = rows - 1 - Math.floor(i / PER_SHELF); // first items on the top shelf
    const col = i % PER_SHELF;
    const obj =
      item.kind === "anniversary" ? ring(gold, gem)
      : item.kind === "birthday" ? gift(box, ribbon)
      : item.kind === "milestone" ? star(gold)
      : key(brass);
    obj.position.set(-width / 2 + CELL / 2 + col * CELL, row * SHELF_GAP, 0.05);
    // Modelled small; shown at a size that fills its cubby.
    obj.scale.setScalar(1.55);
    // A little variety, stable per position.
    obj.rotation.y += ((i * 37) % 11) / 11 - 0.5;
    obj.traverse((o) => (o.userData.id = item.id));
    caseGroup.add(obj);
    objs.push({ id: item.id, group: obj });
  });

  // Tap a keepsake to find its date in the list. Slight drag tilts the case.
  const canvas = renderer.domElement;
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let down: { x: number; y: number } | null = null;
  let tilt = 0;
  let tiltTarget = 0;
  let lifted: string | null = null;
  const onDown = (e: PointerEvent) => {
    down = { x: e.clientX, y: e.clientY };
  };
  const onMove = (e: PointerEvent) => {
    if (down) tiltTarget = Math.max(-0.35, Math.min(0.35, (e.clientX - down.x) * 0.004));
  };
  const onUp = (e: PointerEvent) => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    tiltTarget = 0;
    if (moved > 6) return;
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(objs.map((o) => o.group), true)[0];
    const id = hit?.object.userData.id as string | undefined;
    if (id) {
      lifted = id;
      onPick(id);
    }
  };
  const onCancel = () => {
    down = null;
    tiltTarget = 0;
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onCancel);

  const baseY = new Map(objs.map((o) => [o.id, o.group.position.y]));
  return {
    tick: (dt) => {
      tilt += (tiltTarget - tilt) * Math.min(1, dt * 6);
      caseGroup.rotation.y = tilt;
      // The soonest date turns slowly; a tapped one lifts briefly.
      if (!calm && objs[0]) objs[0].group.rotation.y += dt * 0.6;
      for (const o of objs) {
        const target = (baseY.get(o.id) ?? 0) + (lifted === o.id ? 0.12 : 0);
        o.group.position.y += (target - o.group.position.y) * Math.min(1, dt * 8);
      }
    },
    dispose: () => {
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onCancel);
      scene.environment = null;
      env.dispose();
    },
  };
}

export default function KeepsakeShelf3D({
  items,
  onPick,
  fallback,
}: {
  items: Keepsake[];
  onPick: (id: string) => void;
  fallback: React.ReactNode;
}) {
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const rows = Math.min(ASPECT.length, Math.max(1, Math.ceil(items.length / PER_SHELF)));
  const key = items.map((i) => `${i.id}:${i.kind}`).join(",");
  return (
    <Scene3D
      className={`w-full rounded-xl3 overflow-hidden border border-line bg-panel max-h-[460px] ${ASPECT[rows - 1]}`}
      // Taller with more shelves, so each keepsake stays a useful size.
      options={{ fov: 32 }}
      deps={[key]}
      label={`A shelf of ${items.length} keepsakes, one for each date`}
      build={(stage) => buildShelf(stage, items, (id) => pickRef.current(id))}
      fallback={fallback}
    />
  );
}
