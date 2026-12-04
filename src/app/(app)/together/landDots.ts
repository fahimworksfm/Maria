// Land as dots for the Together globe.
//
// The coastline comes from world-atlas (Natural Earth, 1:110m), drawn once onto a
// small equirectangular canvas. Points spread evenly over the sphere (a
// Fibonacci lattice) are then kept only where that canvas is land. The result
// is a flat array of unit-sphere positions, cached for the life of the page so
// a theme change doesn't redo the work.

import type { Feature, FeatureCollection, Geometry, Position } from "geojson";

const W = 720;
const H = 360;

/** Unit-sphere position for a latitude/longitude, in the globe's frame. */
export function latLngToVec(lat: number, lng: number): [number, number, number] {
  const phi = ((90 - lat) * Math.PI) / 180;
  const theta = ((lng + 180) * Math.PI) / 180;
  return [-Math.sin(phi) * Math.cos(theta), Math.cos(phi), Math.sin(phi) * Math.sin(theta)];
}

/** The inverse of latLngToVec. */
export function vecToLatLng(x: number, y: number, z: number): [number, number] {
  const lat = (Math.asin(Math.max(-1, Math.min(1, y))) * 180) / Math.PI;
  let lng = (Math.atan2(z, -x) * 180) / Math.PI - 180;
  if (lng < -180) lng += 360;
  return [lat, lng];
}

const px = (lng: number) => ((lng + 180) / 360) * W;
const py = (lat: number) => ((90 - lat) / 180) * H;

/**
 * Trace one ring onto the canvas path. Rings that cross the antimeridian are
 * unwrapped so they stay continuous, then drawn at -360/0/+360 so both halves
 * land on the canvas. A ring that wraps the whole way round (Antarctica) is
 * closed over the pole instead of straight across the map.
 */
function traceRing(ctx: CanvasRenderingContext2D, ring: Position[]) {
  if (ring.length < 3) return;
  const pts: [number, number][] = [];
  let prev = ring[0]![0]!;
  let offset = 0;
  for (const [lng0, lat] of ring as [number, number][]) {
    let lng = lng0 + offset;
    if (lng - prev > 180) {
      offset -= 360;
      lng -= 360;
    } else if (prev - lng > 180) {
      offset += 360;
      lng += 360;
    }
    pts.push([lng, lat]);
    prev = lng;
  }
  const lngs = pts.map((p) => p[0]);
  const span = Math.max(...lngs) - Math.min(...lngs);
  if (span > 350) {
    // Circles a pole: run along the bottom (or top) edge to close it.
    const avgLat = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const poleLat = avgLat < 0 ? -90 : 90;
    const first = pts[0]!;
    const last = pts[pts.length - 1]!;
    pts.push([last[0], poleLat], [first[0], poleLat]);
  }
  for (const shift of [-360, 0, 360]) {
    ctx.moveTo(px(pts[0]![0] + shift), py(pts[0]![1]));
    for (let i = 1; i < pts.length; i++) ctx.lineTo(px(pts[i]![0] + shift), py(pts[i]![1]));
    ctx.closePath();
  }
}

function drawGeometry(ctx: CanvasRenderingContext2D, g: Geometry | null) {
  if (!g) return;
  if (g.type === "Polygon") {
    for (const ring of g.coordinates) traceRing(ctx, ring);
  } else if (g.type === "MultiPolygon") {
    for (const poly of g.coordinates) for (const ring of poly) traceRing(ctx, ring);
  } else if (g.type === "GeometryCollection") {
    for (const sub of g.geometries) drawGeometry(ctx, sub);
  }
}

/** Rasterise land and return a land mask as a W*H byte array (1 = land). */
export function landMask(land: Feature | FeatureCollection): { mask: Uint8Array; width: number; height: number } {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#fff";
  const features = land.type === "FeatureCollection" ? land.features : [land];
  for (const f of features) {
    // Each polygon (with its holes) is filled on its own, so neighbouring
    // islands never cancel each other out under the even-odd rule.
    const g = f.geometry;
    const polys = g?.type === "MultiPolygon" ? g.coordinates.map((c) => ({ type: "Polygon" as const, coordinates: c })) : [g];
    for (const p of polys) {
      ctx.beginPath();
      drawGeometry(ctx, p as Geometry);
      ctx.fill("evenodd");
    }
  }
  const data = ctx.getImageData(0, 0, W, H).data;
  const mask = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) mask[i] = data[i * 4]! > 127 ? 1 : 0;
  return { mask, width: W, height: H };
}

/** Evenly spread points on the sphere, kept where the mask says land. */
export function landPoints(mask: Uint8Array, count: number): Float32Array {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count;
    const r = Math.sqrt(1 - y * y);
    const a = golden * i;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const [lat, lng] = vecToLatLng(x, y, z);
    const cx = Math.min(W - 1, Math.max(0, Math.floor(px(lng))));
    const cy = Math.min(H - 1, Math.max(0, Math.floor(py(lat))));
    if (mask[cy * W + cx]) out.push(x, y, z);
  }
  return new Float32Array(out);
}

let cached: Promise<Float32Array | null> | null = null;

/** Land dots on the unit sphere; downloads the coastline the first time only. */
export function loadLandDots(count = 16000): Promise<Float32Array | null> {
  cached ??= (async () => {
    try {
      const [{ feature }, topo] = await Promise.all([
        import("topojson-client"),
        import("world-atlas/land-110m.json"),
      ]);
      const topology = (topo as { default?: unknown }).default ?? topo;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const land = feature(topology as any, (topology as any).objects.land) as unknown as Feature | FeatureCollection;
      return landPoints(landMask(land).mask, count);
    } catch {
      cached = null; // try again next time rather than caching a failure
      return null;
    }
  })();
  return cached;
}
