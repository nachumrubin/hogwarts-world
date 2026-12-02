// usage (from dev/tree-lab): node tools/evidence/wiggen4-validation/habitat.ts wiggen4:ancient <creatureRadius> <out.json> [startDist] [mouthDist]
// Mesh-based habitat validation for a Wiggentree V3/V4 specimen: everything is measured on the generated LOD0 mesh
// (triangles) plus the terrain as the floor — not on the generator's intended chamber frame.
//   • swept-sphere accessibility: flood fill on a 0.1 m grid through cells whose clearance (distance to the nearest
//     triangle, and height above the terrain) admits a sphere of the creature's radius; accessible if the fill from a
//     point outside the entrance reaches the chamber centre
//   • usable interior volume: reached cells inside the bole's footprint (creature-centre volume), and air volume
//   • floor and ceiling clearance at the chamber centre (vertical ray casts), entrance opening in the mouth plane
import { buildSpecimen } from '../../../src/build.ts';
import { groundAt } from '../../../src/framework/math.ts';
import { writeFileSync } from 'node:fs';
type V = [number, number, number];
const id = process.argv[2], RC = +(process.argv[3] ?? 0.45), out = process.argv[4], START = process.argv[5] ? +process.argv[5] : 0, MOUTH = process.argv[6] ? +process.argv[6] : 0;
const b = buildSpecimen(id, [0]); const { v, i } = b.lods[0]; const S = 16;
const info = b.diag.info as any; const ch0 = info.chamber;
const ch = ch0 && !ch0.ex ? { ...ch0, ex: ch0.axis, radii: [ch0.radius, ch0.height / 2, ch0.radius] } : ch0;
const YTOP = ch ? ch.center[1] + ch.radii[1] * 2 + 2 : 7;
if (!ch) { console.log('no chamber'); process.exit(0); }
// triangles in a spatial hash (0.5 m)
const C = 0.5, hash = new Map<number, number[]>();
const key = (x: number, y: number, z: number) => ((Math.floor(x / C) + 512) * 1024 + Math.floor(y / C) + 512) * 1024 + Math.floor(z / C) + 512;
const P = (k: number): V => [v[k * S], v[k * S + 1], v[k * S + 2]];
for (let t = 0; t < i.length; t += 3) {
  const a = P(i[t]), bb = P(i[t + 1]), c = P(i[t + 2]);
  if (Math.min(a[1], bb[1], c[1]) > YTOP + 1) continue;
  const lo = [0, 1, 2].map((k) => Math.floor(Math.min(a[k], bb[k], c[k]) / C)), hi = [0, 1, 2].map((k) => Math.floor(Math.max(a[k], bb[k], c[k]) / C));
  for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) { const kk = ((x + 512) * 1024 + y + 512) * 1024 + z + 512; let l = hash.get(kk); if (!l) hash.set(kk, (l = [])); l.push(t); }
}
const sub = (a: V, b2: V): V => [a[0] - b2[0], a[1] - b2[1], a[2] - b2[2]], dot = (a: V, b2: V) => a[0] * b2[0] + a[1] * b2[1] + a[2] * b2[2];
// closest point on triangle (Ericson), squared distance
function d2tri(p: V, a: V, b2: V, c: V): number {
  const ab = sub(b2, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap); if (d1 <= 0 && d2 <= 0) return dot(ap, ap);
  const bp = sub(p, b2), d3 = dot(ab, bp), d4 = dot(ac, bp); if (d3 >= 0 && d4 <= d3) return dot(bp, bp);
  const vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) { const t = d1 / (d1 - d3); const q = sub(p, [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t]); return dot(q, q); }
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp); if (d6 >= 0 && d5 <= d6) return dot(cp, cp);
  const vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) { const t = d2 / (d2 - d6); const q = sub(p, [a[0] + ac[0] * t, a[1] + ac[1] * t, a[2] + ac[2] * t]); return dot(q, q); }
  const va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const t = (d4 - d3) / (d4 - d3 + d5 - d6); const q = sub(p, [b2[0] + (c[0] - b2[0]) * t, b2[1] + (c[1] - b2[1]) * t, b2[2] + (c[2] - b2[2]) * t]); return dot(q, q); }
  const den = 1 / (va + vb + vc), vv = vb * den, w = vc * den; const q = sub(p, [a[0] + ab[0] * vv + ac[0] * w, a[1] + ab[1] * vv + ac[1] * w, a[2] + ab[2] * vv + ac[2] * w]); return dot(q, q);
}
// does a sphere of radius r at p touch any triangle?
function clear(p: V, r: number): boolean {
  if (p[1] - r < groundAt(p[0], p[2])) return false;
  const lo = [p[0] - r, p[1] - r, p[2] - r].map((x) => Math.floor(x / C)), hi = [p[0] + r, p[1] + r, p[2] + r].map((x) => Math.floor(x / C));
  const seen = new Set<number>();
  for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
    const l = hash.get(((x + 512) * 1024 + y + 512) * 1024 + z + 512); if (!l) continue;
    for (const t of l) { if (seen.has(t)) continue; seen.add(t); if (d2tri(p, P(i[t]), P(i[t + 1]), P(i[t + 2])) < r * r) return false; }
  }
  return true;
}
// vertical ray against triangles (first hit above/below)
function rayY(p: V, up: boolean): number {
  let best = up ? Infinity : -Infinity;
  for (let y = Math.floor((up ? p[1] : p[1] - 8) / C); y <= Math.floor((up ? p[1] + 8 : p[1]) / C); y++) {
    const l = hash.get(((Math.floor(p[0] / C) + 512) * 1024 + y + 512) * 1024 + Math.floor(p[2] / C) + 512); if (!l) continue;
    for (const t of l) {
      const a = P(i[t]), b2 = P(i[t + 1]), c = P(i[t + 2]);
      // barycentric in xz
      const d = (b2[2] - c[2]) * (a[0] - c[0]) + (c[0] - b2[0]) * (a[2] - c[2]); if (Math.abs(d) < 1e-12) continue;
      const l1 = ((b2[2] - c[2]) * (p[0] - c[0]) + (c[0] - b2[0]) * (p[2] - c[2])) / d, l2 = ((c[2] - a[2]) * (p[0] - c[0]) + (a[0] - c[0]) * (p[2] - c[2])) / d, l3 = 1 - l1 - l2;
      if (l1 < 0 || l2 < 0 || l3 < 0) continue;
      const y2 = l1 * a[1] + l2 * b2[1] + l3 * c[1];
      if (up ? y2 > p[1] && y2 < best : y2 < p[1] && y2 > best) best = y2;
    }
  }
  return best;
}
const cc: V = ch.center, ex: V = ch.ex, G = 0.1;
// flood fill (creature-centre cells) from outside the entrance
const SD = START || info.trunkR + 2.5, R0 = SD + 1, ox = cc[0] - R0, oz = cc[2] - R0, NX = Math.ceil((2 * R0) / G), NY = Math.ceil(YTOP / G), NZ = NX;
const idx = (a: number, bq: number, c: number) => a + NX * (bq + NY * c);
const state = new Uint8Array(NX * NY * NZ);   // 0 unknown, 1 free+visited, 2 blocked
const cell = (a: number, bq: number, c: number): V => [ox + (a + 0.5) * G, (bq + 0.5) * G, oz + (c + 0.5) * G];
const startP: V = [cc[0] + ex[0] * SD, RC + 0.25 + groundAt(cc[0] + ex[0] * SD, cc[2] + ex[2] * SD), cc[2] + ex[2] * SD];
const toCell = (p: V) => [Math.floor((p[0] - ox) / G), Math.floor(p[1] / G), Math.floor((p[2] - oz) / G)];
const q: number[] = []; const s0 = toCell(startP); q.push(idx(s0[0], s0[1], s0[2])); state[q[0]] = 1;
const margin = RC + 0.05;   // the sphere moves 0.1 m between cell centres: 5 cm margin keeps the sweep clear
// the room: within its horizontal radius (+0.5 m of wall relief) and below its ceiling — not the air between buttresses
const roomR = Math.max(ch.radii[0], ch.radii[2]) + 0.5;
const bole = (p: V) => Math.hypot(p[0] - cc[0], p[2] - cc[2]) < roomR && p[1] < cc[1] + ch.radii[1] + 0.6;
// the route must use the entrance: everything behind the room (the back window side) is closed for the fill
const behind = (p: V) => (p[0] - cc[0]) * ex[0] + (p[2] - cc[2]) * ex[2] < -(ch.radii[0] + 0.2);
let reached = 0, inside = 0, head = 0, t0 = performance.now();
while (head < q.length) {
  const id0 = q[head++]; const a = id0 % NX, bq = Math.floor(id0 / NX) % NY, c = Math.floor(id0 / (NX * NY));
  reached++; if (bole(cell(a, bq, c))) inside++;
  for (const [da, db, dc] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
    const A = a + da, Bq = bq + db, Cq = c + dc; if (A < 0 || Bq < 0 || Cq < 0 || A >= NX || Bq >= NY || Cq >= NZ) continue;
    const j = idx(A, Bq, Cq); if (state[j]) continue;
    const p = cell(A, Bq, Cq);
    // stay near the tree: the fill only needs the approach and the interior
    if (Math.hypot(p[0] - cc[0], p[2] - cc[2]) > R0 - 0.05 || behind(p)) { state[j] = 2; continue; }
    if (clear(p, margin)) { state[j] = 1; q.push(j); } else state[j] = 2;
  }
  if (reached > 3e6) break;
}
const ccCell = toCell([cc[0], Math.max(cc[1], RC + 0.1 + groundAt(cc[0], cc[2])), cc[2]]);
// nearest reached cell to the chamber centre (the centre itself may sit on a ledge)
let bestD = Infinity;
for (let c = 0; c < NZ; c++) for (let bq = 0; bq < NY; bq++) for (let a = 0; a < NX; a++) if (state[idx(a, bq, c)] === 1) { const p = cell(a, bq, c); const d = Math.hypot(p[0] - cc[0], p[2] - cc[2]); if (d < bestD && p[1] < cc[1] + ch.radii[1]) bestD = d; }
const accessible = state[idx(ccCell[0], ccCell[1], ccCell[2])] === 1 || bestD < 0.3;   // via the entrance only
// floor / ceiling at the chamber centre
const floorY = Math.max(groundAt(cc[0], cc[2]), rayY([cc[0], Math.max(1.0, cc[1]), cc[2]], false));
const ceilY = rayY([cc[0], floorY + 0.2, cc[2]], true);
// air (any clearance) inside the bole connected to the chamber: flood with a 5 cm probe from the centre
const air = new Uint8Array(NX * NY * NZ); let airN = 0; const aq: number[] = []; const a0 = toCell([cc[0], floorY + 0.3, cc[2]]); const ja = idx(a0[0], a0[1], a0[2]);
if (clear(cell(a0[0], a0[1], a0[2]), 0.05)) { air[ja] = 1; aq.push(ja); }
let ah = 0;
while (ah < aq.length) {
  const id0 = aq[ah++]; const a = id0 % NX, bq = Math.floor(id0 / NX) % NY, c = Math.floor(id0 / (NX * NY)); airN++;
  for (const [da, db, dc] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
    const A = a + da, Bq = bq + db, Cq = c + dc; if (A < 0 || Bq < 0 || Cq < 0 || A >= NX || Bq >= NY || Cq >= NZ) continue;
    const j = idx(A, Bq, Cq); if (air[j]) continue; const p = cell(A, Bq, Cq);
    if (!bole(p)) { air[j] = 2; continue; }
    if (clear(p, 0.05)) { air[j] = 1; aq.push(j); } else air[j] = 2;
  }
}
// entrance opening: free (5 cm) cells in the plane across the entrance at the outer wall
let ew = 0, eh = 0; { const xs = [] as number[], ys = [] as number[]; const mouth = MOUTH || info.trunkR * 0.95; const gm = groundAt(cc[0] + ex[0] * mouth, cc[2] + ex[2] * mouth);
  for (let z = -3; z <= 3; z += 0.05) for (let y = 0.02; y <= YTOP; y += 0.05) { const p: V = [cc[0] + ex[0] * mouth - ex[2] * z, gm + y, cc[2] + ex[2] * mouth + ex[0] * z]; if (clear(p, 0.04) && Math.abs(z) < 3) { xs.push(z); ys.push(y); } }
  // the opening = the connected run around the axis at mid height
  const yMid = Math.round((cc[1] - gm) / 0.05) * 0.05 + 0.02; const mid = xs.filter((z, k) => Math.abs(ys[k] - yMid) < 0.03); if (mid.length) { let lo2 = 0, hi2 = 0; while (mid.some((z) => Math.abs(z - (lo2 - 0.05)) < 0.026)) lo2 -= 0.05; while (mid.some((z) => Math.abs(z - (hi2 + 0.05)) < 0.026)) hi2 += 0.05; ew = hi2 - lo2; }
  const col = ys.filter((y, k) => Math.abs(xs[k]) < 0.03).sort((a, b) => a - b); let lo3 = yMid, hi3 = yMid; while (col.some((y) => Math.abs(y - (hi3 + 0.05)) < 0.026)) hi3 += 0.05; while (col.some((y) => Math.abs(y - (lo3 - 0.05)) < 0.026)) lo3 -= 0.05; eh = col.some((y) => Math.abs(y - yMid) < 0.026) ? hi3 - lo3 : 0; }
const res = {
  id, creatureRadius: RC, accessible, reachedCells: reached, interiorCreatureVolume_m3: +(inside * G ** 3).toFixed(2), interiorAirVolume_m3: +(airN * G ** 3).toFixed(2),
  floorY: +floorY.toFixed(2), ceilingY: +ceilY.toFixed(2), headroom_m: +(ceilY - floorY).toFixed(2), entranceWidth_m: +ew.toFixed(2), entranceHeight_m: +eh.toFixed(2), ms: Math.round(performance.now() - t0),
};
console.log(JSON.stringify(res, null, 1));
if (out) {
  // save a top-down map of the reached creature cells (mid-height slice) and the air cells for the review sheet
  const slice: number[][] = []; const yb = Math.floor((floorY + RC + 0.2) / G);
  for (let c = 0; c < NZ; c++) { const row: number[] = []; for (let a = 0; a < NX; a++) row.push(state[idx(a, yb, c)] === 1 ? 1 : air[idx(a, yb, c)] === 1 ? 2 : 0); slice.push(row); }
  writeFileSync(out, JSON.stringify({ res, slice, R0, G, cc, ex }));
}
