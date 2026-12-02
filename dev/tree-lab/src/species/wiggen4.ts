// Wiggentree V4 — structural blueprint. Structure is designed first, as a graph of 3D spline paths; the existing
// volume-envelope mesher (fusion of capsules, displaced by growth formations) consumes it.
//
// Blueprint: paths (trunk, secondary trunk masses, cords, limbs, branches, roots, buttresses, deadwood), each a
// centripetal Catmull–Rom spline through control points with a local radius. A control point is either absolute or
// placed on another path's surface (host, parameter, angle, fraction of the host radius) — so a cord can wind around the
// trunk and then leave it as a limb, or turn down and out as a root: the structural ridges continue into limbs and roots.
// Each path also carries its cross-section profile (formation count, groove depth, winding), a fusion relationship
// (attached to its host at a parameter), damage (dead, broken end) and, for the blueprint, cavity volumes.
//
// Relief continuity: the displacement is one world-space field — near the trunk it is the trunk's formation field
// (around its own smooth centreline), further out it blends into each path's own — so no junction shows a seam.
import { type V3, add, sub, mul, norm, len, dot, cross, noise3, fbm3, groundAt, clamp, smooth, perp, rng } from '../framework/math.ts';
import { Skeleton, type TNode } from '../framework/skeleton.ts';
import { streamSeed } from './wiggen.ts';

export const WIGGEN4_VERSION = 'v4-blueprint-1';

/** A control point: absolute (x, y, z in units of the tree height H) or on a host path's surface. r = radius / H. */
export type CP = { p: [number, number, number]; r: number } | { host: string; t: number; th: number; rho: number; r: number; dy?: number } | { rel: [number, number, number]; r: number };
export interface PathSpec {
  id: string;
  kind: 'trunk' | 'mass' | 'cord' | 'limb' | 'branch' | 'root' | 'buttress' | 'dead';
  /** fusion relationship: the path's first node joins this path near parameter `at` (0…1) */
  parent?: string; at?: number;
  pts: CP[];
  /** cross-section: growth formations (lobes), groove depth (fraction of radius), winding (turns over the path) */
  lobes?: number; groove?: number; wind?: number;
  dead?: boolean; broken?: boolean;
  /** local swellings: (parameter, extra radius fraction, width in parameter) */
  bulges?: [number, number, number][];
  /** a strand winding round another path: its radius is that host's radius × share (start → end) */
  strandOf?: string; strandShare?: [number, number];
}
export interface Cavity { kind: 'room' | 'tunnel'; a: V3; b: V3; r: V3; noise: number }
export interface Blueprint {
  name: string; height: number; seed: number;
  paths: PathSpec[];
  cavities?: Cavity[];
  /** a carved entrance description for habitat metadata/validation */
  chamber?: { center: V3; axis: V3; radius: number; height: number } | null;
}

