// WIGGENTREE — a magical species (Hogwarts), fully procedural and seed-defined. Stage A: structure.
//
// Identity: an ancient tree whose trunk is several wood strands that grew together, spiralling around a leaning,
// wandering axis; thick serpentine limbs leave the top of the strands and arch out and down; a mass of exposed,
// twisted roots continues the strands into the ground. Willow-like foliage comes later (Stage C).
//
// Generation, in separate deterministic subsystems:
//   1. genetic profile (deriveGenes): one integer seed → named traits, each drawn from its own random stream, so a
//      change to one subsystem's rules does not reshuffle another's (trunk, limbs, roots, bark, foliage, ageing …).
//      Traits are coupled where biology couples them (more strands twist more; slender trees grow taller crowns).
//   2. development (stageOf): age and environment scale the profile (height, girth, twist, strand separation, root
//      exposure, limb count); the seed says how the tree tends to grow, age and site how far it got.
//   3. trunk skeleton: strands as skeleton chains around the axis, plus thin "wrapper" strands winding over them.
//   4. limbs: each strand ends in a primary limb; extra primaries leave the strands higher up; secondary and tertiary
//      branches. Curvature from low-frequency 3D noise along the arc (no sine-wave S-shapes), gravity growing with
//      distance, occasional upturns.
//   5. roots: each strand base splits into structural roots that rise in arches, twist, branch and dive.
//   6. mesh: the strands, limb bases and root crowns are one implicit surface (framework/fusion.ts: smooth union of
//      capsules, surface nets), so the strands merge into one twisted mass with grooves where they meet and the
//      roots grow out of it; tubes beyond.
import { type V3, add, sub, mul, norm, len, dot, cross, rotate, rng, noise3, fbm3, groundAt, clamp, smooth, perp, barkSample } from '../framework/math.ts';
import { Skeleton, type TNode } from '../framework/skeleton.ts';

export const WIGGEN = { name: 'Wiggentree', latin: 'Arbor wiggentia', seed: 1 };

/** Developmental stages (years). */
export const WIGGEN_STAGES = { sapling: 8, young: 30, mature: 90, old: 220, ancient: 500 } as const;
export type WiggenStage = keyof typeof WIGGEN_STAGES;

export interface WiggenEnv {
  /** soil moisture 0…1 (vigour, root exposure on wet ground) */ moisture: number;
  /** soil depth 0…1 (shallow soil: roots spread and stay exposed) */ soilDepth: number;
  /** terrain slope (rad) and downhill azimuth (rad) */ slope: number; slopeDir: number;
  /** sunlight 0…1 (open trees spread, shaded ones reach up) */ sun: number;
  /** prevailing wind azimuth (rad, towards) and strength 0…1 (lean, crown flagging) */ windDir: number; wind: number;
  /** ground elevation 0 valley … 1 exposed upland (stunted, tighter twist, lower crown) */ elevation: number;
  /** environmental damage 0…1 (storm-broken limbs, deadwood; grows with age) */ damage: number;
  /** seasonal foliage state 0 bare … 1 full leaf (leaf density; the leaf colour does not change yet) */ season: number;
}
export const WIGGEN_ENV: WiggenEnv = { moisture: 0.6, soilDepth: 0.4, slope: 0, slopeDir: 0, sun: 0.8, windDir: 0.7, wind: 0.3, elevation: 0, damage: 0.2, season: 1 };

/** Named genetic traits (normalised where noted). Overrides replace single traits without touching the others. */
export interface WiggenGenes {
  // overall proportions
  height: number; girth: number; crownWidth: number; crownHeight: number; slenderness: number; asymmetry: number; asymAz: number;
  // trunk
  twist: number; twistDir: number; twistFreq: number; curvature: number; leanAz: number; lean: number; irregularity: number;
  // intertwined wood
  strands: number; strandWeights: number[]; separation: number; convergence: number; wrappers: number; wrapPitch: number; grooveDepth: number;
  // primary limbs
  forkHeight: number; extraLimbs: number; limbRise: number; limbLength: number; limbCurl: number; limbCurlFreq: number; limbDroop: number; limbUpturn: number;
  // secondary branches
  branchDensity: number; branchAngle: number; branchDroop: number; branchLength: number; tertiary: number;
  // roots
  rootsPerStrand: number; rootSpread: number; rootThickness: number; rootCurl: number; rootBranching: number; rootIntertwine: number; rootExposure: number; rootArches: number;
  // bark, foliage, growth, ageing, surface (used from Stage C on; drawn now so the seed's identity is fixed)
  barkHue: number; barkGroove: number; barkRough: number; knots: number; barkOffset: number;
  leafSize: number; leafDensity: number; leafCluster: number; leafDroop: number; leafHue: number;
  growthRate: number; vigor: number;
  hollowTendency: number; limbLoss: number; scars: number; decay: number;
  moss: number; lichen: number;
}

const STREAMS = ['proportions', 'trunk', 'strands', 'limbs', 'branches', 'crown', 'roots', 'bark', 'foliage', 'growth', 'ageing', 'surface'] as const;
// stream seeds: an avalanche hash of (seed, stream), so neighbouring seeds give unrelated streams
export const streamSeed = (seed: number, k: number) => {
  let h = (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(k + 0x1234567, 0x85ebca77)) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d); h ^= h >>> 15; h = Math.imul(h, 0x846ca68b); h ^= h >>> 16;
  return h >>> 0;
};
export const streamOf = (seed: number, name: (typeof STREAMS)[number]) => rng(streamSeed(seed, STREAMS.indexOf(name)));

