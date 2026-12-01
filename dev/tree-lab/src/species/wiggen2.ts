// Wiggentree V2 — structural proof of concept: the column-bundle ("fibre") model.
//
// Why V1 read as tubes: a few equal round cords on a ring with a constant helix and no core (a ring of circles with
// wide U-gaps), limbs as separate thin tubes starting where a cord ended (no trunk mass reaches the crown), roots as
// one hose per cord laid on the ground, and the hollow an ellipse cut through solid wood.
//
// V2: the tree is made of growth columns, each running unbroken from a root through the trunk into a limb:
//   • trunk: a bundle of 8–20 columns of unequal girth pressed together around a hidden core, so its cross-section is
//     an irregular ring of lobes with narrow, deep grooves; the twist pitch varies with height, columns bulge, and
//     small columns end (merge) on the way up
//   • limbs: adjacent groups of columns peel off the trunk and part at the fork; every limb is itself a twisted
//     bundle that keeps dividing; girth is conserved by area (pipe model), so primaries are massive and the trunk
//     tapers as columns leave it; a bundle reduced to one column carries on as fine hierarchical branching
//   • roots: the same columns turn down and out at the base as buttress roots (a fin beneath each), branch, arch and
//     dive into the terrain
//   • ancient hollow: the core is left out of the lower bole and the columns part around an entrance, so the chamber
//     is a genuine space walled by columns, with ledges, a floor on the ground and habitat metadata
// Every column is its own skeleton chain; the mesh is one implicit surface (smooth union of the columns' capsules,
// surface nets) over the thick wood, with tubes beyond. Positions follow rotation-minimising frames along each
// bundle axis, so the twist is stable through curves.
import { type V3, add, sub, mul, norm, len, dot, cross, rotate, rng, noise3, fbm3, groundAt, clamp, smooth, perp } from '../framework/math.ts';
import { Skeleton, type TNode } from '../framework/skeleton.ts';
import { deriveGenes, stageOf, streamSeed, WIGGEN_ENV, WIGGEN_STAGES, type WiggenEnv, type WiggenGenes } from './wiggen.ts';

export const WIGGEN2_VERSION = 'v2-poc-1';

export interface Habitat {
  entrance: { center: V3; normal: V3; width: number; height: number };
  chamber: { center: V3; radii: V3; volume: number; floorY: number; ceilingY: number; minClear: number };
  nests: V3[]; perches: V3[]; ledges: { a: V3; b: V3; r: number }[];
  clearanceFor: number; accessible: boolean;
}
export interface Wiggen2Info {
  version: string; genes: WiggenGenes; stage: ReturnType<typeof stageOf>; forkY: number; trunkR: number; columns: number;
  colR: number; region: { min: V3; max: V3 }; habitat: Habitat | null; carve: { entrance: { az: number; y: number; w: number; h: number; len: number } } | null;
}

// ---- rotation-minimising frames (double reflection) along a polyline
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

interface Column { id: number; r: number; node: TNode; dead: boolean }

