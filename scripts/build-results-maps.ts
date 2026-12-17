// Builds the lightweight district maps used on the results page:
// public/maps/results-nc-house.json and results-nc-senate.json.
//
// The full district GeoJSON (1–1.6 MB) is far more detail than a ~700px map
// needs. This projects each district once, simplifies it, and stores it as a
// ready-to-draw SVG path (about 1/10 the size), so the browser needs no map
// library. Re-run only if the district lines change:
//
//   npx tsx scripts/build-results-maps.ts
import { readFileSync, writeFileSync } from "fs";
import type { FeatureCollection, Polygon, MultiPolygon, Position } from "geojson";

const WIDTH = 1000; // viewBox width; height follows the state's shape
const TOLERANCE = 0.6; // simplification tolerance, in viewBox units (~0.6px)

type Pt = [number, number];

// Equirectangular, with longitude scaled by cos(latitude) at NC's middle so
// the state isn't stretched sideways.
const K = Math.cos((35.3 * Math.PI) / 180);

function load(file: string): FeatureCollection<Polygon | MultiPolygon> {
  return JSON.parse(readFileSync(`public/maps/${file}`, "utf8"));
}

function rings(geom: Polygon | MultiPolygon): Position[][] {
  return geom.type === "Polygon" ? geom.coordinates : geom.coordinates.flat();
}

// Douglas–Peucker line simplification.
function simplify(points: Pt[], tol: number): Pt[] {
  if (points.length <= 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = points[a];
    const [bx, by] = points[b];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy) || 1;
    let best = -1;
    let bestDist = tol;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = points[i];
      const dist = Math.abs(dy * px - dx * py + bx * ay - by * ax) / len;
      if (dist > bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

// A closed ring as a compact relative SVG path ("M12 34l3-2 4 1…z").
function ringPath(points: Pt[]): string {
  const rounded = points.map(([x, y]) => [Math.round(x), Math.round(y)] as Pt);
  const deltas: number[] = [];
  for (let i = 1; i < rounded.length; i++) {
    const dx = rounded[i][0] - rounded[i - 1][0];
    const dy = rounded[i][1] - rounded[i - 1][1];
    if (dx === 0 && dy === 0) continue;
    deltas.push(dx, dy);
  }
  if (deltas.length < 4) return "";
  return `M${rounded[0][0]} ${rounded[0][1]}l${deltas.join(" ").replace(/ -/g, "-")}z`;
}

const outline = load("nc-outline.geojson");

// Fit the projection to the state outline.
let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
for (const f of outline.features)
  for (const ring of rings(f.geometry))
    for (const [lon, lat] of ring) {
      const x = lon * K;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, -lat);
      maxY = Math.max(maxY, -lat);
    }
const PAD = 4;
const scale = (WIDTH - 2 * PAD) / (maxX - minX);
const HEIGHT = Math.ceil((maxY - minY) * scale + 2 * PAD);
const project = ([lon, lat]: Position): Pt => [PAD + (lon * K - minX) * scale, PAD + (-lat - minY) * scale];

// A closed ring starts and ends on the same point, which Douglas–Peucker
// can't split on, so simplify it as two halves split at the farthest point.
function simplifyRing(points: Pt[], tol: number): Pt[] {
  const [x0, y0] = points[0];
  let far = 0;
  let farDist = -1;
  points.forEach(([x, y], i) => {
    const d = Math.hypot(x - x0, y - y0);
    if (d > farDist) {
      farDist = d;
      far = i;
    }
  });
  const first = simplify(points.slice(0, far + 1), tol);
  const second = simplify(points.slice(far), tol);
  return [...first, ...second.slice(1)];
}

function featurePath(geom: Polygon | MultiPolygon, tol: number): string {
  return rings(geom)
    .map((ring) => ringPath(simplifyRing(ring.map(project), tol)))
    .join("");
}

const outlinePath = outline.features.map((f) => featurePath(f.geometry, TOLERANCE * 1.5)).join("");

for (const [chamber, file] of [
  ["nc-house", "nc-house.geojson"],
  ["nc-senate", "nc-senate.geojson"],
] as const) {
  const districts: Record<string, string> = {};
  for (const f of load(file).features) {
    const d = parseInt(String(f.properties?.DISTRICT), 10);
    if (Number.isFinite(d)) districts[d] = featurePath(f.geometry, TOLERANCE);
  }
  const out = `public/maps/results-${chamber}.json`;
  const json = JSON.stringify({ viewBox: `0 0 ${WIDTH} ${HEIGHT}`, outline: outlinePath, districts });
  writeFileSync(out, json);
  console.log(`Wrote ${out}: ${Object.keys(districts).length} districts, ${(json.length / 1024).toFixed(0)} KB`);
}