// ---- splines
function catmull(P: V3[], R: number[], n: number): { p: V3[]; r: number[] } {
  // centripetal Catmull–Rom through P (with end tangents mirrored), n samples per span
  const pts: V3[] = [], rs: number[] = [];
  const ext = [add(P[0], sub(P[0], P[1])), ...P, add(P[P.length - 1], sub(P[P.length - 1], P[P.length - 2]))];
  const er = [R[0], ...R, R[R.length - 1]];
  for (let i = 1; i < ext.length - 2; i++) {
    const p0 = ext[i - 1], p1 = ext[i], p2 = ext[i + 1], p3 = ext[i + 2];
    const t0 = 0, t1 = t0 + Math.sqrt(len(sub(p1, p0)) || 1e-4), t2 = t1 + Math.sqrt(len(sub(p2, p1)) || 1e-4), t3 = t2 + Math.sqrt(len(sub(p3, p2)) || 1e-4);
    const m = i === ext.length - 3 ? n + 1 : n;
    for (let k = 0; k < m; k++) {
      const t = t1 + ((t2 - t1) * k) / n;
      const A1 = add(mul(p0, (t1 - t) / (t1 - t0)), mul(p1, (t - t0) / (t1 - t0)));
      const A2 = add(mul(p1, (t2 - t) / (t2 - t1)), mul(p2, (t - t1) / (t2 - t1)));
      const A3 = add(mul(p2, (t3 - t) / (t3 - t2)), mul(p3, (t - t2) / (t3 - t2)));
      const B1 = add(mul(A1, (t2 - t) / (t2 - t0)), mul(A2, (t - t0) / (t2 - t0)));
      const B2 = add(mul(A2, (t3 - t) / (t3 - t1)), mul(A3, (t - t1) / (t3 - t1)));
      pts.push(add(mul(B1, (t2 - t) / (t2 - t1)), mul(B2, (t - t1) / (t2 - t1))));
      // radius: smooth (Hermite with Catmull tangents), clamped positive
      const u = k / n, r0 = er[i - 1], r1 = er[i], r2 = er[i + 1], r3 = er[i + 2];
      const m1 = (r2 - r0) / 2, m2 = (r3 - r1) / 2, u2 = u * u, u3 = u2 * u;
      rs.push(Math.max(0.002, (2 * u3 - 3 * u2 + 1) * r1 + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * r2 + (u3 - u2) * m2));
    }
  }
  return { p: pts, r: rs };
}
/** Resample a polyline at even arc spacing (m), carrying radii. */
function resample(p: V3[], r: number[], ds: number): { p: V3[]; r: number[]; s: number[] } {
  const acc = [0]; for (let i = 1; i < p.length; i++) acc.push(acc[i - 1] + len(sub(p[i], p[i - 1])));
  const L = acc[acc.length - 1], n = Math.max(2, Math.ceil(L / ds));
  const op: V3[] = [], or: number[] = [], os: number[] = []; let j = 0;
  for (let k = 0; k <= n; k++) {
    const s = (L * k) / n; while (j < p.length - 2 && acc[j + 1] < s) j++;
    const f = clamp((s - acc[j]) / Math.max(1e-9, acc[j + 1] - acc[j]), 0, 1);
    op.push(add(p[j], mul(sub(p[j + 1], p[j]), f))); or.push(r[j] + (r[j + 1] - r[j]) * f); os.push(s);
  }
  return { p: op, r: or, s: os };
}
function rmf(p: V3[]): { T: V3[]; N: V3[]; B: V3[] } {
  const T = p.map((_, i) => norm(sub(p[Math.min(p.length - 1, i + 1)], p[Math.max(0, i - 1)])));
  const N: V3[] = [norm(perp(T[0]))], B: V3[] = [cross(T[0], N[0])];
  for (let i = 0; i < p.length - 1; i++) {
    const v1 = sub(p[i + 1], p[i]), c1 = dot(v1, v1) || 1e-9;
    const rL = sub(N[i], mul(v1, (2 / c1) * dot(v1, N[i]))), tL = sub(T[i], mul(v1, (2 / c1) * dot(v1, T[i])));
    const v2 = sub(T[i + 1], tL), c2 = dot(v2, v2) || 1e-9;
    const n = norm(sub(rL, mul(v2, (2 / c2) * dot(v2, rL))));
    N.push(n); B.push(cross(T[i + 1], n));
  }
  return { T, N, B };
}

// ---- formation (lobe) field of one path: flat-topped masses with narrow grooves, non-periodic winding, life spans
interface Form { phi0: number; wind: number; wf: number; ph: number; s0: number; s1: number; amp: number; width: number }
export interface PathGeo { spec: PathSpec; p: V3[]; r: number[]; s: number[]; T: V3[]; N: V3[]; B: V3[]; L: number; forms: Form[]; depth: number; nodes: TNode[]; key: number }
function makeForms(n: number, L: number, wind: number, seed: number): Form[] {
  const R = rng(seed);
  return Array.from({ length: n }, (_, i) => ({
    phi0: (i / n) * 6.28 + R.range(-0.35, 0.35), wind: (wind * 6.28 / Math.max(1, L)) * R.range(0.6, 1.4) * (R() < 0.8 ? 1 : -1),
    wf: R.range(0.1, 0.25), ph: R.range(0, 99), s0: i < n - 1 || n < 3 ? -9 : R.range(0.15, 0.45) * L, s1: R() < 0.3 ? R.range(0.55, 0.9) * L : L + 9,
    amp: R.range(0.7, 1.3), width: (Math.PI / n) * R.range(0.9, 1.3),
  }));
}
function lobeRelief(forms: Form[], th: number, s: number, key: number): number {
  let best = 0, sum = 0, cnt = 0;
  for (const f of forms) {
    const life = smooth(f.s0, f.s0 + 1.0, s) * (1 - smooth(f.s1 - 1.0, f.s1, s)); if (life <= 0) continue;
    const phi = f.phi0 + f.wind * s + 1.0 * noise3(s * f.wf, f.ph, 0.37, key + 7) + 0.5 * noise3(s * f.wf * 2.3, f.ph, 1.9, key + 9);
    const d = Math.atan2(Math.sin(th - phi), Math.cos(th - phi));
    const a = f.amp * life * (0.75 + 0.35 * noise3(s * 0.3, f.ph, 4.4, key + 11));
    best = Math.max(best, a * Math.exp(-0.5 * (d / f.width) ** 4));
    sum += a; cnt += life;
  }
  return cnt < 1e-6 ? 0 : best - 0.8 * (sum / Math.max(cnt, 1));
}

