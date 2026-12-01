// Wiggentree V3 — macrogeometry first. Two hero specimens (mature, ancient) from explicit procedural parameters.
//
// Generation order (each stage constrains the next; the growth formations no longer dictate the tree's shape):
//   1. silhouette and mass: height, crown width, trunk width profile, lean, root spread, basal mound (targets)
//   2. primary skeleton: trunk axis (and, when ancient, secondary growth masses), major limbs placed at different
//      heights and azimuths, each following a curvature programme (outward, recovery, sag, re-curve) plus noise
//   3. volume envelopes: radius profiles along every structural chain (slow, then faster taper; collars; bulges)
//   4. growth formations: within each envelope, a few large lobes whose angular paths wander non-periodically
//      (winding direction changes, crossings), which are born, merge, die out, and turn into limbs; the surface is
//      the envelope displaced by the upper envelope of the lobes, so the grooves are where formations meet
//   5. organic fusion: one implicit surface (smooth union of the envelope capsules, displaced by the formations)
//   6. secondary branches and structure: forks, secondaries, fine twigs, broken limbs, deadwood, recovery shoots
//   7. surface finishing: fine longitudinal bark relief
// Ancient: a raised basal mound of fused root masses, buttress fins, arching and buried roots, a disproportionate
// lower trunk with a second leaning growth mass, a snapped primary with recovery growth, a dead structural column,
// and a carved chamber with an entrance flanked by roots, wall ledges, and a back window.
import { type V3, add, sub, mul, norm, len, dot, cross, rotate, rng, noise3, fbm3, groundAt, clamp, smooth, perp, barkSample } from '../framework/math.ts';
import { Skeleton, type TNode } from '../framework/skeleton.ts';
import { streamSeed } from './wiggen.ts';

export const WIGGEN3_VERSION = 'v3-hero-1';
export type HeroKind = 'mature' | 'ancient';

/** Morphology targets (the brief's design ranges, set per hero). */
export interface Hero {
  seed: number; height: number; crownW: number; rootSpread: number;
  trunkW: [number, number][];        // (height fraction, trunk width / height) keyframes, without root flare
  lean: V3; sway: number;
  formations: number;                // dominant wood formations on the trunk
  limbs: LimbSpec[];
  masses: { az: number; w: number; top: number; lean: number }[];      // extra growth masses (ancient)
  mound: { height: number; radius: number; lumps: number } | null;
  roots: number; rootBranching: number;
  limbScale: number;                 // calibrates limb lengths to the crown-width target
  groove: number;                    // formation relief, fraction of the envelope radius
  chamber: { az: number; w: number; h: number; depth: number; window: boolean } | null;
  deadColumn: { az: number; height: number } | null;
}
interface LimbSpec { at: number; az: number; elev: number; len: number; r: number; prog: 'arch' | 'serpent' | 'hook' | 'riser' | 'sweep'; broken?: number; dead?: boolean; mass?: number; crown?: boolean }

export const HEROES: Record<HeroKind, Hero> = {
  // mature reference: a heavy, sinuous trunk of 4 interwoven formations, a low serpentine limb to one side, a broad
  // dome of 7 thick writhing limbs, a flared buttressed base
  mature: {
    seed: 11, height: 13, crownW: 12.5, rootSpread: 8.5,
    trunkW: [[0, 0.23], [0.08, 0.19], [0.2, 0.17], [0.32, 0.15], [0.42, 0.125], [0.5, 0.105]],
    lean: [0.05, 0, -0.03], sway: 0.9, formations: 5,
    // crown limbs share the bole's top (r = share of its radius, areas summing to ~1); two long side limbs lower down
    limbs: [
      { at: 0.3, az: 2.9, elev: 0.12, len: 6.5, r: 0.42, prog: 'serpent' },
      { at: 0.4, az: 0.3, elev: 0.3, len: 6.0, r: 0.4, prog: 'hook' },
      { at: 0.5, az: 4.3, elev: 0.75, len: 6.2, r: 0.55, prog: 'arch', crown: true },
      { at: 0.5, az: 1.3, elev: 0.7, len: 6.4, r: 0.55, prog: 'sweep', crown: true },
      { at: 0.5, az: 2.6, elev: 0.95, len: 6.0, r: 0.5, prog: 'serpent', crown: true },
      { at: 0.5, az: 5.6, elev: 1.2, len: 6.0, r: 0.5, prog: 'riser', crown: true },
    ],
    masses: [], mound: null, limbScale: 0.78, roots: 9, rootBranching: 1.4, groove: 0.75, chamber: null, deadColumn: null,
  },
  // ancient reference: a vast, bulging lower bole on a raised mound of fused roots, two leaning growth masses, a dome
  // of 11 heavy limbs (one snapped with recovery shoots, one dead), a dead standing column, and a walk-in chamber
  ancient: {
    seed: 23, height: 18, crownW: 21, rootSpread: 19,
    trunkW: [[0, 0.36], [0.1, 0.3], [0.2, 0.27], [0.3, 0.235], [0.4, 0.2], [0.48, 0.17]],
    lean: [-0.03, 0, 0.05], sway: 0.35, formations: 7,
    limbs: [
      { at: 0.3, az: 1.2, elev: 0.1, len: 8.5, r: 0.34, prog: 'serpent' },
      { at: 0.36, az: 3.4, elev: 0.25, len: 9.0, r: 0.34, prog: 'sweep', broken: 0.42 },
      { at: 0.42, az: 5.4, elev: 0.3, len: 8.5, r: 0.32, prog: 'hook' },
      { at: 0.48, az: 4.4, elev: 0.6, len: 8.0, r: 0.45, prog: 'arch', crown: true, dead: true },
      { at: 0.48, az: 0.4, elev: 0.6, len: 8.5, r: 0.5, prog: 'serpent', crown: true },
      { at: 0.48, az: 1.9, elev: 0.85, len: 8.0, r: 0.5, prog: 'sweep', crown: true },
      { at: 0.48, az: 3.1, elev: 1.0, len: 7.5, r: 0.45, prog: 'hook', crown: true },
      { at: 0.48, az: 5.6, elev: 1.2, len: 7.0, r: 0.45, prog: 'riser', crown: true },
      { at: 0.55, az: 2.0, elev: 0.35, len: 7.5, r: 0.6, prog: 'serpent', mass: 0 },
      { at: 0.6, az: 5.0, elev: 0.55, len: 7.0, r: 0.6, prog: 'arch', mass: 1 },
    ],
    masses: [{ az: 2.0, w: 0.55, top: 0.46, lean: 0.28 }, { az: 5.1, w: 0.45, top: 0.5, lean: 0.2 }],
    mound: { height: 1.7, radius: 6.5, lumps: 11 }, limbScale: 0.9, roots: 14, rootBranching: 2.2, groove: 0.8,
    chamber: { az: 0.0, w: 2.3, h: 2.9, depth: 4.2, window: true }, deadColumn: { az: 3.9, height: 0.72 },
  },
};

