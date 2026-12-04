"use client";

// The Gratitude Tree in 3D: a procedural tree with one leaf per thanks.
//
// - The trunk and branches come from a fixed seed, so the tree is the same
//   shape on every visit and on both your phones.
// - Each leaf's spot comes from a hash of its gratitude's id, so a leaf keeps
//   its place when others are added or removed.
// - All leaves are one InstancedMesh (a single draw call), coloured by who
//   wrote them: yours in your accent, your partner's in the lighter accent.
// - New leaves grow in once. Leaves sway gently, and are still with
//   "reduce motion" on. Drag sideways to turn the tree; tap a leaf to find it
//   in the list.
//
// Data changes are pushed into the live scene rather than rebuilding it, so
// planting a leaf never flashes the canvas.
//
// Built-in materials only (MeshStandardMaterial / MeshBasicMaterial), so it
// renders under WebGPU and WebGL alike.

import { useCallback, useEffect, useRef } from "react";
import * as THREE from "three";
import Scene3D from "@/components/Scene3D";
import type { SceneHandlers, Stage } from "@/lib/three/stage";

export type TreeLeaf = { id: string; mine: boolean; text: string };

const MAX_LEAVES = 120;
const TREE_SEED = 20261204;

/** Small, fast, seedable PRNG. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a: a stable number from a gratitude's id. */
function hashId(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A tube that narrows from r0 at its base to r1 at its tip. */
function taperedTube(curve: THREE.Curve<THREE.Vector3>, r0: number, r1: number, segments = 24, radial = 8) {
  const geo = new THREE.TubeGeometry(curve, segments, 1, radial, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const centre = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let k = 0; k < pos.count; k++) {
    const i = Math.floor(k / (radial + 1));
    const t = i / segments;
    curve.getPointAt(t, centre);
    v.fromBufferAttribute(pos, k).sub(centre).multiplyScalar(THREE.MathUtils.lerp(r0, r1, t));
    pos.setXYZ(k, centre.x + v.x, centre.y + v.y, centre.z + v.z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

type Branch = { curve: THREE.CatmullRomCurve3; r0: number; r1: number; leafy: boolean };

/** The same tree every time: trunk, a leader, six limbs and their twigs. */
function growBranches(): Branch[] {
  const rng = mulberry32(TREE_SEED);
  const jitter = (n: number) => (rng() - 0.5) * n;
  const out: Branch[] = [];

  const trunk = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -1.3, 0),
    new THREE.Vector3(0.04, -0.8, 0.02),
    new THREE.Vector3(-0.03, -0.3, -0.02),
    new THREE.Vector3(0.02, 0.15, 0.01),
  ]);
  out.push({ curve: trunk, r0: 0.13, r1: 0.075, leafy: false });

  const top = trunk.getPointAt(1);
  out.push({
    curve: new THREE.CatmullRomCurve3([top.clone(), new THREE.Vector3(0.0, 0.75, 0.04), new THREE.Vector3(0.06, 1.2, -0.02)]),
    r0: 0.075,
    r1: 0.02,
    leafy: true,
  });

  const LIMBS = 6;
  for (let b = 0; b < LIMBS; b++) {
    const angle = (b / LIMBS) * Math.PI * 2 + jitter(0.5);
    const start = trunk.getPointAt(0.55 + rng() * 0.42);
    const dir = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
    const len = 0.85 + rng() * 0.35;
    const lift = 0.45 + rng() * 0.35;
    const pts = [
      start.clone(),
      start.clone().addScaledVector(dir, len * 0.35).add(new THREE.Vector3(jitter(0.08), lift * 0.45, jitter(0.08))),
      start.clone().addScaledVector(dir, len * 0.72).add(new THREE.Vector3(jitter(0.1), lift * 0.8, jitter(0.1))),
      start.clone().addScaledVector(dir, len).add(new THREE.Vector3(jitter(0.12), lift, jitter(0.12))),
    ];
    const limb = new THREE.CatmullRomCurve3(pts);
    out.push({ curve: limb, r0: 0.055, r1: 0.014, leafy: true });

    // Two twigs off each limb, angled either side of it.
    for (const [at, turn] of [[0.45, 0.65], [0.72, -0.6]] as const) {
      const s = limb.getPointAt(at);
      const a2 = angle + turn + jitter(0.3);
      const d2 = new THREE.Vector3(Math.cos(a2), 0, Math.sin(a2));
      const l2 = 0.38 + rng() * 0.2;
      out.push({
        curve: new THREE.CatmullRomCurve3([
          s.clone(),
          s.clone().addScaledVector(d2, l2 * 0.5).add(new THREE.Vector3(0, 0.16 + rng() * 0.08, 0)),
          s.clone().addScaledVector(d2, l2).add(new THREE.Vector3(jitter(0.06), 0.28 + rng() * 0.1, jitter(0.06))),
        ]),
        r0: 0.022,
        r1: 0.007,
        leafy: true,
      });
    }
  }
  return out;
}

/** A leaf outline, stem at the origin pointing up, with a slight cup. */
function leafGeometry() {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(0.1, 0.09, 0, 0.25);
  s.quadraticCurveTo(-0.1, 0.09, 0, 0);
  const geo = new THREE.ShapeGeometry(s, 8);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    pos.setZ(i, -6 * x * x); // cup the blade a little so it catches light
  }
  geo.computeVertexNormals();
  return geo;
}