export interface Wiggen4Info {
  version: string; name: string; H: number; trunkR: number; forkY: number; region: { min: V3; max: V3 }; minR: number;
  chamber: Blueprint['chamber']; cavities: Cavity[]; cut: boolean; paths: { id: string; kind: string; p: V3[]; r: number[]; dead: boolean }[];
}

/** Build the skeleton from a blueprint (H in metres). */
export function growWiggen4(bp: Blueprint, opts: { cut?: boolean; flat?: boolean } = {}) {
  const t0 = performance.now();
  const H = bp.height;
  const geo = new Map<string, PathGeo>();
  const sk = new Skeleton([0, -0.8, 0]);
  const order: Record<PathSpec['kind'], number> = { trunk: 0, mass: 0, cord: 0, buttress: -1, root: -1, limb: 1, branch: 2, dead: 1 };
  const evalHost = (id: string, t: number) => {
    const g = geo.get(id)!; const s = clamp(t, 0, 1) * g.L;
    let i = 0; while (i < g.s.length - 2 && g.s[i + 1] < s) i++;
    const f = clamp((s - g.s[i]) / Math.max(1e-9, g.s[i + 1] - g.s[i]), 0, 1);
    const lerp = (a: V3, b: V3) => add(a, mul(sub(b, a), f));
    return { p: lerp(g.p[i], g.p[i + 1]), r: g.r[i] + (g.r[i + 1] - g.r[i]) * f, N: norm(lerp(g.N[i], g.N[i + 1])), B: norm(lerp(g.B[i], g.B[i + 1])), node: g.nodes[Math.min(g.nodes.length - 1, Math.round((s / g.L) * (g.nodes.length - 1)))] };
  };
  // paths are listed hosts first
  for (const [pi, ps] of bp.paths.entries()) {
    const P: V3[] = [], Rr: number[] = [];
    for (const [ci, c] of ps.pts.entries()) {
      if ('p' in c) { P.push([c.p[0] * H, c.p[1] * H, c.p[2] * H]); Rr.push(c.r * H); }
      else if ('rel' in c) { const q = P[P.length - 1]; P.push([q[0] + c.rel[0] * H, q[1] + c.rel[1] * H, q[2] + c.rel[2] * H]); Rr.push(c.r * H); }
      else {
        // on the host's surface: angle measured from world +x around the host's (near-vertical or not) axis frame;
        // for a near-vertical host the horizontal angle is used (stable), else the host's own frame
        const h = evalHost(c.host, c.t), hg = geo.get(c.host)!;
        let dir: V3;
        const T = norm(cross(h.N, h.B));
        if (Math.abs(T[1]) > 0.6) dir = [Math.cos(c.th), 0, Math.sin(c.th)];
        else dir = add(mul(h.N, Math.cos(c.th)), mul(h.B, Math.sin(c.th)));
        void hg;
        const share = ps.strandShare ? ps.strandShare[0] + (ps.strandShare[1] - ps.strandShare[0]) * (ci / Math.max(1, ps.pts.length - 1)) : 0;
        P.push(add(add(h.p, mul(dir, c.rho * h.r)), [0, (c.dy ?? 0) * H, 0])); Rr.push(ps.strandShare ? share * h.r : c.r * H);
      }
    }
    const sp = catmull(P, Rr, 12);
    const ds = ps.kind === 'trunk' || ps.kind === 'mass' ? 0.16 : clamp(Math.min(...sp.r) * 0.8, 0.08, 0.2);
    const rs = resample(sp.p, sp.r, ds);
    // local swellings
    for (const [bt, ba, bw] of ps.bulges ?? []) rs.r.forEach((_, k) => { const t = rs.s[k] / rs.s[rs.s.length - 1]; rs.r[k] *= 1 + ba * Math.exp(-(((t - bt) / bw) ** 2)); });
    const F = rmf(rs.p);
    const L = rs.s[rs.s.length - 1];
    const g: PathGeo = { spec: ps, p: rs.p, r: rs.r, s: rs.s, T: F.T, N: F.N, B: F.B, L, forms: makeForms(ps.lobes ?? 0, L, ps.wind ?? 0.3, streamSeed(bp.seed, 70000 + pi)), depth: opts.flat ? 0 : ps.groove ?? 0, nodes: [], key: (bp.seed * 131 + pi * 17) % 997 };
    // fusion relationship: join the parent's nearest node (or the root)
    let m: TNode = sk.root;
    if (ps.parent) { const h = evalHost(ps.parent, ps.at ?? 0); m = h.node; }
    const o = order[ps.kind];
    rs.p.forEach((p, k) => {
      const n = sk.add(m, p, o < 0 ? -1 : o); n.r = rs.r[k];
      if (o < 0) n.root = true;
      if (ps.dead) n.dead = true;
      g.nodes.push(n); m = n;
    });
    if (ps.broken) { m.broken = true; m.dead = true; }
    geo.set(ps.id, g);
  }
  // the skeleton root carries the trunk's base radius (chains leave it thick: fused from the start)
  const trunk = geo.get('trunk')!;
  sk.root.r = trunk.r[0] * 0.9;
  // fusion region: all wood thicker than minR
  const minR = 0.04 * (H / 13);
  const lo: V3 = [1e9, 1e9, 1e9], hi: V3 = [-1e9, -1e9, -1e9];
  for (const n of sk.nodes) if (n.r >= minR && n.parent) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], n.p[k] - n.r * 1.7 - 0.3); hi[k] = Math.max(hi[k], n.p[k] + n.r * 1.7 + 0.3); }
  lo[1] = Math.max(lo[1], -0.9);
  const info: Wiggen4Info = {
    version: WIGGEN4_VERSION, name: bp.name, H, trunkR: Math.max(...trunk.r.slice(0, Math.ceil(trunk.r.length * 0.3))), forkY: trunk.p[trunk.p.length - 1][1],
    region: { min: lo, max: hi }, minR, chamber: bp.chamber ?? null, cavities: (bp.cavities ?? []).map((c) => ({ ...c, a: mul(c.a, H), b: mul(c.b, H), r: mul(c.r, H) })), cut: !!opts.cut,
    paths: [...geo.values()].map((g) => ({ id: g.spec.id, kind: g.spec.kind, p: g.p, r: g.r, dead: !!g.spec.dead })),
  };
  if (info.chamber) info.chamber = { center: mul(info.chamber.center, H), axis: info.chamber.axis, radius: info.chamber.radius * H, height: info.chamber.height * H };
  (sk as unknown as { w4: Wiggen4Info; w4geo: Map<string, PathGeo> }).w4 = info;
  (sk as unknown as { w4geo: Map<string, PathGeo> }).w4geo = geo;
  const stats = { paths: bp.paths.length, byKind: Object.fromEntries(Object.keys(order).map((k) => [k, bp.paths.filter((p) => p.kind === k).length])) };
  return { sk, info: { ...info, paths: undefined, growMs: Math.round(performance.now() - t0), ...sk.stats(), events: [`${bp.name} · blueprint ${JSON.stringify(stats.byKind)}`] } };
}