/** Seed → genetic profile. Each block draws from its own stream; coupled traits are derived, not drawn twice. */
export function deriveGenes(seed: number): WiggenGenes {
  const P = streamOf(seed, 'proportions'), T = streamOf(seed, 'trunk'), S = streamOf(seed, 'strands'), L = streamOf(seed, 'limbs');
  const B = streamOf(seed, 'branches'), C = streamOf(seed, 'crown'), R = streamOf(seed, 'roots'), K = streamOf(seed, 'bark');
  const F = streamOf(seed, 'foliage'), G = streamOf(seed, 'growth'), A = streamOf(seed, 'ageing'), U = streamOf(seed, 'surface');
  const slenderness = P.range(0, 1);
  const height = 10.5 + 4 * P() * (0.6 + 0.4 * slenderness);            // mature height potential (m)
  const girth = height * (0.058 - 0.016 * slenderness) * P.range(0.9, 1.15); // trunk radius at mature age (m)
  const strands = 3 + Math.floor(S() * 3.999);                            // 3–6 wood formations
  // a dominant strand and lesser ones (relative cross-sections)
  const raw = Array.from({ length: strands }, (_, i) => Math.pow(0.35 + S(), 1.6) * (i === 0 ? 1.6 : 1));
  const tot = raw.reduce((a, b) => a + b, 0);
  const twistBase = T.range(0.35, 1.0);
  return {
    height, girth, slenderness,
    crownWidth: height * C.range(0.42, 0.62) * (1.1 - 0.25 * slenderness), crownHeight: C.range(0.45, 0.65),
    asymmetry: C.range(0.1, 0.55), asymAz: C.range(0, Math.PI * 2),
    // more strands wind more tightly
    twist: twistBase * (0.75 + 0.12 * strands), twistDir: T() < 0.5 ? -1 : 1, twistFreq: T.range(0.6, 1.8),
    curvature: T.range(0.03, 0.09), leanAz: T.range(0, Math.PI * 2), lean: T.range(0.02, 0.14), irregularity: T.range(0.15, 0.45),
    strands, strandWeights: raw.map((x) => x / tot), separation: S.range(0.42, 0.72), convergence: S.range(0.25, 0.55),
    wrappers: Math.floor(S() * 2.6), wrapPitch: S.range(1.6, 2.6), grooveDepth: S.range(0.25, 0.6),
    forkHeight: L.range(0.32, 0.5), extraLimbs: 1 + Math.floor(L() * 3.5), limbRise: L.range(0.55, 1.05),
    limbLength: L.range(0.95, 1.35), limbCurl: L.range(1.1, 1.9), limbCurlFreq: L.range(0.3, 0.5), limbDroop: L.range(0.55, 1.0), limbUpturn: L.range(0.1, 0.4),
    branchDensity: B.range(0.75, 1.15), branchAngle: B.range(0.6, 1.05), branchDroop: B.range(0.6, 1.3), branchLength: B.range(0.5, 0.8), tertiary: B.range(0.25, 0.6),
    rootsPerStrand: R.range(1.4, 2.6), rootSpread: R.range(4.5, 7.5), rootThickness: R.range(0.55, 0.8), rootCurl: R.range(0.4, 0.85),
    rootBranching: R.range(0.3, 0.9), rootIntertwine: R.range(0.2, 0.7), rootExposure: R.range(0.6, 1.0), rootArches: R.range(0.2, 0.8),
    barkHue: K.range(-1, 1), barkGroove: K.range(0.5, 1), barkRough: K.range(0.6, 1), knots: K.range(0.3, 1), barkOffset: K.range(0, 100),
    leafSize: F.range(0.8, 1.2), leafDensity: F.range(0.5, 0.9), leafCluster: F.range(0.3, 0.8), leafDroop: F.range(0.6, 1), leafHue: F.range(-1, 1),
    growthRate: G.range(0.8, 1.2), vigor: G.range(0.8, 1.2),
    hollowTendency: A.range(0, 1), limbLoss: A.range(0, 1), scars: A.range(0, 1), decay: A.range(0, 1),
    moss: U.range(0.3, 1), lichen: U.range(0.2, 1),
  };
}