/** Formation field of one structural chain: lobes around the chain axis, parameterised by arc length s. */
interface Formation { phi0: number; wind: number; wf: number; ph: number; s0: number; s1: number; amp: number; width: number }
interface ChainForm { forms: Formation[]; R: (s: number) => number; depth: number; s0fade: number; L: number; key: number; trunk?: boolean; center?: (y: number) => V3 }
interface NodeForm { cf: ChainForm; s: number; N: V3; B: V3 }

function rmfFrames(p: V3[], N0?: V3): { T: V3[]; N: V3[]; B: V3[]; s: number[] } {
  const T = p.map((_, i) => norm(sub(p[Math.min(p.length - 1, i + 1)], p[Math.max(0, i - 1)])));
  const N: V3[] = [norm(N0 ? sub(N0, mul(T[0], dot(N0, T[0]))) : perp(T[0]))], B: V3[] = [cross(T[0], N[0])], s = [0];
  for (let i = 0; i < p.length - 1; i++) {
    const v1 = sub(p[i + 1], p[i]), c1 = dot(v1, v1) || 1e-9;
    const rL = sub(N[i], mul(v1, (2 / c1) * dot(v1, N[i]))), tL = sub(T[i], mul(v1, (2 / c1) * dot(v1, T[i])));
    const v2 = sub(T[i + 1], tL), c2 = dot(v2, v2) || 1e-9;
    const n = norm(sub(rL, mul(v2, (2 / c2) * dot(v2, rL))));
    N.push(n); B.push(cross(T[i + 1], n)); s.push(s[i] + Math.sqrt(c1));
  }
  return { T, N, B, s };
}

/** Lobe relief at (θ, s) in units of the envelope radius: upper envelope of the live formations, minus its mean. */
function relief(cf: ChainForm, th: number, s: number): number {
  let best = 0, sum = 0, cnt = 0;
  for (const f of cf.forms) {
    const life = smooth(f.s0, f.s0 + 0.9, s) * (1 - smooth(f.s1 - 0.9, f.s1, s));
    if (life <= 0) continue;
    // angular path: wanders with a non-periodic winding rate that can change sign (integral of noise, closed form
    // approximated by sampling the noise's antiderivative as a slowly varying phase)
    const phi = f.phi0 + f.wind * s + 1.1 * noise3(s * f.wf, f.ph, 0.37, cf.key + 7) + 0.6 * noise3(s * f.wf * 2.3, f.ph, 1.9, cf.key + 9);
    const d = Math.atan2(Math.sin(th - phi), Math.cos(th - phi));
    const a = f.amp * life * (0.75 + 0.35 * noise3(s * 0.35, f.ph, 4.4, cf.key + 11));
    const g = a * Math.exp(-0.5 * (d / f.width) ** 4);   // flat-topped mass, steep flanks: broad crests, narrow grooves
    // upper envelope: V-shaped grooves where two formations meet, one merged crest where they overlap
    best = Math.max(best, g);
    sum += a; cnt += life;          // life-weighted: the mean does not jump when a formation is born or dies
  }
  if (cnt < 1e-6) return 0;
  return best - 0.8 * (sum / Math.max(cnt, 1));
}