/** Continuous relief field: trunk formations (around the trunk's smooth centreline) near the trunk, each path's own
 *  further out, blended by distance from the trunk axis; plus continuous world-space fibres. */
export function wiggen4Bark(geo: Map<string, PathGeo>) {
  const trunk = geo.get('trunk')!;
  const ty0 = trunk.p[0][1], ty1 = trunk.p[trunk.p.length - 1][1];
  // trunk centreline and radius by height (the trunk rises monotonically)
  const NY = 200, cx = new Float32Array(NY + 1), cz = new Float32Array(NY + 1), cr = new Float32Array(NY + 1), cs = new Float32Array(NY + 1);
  for (let k = 0; k <= NY; k++) {
    const y = ty0 + ((ty1 - ty0) * k) / NY; let j = 0; while (j < trunk.p.length - 2 && trunk.p[j + 1][1] < y) j++;
    const f = clamp((y - trunk.p[j][1]) / Math.max(1e-6, trunk.p[j + 1][1] - trunk.p[j][1]), 0, 1);
    cx[k] = trunk.p[j][0] + (trunk.p[j + 1][0] - trunk.p[j][0]) * f; cz[k] = trunk.p[j][2] + (trunk.p[j + 1][2] - trunk.p[j][2]) * f;
    cr[k] = trunk.r[j] + (trunk.r[j + 1] - trunk.r[j]) * f; cs[k] = trunk.s[j] + (trunk.s[j + 1] - trunk.s[j]) * f;
  }
  const at = (y: number) => { const u = clamp(((y - ty0) / (ty1 - ty0)) * NY, 0, NY), k = Math.min(NY - 1, Math.floor(u)), f = u - k; return { x: cx[k] + (cx[k + 1] - cx[k]) * f, z: cz[k] + (cz[k + 1] - cz[k]) * f, r: cr[k] + (cr[k + 1] - cr[k]) * f, s: cs[k] + (cs[k + 1] - cs[k]) * f }; };
  const nodePath = new Map<TNode, PathGeo>(), nodeIdx = new Map<TNode, number>();
  for (const g of geo.values()) g.nodes.forEach((n, k) => { nodePath.set(n, g); nodeIdx.set(n, k); });
  return (p: V3, axis: V3, r: number, node: TNode): number => {
    void axis;
    const fib = (1 - Math.abs(noise3(p[0] * 5, p[1] * 1.5, p[2] * 5, 91))) ** 3 - 0.35;
    // trunk field
    let wT = 0, dT = 0, wFar = 1;
    if (p[1] > ty0 && p[1] < ty1 + 0.5) {
      const c = at(p[1]); const q = Math.hypot(p[0] - c.x, p[2] - c.z);
      wT = smooth(c.r * 1.7, c.r * 1.15, q) * (1 - smooth(ty1 - 0.8, ty1 + 0.3, p[1]));
      // paths' own relief only away from the trunk mass: on the trunk the cords' geometry is the formation, and
      // neighbouring cords then meet with no step where the nearest capsule changes
      wFar = Math.max(smooth(c.r * 1.9, c.r * 3.0, q), smooth(ty1 - 0.4, ty1 + 0.6, p[1]));
      if (wT > 0) {
        const th = Math.atan2(p[2] - c.z, p[0] - c.x);
        dT = lobeRelief(trunk.forms, th, c.s, trunk.key) * trunk.depth * c.r * smooth(0.0, 1.2, p[1]);
      }
    }
    // the path's own field (frames interpolated across the capsule)
    let dP = 0;
    const g = nodePath.get(node);
    if (g && g !== trunk && g.depth > 0 && wT < 1) {
      const k = nodeIdx.get(node)!, k0 = Math.max(0, k - 1);
      const a = g.p[k0], b = g.p[k], ab = sub(b, a), L2 = dot(ab, ab) || 1e-9;
      const t = clamp(dot(sub(p, a), ab) / L2, 0, 1);
      const N = norm(add(mul(g.N[k0], 1 - t), mul(g.N[k], t))), B = norm(add(mul(g.B[k0], 1 - t), mul(g.B[k], t)));
      const v = sub(p, add(a, mul(ab, t)));
      const s = g.s[k0] + (g.s[k] - g.s[k0]) * t, Rs = g.r[k0] + (g.r[k] - g.r[k0]) * t;
      const th = Math.atan2(dot(v, B), dot(v, N));
      dP = lobeRelief(g.forms, th, s, g.key) * g.depth * Rs * smooth(0, Math.max(0.6, g.r[0] * 2), s) * (1 - smooth(g.L - 0.4, g.L, s));
    }
    return wT * dT + (1 - wT) * dP * wFar + clamp(r, 0.03, 1.5) * 0.025 * fib;
  };
}