/** Development from age and site: multipliers on the genetic potential. */
export function stageOf(age: number, env: WiggenEnv, g: WiggenGenes) {
  const a = Math.max(1, age * g.growthRate * (1 - 0.25 * env.elevation));     // uplands grow slowly
  const maturity = 1 - Math.exp(-a / 55);                                   // 0 → 1, mature ≈ 0.8
  const site = 0.8 + 0.25 * env.moisture + 0.15 * env.soilDepth;
  const old = smooth(120, 500, a);                                          // 0 mature … 1 ancient
  const youth = 1 - smooth(30, 120, a);                                     // 1 sapling/young … 0 mature
  return {
    // shaded trees reach up, exposed uplands stunt; ancient trees settle (crown dieback, limbs sag)
    height: Math.pow(maturity, 0.9) * site * (1 + 0.18 * (1 - env.sun)) * (1 - 0.3 * env.elevation) * (1 + 0.15 * smooth(120, 300, a) + 0.2 * smooth(300, 500, a)),
    girth: Math.pow(a / 90, 0.6) * site * (1 - 0.12 * env.elevation) * (1 - 0.18 * old),  // girth keeps growing (eased when ancient)
    // a sapling already twines (two or three young stems braid), the spiral tightens with age and with exposure
    twist: (0.75 + 0.25 * smooth(4, 110, a)) * (0.85 + 0.35 * old) * (1 + 0.3 * env.elevation),
    // a sapling is one braided stem; cords stand out with age; ancient cords pull apart, leaving deep gaps
    separation: 0.75 + 0.25 * smooth(4, 80, a) + 0.18 * old,
    rootExposure: (0.3 + 0.7 * smooth(10, 220, a)) * (1.25 - 0.5 * env.soilDepth) * (1 + 0.25 * Math.abs(env.moisture - 0.5) * 2),
    limbs: smooth(3, 60, a),                                                  // structural limbs develop
    spread: 0.55 + 0.45 * smooth(10, 120, a) + 0.25 * old,                   // ancient crowns sprawl on long, heavy limbs
    droop: 0.75 + 0.25 * smooth(20, 120, a) + 0.2 * old,                      // old limbs sag towards the ground
    reach: 1 + 0.15 * old,                                                    // ancient limbs run long and heavy
    fork: (1 - 0.1 * old + 0.2 * Math.max(0, WIGGEN_ENV.sun - env.sun)) * (1 + 0.35 * youth), // young: a tall clear braided stem; shade: higher
    strandsUsed: a < 15 ? Math.min(3, g.strands) : a < 40 ? Math.min(4, g.strands) : g.strands, // cords join as it grows
    damage: env.damage * (0.15 + 0.85 * smooth(20, 400, a)),                  // storms accumulate
    deadwood: g.decay * smooth(140, 500, a),
    // the trunk swings in a slow S (strongest in young trees); ancient: the cords splay into a mound of root buttresses
    sway: 1.2 + 1.6 * youth,
    splay: old,
    hollow: smooth(260, 460, a) * (0.4 + 0.6 * g.hollowTendency),
    age: a, old, youth,
  };
}

/** The developmental stage an age falls in (boundaries halfway, on a log scale, between the stage ages). */
export function stageName(age: number): WiggenStage {
  const ks = Object.keys(WIGGEN_STAGES) as WiggenStage[];
  let best = ks[0];
  for (let i = 1; i < ks.length; i++) if (age >= Math.sqrt(WIGGEN_STAGES[ks[i - 1]] * WIGGEN_STAGES[ks[i]])) best = ks[i];
  return best;
}

export interface WiggenInput { seed: number; age?: number; env?: Partial<WiggenEnv>; overrides?: Partial<WiggenGenes> }
export interface WiggenHollow { az: number; y: number; w: number; h: number; len: number }
export interface WiggenInfo { genes: WiggenGenes; stage: ReturnType<typeof stageOf>; forkY: number; trunkR: number; region: { min: V3; max: V3 }; hollow: WiggenHollow | null }

const up: V3 = [0, 1, 0];
const horiz = (v: V3): V3 => { const l = Math.hypot(v[0], v[2]) || 1; return [v[0] / l, 0, v[2] / l]; };