export function growWiggen3(kind: HeroKind, debug: { flat?: boolean } = {}) {
  const t0 = performance.now();
  const hero = HEROES[kind];
  const ancient = kind === 'ancient';
  const S = (k: number) => rng(streamSeed(hero.seed, 60000 + k));
  const sA = S(1), sF = S(2), sL = S(3), sR = S(4), sB = S(5);
  const nz = hero.seed % 977;
  const H = hero.height;
  const sk = new Skeleton([0, -0.6, 0]);
  const nodeForm = new Map<TNode, NodeForm>();
  const attach: { p: V3; r: number; k0: number; k1: number }[] = [];             // junctions where the trunk's relief must fade (continuity)
  const tri = { trunk: 0, roots: 0, limbs: 0, secondary: 0 };
  void tri;

  // ---- 1–2. trunk axis (lean + slow sway, pinned at the base) and envelope width profile
  const trunkWAt = (u: number) => {
    const k = hero.trunkW; if (u <= k[0][0]) return k[0][1] * H;
    for (let i = 1; i < k.length; i++) if (u <= k[i][0]) { const t = (u - k[i - 1][0]) / (k[i][0] - k[i - 1][0]); return (k[i - 1][1] + (k[i][1] - k[i - 1][1]) * (t * t * (3 - 2 * t))) * H; }
    return k[k.length - 1][1] * H;
  };
  const topU = hero.trunkW[hero.trunkW.length - 1][0];
  const sAz = sA.range(0, 6.28);
  const axisAt = (u0: number): V3 => {
    const u = Math.max(0, u0), y = u * H;
    const sw = hero.sway * Math.sin(Math.PI * (1.35 * u / topU + 0.15)) * Math.pow(u / topU, 0.9);
    const wx = 0.35 * noise3(u * 2.2, 0.3, 0.1, nz + 1) * u, wz = 0.35 * noise3(u * 2.2, 2.7, 0.9, nz + 2) * u;
    return [hero.lean[0] * y + Math.cos(sAz) * sw + wx, y, hero.lean[2] * y + Math.sin(sAz) * sw + wz];
  };
  // trunk chain: from below ground to the top of the bole
  const NT = Math.ceil((topU * H + 0.6) / 0.28);
  const tPts: V3[] = []; for (let k = 0; k <= NT; k++) { const u = -0.6 / H + (k / NT) * (topU + 0.6 / H); tPts.push(axisAt(Math.max(u, -0.05))); tPts[k][1] = u * H; }
  const tF = rmfFrames(tPts, [1, 0, 0]);
  // ---- 4. trunk formations: born, wandering, merging, dying; several end where they become limbs
  const mkForms = (n: number, L: number, R: SR, key: number): Formation[] => Array.from({ length: n }, (_, i) => ({
    phi0: (i / n) * 6.28 + R.range(-0.3, 0.3), wind: (R() < 0.75 ? 1 : -1) * R.range(0.35, 0.8) * (6.28 / Math.max(4, L)) * 0.9, wf: R.range(0.08, 0.2), ph: R.range(0, 99) + key,
    s0: i < Math.max(2, n - 2) ? -5 : R.range(0.15, 0.4) * L, s1: R() < 0.35 ? R.range(0.45, 0.85) * L : L + 5, amp: R.range(0.75, 1.25), width: (Math.PI / n) * R.range(0.95, 1.25),
  }));
  type SR = ReturnType<typeof rng>;
  const trunkL = tF.s[NT];
  const trunkCF: ChainForm = { forms: mkForms(hero.formations, trunkL, sF, 100), R: (s) => trunkWAt(clamp(s / H - 0.6 / H, 0, 1)) / 2, depth: hero.groove, s0fade: 0.6 + (hero.mound ? hero.mound.height + 1.7 : 1.4), L: trunkL, key: nz + 100, trunk: true, center: (y) => axisAt(y / H) };
  let prev = sk.root;
  const trunkNodes: TNode[] = [];
  for (let k = 0; k <= NT; k++) {
    const u = tPts[k][1] / H;
    const bulge = 1 + 0.07 * noise3(u * 3.1, 0.5, 0.2, nz + 3) + (ancient ? 0.08 * noise3(u * 1.4, 2.5, 0.2, nz + 4) : 0);
    const n = sk.add(prev, tPts[k], 0); n.r = (trunkWAt(Math.max(0, u)) / 2) * bulge; prev = n; trunkNodes.push(n);
    nodeForm.set(n, { cf: trunkCF, s: tF.s[k], N: tF.N[k], B: tF.B[k] });
  }
  sk.root.r = trunkNodes[0].r * 0.9;
  const trunkAtU = (u: number) => trunkNodes[clamp(Math.round(((u * H + 0.6) / (topU * H + 0.6)) * NT), 0, NT)];

  // ---- extra growth masses (ancient): thick leaning columns fused to the bole, ending in massive limbs
  const massTops: TNode[] = [];
  for (const [mi, m] of hero.masses.entries()) {
    const n0 = trunkAtU(0.04), R0 = (trunkWAt(0.05) / 2) * m.w;
    const out: V3 = [Math.cos(m.az), 0, Math.sin(m.az)];
    const pts: V3[] = []; const Nm = Math.ceil((m.top * H) / 0.3);
    for (let k = 0; k <= Nm; k++) {
      const u = (k / Nm) * m.top, ax = axisAt(u), tr = trunkWAt(u) / 2;
      const off = tr * (0.55 + m.lean * 2.2 * Math.pow(u / m.top, 1.6)) + 0.3 * noise3(u * 3, mi, 0.4, nz + 20);
      pts.push(add(ax, add(mul(out, off), [0, 0, 0])));
    }
    const F = rmfFrames(pts);
    const cf: ChainForm = { forms: mkForms(3, F.s[Nm], sF, 200 + mi), R: (s) => R0 * (1 - 0.45 * (s / F.s[Nm])), depth: hero.groove * 0.9, s0fade: 1.2, L: F.s[Nm], key: nz + 200 + mi };
    let pv: TNode = n0;
    void cf;
    pts.forEach((p, k) => { const n = sk.add(pv, p, 0); n.r = R0 * (1 - 0.45 * (F.s[k] / F.s[Nm])) * (1 + 0.06 * noise3(k * 0.2, mi, 1, nz + 21)); pv = n; if (k % 2 === 0) attach.push({ p, r: n.r, k0: 0.95, k1: 1.3 }); });
    massTops.push(pv);
  }

  // ---- 2–3. primary limbs: curvature programmes, envelopes with slow-then-fast taper, collars, formations
  let limbCount = 0, secCount = 0, twigCount = 0, broken = 0, dead = 0;
  const growLimb = (from: TNode, dir0: V3, L: number, r0: number, prog: LimbSpec['prog'], key: number, opts: { broken?: number; dead?: boolean; order?: number } = {}) => {
    const lr = rng(streamSeed(hero.seed, 61000 + key));
    const order = opts.order ?? 1;
    const ds = clamp(r0 * 0.55, 0.12, 0.3), n = Math.max(6, Math.ceil(L / ds));
    // programme: target pitch (rad from horizontal) along t; yaw drift; noise curl
    const P: Record<LimbSpec['prog'], [number, number][]> = {
      arch: [[0, 0.95], [0.35, 0.7], [0.7, 0.05], [1, -0.5]],
      serpent: [[0, 0.7], [0.25, 1.0], [0.5, 0.25], [0.75, 0.65], [1, -0.15]],
      hook: [[0, 0.8], [0.4, 0.3], [0.7, -0.35], [0.9, 0.15], [1, 0.5]],
      riser: [[0, 1.25], [0.4, 1.0], [0.75, 0.45], [1, -0.1]],
      sweep: [[0, 0.55], [0.3, 0.35], [0.6, 0.55], [0.85, 0.05], [1, -0.35]],
    };
    const prg = P[prog].map(([t, p]) => [t, p * lr.range(0.75, 1.25)] as [number, number]);
    const pitchAt = (t: number) => { for (let i = 1; i < prg.length; i++) if (t <= prg[i][0]) { const a = (t - prg[i - 1][0]) / (prg[i][0] - prg[i - 1][0]); return prg[i - 1][1] + (prg[i][1] - prg[i - 1][1]) * a * a * (3 - 2 * a); } return prg[prg.length - 1][1]; };
    let yaw = Math.atan2(dir0[2], dir0[0]);
    const yawRate = lr.range(-0.12, 0.12), ph = lr.range(0, 99);
    const pitch0 = Math.asin(clamp(dir0[1], -1, 1));
    const pts: V3[] = [from.p];
    let q = from.p;
    const Lb = opts.broken ? L * opts.broken : Infinity;
    for (let k = 1; k <= n; k++) {
      const s = k * ds, t = s / L;
      if (s > Lb) break;
      // blend from the attachment direction into the programme over the first metre
      const pitch = pitchAt(t) * smooth(0, 1.2, s) + pitch0 * (1 - smooth(0, 1.2, s)) + 0.25 * noise3(s * 0.25, ph, 0.3, nz + 31);
      yaw += (yawRate + 0.22 * noise3(s * 0.3, ph, 1.7, nz + 32)) * ds;
      const d: V3 = [Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), Math.cos(pitch) * Math.sin(yaw)];
      q = add(q, mul(d, ds));
      if (q[1] < 0.9) q = [q[0], 0.9 + 0.1 * k * 0.01, q[2]];
      pts.push(q);
    }
    const F = rmfFrames(pts);
    const Lr = F.s[F.s.length - 1];
    // slow initial taper, then faster; a collar at the attachment
    const R = (s: number) => { const t = clamp(s / L, 0, 1); return r0 * (1 - 0.28 * t - 0.5 * Math.pow(t, 2.6)) * (1 + 0.3 * Math.exp(-((s / Math.max(0.6, r0 * 2)) ** 2))); };
    const cf: ChainForm = { forms: mkForms(order === 1 ? 3 : 2, Lr, lr, 300 + key), R, depth: hero.groove * (order === 1 ? 0.9 : 0.6), s0fade: r0 * 1.5, L: Lr, key: nz + 300 + key };
    let m = from; const nodes: TNode[] = [];
    for (let k = 1; k < pts.length; k++) {
      const nd = sk.add(m, pts[k], order); nd.r = R(F.s[k]) * (1 + 0.07 * noise3(F.s[k] * 0.5, key, 0.2, nz + 33));
      if (opts.dead) nd.dead = true;
      nodeForm.set(nd, { cf, s: F.s[k], N: F.N[k], B: F.B[k] }); nodes.push(nd); m = nd;
    }
    if (order === 1) limbCount++;
    if (opts.broken && nodes.length) {
      // snapped: a jagged stub, and recovery shoots from just below the break (they grew after it, rising)
      m.broken = true; m.dead = true; broken++;
      for (let j = 0; j < 3; j++) {
        const nb = nodes[Math.max(0, nodes.length - 2 - j * 3)];
        if (!nb) continue;
        const up = norm(add(rotate(F.T[Math.min(F.T.length - 1, nodes.indexOf(nb) + 1)], [0, 1, 0], lr.range(-1, 1)), [0, 1.4, 0]));
        growLimb(nb, up, lr.range(2, 3.4), nb.r * lr.range(0.28, 0.38), 'riser', key * 7 + j + 1, { order: 2 });
      }
      return;
    }
    if (opts.dead) { dead++; return; }
    // secondaries along the outer part, alternating, at different heights; the end divides (da Vinci)
    const nSec = Math.round(lr.range(2, 4) * (order === 1 ? 1 : 0.5));
    for (let j = 0; j < nSec; j++) {
      const k = Math.floor(nodes.length * lr.range(0.35, 0.85)); const nb = nodes[k]; if (!nb) continue;
      const T = F.T[Math.min(F.T.length - 1, k + 1)];
      const side = rotate(perp(T), T, lr.range(0, 6.28));
      const cd = norm(add(add(mul(T, 0.6), mul(side, 0.8)), [0, lr.range(0.1, 0.5), 0]));
      const rr = nb.r * lr.range(0.35, 0.5);
      if (rr > 0.06 && order < 3) growLimb(nb, cd, L * lr.range(0.3, 0.45), rr, (['arch', 'serpent', 'sweep'] as const)[j % 3], key * 13 + j + 5, { order: order + 1 });
      else twig(nb, cd, lr.range(1.2, 2.4), Math.max(0.02, rr), order + 1, key * 17 + j, 0);
      secCount++;
    }
    const tip = m, rt = tip.r, T = F.T[F.T.length - 1];
    const fr = lr.range(0.55, 0.7), ax = rotate(perp(T), T, lr.range(0, 6.28));
    [Math.sqrt(fr), Math.sqrt(1 - fr)].forEach((f, j) => {
      const cd = norm(add(rotate(T, ax, (j ? -1 : 1) * lr.range(0.35, 0.6)), [0, 0.15, 0]));
      if (rt * f > 0.07 && order < 3) growLimb(tip, cd, L * lr.range(0.35, 0.5), rt * f, j ? 'arch' : 'serpent', key * 19 + j + 1, { order: order + 1 });
      else twig(tip, cd, lr.range(1.4, 2.6), rt * f, order + 1, key * 23 + j, 0);
    });
  };
  // fine branching (forked by area, sagging as it thins; hanging tips)
  const twig = (from: TNode, dir0: V3, L: number, r0: number, order: number, key: number, depth: number): void => {
    const tr = rng(streamSeed(hero.seed, 62000 + key));
    const seg = clamp(r0 * 2, 0.08, 0.25), steps = Math.max(2, Math.ceil(L / seg)), ph = [tr.range(0, 99), tr.range(0, 99), tr.range(0, 99)];
    const forks = r0 > 0.014 && depth < 5;
    let d = norm(dir0), m = from; const nodes: TNode[] = [];
    for (let k = 1; k <= steps; k++) {
      const s = k * seg, t = s / L;
      const nv: V3 = [noise3(s * 0.6, ph[0], 0.3, nz + 41), noise3(s * 0.6, ph[1], 0.6, nz + 42), noise3(s * 0.6, ph[2], 0.9, nz + 43)];
      d = norm(add(d, mul(sub(nv, mul(d, dot(nv, d))), 0.9 * seg)));
      d = norm(add(d, [0, -(0.08 + 1.0 * t * t) * smooth(0.05, 0.006, r0) * seg * 1.6 + 0.05 * seg, 0]));
      const p = add(m.p, mul(d, seg)); if (p[1] < 0.6) break;
      const nd = sk.add(m, p, Math.min(7, order)); nd.r = Math.max(0.004, r0 * (forks ? 1 - 0.3 * t : 1 - 0.85 * t)); nodes.push(nd); m = nd;
    }
    twigCount++;
    if (!nodes.length) return;
    if (forks) {
      const fr = tr.range(0.55, 0.75), dEnd = norm(sub(m.p, nodes.length > 1 ? nodes[nodes.length - 2].p : from.p)), ax = rotate(perp(dEnd), dEnd, tr.range(0, 6.28));
      [Math.sqrt(fr), Math.sqrt(1 - fr)].forEach((f, j) => twig(m, norm(add(rotate(dEnd, ax, (j ? -1 : 1) * tr.range(0.35, 0.7)), [0, -0.1, 0])), L * tr.range(0.55, 0.75), m.r * f, order + 1, key * 3 + j + 1, depth + 1));
    }
  };

  // place the primaries: on the trunk (or a growth mass) at their height and azimuth; the formation nearest that
  // azimuth ends there — it has become the limb
  hero.limbs.forEach((l, i) => {
    let base: TNode, axisP: V3;
    if (l.mass !== undefined) { base = massTops[l.mass]; axisP = base.p; }
    else { base = l.crown ? trunkNodes[NT] : trunkAtU(l.at); axisP = base.p; }
    const out: V3 = [Math.cos(l.az), 0, Math.sin(l.az)];
    const R0 = base.r;
    // start just inside the envelope surface so the limb grows out of the trunk mass
    const start = sk.add(base, add(axisP, mul(out, R0 * (l.crown ? 0.35 : 0.45))), 1); start.r = R0 * l.r * 1.15;
    attach.push({ p: start.p, r: start.r, k0: 0.9, k1: 1.8 });
    const dir = norm(add(mul(out, Math.cos(l.elev)), [0, Math.sin(l.elev), 0]));
    growLimb(start, dir, l.len * hero.limbScale, R0 * l.r, l.prog, 10 + i, { broken: l.broken, dead: l.dead });
    if (l.mass === undefined) {
      const f = trunkCF.forms.reduce((b, f) => (Math.abs(Math.atan2(Math.sin(f.phi0 - l.az), Math.cos(f.phi0 - l.az))) < Math.abs(Math.atan2(Math.sin(b.phi0 - l.az), Math.cos(b.phi0 - l.az))) ? f : b), trunkCF.forms[0]);
      if (f.s1 > l.at * H + 2 && sL() < 0.5) f.s1 = l.at * H + 0.6 + 1.5;
    }
  });

  // ---- dead structural column (ancient): a bare, snapped column of wood rising from the bole
  if (hero.deadColumn) {
    const dc = hero.deadColumn, b = trunkAtU(0.6), out: V3 = [Math.cos(dc.az), 0, Math.sin(dc.az)];
    let m = sk.add(b, add(b.p, mul(out, b.r * 0.4)), 1); m.r = b.r * 0.3; m.dead = true;
    const n = 12, top = dc.height * H;
    for (let k = 1; k <= n; k++) {
      const t = k / n, p = add(add(b.p, mul(out, b.r * (0.5 + 0.25 * t))), [0.2 * noise3(t * 2, 1, 1, nz + 50), (top - b.p[1]) * t, 0.2 * noise3(t * 2, 2, 1, nz + 51)]);
      const nd = sk.add(m, p, 1); nd.r = b.r * 0.3 * (1 - 0.45 * t); nd.dead = true; m = nd;
    }
    m.broken = true; dead++;
  }

  // ---- 5 (roots). basal mound of fused root masses (ancient), buttress roots with fins, branching, arches, burial
  let roots = 0;
  const trunkBaseR = trunkNodes[Math.round((0.6 / (topU * H + 0.6)) * NT)].r;
  const chamberAz = hero.chamber?.az ?? 99;
  const inMouth = (az: number, w: number) => Math.abs(Math.atan2(Math.sin(az - chamberAz), Math.cos(az - chamberAz))) < w;
  if (hero.mound) {
    const md = hero.mound;
    for (let j = 0; j < md.lumps; j++) {
      const az = (j / md.lumps) * 6.28 + sR.range(-0.25, 0.25) + chamberAz + 0.29;
      if (inMouth(az, 0.32)) continue;
      const Rm = md.radius * sR.range(0.6, 1.0), r0 = sR.range(1.0, 1.5);
      let m = sk.add(sk.root, [Math.cos(az) * trunkBaseR * 0.5, md.height * 0.6, Math.sin(az) * trunkBaseR * 0.5], -1); m.root = true; m.r = r0;
      const n = 10;
      const mcf: ChainForm = { forms: mkForms(3, Rm, sR, 500 + j), R: (s) => r0 * (1 - 0.55 * clamp(s / Rm, 0, 1)), depth: hero.groove * 0.45, s0fade: trunkBaseR * 0.6, L: Rm + trunkBaseR, key: nz + 500 + j };
      const out2: V3 = [Math.cos(az), 0, Math.sin(az)];
      for (let k = 1; k <= n; k++) {
        const t = k / n, x = Math.cos(az + 0.15 * noise3(t * 2, j, 0, nz + 60)) * (trunkBaseR * 0.5 + Rm * t), z = Math.sin(az + 0.15 * noise3(t * 2, j, 0, nz + 60)) * (trunkBaseR * 0.5 + Rm * t);
        const r = r0 * (1 - 0.55 * t);
        const y = groundAt(x, z) + md.height * (1 - t) ** 1.4 * 0.75 + r * (0.15 - 0.7 * t);
        const nd = sk.add(m, [x, y, z], -1); nd.root = true; nd.r = r; nodeForm.set(nd, { cf: mcf, s: trunkBaseR * 0.5 + Rm * t, N: [0, 1, 0], B: norm(cross(out2, [0, 1, 0])) }); m = nd;
      }
    }
  }
  const rootPath = (from: TNode, az: number, L: number, r0: number, depth: number, key: number, fin: boolean) => {
    const rr = rng(streamSeed(hero.seed, 63000 + key));
    const segs = Math.max(5, Math.round(L / 0.25));
    let dx = Math.cos(az), dz = Math.sin(az), x = from.p[0], z = from.p[2];
    const arch0 = rr.range(0.3, 0.6), archW = rr.range(0.06, 0.12), arch = rr() < (ancient ? 0.55 : 0.35) ? rr.range(0.7, 1.2) : 0, ph = rr.range(0, 40);
    let m = from; const nodes: TNode[] = [];
    roots++;
    const cf: ChainForm = { forms: mkForms(2, L, rr, 400 + key), R: () => r0, depth: hero.groove * 0.35, s0fade: 0.6, L, key: nz + 400 + key };
    for (let k = 1; k <= segs; k++) {
      const s = k / segs;
      const turn = 0.7 * noise3(s * 3, ph, 0.4, nz + 71);
      const c = Math.cos(turn * 0.25), sn = Math.sin(turn * 0.25);
      [dx, dz] = [dx * c - dz * sn, dx * sn + dz * c];
      x += (dx * L) / segs; z += (dz * L) / segs;
      const r = 0.025 + (r0 - 0.025) * (0.55 * (1 - s) ** 1.2 + 0.45 * (1 - s) ** 3);
      const drop = depth === 0 ? Math.max(0, from.p[1] - groundAt(x, z)) * (1 - smooth(0, 0.3, s)) : 0;
      const crest = r * (ancient ? 0.45 : 0.3) * (1 - smooth(0.4, 0.9, s));
      const lift = arch * Math.exp(-(((s - arch0) / archW) ** 2)) * (r * 1.1 + 0.15);
      const dive = r * 2 * smooth(0.5, 1, s) + 0.12 * smooth(0.4, 1, s);
      const y = groundAt(x, z) + drop + crest + lift - dive;
      const nd = sk.add(m, [x, y, z], -1); nd.root = true; nd.r = r; nodeForm.set(nd, { cf, s: s * L, N: [0, 1, 0], B: norm([-dz, 0, dx]) }); nodes.push(nd); m = nd;
    }
    if (fin) {
      // buttress fin: a broad flange between the root's upper stretch and the ground
      let fm = nodes[0]; const nf = Math.max(3, Math.round(segs * 0.35));
      for (let k = 1; k < nf; k++) {
        const a = nodes[k], fy = groundAt(a.p[0], a.p[2]) + a.r * 0.2;
        const fn = sk.add(fm, [a.p[0], (a.p[1] + fy) / 2 - a.r * 0.2, a.p[2]], -1); fn.root = true; fn.r = a.r * (0.75 - 0.3 * (k / nf)); fm = fn;
      }
    }
    if (depth < (ancient ? 2 : 1)) {
      const nb = Math.round(hero.rootBranching * rr.range(0.6, 1.3) * (depth ? 0.6 : 1));
      for (let b = 0; b < nb; b++) {
        const kk = Math.floor(segs * rr.range(0.2, 0.65)), n = nodes[kk];
        if (!n || n.r < 0.06) continue;
        rootPath(n, Math.atan2(dz, dx) + (rr() < 0.5 ? -1 : 1) * rr.range(0.35, 0.9), L * rr.range(0.3, 0.55), n.r * rr.range(0.5, 0.7), depth + 1, key * 13 + b + 1, false);
      }
    }
  };
  for (let j = 0; j < hero.roots; j++) {
    let az = (j / hero.roots) * 6.28 + sR.range(-0.22, 0.22);
    if (inMouth(az, 0.38)) continue;
    const h0 = ancient ? hero.mound!.height * 0.9 : trunkBaseR * 0.9;
    const start = sk.add(trunkNodes[Math.min(NT, Math.round(((h0 + 0.6) / (topU * H + 0.6)) * NT))], [Math.cos(az) * trunkBaseR * 0.55, h0, Math.sin(az) * trunkBaseR * 0.55], -1);
    start.root = true; start.r = trunkBaseR * (ancient ? 0.36 : 0.42) * sR.range(0.8, 1.15); attach.push({ p: start.p, r: start.r, k0: 0.9, k1: 2.3 });
    const L = (hero.rootSpread / 2) * sR.range(0.65, 1.05) - trunkBaseR * 0.4;
    rootPath(start, az + sR.range(-0.1, 0.1), L, start.r, 0, j + 1, true);
  }
  // the entrance is flanked by two big roots (root-supported jambs)
  if (hero.chamber) for (const side of [-1, 1]) {
    const az = chamberAz + side * (hero.chamber.w / 2 / trunkBaseR + 0.12);
    const start = sk.add(trunkNodes[Math.round(((1.2 + 0.6) / (topU * H + 0.6)) * NT)], [Math.cos(az) * trunkBaseR * 0.8, 1.6, Math.sin(az) * trunkBaseR * 0.8], -1);
    start.root = true; start.r = 0.75;
    rootPath(start, az + side * 0.2, hero.rootSpread * 0.4, 0.75, 1, 900 + side, true);
  }

  // ---- habitat (ancient): chamber and entrance as carved volumes; ledges are wood kept inside the carve
  let chamber: Wiggen3Info['chamber'] = null;
  if (hero.chamber) {
    const c = hero.chamber, ex: V3 = [Math.cos(c.az), 0, Math.sin(c.az)];
    const cc = add(axisAt(c.h * 0.55 / H), [0, 0, 0]); cc[1] = c.h * 0.55;
    const rad: V3 = [Math.min(trunkBaseR * 0.62, c.depth / 2), c.h * 0.62, Math.min(trunkBaseR * 0.55, c.depth / 2)];
    const ledges: { a: V3; b: V3; r: number }[] = [];
    for (const [j, hy] of [c.h * 0.5, c.h * 0.85].entries()) {
      const a0 = c.az + Math.PI + (j ? 0.8 : -0.7);
      ledges.push({ a: [cc[0] + Math.cos(a0 - 0.35) * rad[0] * 0.95, hy, cc[2] + Math.sin(a0 - 0.35) * rad[2] * 0.95], b: [cc[0] + Math.cos(a0 + 0.35) * rad[0] * 0.95, hy - 0.05, cc[2] + Math.sin(a0 + 0.35) * rad[2] * 0.95], r: 0.22 });
    }
    chamber = { center: cc, radii: rad, ex, entrance: { w: c.w, h: c.h, depth: trunkBaseR * 1.3 }, window: c.window, ledges };
  }

  // ---- fusion region (thick wood) and summary
  const minR = ancient ? 0.12 : 0.08;
  const lo: V3 = [1e9, 1e9, 1e9], hi: V3 = [-1e9, -1e9, -1e9];
  for (const n of sk.nodes) if (n.r >= minR && n.parent) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], n.p[k] - n.r * 1.5 - 0.2); hi[k] = Math.max(hi[k], n.p[k] + n.r * 1.5 + 0.2); }
  lo[1] = Math.max(lo[1], -0.9);
  const info: Wiggen3Info = { version: WIGGEN3_VERSION, kind, hero, trunkR: trunkBaseR, forkY: topU * H, region: { min: lo, max: hi }, minR, chamber };
  (sk as unknown as { wiggen3: Wiggen3Info; w3form: Map<TNode, NodeForm> }).wiggen3 = info;
  (sk as unknown as { w3form: Map<TNode, NodeForm> }).w3form = nodeForm;
  (sk as unknown as { w3attach: typeof attach }).w3attach = attach;
  (sk as unknown as { w3flat: boolean }).w3flat = !!debug.flat;
  const events = [`${kind} hero · ${hero.formations} trunk formations · ${limbCount} primary limbs · ${secCount} secondaries · ${roots} roots${broken ? ` · ${broken} snapped limb with recovery shoots` : ''}${dead ? ` · ${dead} dead structures` : ''}`];
  void sB; void twigCount;
  return { sk, info: { ...info, growMs: Math.round(performance.now() - t0), ...sk.stats(), limbs: limbCount, events } };
}