/** Carve: cavities (rooms, tunnels: noisy capsules/ellipsoids) and, for the cutaway, a half-space through the chamber
 *  (as part of the implicit surface, so the cut face is capped). Signed distance, negative inside the removed volume. */
export function wiggen4Carve(info: Wiggen4Info) {
  const cav = info.cavities;
  const capD = (p: V3, c: Cavity) => {
    const ab = sub(c.b, c.a), L2 = dot(ab, ab) || 1e-9, t = clamp(dot(sub(p, c.a), ab) / L2, 0, 1), q = sub(p, add(c.a, mul(ab, t)));
    const e = Math.sqrt((q[0] / c.r[0]) ** 2 + (q[1] / c.r[1]) ** 2 + (q[2] / c.r[2]) ** 2);
    const wob = 1 + c.noise * fbm3(p[0] * 0.9, p[1] * 0.9, p[2] * 0.9, 111, 3);
    return (e * wob - 1) * Math.min(c.r[0], c.r[1], c.r[2]);
  };
  const ch = info.chamber;
  return (p: V3): number => {
    let d = 1e9;
    for (const c of cav) d = Math.min(d, capD(p, c));
    if (info.cut && ch) {
      // cutaway: remove the half on the camera side of a vertical plane through the chamber, around the bole only
      const nrm: V3 = [-ch.axis[2], 0, ch.axis[0]];
      const side = dot(sub(p, ch.center), nrm);
      const near = Math.hypot(p[0] - ch.center[0], p[2] - ch.center[2]) - Math.max(info.trunkR * 1.6 + 1.5, ch.radius * 3.6);
      const top = p[1] - (ch.center[1] + ch.height * 1.1 + 1.0);
      d = Math.min(d, Math.max(-side, near, top));
    }
    return d;
  };
}