export function growWiggen(o: WiggenInput): { sk: Skeleton; info: Record<string, unknown> } {
  const t0 = performance.now();
  const g: WiggenGenes = { ...deriveGenes(o.seed), ...(o.overrides ?? {}) };
  if (g.strandWeights.length < g.strands) { const m = 1 / g.strands; g.strandWeights = [...g.strandWeights.map((w) => w * (1 - m * (g.strands - g.strandWeights.length))), ...Array(g.strands - g.strandWeights.length).fill(m)]; }
  const env: WiggenEnv = { ...WIGGEN_ENV, ...(o.env ?? {}) };
  const st = stageOf(o.age ?? WIGGEN_STAGES.mature, env, g);
  const H = g.height * st.height;
  const Rt = g.girth * st.girth;                       // effective trunk radius
  const Hf = Math.max(Math.min(1.2, H * 0.45), H * g.forkHeight * st.fork); // where the strands part into limbs
  const crownR = (g.crownWidth / 2) * st.spread * (0.7 + 0.5 * env.sun);
  const sk = new Skeleton([0, -0.25, 0]);
  sk.root.r = Rt * 0.55;
  const sT = streamOf(o.seed, 'trunk'), sS = streamOf(o.seed, 'strands'), sL = streamOf(o.seed, 'limbs'), sR = streamOf(o.seed, 'roots');
  const nz = o.seed % 997;

  // ---- 3. trunk axis: lean (genetic + wind + downhill) and a slow wander
  const leanV: V3 = add(add(mul([Math.cos(g.leanAz), 0, Math.sin(g.leanAz)], g.lean), mul([Math.cos(env.windDir), 0, Math.sin(env.windDir)], 0.16 * env.wind)), mul([Math.cos(env.slopeDir), 0, Math.sin(env.slopeDir)], 0.45 * env.slope));
  const sAz = sT.range(0, Math.PI * 2), sPh = sT.range(-0.4, 0.4);
  const axis = (u: number): V3 => {
    const w = g.curvature * Hf * (0.4 + 0.6 * st.twist);
    // a slow S: the stem swings one way low down and back higher up (pinned at the base)
    const S = g.curvature * Hf * st.sway * Math.sin(Math.PI * (1.6 * u + sPh)) * Math.pow(u, 0.7);
    return [leanV[0] * u * Hf + w * noise3(u * 1.4, 0.3, 0.7, nz + 1) * u + Math.cos(sAz) * S, u * Hf, leanV[2] * u * Hf + w * noise3(u * 1.4, 4.1, 2.2, nz + 2) * u + Math.sin(sAz) * S];
  };
  const turns = g.twist * st.twist;
  const sepK = (0.8 + 0.3 * g.separation) * st.separation; // how far the cords stand apart (young: one fused stem)
  const rho0 = Rt * 0.5 * sepK;

  interface Strand { nodes: TNode[]; i: number; w: number; theta0: number; wrapper: boolean; top: TNode }
  const strands: Strand[] = [];
  // cord layout on a ring of n cords: neighbours overlap by ~20 % of a diameter (κ = 0.8), so the outer radius Rt
  // fixes the cord radius rc = Rt / (1 + κ / sin(π/n)) and the ring radius ρ = κ rc / sin(π/n)
  const nStr = st.strandsUsed;
  const sinN = Math.sin(Math.PI / nStr), rc = Rt / (1 + 0.9 / sinN), ringR = (0.9 * rc) / sinN;
  // each cord winds at its own rate (cords overtake and cross each other: intertwining) and breathes in and out
  const nWrap = st.age < 25 ? 0 : g.wrappers;
  // per-cord draws in a fixed order for the genetic maximum, so a seed's cords keep their identity at every age
  const NC = g.strands + g.wrappers;
  const pitchOf = Array.from({ length: NC }, () => 1 + sS.range(-0.15, 0.15) * (0.4 + g.irregularity));
  const cordDraw = Array.from({ length: NC }, () => [sS.range(-0.35, 0.35), sS.range(0, Math.PI * 2), sS.range(0.8, 1.2), sS.range(0.55, 0.95)]);
  const ci = (i: number) => (i < nStr ? i : g.strands + (i - nStr));   // wrappers use the draws after the genetic cords
  const strandPoint = (i: number, th0: number, u: number, wrap: boolean, rr: number): V3 => {
    void rr;
    const c = axis(u);
    const pitch = (wrap ? 1 + (g.wrapPitch - 1) * (1 - 0.6 * st.old) : 1) * pitchOf[ci(i)];
    const th = th0 + g.twistDir * turns * pitch * Math.PI * 2 * (u + 0.1 * g.irregularity * noise3(u * g.twistFreq * 2, i * 1.7, 0.5, nz + 3));
    // cords converge upwards, breathe in and out irregularly, and splay apart just below the fork
    const breathe = 1 + (0.18 + 0.3 * g.irregularity) * noise3(u * 2.6 * g.twistFreq, i * 2.9, 1.3, nz + 4);
    let rho = ringR * sepK * (1 - g.convergence * u) * breathe * (1 + 1.4 * smooth(0.82, 1, u)) * (1 + 0.7 * st.splay * Math.pow(1 - smooth(0, 0.3, u), 2));
    if (wrap) rho = (ringR * sepK * (1 - g.convergence * u) + rc) * 0.98;   // wrappers ride on the surface of the others
    return [c[0] + Math.cos(th) * rho, c[1], c[2] + Math.sin(th) * rho];
  };

  const wsum = g.strandWeights.slice(0, nStr).reduce((x, y) => x + y, 0);
  // ancient: a hollow runs right through the base of the bole, entering between two splayed cords and leaving between
  // the opposite pair (carved from the fused surface); wrapping cords start above it and roots keep clear of its mouths
  const hk = 0.7 + 0.3 * st.hollow, hAz = cordDraw[ci(0)][0] + Math.PI / nStr;
  const hollow = st.hollow > 0.25 ? { az: hAz, y: Rt * 0.55 * hk, w: Rt * 0.72 * hk, h: Rt * 1.3 * hk, len: Rt * 3.2 } : null;
  const inMouth = (az: number) => !!hollow && Math.abs(Math.sin(az - hollow.az)) < 0.6 * hk;
  for (let i = 0; i < nStr + nWrap; i++) {
    const wrapper = i >= nStr;
    const w = wrapper ? 0 : g.strandWeights[i] / wsum;
    const D = cordDraw[ci(i)];
    const th0 = wrapper ? D[1] : (i / nStr) * Math.PI * 2 + D[0];
    // cord radius: equal shares give ≈ 0.45 of the trunk radius; the dominant cord is thicker
    const r0 = wrapper ? rc * 0.4 * D[2] : rc * clamp(Math.pow(w * nStr, 0.4), 0.7, 1.35);
    const uEnd = wrapper ? D[3] : 1;
    // path length ≈ height plus the spiral's circumference: one node every ~0.2 m
    const steps = Math.max(8, Math.ceil(Hf * uEnd * Math.hypot(1, (turns * (wrapper ? g.wrapPitch : 1) * 2 * Math.PI * rho0) / Hf) / 0.2));
    // wrappers over a hollow start above it, branching from the dominant cord at that height
    const uS = wrapper && hollow ? Math.min(0.45, (hollow.y + hollow.h * 1.15) / Hf) : 0;
    let m = sk.root; const nodes: TNode[] = [];
    if (uS > 0) { const c0 = strands[0].nodes; m = c0[Math.min(c0.length - 1, Math.round(uS * (c0.length - 1)))]; }
    for (let k = 0; k <= steps; k++) {
      const u = uS + (k / steps) * (uEnd - uS);
      const flare = 1 + (0.7 + 0.6 * st.splay) * (1 - smooth(0, 0.14 + 0.12 * st.splay, u));
      const bulge = 1 + 0.16 * g.irregularity * noise3(u * 3.1, i * 3.3, 2.1, nz + 5);
      const r = r0 * (1 - 0.38 * u) * flare * bulge * (wrapper ? 1 - 0.5 * smooth(0.6, 1, u / uEnd) : 1);
      const p = strandPoint(i, th0, u, wrapper, r0);
      p[1] = Math.max(p[1], 0.04);
      const n = sk.add(m, p, 0); n.r = r; nodes.push(n); m = n;
    }
    strands.push({ nodes, i, w, theta0: th0, wrapper, top: m });
  }

  // ---- 4. limbs: serpentine growth along a noise field
  const limbsOut: TNode[][] = [];
  const events: string[] = []; let nBroken = 0, nDead = 0;
  const windV: V3 = [Math.cos(env.windDir), 0, Math.sin(env.windDir)];
  const MAXO = 4;   // deepest branch order (forks and side branches)
  const growLimb = (from: TNode, dir0: V3, L: number, r0: number, order: number, seedK: number, droopK: number, depth = 0): void => {
    const lr = rng(streamSeed(o.seed, 100 + seedK));
    const seg = clamp(r0 * 1.4, 0.08, 0.3);
    const steps = Math.max(3, Math.ceil(L / seg));
    const f = g.limbCurlFreq * (order === 1 ? 1 : 1.6) * lr.range(0.8, 1.25);
    const ph = [lr.range(0, 50), lr.range(0, 50), lr.range(0, 50), lr.range(0, 50)];
    const curl = g.limbCurl * (order === 1 ? 1 : 0.75) * lr.range(0.7, 1.3);
    // ageing: storms snap limbs (the stub keeps the girth it had), old secondaries die back
    const dmg = rng(streamSeed(o.seed, 7000 + seedK));
    const snap = order <= 2 && dmg() < st.damage * (0.25 + 0.6 * g.limbLoss) * (order === 1 ? 0.55 : 0.4);
    const Lb = snap ? L * dmg.range(0.3, 0.7) : Infinity;
    const dead = order >= 2 && !snap && dmg() < st.deadwood * 0.15;
    // thick wood always ends in a fork (no blunt horns); thin wood at the deepest orders tapers out to a twig
    const forks = depth < 7 && (r0 > 0.035 || order < MAXO);
    let d = norm(dir0), m = from; const nodes: TNode[] = [];
    for (let k = 1; k <= steps; k++) {
      const s = k * seg, t = Math.min(1, s / L);
      if (s > Lb) break;
      // bending: low-frequency 3D noise (two octaves), perpendicular to the heading
      const nv: V3 = [noise3(s * f, ph[0], 0.3, nz + 11) + 0.45 * noise3(s * f * 2.3, ph[0], 1.7, nz + 12),
        noise3(s * f, ph[1], 0.6, nz + 13) + 0.45 * noise3(s * f * 2.3, ph[1], 2.1, nz + 14),
        noise3(s * f, ph[2], 0.9, nz + 15) + 0.45 * noise3(s * f * 2.3, ph[2], 2.6, nz + 16)];
      const b = sub(nv, mul(d, dot(nv, d)));
      d = norm(add(d, mul(b, curl * seg)));
      // gravity grows along the limb and as it thins; now and then it turns up again
      const thin = 1 - clamp(m.r / Math.max(Rt * 0.5, 0.05), 0, 1);
      // limbs climb first, then arch over (gravity grows along the limb and as it thins)
      d = norm(add(d, [0, -droopK * seg * (0.08 + 1.1 * Math.pow(t, 1.5)) * (0.5 + thin), 0]));
      d = norm(add(d, mul(windV, 0.14 * env.wind * seg * (0.4 + thin))));   // the prevailing wind trains limbs downwind
      if (t < 0.7 && noise3(s * 0.35, ph[3], 3.3, nz + 17) > 0.42 - 0.3 * g.limbUpturn) d = norm(add(d, [0, g.limbUpturn * seg * 1.0, 0]));
      const p = add(m.p, mul(d, seg));
      if (p[1] < 0.7 && order <= 2) { d = norm([d[0], Math.max(d[1], 0.25), d[2]]); p[1] = Math.max(p[1], 0.7); }
      if (p[1] < 0.3) break;
      const n = sk.add(m, p, order);
      // a limb hands its girth on to the fork at its end: forking orders keep ~40 % at the tip, the last order tapers out
      n.r = Math.max(0.005, r0 * (forks ? 1 - 0.6 * Math.pow(t, 1.1) : Math.pow(1 - t * 0.9, 0.9)));
      if (dead) n.dead = true;
      nodes.push(n); m = n;
    }
    if (snap && nodes.length) { m.broken = true; m.dead = true; nBroken++; }
    if (dead) nDead++;
    limbsOut.push(nodes);
    if (nodes.length < 2) return;
    const br = rng(streamSeed(o.seed, 5000 + seedK));
    // terminal fork: the limb ends by dividing into two (sometimes three) thinner, diverging limbs, down to fine twigs
    if (!snap && forks && m.r > 0.011) {
      const dEnd = norm(sub(m.p, nodes[Math.max(0, nodes.length - 2)].p));
      const nf = br() < 0.3 ? 3 : 2, ax0 = rotate(perp(dEnd), dEnd, br.range(0, Math.PI * 2));
      for (let j = 0; j < nf; j++) {
        const ax = rotate(ax0, dEnd, (j / nf) * Math.PI * 2 + br.range(-0.4, 0.4));
        const cd = norm(add(rotate(dEnd, ax, br.range(0.35, 0.75)), [0, br.range(-0.05, 0.2), 0]));
        growLimb(m, cd, L * br.range(0.4, 0.62) * (j ? 0.85 : 1), m.r * (j ? br.range(0.65, 0.8) : br.range(0.8, 0.92)), Math.min(MAXO, order + 1), seedK * 37 + 3 + j, droopK * 1.1, depth + 1);
      }
    }
    // side branches: alternate sides with jitter, spacing from the branching density
    if (order >= 3 || nodes.length < 3) return;
    let k = Math.max(1, Math.floor(nodes.length * br.range(0.12, 0.3)));
    let side = br() < 0.5 ? 1 : -1, idx = 0;
    while (k < nodes.length - 1) {
      const n = nodes[k], dParent = norm(sub(n.p, nodes[k - 1].p));
      if (order === 2 && br() > g.tertiary) { k += 2; continue; }
      const roll = side * br.range(0.6, 2.4); side = -side;
      const ax = rotate(perp(dParent), dParent, roll);
      let cd = rotate(dParent, ax, g.branchAngle * br.range(0.7, 1.25));
      cd = norm(add(cd, [0, -0.25 * g.branchDroop * (order === 1 ? 0.6 : 1), 0]));
      const remain = (nodes.length - k) * seg;
      const cL = Math.max(0.5, remain * g.branchLength * br.range(0.7, 1.3) + (order === 1 ? crownR * 0.15 : 0));
      const cr = n.r * (order === 1 ? br.range(0.5, 0.75) : br.range(0.4, 0.6));
      if (cr > 0.012) growLimb(n, cd, cL, cr, Math.min(MAXO, order + 1), seedK * 31 + (idx++) + 7, droopK * g.branchDroop * 1.15, depth + 1);
      k += Math.max(2, Math.round(br.range(0.7, 1.4) * (order === 1 ? 2.0 : 1.5) / g.branchDensity / seg));
    }
  };

  // primaries from the strand tops (the dominant strand reaches up as the crown's leader)
  const crownTop = H, c1 = axis(1);
  const asym: V3 = [Math.cos(g.asymAz), 0, Math.sin(g.asymAz)];
  let limbId = 0;
  const lim = Math.max(1, Math.round(st.limbs * 99));   // saplings: few limbs
  strands.forEach((s, i) => {
    if (s.wrapper) {
      // a wrapper that does not end inside the trunk turns into a slender limb
      if (s.top.p[1] > Hf * 0.6) growLimb(s.top, norm(add(horiz(sub(s.top.p, axis(s.top.p[1] / Hf))), [0, 0.6, 0])), crownR * 0.5, s.top.r, 2, 900 + i, g.limbDroop);
      return;
    }
    if (limbId > lim) return;
    const out = horiz(sub(s.top.p, c1));
    const leader = i === 0;
    // crown imbalance: longer limbs on one side; wind flags the crown (windward limbs stay short)
    const toward = (1 + g.asymmetry * dot(out, asym)) * (1 + 0.7 * env.wind * dot(out, windV));
    const rise = leader ? sL.range(1.0, 1.3) : g.limbRise * sL.range(0.7, 1.3);
    const dir = norm(add(mul(out, Math.cos(rise)), [0, Math.sin(rise), 0]));
    const L = (leader ? Math.max(1.2, (crownTop - Hf) * 0.6) * sL.range(0.8, 1.05) : crownR * g.limbLength * 0.72 * toward * sL.range(0.75, 1.2)) * st.reach;
    growLimb(s.top, dir, L, s.top.r * (leader ? 0.95 : 1.05), 1, limbId++, (leader ? g.limbDroop * 0.45 : g.limbDroop) * st.droop);
  });
  // extra primaries from the strands higher up
  const extra = Math.round(g.extraLimbs * st.limbs);
  for (let e = 0; e < extra; e++) {
    const s = strands[sL.range(0, nStr) | 0];
    const k = Math.floor(s.nodes.length * sL.range(0.5, 0.92));
    const n = s.nodes[k];
    const out = horiz(sub(n.p, axis(n.p[1] / Hf)));
    const rise = sL.range(-0.15, 0.55);
    const toward = (1 + g.asymmetry * dot(out, asym)) * (1 + 0.7 * env.wind * dot(out, windV));
    growLimb(n, norm(add(mul(out, Math.cos(rise)), [0, Math.sin(rise), 0])), crownR * sL.range(0.45, 0.75) * toward, n.r * sL.range(0.5, 0.72), 1, limbId++, g.limbDroop * st.droop);
  }

  // ---- 6. weeping streamers: thin pendulous shoots hanging from the outer limbs, swaying a little downwind; they
  // carry the sparse, willow-like foliage (the leaves themselves come from the foliage system, on this wood)
  const sF = streamOf(o.seed, 'foliage');
  let nStream = 0;
  const maxStream = Math.round(420 * g.leafDensity * st.limbs * clamp(Math.pow(crownR / 3.5, 2), 0.3, 3));
  const hang = (from: TNode, d0: V3, k0: number) => {
    const L = sF.range(0.7, 2.3) * g.leafDroop * (0.45 + 0.55 * st.limbs);
    const seg = 0.16, steps = Math.max(3, Math.round(L / seg)), ph = sF.range(0, 40);
    let d = norm(add(mul(d0, 0.5), [0, -0.4, 0])), m = from;
    for (let k = 1; k <= steps; k++) {
      d = norm(add(d, [0.25 * noise3(k * 0.2, ph, 0.1, nz + 41) + 0.1 * env.wind * windV[0], -0.55, 0.25 * noise3(k * 0.2, ph, 2.3, nz + 42) + 0.1 * env.wind * windV[2]]));
      const p = add(m.p, mul(d, seg));
      if (p[1] < 0.35) break;
      const n = sk.add(m, p, Math.min(4, from.order + 1));
      n.r = Math.max(0.0025, 0.0065 * (1 - (0.6 * k) / steps));
      m = n;
    }
    nStream++; void k0;
  };
  // finest wood first (the curtains hang from the outer twigs), every live twig tip, then along the limbs
  const byFine = limbsOut.map((nodes, li) => ({ nodes, li })).filter((x) => x.nodes.length >= 2 && !x.nodes[0].dead).sort((a, b) => b.nodes[0].order - a.nodes[0].order || a.li - b.li);
  for (const { nodes, li } of byFine) {
    const ord = nodes[0].order, tip = nodes[nodes.length - 1];
    if (!tip.children.length && !tip.broken && tip.p[1] > 1.4 && nStream < maxStream) hang(tip, norm(sub(tip.p, nodes[nodes.length - 2].p)), li * 64 + 63);
    const gap = Math.max(2, Math.round(sF.range(1.5, 3.5) / (0.4 + g.leafCluster)));
    for (let k = Math.floor(nodes.length * (ord === 1 ? 0.5 : 0.2)); k < nodes.length - 1; k += gap) {
      const n = nodes[k];
      if (n.dead || n.broken || nStream >= maxStream || n.p[1] < 1.4 || sF() > 0.8) continue;
      hang(n, norm(sub(n.p, nodes[Math.max(0, k - 1)].p)), li * 64 + k);
    }
  }


  // ---- 5. roots: from each strand base, arching, twisting, branching, diving
  const ground = groundAt;
  const expo = g.rootExposure * st.rootExposure;
  const growRoot = (from: TNode, az: number, L: number, r0: number, depth: number, k0: number) => {
    const rr = rng(streamSeed(o.seed, 9000 + k0));
    const segs = Math.max(5, Math.round(L / 0.22));
    let dx = Math.cos(az), dz = Math.sin(az), x = from.p[0], z = from.p[2];
    const arch0 = rr.range(0.22, 0.45), archW = rr.range(0.1, 0.18), arch = rr() < Math.max(0.6, g.rootArches) ? rr.range(0.7, 1.2) : 0.3;
    const arch1 = rr.range(0.5, 0.75), arch1A = rr() < 0.55 ? rr.range(0.4, 0.9) : 0, sway = rr.range(0.6, 1.4) * (rr() < 0.5 ? -1 : 1);
    const ph = rr.range(0, 40);
    let m = from; const nodes: TNode[] = [];
    for (let k = 1; k <= segs; k++) {
      const s = k / segs;
      // meander (twist) and a pull towards neighbours' paths (intertwining)
      const turn = g.rootCurl * 1.2 * noise3(s * 3.4, ph, 0.4, nz + 31) + (0.3 + g.rootIntertwine) * 0.45 * sway * Math.sin(s * 6 + ph);
      const c = Math.cos(turn * 0.24), sn = Math.sin(turn * 0.24);
      [dx, dz] = [dx * c - dz * sn, dx * sn + dz * c];
      const step = L / segs; x += dx * step; z += dz * step;
      const r = 0.025 + (r0 - 0.025) * Math.pow(1 - s, depth ? 1.2 : 0.95);
      // exposed crest near the trunk, an arch lifting clear of the ground, then diving
      // most of the root shows: its centre near ground level (higher with exposure) until it dives near its end; an
      // arch lifts a stretch clear of the ground
      const crest = r * (0.2 + 0.5 * expo + 0.6 * st.old) * (1 - smooth(0.5, 0.9, s));
      const lift = arch * Math.exp(-Math.pow((s - arch0) / archW, 2)) * (r * 1.8 + 0.14) + arch1A * Math.exp(-Math.pow((s - arch1) / (archW * 0.8), 2)) * (r * 1.5 + 0.08);
      const dive = r * 2.2 * smooth(0.6, 1, s) + 0.15 * smooth(0.5, 1, s);
      const yy = ground(x, z) + crest + lift - dive + (k === 1 ? 0.12 : 0);
      const n = sk.add(m, [x, yy, z], -1); n.root = true; n.r = r; nodes.push(n); m = n;
    }
    // secondary roots
    if (depth < (st.old > 0.5 ? 2 : 1)) {
      const nb = Math.round(g.rootBranching * 2.4 * rr());
      for (let b = 0; b < nb; b++) {
        const kk = Math.floor(segs * rr.range(0.2, 0.6)); const n = nodes[kk];
        growRoot(n, az + (rr() < 0.5 ? -1 : 1) * rr.range(0.35, 1.0), L * rr.range(0.35, 0.7), n.r * rr.range(0.55, 0.8), depth + 1, k0 * 13 + b + 1);
      }
    }
  };
  let rootId = 0;
  for (const s of strands) {
    if (s.wrapper) continue;
    const base = s.nodes[0];
    const nRoots = Math.max(1, Math.round(g.rootsPerStrand * (0.7 + 0.6 * sR()) * (0.5 + 0.5 * st.limbs) * (1 + 0.8 * st.old)));
    for (let j = 0; j < nRoots; j++) {
      const az = s.theta0 + (j - (nRoots - 1) / 2) * sR.range(0.45, 0.85) + sR.range(-0.25, 0.25);
      // shallow or dry soil: roots range further; on a slope they run downhill and stay short uphill
      const site = (0.7 + 0.5 * (1 - env.soilDepth)) * (1 + 0.35 * (0.5 - env.moisture)) * (1 + 0.9 * Math.min(env.slope, 0.6) * Math.cos(az - env.slopeDir));
      const L = Rt * g.rootSpread * sR.range(0.5, 1.4) * site + 0.6;
      if (inMouth(az)) continue;
      growRoot(base, az, L, Math.min(base.r * g.rootThickness, Rt * (0.3 + 0.08 * st.old)) * sR.range(0.7, 1.0), 0, rootId++);
    }
  }

  // fusion region: strands, the limb bases and the root crowns
  let rx = 0;
  for (const s of strands) for (const n of s.nodes) rx = Math.max(rx, Math.abs(n.p[0]) + n.r, Math.abs(n.p[2]) + n.r);
  const reach = Math.max(rx + 0.6, Rt * 4.2);
  const region = { min: [-reach, -0.9, -reach] as V3, max: [reach, Hf + Math.max(0.8, Rt * 1.5), reach] as V3 };
  if (hollow) events.push(`hollowed through the base (hollow gene ${g.hollowTendency.toFixed(2)})`);
  const info: WiggenInfo = { genes: g, stage: st, forkY: Hf, trunkR: Rt, region, hollow };
  (sk as unknown as { wiggen: WiggenInfo }).wiggen = info;
  if (nBroken) events.push(`${nBroken} limb${nBroken > 1 ? 's' : ''} storm-broken (damage ${env.damage.toFixed(2)}, limb-loss gene ${g.limbLoss.toFixed(2)})`);
  if (nDead) events.push(`${nDead} branch${nDead > 1 ? 'es' : ''} died back (decay gene ${g.decay.toFixed(2)})`);
  events.unshift(`${Math.round(o.age ?? WIGGEN_STAGES.mature)} years · ${stageName(o.age ?? WIGGEN_STAGES.mature)} · ${nStr} cords${nWrap ? ` + ${nWrap} wrapping` : ''}`);
  return { sk, info: { ...info, growMs: Math.round(performance.now() - t0), ...sk.stats(), limbs: limbsOut.length, broken: nBroken, dead: nDead, streamers: nStream, events } };
}