export interface Wiggen3Info {
  version: string; kind: HeroKind; hero: Hero; trunkR: number; forkY: number; region: { min: V3; max: V3 }; minR: number;
  chamber: { center: V3; radii: V3; ex: V3; entrance: { w: number; h: number; depth: number }; window: boolean; ledges: { a: V3; b: V3; r: number }[] } | null;
}

/** Surface displacement: growth formations (lobes and grooves in the envelope) plus fine longitudinal bark. */
export function wiggen3Bark(forms: Map<TNode, NodeForm>, attach: { p: V3; r: number; k0: number; k1: number }[] = []) {
  return (p: V3, axis: V3, r: number, node: TNode, at?: [number, number]): number => {
    const nf = forms.get(node);
    // fine fibres: one continuous world-space field (stretched along the grain's dominant directions), so no
    // junction between chains can show a step
    const fib = (1 - Math.abs(noise3(p[0] * 6, p[1] * 1.6, p[2] * 6, 91))) ** 3 - 0.35;
    if (!nf) { void at; return clamp(r, 0.03, 1.5) * 0.03 * fib; }
    // continuous coordinates across the capsule: frame and arc length interpolated from the parent node's, so the
    // relief has no step where the nearest capsule changes
    if (nf.cf.center) {
      // the trunk: angle around its analytic (smooth) axis at this height, arc coordinate = height + 0.6
      const c = nf.cf.center(p[1]);
      const th = Math.atan2(p[2] - c[2], p[0] - c[0]), s = p[1] + 0.6;
      // fades in over 1.2 m above the root zone / mound (which carries no relief of its own: no seam)
      const fade = smooth(nf.cf.s0fade - 1.2, nf.cf.s0fade + 1e-3, s) * (1 - smooth(nf.cf.L - 0.6, nf.cf.L, s));
      let jf = 1;
      for (const a of attach) { const q = len(sub(p, a.p)); if (q < a.r * a.k1) jf *= smooth(a.r * a.k0, a.r * a.k1, q); }
      const Rs = nf.cf.R(Math.max(0, s));
      const fib = (1 - Math.abs(noise3(p[0] * 6, p[1] * 1.6, p[2] * 6, 91))) ** 3 - 0.35;
      void r;
      return relief(nf.cf, th, s) * nf.cf.depth * Rs * fade * jf + clamp(Rs, 0.03, 1.5) * 0.025 * fib;
    }
    const pf = node.parent ? forms.get(node.parent) : undefined;
    let N = nf.N, B = nf.B, s0 = nf.s, base = node.p, t = 0, L = 0;
    if (pf && pf.cf === nf.cf) {
      const seg = sub(node.p, node.parent!.p); L = len(seg) || 1e-6;
      t = clamp(dot(sub(p, node.parent!.p), seg) / (L * L), 0, 1);
      N = norm(add(mul(pf.N, 1 - t), mul(nf.N, t))); B = norm(add(mul(pf.B, 1 - t), mul(nf.B, t)));
      s0 = pf.s + (nf.s - pf.s) * t; base = add(node.parent!.p, mul(seg, t));
    }
    // angle and arc length in the interpolated frame only (not the capsule's own axis): both capsules meeting at a
    // joint then give the same values there, also on the outside of bends
    const v = sub(p, base), T = norm(cross(N, B));
    const s = s0 + dot(v, T);
    const th = Math.atan2(dot(v, B), dot(v, N));
    void axis;
    const fade = smooth(0, nf.cf.s0fade + 1e-3, s) * (1 - smooth(nf.cf.L - 0.6, nf.cf.L, s));
    // fade towards junctions (limb and root attachments, growth masses): both sides meet with no relief, no seam
    let jf = 1;
    if (nf.cf.trunk) for (const a of attach) { const q = len(sub(p, a.p)); if (q < a.r * a.k1) jf *= smooth(a.r * a.k0, a.r * a.k1, q); }
    const Rs = nf.cf.R(Math.max(0, s));
    const d = relief(nf.cf, th, s) * nf.cf.depth * Math.min(r, Rs * 1.2) * fade * jf;
    // fine fibres in the same continuous coordinates (angle × radius around, arc length along)

    void t;
    return d + clamp(r, 0.03, 1.5) * 0.03 * fib;
  };
}