type Placed = {
  id: string;
  mine: boolean;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: number;
  phase: number;
};

/** Where a leaf lives: decided by its id, never by its order. */
function placeLeaf(leaf: TreeLeaf, leafy: Branch[]): Placed {
  const rng = mulberry32(hashId(leaf.id));
  const branch = leafy[Math.floor(rng() * leafy.length)]!;
  // Biased toward the tips, where leaves actually cluster.
  const t = 0.4 + 0.6 * Math.sqrt(rng());
  const position = branch.curve.getPointAt(t);
  const off = new THREE.Vector3(rng() - 0.5, rng() - 0.35, rng() - 0.5).normalize().multiplyScalar(0.05 + rng() * 0.14);
  position.add(off);
  const quaternion = new THREE.Quaternion().setFromEuler(
    new THREE.Euler((rng() - 0.5) * 1.6, rng() * Math.PI * 2, (rng() - 0.5) * 2.2),
  );
  return { id: leaf.id, mine: leaf.mine, position, quaternion, scale: 0.85 + rng() * 0.35, phase: rng() * Math.PI * 2 };
}

export default function GratitudeTree3D({
  leaves,
  onPick,
  fallback,
}: {
  leaves: TreeLeaf[];
  /** Called with a gratitude's id when its leaf is tapped. */
  onPick?: (id: string) => void;
  /** The flat tree shown when 3D isn't available. */
  fallback?: React.ReactNode;
}) {
  // The live scene reads these; changing them never rebuilds the canvas.
  const leavesRef = useRef<TreeLeaf[]>(leaves);
  const versionRef = useRef(0);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  // Ids already on the tree, kept across rebuilds (theme changes) so only a
  // genuinely new leaf grows in.
  const seenRef = useRef<Set<string> | null>(null);
  if (seenRef.current === null) seenRef.current = new Set(leaves.map((l) => l.id));

  const key = leaves.map((l) => `${l.id}:${l.mine ? 1 : 0}`).join(",");
  useEffect(() => {
    leavesRef.current = leaves;
    versionRef.current += 1;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const build = useCallback((stage: Stage): SceneHandlers => {
    const { scene, camera, theme, dark, calm } = stage;
    const seen = seenRef.current!;

    // Light: a sky/ground fill and one sun, so it reads in both modes.
    scene.add(new THREE.HemisphereLight(0xffffff, theme.ink.clone().multiplyScalar(0.6), dark ? 1.1 : 1.35));
    const sun = new THREE.DirectionalLight(0xffffff, dark ? 1.6 : 1.9);
    sun.position.set(2.5, 4, 3);
    scene.add(sun);

    const tree = new THREE.Group();
    scene.add(tree);

    // Bark: between the muted grey and the ink, lifted a touch in the dark.
    // Bark is a fixed warm brown, lifted a little at night. Taking it from the
    // theme made the trunk near-white in dark mode, since "ink" is light there.
    const bark = new THREE.Color(dark ? "#b08a6a" : "#7a5a44").convertSRGBToLinear();
    const barkMat = new THREE.MeshStandardMaterial({ color: bark, roughness: 0.9, metalness: 0 });
    const branches = growBranches();
    for (const b of branches) tree.add(new THREE.Mesh(taperedTube(b.curve, b.r0, b.r1), barkMat));
    const leafy = branches.filter((b) => b.leafy);

    // A soft shadow on the ground: a flat dark ellipse, not a shadow map.
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(1, 48),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: dark ? 0.35 : 0.1, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.set(1.25, 0.9, 1);
    shadow.position.y = -1.31;
    scene.add(shadow);

    // Leaves: one instanced mesh, coloured per instance.
    const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0, side: THREE.DoubleSide });
    const leavesMesh = new THREE.InstancedMesh(leafGeometry(), leafMat, MAX_LEAVES);
    leavesMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    leavesMesh.count = 0;
    leavesMesh.frustumCulled = false; // instances move; the base bounds don't cover them
    tree.add(leavesMesh);

    const mineColour = theme.prim.clone();
    const theirsColour = theme.accent2.clone();
    const white = new THREE.Color(1, 1, 1);
    const tmpColour = new THREE.Color();

    let placed: Placed[] = [];
    const growStart = new Map<string, number>();
    let builtVersion = -1;
    let now = 0;
    let highlight: { index: number; until: number } | null = null;

    const sync = () => {
      builtVersion = versionRef.current;
      const list = leavesRef.current.slice(0, MAX_LEAVES);
      placed = list.map((l) => placeLeaf(l, leafy));
      for (const p of placed) {
        if (!seen.has(p.id)) {
          seen.add(p.id);
          if (!calm) growStart.set(p.id, now);
        }
      }
      leavesMesh.count = placed.length;
      placed.forEach((p, i) => leavesMesh.setColorAt(i, p.mine ? mineColour : theirsColour));
      if (leavesMesh.instanceColor) leavesMesh.instanceColor.needsUpdate = true;
      highlight = null;
    };

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const sway = new THREE.Quaternion();
    const zAxis = new THREE.Vector3(0, 0, 1);
    const s = new THREE.Vector3();

    const writeMatrices = () => {
      for (let i = 0; i < placed.length; i++) {
        const p = placed[i]!;
        const angle = calm ? 0 : Math.sin(now * 1.6 + p.phase) * 0.14;
        sway.setFromAxisAngle(zAxis, angle);
        q.copy(p.quaternion).multiply(sway);
        let grow = 1;
        const g0 = growStart.get(p.id);
        if (g0 !== undefined) {
          const k = Math.min(1, (now - g0) / 0.9);
          // Ease out with a small overshoot, like something unfurling.
          const c = 1.70158;
          grow = 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2);
          if (k >= 1) growStart.delete(p.id);
        }
        const lit = highlight && highlight.index === i ? 1.35 : 1;
        s.setScalar(p.scale * Math.max(0, grow) * lit);
        m.compose(p.position, q, s);
        leavesMesh.setMatrixAt(i, m);
      }
      leavesMesh.instanceMatrix.needsUpdate = true;
    };

    const paintHighlight = () => {
      placed.forEach((p, i) => {
        const base = p.mine ? mineColour : theirsColour;
        leavesMesh.setColorAt(i, highlight && highlight.index === i ? tmpColour.copy(base).lerp(white, 0.45) : base);
      });
      if (leavesMesh.instanceColor) leavesMesh.instanceColor.needsUpdate = true;
    };

    sync();
    writeMatrices();

    // Turning: drag sideways; it drifts to a stop. A slow idle turn otherwise.
    let spin = 0;
    let velocity = 0;
    let dragging = false;
    let downX = 0;
    let downY = 0;
    let lastX = 0;
    let moved = false;
    const canvas = stage.renderer.domElement;

    const onDown = (e: PointerEvent) => {
      dragging = true;
      moved = false;
      downX = lastX = e.clientX;
      downY = e.clientY;
      velocity = 0;
      canvas.setPointerCapture?.(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      if (Math.abs(e.clientX - downX) > 6 || Math.abs(e.clientY - downY) > 6) moved = true;
      spin += dx * 0.008;
      velocity = dx * 0.008;
    };
    const onUp = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      canvas.releasePointerCapture?.(e.pointerId);
      if (!moved) pick(e.clientX, e.clientY);
    };

    // Tap: the nearest leaf on screen within a finger's reach. Leaves are too
    // small to hit with an exact ray on a phone.
    const world = new THREE.Vector3();
    const pick = (clientX: number, clientY: number) => {
      if (placed.length === 0) return;
      const rect = canvas.getBoundingClientRect();
      tree.updateMatrixWorld();
      let best = -1;
      let bestD = 30 * 30;
      for (let i = 0; i < placed.length; i++) {
        world.copy(placed[i]!.position);
        tree.localToWorld(world);
        world.project(camera);
        if (world.z > 1) continue;
        const sx = rect.left + ((world.x + 1) / 2) * rect.width;
        const sy = rect.top + ((1 - world.y) / 2) * rect.height;
        const d = (sx - clientX) ** 2 + (sy - clientY) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      if (best < 0) return;
      highlight = { index: best, until: now + 1.4 };
      paintHighlight();
      writeMatrices();
      stage.renderer.render(scene, camera);
      pickRef.current?.(placed[best]!.id);
    };

    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);

    const frame = (width: number, height: number) => {
      // Fit the whole tree whatever the box's shape.
      const vHalf = THREE.MathUtils.degToRad(camera.fov / 2);
      const hHalf = Math.atan(Math.tan(vHalf) * (width / height));
      const dist = Math.max(1.6 / Math.tan(vHalf), 1.45 / Math.tan(hHalf));
      camera.position.set(0, 0.15, dist);
      camera.lookAt(0, 0.0, 0);
    };
    frame(stage.size.width, stage.size.height);

    return {
      resize: frame,
      tick: (dt, t) => {
        now = t;
        if (versionRef.current !== builtVersion) sync();
        if (highlight && now > highlight.until) {
          highlight = null;
          paintHighlight();
        }
        if (!dragging) {
          velocity *= Math.pow(0.04, dt); // drift to a stop
          spin += velocity + (calm ? 0 : dt * 0.06);
        }
        tree.rotation.y = spin;
        tree.rotation.z = calm ? 0 : Math.sin(t * 0.5) * 0.012;
        writeMatrices();
      },
      dispose: () => {
        canvas.removeEventListener("pointerdown", onDown);
        canvas.removeEventListener("pointermove", onMove);
        canvas.removeEventListener("pointerup", onUp);
        canvas.removeEventListener("pointercancel", onUp);
      },
    };
  }, []);

  const n = leaves.length;
  return (
    <Scene3D
      build={build}
      className="w-full max-w-[336px] aspect-[4/5] mx-auto"
      label={`Gratitude tree with ${n} ${n === 1 ? "leaf" : "leaves"}. Drag to turn it; tap a leaf to find it in the list below.`}
      fallback={fallback}
    />
  );
}