/** Carve of the ancient hollow: signed distance (negative inside) of an irregular tunnel through the base of the
 *  bole, an upright ellipse in cross-section running right through along az; its floor follows the ground. */
export function wiggenHollowCarve(h: WiggenHollow) {
  const ca = Math.cos(h.az), sa = Math.sin(h.az);
  return (p: V3): number => {
    const x = p[0] * ca + p[2] * sa, z = -p[0] * sa + p[2] * ca;   // x along the tunnel, z across
    const wob = 1 + 0.18 * fbm3(p[0] * 1.6, p[1] * 1.6, p[2] * 1.6, 71, 3);
    const k = 1 + 0.25 * smooth(0.6, 1, Math.abs(x) / h.len);           // flares at the mouths
    const e = Math.sqrt(Math.pow(z / (h.w * k), 2) + Math.pow((p[1] - h.y) / (h.h * k), 2)) * wob - 1;
    return Math.max(e * Math.min(h.w, h.h), Math.abs(x) - h.len);
  };
}

/** Wiggentree bark relief: long ridges and grooves following the wood (the axis), coarse with girth, a few knots. */
export function wiggenBark(p: V3, axis: V3, r: number, _node?: TNode, at?: [number, number]): number {
  const s = 2.6 / Math.max(0.2, Math.min(r, 1));
  return barkSample(p, axis, (a, along, tube) => {
    // fibres: sharp ridges winding slowly around the wood (a braided look), fine splits between them, knots and burls
    const ridge = 1 - Math.abs(noise3(a * r * s + along * 0.35, along * 0.45, r * 2, 61));
    const fine = tube ? 0 : (1 - Math.abs(noise3(a * r * s * 3.1 + along * 0.9, along * 1.6, 0, 62))) * 0.3;
    const knot = Math.max(0, fbm3(p[0] * 1.3, p[1] * 1.3, p[2] * 1.3, 63, 2) - 0.45) * 2.5;
    return clamp(r, 0.03, 1.2) * 0.095 * (Math.pow(ridge, 3) - 0.38 + fine + knot);
  }, at);
}
void cross; void len;