/** Chamber carve (signed distance of the removed volume, negative inside): an irregular room, an arched entrance
 *  tunnel out through the wall, an optional small back window; ledges are kept as wood. */
export function wiggen3Carve(ch: NonNullable<Wiggen3Info['chamber']>) {
  const [ca, sa] = [ch.ex[0], ch.ex[2]];
  const seg = (p: V3, a: V3, b: V3) => { const ab = sub(b, a), t = clamp(dot(sub(p, a), ab) / dot(ab, ab), 0, 1); return len(sub(p, add(a, mul(ab, t)))); };
  return (p: V3): number => {
    const q = sub(p, ch.center);
    const x = q[0] * ca + q[2] * sa, z = -q[0] * sa + q[2] * ca;   // x out through the entrance
    const wob = 1 + 0.14 * fbm3(p[0] * 1.3, p[1] * 1.3, p[2] * 1.3, 101, 3);
    const room = (Math.sqrt((x / ch.radii[0]) ** 2 + (q[1] / ch.radii[1]) ** 2 + (z / ch.radii[2]) ** 2) * wob - 1) * Math.min(...ch.radii);
    // entrance: an arch (flat floor at the ground, rounded top) from the room out past the outer wall
    const e = ch.entrance, ey = p[1] - 0.0;
    const archD = Math.sqrt((z / (e.w / 2)) ** 2 + (Math.max(0, ey - e.h * 0.5) / (e.h * 0.5)) ** 2) * (1 + 0.12 * fbm3(p[0] * 2, p[1] * 2, p[2] * 2, 103, 2)) - 1;
    const tunnel = Math.max(archD * (e.w / 2), -ey - 0.3, -x, x - e.depth - ch.radii[0]);
    let d = Math.min(room, tunnel);
    if (ch.window) {
      const wx = -x - ch.radii[0] * 0.6, wd = Math.sqrt((z / 0.45) ** 2 + ((q[1] - ch.radii[1] * 0.35) / 0.6) ** 2) - 1;
      d = Math.min(d, Math.max(wd * 0.45, -wx));
    }
    for (const l of ch.ledges) d = Math.max(d, -(seg(p, l.a, l.b) - l.r));
    return d;
  };
}