export function growWiggen2(o: { seed: number; age?: number; env?: Partial<WiggenEnv>; overrides?: Partial<WiggenGenes> }) {
  const t0 = performance.now();
  const g: WiggenGenes = { ...deriveGenes(o.seed), ...(o.overrides ?? {}) };
  const env: WiggenEnv = { ...WIGGEN_ENV, ...(o.env ?? {}) };
  const age = o.age ?? WIGGEN_STAGES.mature;
  const st = stageOf(age, env, g);
  const R = (k: number) => rng(streamSeed(o.seed, 20000 + k));           // V2 streams (independent of V1's)
  const sC = R(1), sT = R(2), sL = R(3), sR = R(4), sH = R(5), sB = R(6);
  const nz = o.seed % 991;
  const old = st.old, youth = st.youth;

  const H = g.height * st.height;
  const Rt = g.girth * st.girth * (1 + 0.15 * old);                     // outer trunk radius
  const Hf = Math.max(1.4, H * g.forkHeight * st.fork * (0.95 - 0.1 * old));
  const crownR = (g.crownWidth / 2) * st.spread * (0.75 + 0.45 * env.sun);
  // the root sits under the ground with a real radius: chains leave it already thick, so they are fused from the start
  const sk = new Skeleton([0, -0.55, 0]);
  const events: string[] = [];

  // ---- columns: count and girth shares (lognormal), pressed on a ring around a core
  const nCol = Math.max(3, Math.round((3 + 0.9 * g.strands) * (0.6 + 0.4 * smooth(8, 90, st.age)) * (1 + 0.55 * old)));
  const share = Array.from({ length: nCol }, () => Math.exp(sC.normal() * 0.75));
  const KAPPA = 0.95;                                                   // centre spacing / (r_i + r_j): pressed, overlapping
  const ringFit = (rs: number[], Rout: number) => {
    // radii scale k so that the columns (k·rs) fill the circumference of a ring of radius Rout − k·r̄ at spacing κ
    const sum = rs.reduce((a, b) => a + b, 0), mean = sum / rs.length;
    if (rs.length === 1) return { k: Rout / rs[0], rho: 0 };
    if (rs.length === 2) { const k = Rout / (mean * (1 + KAPPA)); return { k, rho: KAPPA * k * mean }; }
    const k = (2 * Math.PI * Rout) / (KAPPA * 2 * sum + 2 * Math.PI * mean);
    return { k, rho: Rout - k * mean };
  };
  const base = share.map((s) => Math.sqrt(s));
  const fit0 = ringFit(base, Rt);
  const cols: Column[] = base.map((b, id) => ({ id, r: b * fit0.k, node: sk.root, dead: false }));
  sk.root.r = Math.min(...cols.map((c) => c.r));
  const colR = cols.reduce((a, c) => a + c.r, 0) / nCol;

  // ---- trunk axis: lean, slow S sway, wander
  const leanV: V3 = add(add(mul([Math.cos(g.leanAz), 0, Math.sin(g.leanAz)], g.lean), mul([Math.cos(env.windDir), 0, Math.sin(env.windDir)], 0.16 * env.wind)), mul([Math.cos(env.slopeDir), 0, Math.sin(env.slopeDir)], 0.45 * env.slope));
  const sAz = sT.range(0, Math.PI * 2), sPh = sT.range(-0.4, 0.4);
  const yb = 0.25 + 0.15 * old;                                         // columns turn into roots below this
  const axis = (u: number): V3 => {
    const w = g.curvature * Hf * 0.6;
    const S = g.curvature * Hf * st.sway * Math.sin(Math.PI * (1.5 * u + sPh)) * Math.pow(u, 0.8);
    return [leanV[0] * u * Hf + w * noise3(u * 1.3, 0.3, 0.7, nz + 1) * u + Math.cos(sAz) * S, yb + u * (Hf - yb), leanV[2] * u * Hf + w * noise3(u * 1.3, 4.1, 2.2, nz + 2) * u + Math.sin(sAz) * S];
  };

  // ---- ancient hollow: chamber in the lower bole (no core there), entrance where the columns part
  const hollowK = st.hollow > 0.25 ? st.hollow : 0;
  const entAz = sH.range(0, Math.PI * 2);
  const entH = hollowK ? clamp(Rt * 1.5 * (0.7 + 0.3 * hollowK), 1.0, 2.6) : 0;        // entrance height (m)
  const entW = hollowK ? clamp(Rt * 0.95 * (0.7 + 0.3 * hollowK), 0.6, 1.8) : 0;       // entrance width (m)
  const chamberTop = hollowK ? entH * 1.35 + 0.3 : 0;

  // ---- trunk: sample upward; columns peel off as lateral limbs, small columns end, the rest part at the fork
  const NS = Math.max(16, Math.ceil((Hf - yb) / 0.18));
  const P: V3[] = Array.from({ length: NS + 1 }, (_, k) => axis(k / NS));
  const F = rmf(P);
  // twist: variable pitch (integrated rate with noise along the height)
  // helix angle capped near the references' ~35–40°: tan α = 2π ρ turns / height (steeper reads as wrapped coils)
  const turns = Math.min(g.twist * st.twist * (0.9 + 0.25 * (nCol / 12)), (Math.tan(0.66) * (Hf - yb)) / (2 * Math.PI * Math.max(0.2, fit0.rho * (hollowK ? 1.3 : 1))));
  const phase: number[] = [0];
  for (let k = 1; k <= NS; k++) { const u = k / NS; phase.push(phase[k - 1] + (1 + 0.6 * noise3(u * 2.2, 3.3, 0.1, nz + 3)) / NS); }
  const pTot = phase[NS];
  const twistAt = (k: number) => g.twistDir * turns * 2 * Math.PI * (phase[k] / pTot);
  // ring angles: width-proportional, relaxed each step towards even spacing of the active columns
  const ang = new Map<number, number>();
  { let acc = 0; const tot = cols.reduce((a, c) => a + c.r, 0); const off = sT.range(0, Math.PI * 2); for (const c of cols) { ang.set(c.id, off + ((acc + c.r / 2) / tot) * Math.PI * 2); acc += c.r; } }
  const active = new Set(cols.map((c) => c.id));
  const colById = (id: number) => cols[id];
  // laterals: groups of 1–3 adjacent columns leave between 45 % and 90 % of the trunk
  const nLat = Math.min(Math.max(0, nCol - 5), Math.round(g.extraLimbs * st.limbs * (1 + 0.6 * old)));
  const latAt = Array.from({ length: nLat }, () => Math.round(NS * sL.range(0.45, 0.9))).sort((a, b) => a - b);
  // small columns that merge into their neighbours on the way up
  const ending = new Map<number, number>();
  for (const c of cols) if (c.r < colR * 0.8 && sC() < 0.35 && nCol > 6) ending.set(c.id, Math.round(NS * sC.range(0.3, 0.8)));
  const pending: { ids: number[]; k: number }[] = [];
  const ringPos = (k: number, rho: number, a: number, h = 0): V3 => {
    const th = a + twistAt(k);
    return add(add(P[k], mul(F.N[k], Math.cos(th) * rho)), add(mul(F.B[k], Math.sin(th) * rho), [0, h, 0]));
  };
  const coreNodes: TNode[] = []; let coreNode: TNode | null = null; const colFirst: TNode[] = []; const coreSet = new Set<TNode>();
  for (let k = 0; k <= NS; k++) {
    const u = k / NS, y = P[k][1];
    const act = cols.filter((c) => active.has(c.id) && !c.dead);
    // ring radius from the active columns' girths (the trunk tapers as columns leave), flaring at the base
    const flare = 1 + (0.35 + 0.55 * old) * Math.pow(1 - smooth(0, 0.22, u), 2);
    const rs = act.map((c) => c.r);
    const sum = rs.reduce((a, b) => a + b, 0), mean = sum / Math.max(1, rs.length);
    let rho = (act.length > 2 ? (KAPPA * 2 * sum) / (2 * Math.PI) : act.length === 2 ? KAPPA * mean : 0) * flare;
    // a hollow bole swells: the ring opens enough to leave a habitable chamber (≥ ~1.2 m across) inside the columns
    const maxR = Math.max(0, ...rs) * (1 - 0.18 * u) * 1.15;
    if (hollowK) rho = Math.max(rho, (maxR + 0.6 + 0.2 * hollowK) * smooth(chamberTop + 0.8, chamberTop - 0.2, y) + rho * (1 - smooth(chamberTop + 0.8, chamberTop - 0.2, y)));
    // relax angles towards even (girth-weighted) spacing in their current order
    const order = act.map((c) => c.id).sort((a, b) => ((ang.get(a)! - ang.get(b)!) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI);
    if (act.length > 1) {
      const sorted = [...act].sort((a, b) => ang.get(a.id)! - ang.get(b.id)!);
      const tot = sorted.reduce((a, c) => a + c.r, 0); let acc = 0;
      const target = sorted.map((c) => { const t = ((acc + c.r / 2) / tot) * Math.PI * 2; acc += c.r; return t; });
      const offs = sorted.map((c, i) => ang.get(c.id)! - target[i]);
      const off = Math.atan2(offs.reduce((a, x) => a + Math.sin(x), 0), offs.reduce((a, x) => a + Math.cos(x), 0));
      sorted.forEach((c, i) => ang.set(c.id, ang.get(c.id)! + 0.12 * (target[i] + off - ang.get(c.id)!)));
    }
    void order;
    for (const c of act) {
      let a = ang.get(c.id)!;
      // entrance: columns facing it part sideways in an arch profile (both its jambs get thicker)
      if (hollowK && y < entH) {
        const th = a + twistAt(k), d = Math.atan2(Math.sin(th - entAz), Math.cos(th - entAz));
        const half = (entW / 2 + c.r * 0.9) / Math.max(rho, 0.3) * Math.sqrt(Math.max(0, 1 - Math.pow(y / entH, 2)));
        if (Math.abs(d) < half) a += (Math.sign(d) || 1) * (half - Math.abs(d));
      }
      const breathe = 1 + (0.06 + 0.1 * g.irregularity) * noise3(u * 2.2, c.id * 1.7, 0.4, nz + 4);
      const bulge = 1 + 0.1 * g.irregularity * noise3(u * 2.6, c.id * 2.3, 1.1, nz + 5) + 0.15 * Math.exp(-Math.pow((u - 0.97) / 0.05, 2));
      const endK = ending.get(c.id), fade = endK !== undefined ? 1 - smooth(endK - NS * 0.12, endK, k) : 1;
      a += (0.12 + 0.2 * g.irregularity) * noise3(u * 2.4, c.id * 3.1, 5.5, nz + 8) * (Math.PI / Math.max(3, act.length));
      const p = ringPos(k, rho * breathe * (endK !== undefined ? 1 - 0.3 * (1 - fade) : 1), a);
      const r = c.r * (1 - 0.18 * u) * bulge * Math.max(0.05, fade);
      if (k === 0) {
        // anchor below the ring (thin, inside the root crown: not meshed) so every column is its own chain
        // anchor straight below, inside the root crown (thick: the chain is fused from its very start)
        const a0 = sk.add(sk.root, [p[0], -0.5, p[2]], 0); a0.r = c.r; c.node = a0;
      }
      const n = sk.add(c.node, p, 0); n.r = r; c.node = n;
      if (k === 0) colFirst.push(n);
      if (endK !== undefined && k >= endK) { c.dead = true; active.delete(c.id); }
    }
    // the hidden core keeps the bole solid (above the chamber in a hollow tree)
    const coreR = rho - mean * 1.55;
    if (act.length > 3 && coreR > 0.04 && (!hollowK || y > chamberTop)) {
      if (!coreNode) { coreNode = sk.add(sk.root, [P[k][0], hollowK ? y - 0.15 : -0.5, P[k][2]], 0); coreNode.r = coreR; }
      const n = sk.add(coreNode, P[k], 0); n.r = coreR; coreNode = n; coreNodes.push(n); coreSet.add(n);
    }
    // a lateral leaves here: the adjacent group around a drawn azimuth
    while (latAt.length && latAt[0] === k) {
      latAt.shift();
      const act2 = cols.filter((c) => active.has(c.id) && !c.dead);
      if (act2.length < 6) break;
      const az0 = sL.range(0, Math.PI * 2), size = Math.min(act2.length - 5, 1 + Math.floor(sL() * 2.6));
      const byD = [...act2].sort((a, b) => Math.abs(Math.atan2(Math.sin(ang.get(a.id)! + twistAt(k) - az0), Math.cos(ang.get(a.id)! + twistAt(k) - az0))) - Math.abs(Math.atan2(Math.sin(ang.get(b.id)! + twistAt(k) - az0), Math.cos(ang.get(b.id)! + twistAt(k) - az0))));
      const ids = byD.slice(0, size).map((c) => c.id);
      for (const id of ids) active.delete(id);
      pending.push({ ids, k });
    }
  }
  const forkK = NS;

  // ---- limb bundles: a group of columns follows a serpentine axis, twisting about it, then divides
  let limbs = 0, twigs = 0;
  const Lroot: TNode[] = [];
  const bundle = (ids: number[], dir0: V3, L: number, depth: number, key: number) => {
    const bs = rng(streamSeed(o.seed, 30000 + key));
    const cs = ids.map(colById).filter((c) => !c.dead);
    if (!cs.length) return;
    limbs++;
    // a single column carries on as fine branching
    if (cs.length === 1) { const c = cs[0]; twig(c.node, norm(add(dir0, [0, 0.25, 0])), L * bs.range(0.7, 1.0), c.r, Math.min(6, depth + 1), key * 7 + 1, 0); return; }
    const start = mul(cs.reduce((a, c) => add(a, c.node.p), [0, 0, 0] as V3), 1 / cs.length);
    const area = cs.reduce((a, c) => a + c.r * c.r, 0), Rb = Math.sqrt(area) * 1.15;
    const ds = clamp(Rb * 0.55, 0.1, 0.24), n = Math.max(4, Math.ceil(L / ds));
    // axis: curl (domain-warped noise, gentler on thick limbs), sag growing with length, recovery towards the light
    const f = bs.range(0.15, 0.4), curl = bs.range(0.6, 1.2) / (0.7 + 3 * Rb), ph = [bs.range(0, 99), bs.range(0, 99), bs.range(0, 99)];
    const pts: V3[] = [start]; let d = norm(dir0), q = start;
    for (let k = 1; k <= n; k++) {
      const s = k * ds, t = s / L;
      const w = noise3(s * f * 0.5, ph[0], 7.1, nz + 21) * 1.5;
      const nv: V3 = [noise3(s * f + w, ph[0], 0.3, nz + 11), noise3(s * f + w, ph[1], 0.6, nz + 12), noise3(s * f + w, ph[2], 0.9, nz + 13)];
      d = norm(add(d, mul(sub(nv, mul(d, dot(nv, d))), curl * ds)));
      const sag = g.limbDroop * st.droop * (0.05 + 0.6 * Math.pow(t, 2)) * (0.15 + 0.85 * smooth(0.35, 0.04, Rb)) * ds;
      const rec = (0.35 + 0.3 * g.limbUpturn) * ds * Math.max(0, 0.45 - d[1]) * (1 - 0.5 * t);
      d = norm(add(d, [0, -sag + rec, 0]));
      q = add(q, mul(d, ds));
      if (q[1] < 0.8) { q[1] = 0.8; d = norm([d[0], Math.abs(d[1]) + 0.2, d[2]]); }
      pts.push(q);
    }
    const Fr = rmf(pts);
    // columns: from where they are, ease onto a ring about the axis (sorted by their current angle: no crossings)
    const ang0 = cs.map((c) => { const v = sub(c.node.p, start); return Math.atan2(dot(v, Fr.B[0]), dot(v, Fr.N[0])); });
    const ordr = cs.map((_, i) => i).sort((a, b) => ang0[a] - ang0[b]);
    const sorted = ordr.map((i) => cs[i]), a0s = ordr.map((i) => ang0[i]);
    const tot = sorted.reduce((a, c) => a + c.r, 0); let acc = 0;
    const tgt = sorted.map((c) => { const t = ((acc + c.r / 2) / tot) * Math.PI * 2; acc += c.r; return t; });
    const offs = a0s.map((a, i) => a - tgt[i]);
    const off = Math.atan2(offs.reduce((a, x) => a + Math.sin(x), 0), offs.reduce((a, x) => a + Math.cos(x), 0));
    const tw = (g.twistDir * 2 * Math.PI * (0.35 + 0.55 * g.twist) * (1 - 0.15 * depth)) / Math.max(1.5, L);   // ≈ ½–1 turn along the limb
    const Lt = Math.max(0.35, Rb * 2.2);
    const startP = sorted.map((c) => c.node.p);
    for (let k = 1; k <= n; k++) {
      const s = k * ds, t = s / L;
      const rs = sorted.map((c) => c.r * (1 - 0.12 * t));
      const sum = rs.reduce((a, b) => a + b, 0), mean = sum / rs.length;
      const rho = (sorted.length > 2 ? (KAPPA * 2 * sum) / (2 * Math.PI) : KAPPA * mean) * 0.92;
      const e = smooth(0, Lt, s);
      sorted.forEach((c, i) => {
        const th = tgt[i] + off + tw * s + 0.15 * noise3(s * 0.8, c.id, 2.2, nz + 6);
        const ring = add(add(pts[k], mul(Fr.N[k], Math.cos(th) * rho)), mul(Fr.B[k], Math.sin(th) * rho));
        const from = add(startP[i], mul(sub(pts[k], start), 1));
        const p = add(mul(from, 1 - e), mul(ring, e));
        const nd = sk.add(c.node, p, depth); nd.r = rs[i] * (1 + 0.08 * g.irregularity * noise3(s * 3.3, c.id, 0.7, nz + 7)); c.node = nd;
      });
      // core of a thick bundle (keeps grooves shallow enough to read as one limb)
      void 0;
    }
    for (const c of sorted) c.r = c.r * 0.88;          // slow taper: girth is passed on by dividing columns, not by thinning them
    // divide: 2 (sometimes 3) contiguous groups by angle at the end, diverging; area ratio sets each child's length
    const end = pts[n], dEnd = Fr.T[n];
    const thEnd = sorted.map((c) => { const v = sub(c.node.p, end); return Math.atan2(dot(v, Fr.B[n]), dot(v, Fr.N[n])); });
    const idx = sorted.map((_, i) => i).sort((a, b) => thEnd[a] - thEnd[b]);
    const nk = sorted.length >= 4 && bs() < 0.35 ? 3 : 2;
    const cut = bs.range(0, sorted.length);
    const groups: number[][] = Array.from({ length: nk }, () => []);
    idx.forEach((i, j) => groups[Math.floor((((j + cut) % sorted.length) / sorted.length) * nk)].push(sorted[i].id));
    for (const [gi, grp] of groups.entries()) {
      if (!grp.length) continue;
      const gc = grp.map(colById);
      const cen = mul(gc.reduce((a, c) => add(a, c.node.p), [0, 0, 0] as V3), 1 / gc.length);
      const away = sub(cen, end); const aw = len(away) > 1e-4 ? norm(away) : perp(dEnd);
      const spread = bs.range(0.35, 0.75);
      const cd = norm(add(add(mul(dEnd, Math.cos(spread)), mul(aw, Math.sin(spread))), [0, bs.range(0.1, 0.4), 0]));
      const fa = gc.reduce((a, c) => a + c.r * c.r, 0) / Math.max(1e-6, sorted.reduce((a, c) => a + c.r * c.r, 0));
      bundle(grp, cd, L * bs.range(0.5, 0.7) * (0.6 + 0.5 * Math.sqrt(fa)), depth + 1, key * 5 + gi + 1);
    }
  };

  // ---- fine branching from a single column (V1-style: rises, arches, forks by area down to twigs; hanging tips)
  const twig = (from: TNode, dir0: V3, L: number, r0: number, order: number, key: number, depth: number): void => {
    const tr = rng(streamSeed(o.seed, 40000 + key));
    const seg = clamp(r0 * 1.6, 0.07, 0.25), steps = Math.max(2, Math.ceil(L / seg));
    const f = tr.range(0.25, 0.6), curl = tr.range(0.5, 1.0) / (0.5 + 8 * r0), ph = [tr.range(0, 99), tr.range(0, 99), tr.range(0, 99)];
    const forks = r0 > 0.016 && depth < 7;
    let d = norm(dir0), m = from; const nodes: TNode[] = [];
    for (let k = 1; k <= steps; k++) {
      const s = k * seg, t = Math.min(1, s / L);
      const nv: V3 = [noise3(s * f, ph[0], 0.3, nz + 31), noise3(s * f, ph[1], 0.6, nz + 32), noise3(s * f, ph[2], 0.9, nz + 33)];
      d = norm(add(d, mul(sub(nv, mul(d, dot(nv, d))), curl * seg)));
      const thin = smooth(0.06, 0.005, r0);
      d = norm(add(d, [0, -g.limbDroop * st.droop * (0.05 + 1.1 * Math.pow(t, 1.5)) * (0.1 + 1.1 * thin) * seg + (forks ? 0.18 * seg * (1 - t) * Math.max(0, 0.5 - d[1]) : 0), 0]));
      const p = add(m.p, mul(d, seg));
      if (p[1] < 0.5) break;
      const nd = sk.add(m, p, order); nd.r = Math.max(0.004, r0 * (forks ? 1 - 0.3 * t : Math.pow(1 - 0.9 * t, 0.9))); nodes.push(nd); m = nd;
    }
    twigs++;
    if (!nodes.length) return;
    if (forks) {
      // da Vinci: r² = r1² + r2²
      const fr = tr.range(0.55, 0.75), dEnd = norm(sub(m.p, nodes.length > 1 ? nodes[nodes.length - 2].p : from.p)), ax = rotate(perp(dEnd), dEnd, tr.range(0, 6.28));
      const rr = [m.r * Math.sqrt(fr), m.r * Math.sqrt(1 - fr)];
      rr.forEach((ri, j) => {
        const cd = norm(add(rotate(dEnd, ax, (j ? -1 : 1) * tr.range(0.3, 0.7)), [0, tr.range(-0.05, 0.2), 0]));
        twig(m, cd, L * tr.range(0.55, 0.75) * (j ? 0.8 : 1), ri, Math.min(7, order + 1), key * 3 + j + 1, depth + 1);
      });
    }
    // a few side twigs
    if (r0 > 0.008) for (let k = 2; k < nodes.length - 1; k += Math.max(2, Math.round(tr.range(3, 6)))) {
      const n = nodes[k], dp = norm(sub(n.p, nodes[k - 1].p));
      const cd = norm(add(rotate(dp, rotate(perp(dp), dp, tr.range(0, 6.28)), tr.range(0.6, 1.1)), [0, -0.2, 0]));
      if (n.r * 0.45 > 0.004) twig(n, cd, tr.range(0.25, 0.6), n.r * 0.45, Math.min(7, order + 1), key * 11 + k, 7);
    }
  };

  // primaries: the laterals, then the fork's groups (leader = the heaviest group, rising)
  const asym: V3 = [Math.cos(g.asymAz), 0, Math.sin(g.asymAz)];
  pending.forEach(({ ids, k }, i) => {
    const cen = mul(ids.map(colById).reduce((a, c) => add(a, c.node.p), [0, 0, 0] as V3), 1 / ids.length);
    const out = norm([cen[0] - P[k][0], 0, cen[2] - P[k][2]]);
    const rise = sL.range(0.25, 0.85) * (1 - 0.3 * old);
    const toward = 1 + g.asymmetry * dot(out, asym);
    bundle(ids, norm(add(mul(out, Math.cos(rise)), [0, Math.sin(rise), 0])), crownR * sL.range(0.45, 0.7) * toward, 1, 100 + i);
  });
  {
    const act = cols.filter((c) => active.has(c.id) && !c.dead);
    const nk = Math.min(act.length, 3 + Math.floor(sL() * 2.5));
    const sorted = [...act].sort((a, b) => ang.get(a.id)! - ang.get(b.id)!);
    const cut = Math.floor(sL() * sorted.length);
    const groups: Column[][] = Array.from({ length: nk }, () => []);
    sorted.forEach((c, j) => groups[Math.floor((((j + cut) % sorted.length) / sorted.length) * nk)].push(c));
    const heavy = groups.reduce((bi, gp, i, arr) => (gp.reduce((a, c) => a + c.r * c.r, 0) > arr[bi].reduce((a, c) => a + c.r * c.r, 0) ? i : bi), 0);
    groups.forEach((gp, i) => {
      if (!gp.length) return;
      const cen = mul(gp.reduce((a, c) => add(a, c.node.p), [0, 0, 0] as V3), 1 / gp.length);
      const out = norm([cen[0] - P[forkK][0] + 1e-6, 0, cen[2] - P[forkK][2]]);
      const leader = i === heavy;
      const rise = leader ? sL.range(1.05, 1.35) : g.limbRise * sL.range(0.75, 1.25) * (1 - 0.2 * old);
      const toward = 1 + g.asymmetry * dot(out, asym);
      const L = leader ? Math.max(1.5, (H - Hf) * 0.5) : crownR * g.limbLength * 0.6 * toward;
      bundle(gp.map((c) => c.id), norm(add(mul(out, Math.cos(rise)), [0, Math.sin(rise), 0])), L, 1, 200 + i);
    });
  }

  // ---- roots: every column turns down and out at the base (a buttress fin beneath), meanders, arches, divides, dives
  const ground = groundAt;
  const expo = g.rootExposure * st.rootExposure * (1 + 0.6 * old);
  let nRoots = 0;
  const rootPath = (from: TNode, az: number, L: number, r0: number, depth: number, key: number, fin: boolean) => {
    const rr = rng(streamSeed(o.seed, 50000 + key));
    const segs = Math.max(5, Math.round(L / 0.2));
    let dx = Math.cos(az), dz = Math.sin(az), x = from.p[0], z = from.p[2];
    const arch0 = rr.range(0.25, 0.55), archW = rr.range(0.08, 0.16), arch = rr() < 0.35 + 0.4 * old ? rr.range(0.6, 1.2) : 0, ph = rr.range(0, 40), sway = rr.range(0.5, 1.2) * (rr() < 0.5 ? -1 : 1);
    let m = from; const nodes: TNode[] = [];
    nRoots++;
    for (let k = 1; k <= segs; k++) {
      const s = k / segs;
      const turn = g.rootCurl * 0.8 * noise3(s * 3.2, ph, 0.4, nz + 41) + 0.35 * sway * Math.sin(s * 5 + ph);
      const c = Math.cos(turn * 0.2), sn = Math.sin(turn * 0.2);
      [dx, dz] = [dx * c - dz * sn, dx * sn + dz * c];
      x += dx * L / segs; z += dz * L / segs;
      // girth: a massive flare at the trunk (the buttress) easing into a long taper
      const r = 0.02 + (r0 - 0.02) * (0.6 * Math.pow(1 - s, 1.3) + 0.4 * Math.pow(1 - s, 3) * (depth ? 0.6 : 1.5)) / (depth ? 0.84 : 1.2);
      const descend = depth === 0 ? (from.p[1] - ground(x, z)) * (1 - smooth(0, 0.22, s)) : 0;
      const crest = r * (0.15 + 0.5 * expo) * (1 - smooth(0.5, 0.95, s));
      const lift = arch * Math.exp(-Math.pow((s - arch0) / archW, 2)) * (r * 0.8 + 0.1);
      const dive = r * 2.2 * smooth(0.45, 1, s) + 0.15 * smooth(0.35, 1, s);
      const y = ground(x, z) + Math.max(descend, 0) + crest + lift - dive;
      const nd = sk.add(m, [x, y, z], -1); nd.root = true; nd.r = r; nodes.push(nd); m = nd;
    }
    // buttress fin: a thinner chain along the ground beneath the first stretch (fuses into a vertical flange)
    if (fin && depth === 0) {
      let fm = nodes[0];
      const nFin = Math.max(2, Math.round(segs * (0.28 + 0.15 * old)));
      for (let k = 1; k < nFin; k++) {
        const a = nodes[k];
        const fy = ground(a.p[0], a.p[2]) + a.r * 0.25;
        if (a.p[1] - fy < a.r * 0.8) continue;
        const fn = sk.add(fm, [a.p[0], fy, a.p[2]], -1); fn.root = true; fn.r = a.r * (0.62 - 0.25 * (k / nFin)); fm = fn;
      }
    }
    // divisions (two levels when old)
    if (depth < (old > 0.5 ? 2 : 1)) {
      const nb = Math.round((g.rootBranching * 1.2 + 0.4) * (1 + 0.6 * old) * rr.range(0.6, 1.2));
      for (let b = 0; b < nb; b++) {
        const kk = Math.floor(segs * rr.range(0.15, 0.6)), n = nodes[kk];
        if (!n || n.r < 0.05) continue;
        rootPath(n, Math.atan2(dz, dx) + (rr() < 0.5 ? -1 : 1) * rr.range(0.3, 0.9), L * rr.range(0.3, 0.6), n.r * rr.range(0.5, 0.75), depth + 1, key * 13 + b + 1, false);
      }
    }
  };
  // each column: one main root along its azimuth (avoiding the entrance), sometimes a second
  colFirst.forEach((n0, i) => {
    if (n0.r < 0.03) return;
    let az = Math.atan2(n0.p[2] - P[0][2], n0.p[0] - P[0][0]) + sR.range(-0.2, 0.2);
    if (hollowK) { const d = Math.atan2(Math.sin(az - entAz), Math.cos(az - entAz)); const half = (entW * 0.7) / Math.max(Rt, 0.5); if (Math.abs(d) < half) az = entAz + Math.sign(d || 1) * (half + 0.1); }
    const L = (Rt * g.rootSpread * 0.55 * sR.range(0.55, 1.3) * (0.75 + 0.5 * (1 - env.soilDepth)) + 0.6) * (1 + 0.25 * old) * clamp(n0.r / colR, 0.6, 1.4);
    rootPath(n0, az, L, n0.r * sR.range(1.0, 1.2), 0, i + 1, true);
    if (n0.r > colR && sR() < 0.25 + 0.3 * old) rootPath(n0, az + sR.range(-0.6, 0.6), L * 0.6, n0.r * 0.6, 1, 500 + i, false);
  });
  Lroot.length = 0;

  // ---- ancient chamber: ledges and habitat metadata (the space itself is the core-less ring of columns)
  let habitat: Habitat | null = null, carve: Wiggen2Info['carve'] = null;
  if (hollowK) {
    const kTop = Math.min(NS, Math.round(((chamberTop - yb) / (Hf - yb)) * NS));
    // free radius inside the ring at a few heights (centre to the nearest column surface)
    let minClear = Infinity;
    for (let k = 1; k <= kTop; k++) {
      if (P[k][1] > chamberTop - 0.25) break;
      let dmin = Infinity;
      for (const n of sk.nodes) if (!n.root && n.order === 0 && !coreSet.has(n) && Math.abs(n.p[1] - P[k][1]) < 0.12 && n.r > 0.03) dmin = Math.min(dmin, Math.hypot(n.p[0] - P[k][0], n.p[2] - P[k][2]) - n.r);
      if (Number.isFinite(dmin)) minClear = Math.min(minClear, dmin);
    }
    const kMid = Math.min(NS, Math.round(((chamberTop / 2 - yb) / (Hf - yb)) * NS)), ceil = chamberTop, cc: V3 = [P[Math.max(0, kMid)][0], ceil / 2, P[Math.max(0, kMid)][2]];
    const ex: V3 = [Math.cos(entAz), 0, Math.sin(entAz)];
    const rWall = minClear + colR;
    // ledges: two short shelves on the inner wall, away from the entrance
    const ledges: Habitat['ledges'] = [];
    for (const [j, hy] of [ceil * 0.45, ceil * 0.72].entries()) {
      const a = entAz + Math.PI + (j ? 0.9 : -0.8);
      const pA: V3 = [cc[0] + Math.cos(a - 0.35) * minClear * 0.98, hy, cc[2] + Math.sin(a - 0.35) * minClear * 0.98];
      const pB: V3 = [cc[0] + Math.cos(a + 0.35) * minClear * 0.98, hy - 0.05, cc[2] + Math.sin(a + 0.35) * minClear * 0.98];
      const lr = clamp(minClear * 0.13, 0.07, 0.18);
      // grows out of the nearest wall column
      let wall: TNode | null = null, wd = Infinity;
      for (const n of sk.nodes) if (!n.root && n.order === 0 && !coreSet.has(n) && n.r > 0.05) { const dd = Math.hypot(n.p[0] - pA[0], n.p[1] - pA[1], n.p[2] - pA[2]); if (dd < wd) { wd = dd; wall = n; } }
      if (!wall) continue;
      const l1 = sk.add(wall, pA, 0); l1.r = lr; const l2 = sk.add(l1, pB, 0); l2.r = lr * 0.85;
      ledges.push({ a: pA, b: pB, r: lr });
    }
    const nests = ledges.map((l) => add(mul(add(l.a, l.b), 0.5), [0, l.r, 0]));
    nests.push([cc[0] - ex[0] * minClear * 0.5, 0.05 + ground(cc[0], cc[2]), cc[2] - ex[2] * minClear * 0.5]);
    const perches: V3[] = [];
    for (const n of sk.nodes) if (n.order === 1 && n.r > 0.08 && n.r < 0.25 && Math.abs(norm(sub(n.p, n.parent!.p))[1]) < 0.35 && perches.length < 6 && sH() < 0.08) perches.push(add(n.p, [0, n.r, 0]));
    const volume = Math.PI * minClear * minClear * (ceil - 0.05);
    habitat = {
      entrance: { center: [cc[0] + ex[0] * (rWall + colR), entH * 0.45, cc[2] + ex[2] * (rWall + colR)], normal: ex, width: entW, height: entH },
      chamber: { center: cc, radii: [minClear, ceil / 2, minClear], volume: +volume.toFixed(2), floorY: +ground(cc[0], cc[2]).toFixed(2), ceilingY: +ceil.toFixed(2), minClear: +minClear.toFixed(2) },
      nests, perches, ledges, clearanceFor: 0.9, accessible: Math.min(entW, entH) >= 0.9 && minClear * 2 >= 0.9 && ceil >= 0.9,
    };
    carve = { entrance: { az: entAz, y: entH * 0.42, w: entW * 0.5, h: entH * 0.5, len: Rt * 0.9 + colR * 2 } };
    events.push(`hollow: chamber ${(minClear * 2).toFixed(2)} m across, ${ceil.toFixed(1)} m high (${volume.toFixed(1)} m³); entrance ${entW.toFixed(2)} × ${entH.toFixed(2)} m; ${habitat.accessible ? 'accessible to a 0.9 m creature' : 'too tight for a 0.9 m creature'}`);
  }

  // ---- fusion region: everything thick enough to be meshed as the implicit surface
  const minR = Math.max(0.03, colR * 0.22);
  const lo: V3 = [1e9, 1e9, 1e9], hi: V3 = [-1e9, -1e9, -1e9];
  for (const n of sk.nodes) if (n.r >= minR && n.parent) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], n.p[k] - n.r * 1.6 - 0.15); hi[k] = Math.max(hi[k], n.p[k] + n.r * 1.6 + 0.15); }
  lo[1] = Math.max(lo[1], -0.9);
  const info: Wiggen2Info = { version: WIGGEN2_VERSION, genes: g, stage: st, forkY: Hf, trunkR: Rt, columns: nCol, colR, region: { min: lo, max: hi }, habitat, carve };
  (sk as unknown as { wiggen2: Wiggen2Info }).wiggen2 = info;
  (sk as unknown as { wiggen2minR: number }).wiggen2minR = minR;
  events.unshift(`${Math.round(age)} years · ${nCol} growth columns · ${pending.length} lateral limbs · ${limbs} limb bundles · ${nRoots} roots`);
  void sB; void coreNodes; void len;
  return { sk, info: { ...info, growMs: Math.round(performance.now() - t0), ...sk.stats(), limbs, twigs, roots: nRoots, events } };
}

/** Entrance carve: a short arched tunnel through the wall where the columns part (cleans the opening). */
export function wiggen2EntranceCarve(e: { az: number; y: number; w: number; h: number; len: number }) {
  const ca = Math.cos(e.az), sa = Math.sin(e.az);
  return (p: V3): number => {
    const x = p[0] * ca + p[2] * sa, z = -p[0] * sa + p[2] * ca;
    if (x < 0) return 1;                                                     // only the outer half: the chamber is open inside
    const wob = 1 + 0.15 * fbm3(p[0] * 2, p[1] * 2, p[2] * 2, 81, 2);
    const e2 = Math.sqrt(Math.pow(z / e.w, 2) + Math.pow(Math.max(0, p[1] - e.y) / e.h, 2) + (p[1] < e.y ? Math.pow((p[1] - e.y) / (e.y + 0.3), 2) : 0)) * wob - 1;
    return Math.max(e2 * Math.min(e.w, e.h), x - e.len);
  };
}
