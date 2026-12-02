// Specimen catalogue: every tree the lab (or the world) can grow, as a stable, reproducible configuration.
// Each species has its own growth algorithm (oak: self-organizing light competition; pine: shoot-level period
// simulation with whorls and self-pruning; birch: tropism-driven arching axes with a pendulous twig layer), built on
// the shared framework (skeleton, pipe model, mechanics, ageing, meshing). Pure TypeScript, no DOM: usable by the
// Hogwarts world, the lab's worker and the Node tools alike.
import type { Skeleton, Chain } from '../framework/skeleton.ts';
import { type LodSpec, type MeshOut, type BarkFn, meshChains, FUSE_OVERLAP } from '../framework/mesher.ts';
import { fuse, tubeStarts, type FusionOpts } from '../framework/fusion.ts';
import { type V3, fbm3, noise3, groundAt, sub, clamp } from '../framework/math.ts';
import { growOak, oakBark, OAK, OAK_A, OAK_B, OAK_C, type OakConfig } from './oak.ts';
import { growPine, pineBark, PINE } from './pine.ts';
import { growBirch, birchBark, BIRCH } from './birch.ts';
import { growWiggen4, wiggen4Bark, wiggen4Carve, WIGGEN4_VERSION, type Wiggen4Info } from './wiggen4.ts';
import { matureBlueprint, ancientBlueprint } from './wiggen4-heroes.ts';
import { growWiggen3, wiggen3Bark, wiggen3Carve, HEROES, WIGGEN3_VERSION, type HeroKind, type Wiggen3Info } from './wiggen3.ts';
import { growWiggen2, wiggen2EntranceCarve, WIGGEN2_VERSION, type Wiggen2Info } from './wiggen2.ts';
import { WIGGEN, WIGGEN_ENV, WIGGEN_STAGES, deriveGenes, growWiggen, stageName, wiggenHollowCarve, type WiggenEnv, type WiggenGenes, type WiggenInfo, type WiggenStage, wiggenBark } from './wiggen.ts';
import type { FoliageSpec } from '../framework/foliage.ts';

// ---- summer foliage (framework/foliage.ts). Texture layers: sprites 0 oak, 1 birch, 2 pine; cards 3 oak, 4 birch, 5 pine.
const OAK_LEAVES: FoliageSpec = {
  type: 'broad', spriteLayer: 0, cardLayer: 3, seed: 11, maxR: 0.03, zone: 3.2, spacing: 0.2, shootLen: [0.4, 0.85], diverge: 0.9,
  perShoot: [5, 9], leafLen: [0.085, 0.125], leafy: 0.92, toLight: 0.7, droop: 0, extinction: 0.5, sideLight: 1, shedBelow: 0.15, density: 1,
  spray: { levels: 2, laterals: [3, 5], latLen: [0.45, 0.75], latAngle: [0.55, 1.05], volume: 0.6, sub: [1, 3], subLen: [0.35, 0.6] },
  leavesPerM: 18, reach: 0.6, fullness: 1, interiorCard: 0.3,
  twigR: 0.0025, card: [0.34, 0.34], clump: 1.6, clumpCell: 1.1,
};
const BIRCH_LEAVES: FoliageSpec = {
  // pendulous long shoots with short lateral spurs spreading sideways: wider, airy sprays, not hanging strings
  type: 'broad', spriteLayer: 1, cardLayer: 4, seed: 23, maxR: 0.009, zone: 2.6, spacing: 0.11, shootLen: [0.16, 0.34], diverge: 0.8,
  perShoot: [2, 4], leafLen: [0.05, 0.075], leafy: 1, toLight: 0.5, droop: 0.5, extinction: 0.45, sideLight: 1, shedBelow: 0.12, density: 1,
  spray: { levels: 2, laterals: [2, 4], latLen: [0.45, 0.85], latAngle: [0.8, 1.3], volume: 0.7, sub: [0, 2], subLen: [0.3, 0.55] },
  leavesPerM: 24, reach: 0.25, fullness: 1, interiorCard: 0.22,
  twigR: 0.0012, card: [0.22, 0.22], clump: 1.1, clumpCell: 0.9,
};
const PINE_NEEDLES: FoliageSpec = {
  // tufts: the last years' shoots with a few side shoots, turning up at the tips, needles splaying into rounded tufts
  type: 'pine', spriteLayer: 2, cardLayer: 5, seed: 37, maxR: 0.035, zone: 1.15, spacing: 0.06, shootLen: [0.06, 0.09], diverge: 0.15,
  perShoot: [20, 28], leafLen: [0.06, 0.08], leafy: 1, toLight: 0, droop: 0, extinction: 0.35, sideLight: 1, shedBelow: 0.12, density: 1,
  spray: { levels: 1, laterals: [0, 2], latLen: [0.5, 0.85], latAngle: [0.45, 0.85], volume: 1 }, upturn: 0.5, fullness: 1, interiorCard: 0.25,
  twigR: 0, card: [0.16, 0.16], clump: 0.8, clumpCell: 1.0,
};


/** Fused junction/root-base mesh where the tree is thick, swept tubes elsewhere. */
function fusedMesh(bark: BarkFn, region: (lod: number) => FusionOpts | null) {
  return (sk: Skeleton, chains: Chain[], lod: LodSpec, out: MeshOut) => {
    const li = lod.step < 2 ? 0 : lod.step < 4 ? 1 : 2;
    const o = region(li);
    if (!o) { meshChains(sk, chains, lod, bark, out); return; }
    const starts = tubeStarts(chains, o, FUSE_OVERLAP);
    fuse(sk, o, out);
    meshChains(sk, chains, lod, o.bark, out, { startCut: (c) => starts.get(c) ?? 0 });
  };
}

export interface Poi { trunkY: number; trunkAz: number; trunkDist: number; junction: V3; junctionAz: number; junctionEl: number; junctionDist: number; broken?: { p: V3; az: number; el: number; dist: number };
  crown?: { leaf: V3; az: number; center: V3; radius: number; top: number; low: number } }
export type Status = 'preserved' | 'refined' | 'new' | 'in review';
export interface SpeciesDef {
  id: string; species: string; latin: string; variant: string; name: string; status: Status; summary: string;
  seed: number; preset: string; params: Record<string, unknown>;
  /** bark material family (renderer) */
  material: 'oak' | 'pine' | 'birch' | 'wiggen';
  /** per-specimen material tune 0…1 (Wiggentree: moss cover from the moss gene) */
  matTune?: number;
  /** summer foliage */
  foliage: FoliageSpec;
  crownR: number;
  grow: () => { sk: Skeleton; info: Record<string, unknown> };
  bark: BarkFn;
  mesh?: (sk: Skeleton, chains: Chain[], lod: LodSpec, out: MeshOut) => void;
  poi: (sk: Skeleton) => Poi;
  figure?: [number, number];
}

/** The biggest junction on the stem: where the primary limb with the largest radius leaves the trunk. */
function mainJunction(sk: Skeleton): { p: V3; r: number } {
  let best = { p: [0, 3, 0] as V3, r: 0 };
  for (const n of sk.nodes) if (n.order === 0 && !n.root) for (const c of n.children) if (c.order === 1 && c.r > best.r) best = { p: n.p, r: c.r };
  return best;
}

// Oak A's hollow: a rotted cavity opening on the south-east side of the bole, the heartwood gone behind it
const oakCarve = (p: V3) => {
  const a = 0.75, R = 1.05;
  const dx = p[0] - Math.cos(a) * R, dz = p[2] - Math.sin(a) * R, dy = p[1] - 0.95;
  const opening = Math.sqrt((dx * dx + dz * dz) / (0.42 * 0.42) + (dy * dy) / (0.85 * 0.85)) - 1 + 0.35 * fbm3(p[0] * 2.2, p[1] * 1.6, p[2] * 2.2, 41, 3);
  const hollow = Math.max(Math.hypot(p[0] + 0.05, p[2] - 0.05) - 0.72 - 0.08 * noise3(p[0] * 3, p[1] * 2, p[2] * 3, 42), Math.abs(p[1] - 1.25) - 1.05);
  return Math.min(opening * 0.4, hollow);
};
const region = (min: V3, max: V3, cells: number[], minR: number, bark: BarkFn, blend: number, carve?: FusionOpts['carve'], flare?: FusionOpts['flare']) =>
  (lod: number): FusionOpts | null => (lod >= cells.length ? null : { min, max, cell: cells[lod], minR, bark, blend, carve, ground: groundAt, flare });
// species root flares (see FusionOpts.flare): oaks buttress broadly; old pines swell moderately; birches barely
const OAK_FLARE = { top: 1.2, depth: 0.8, steps: 10, slope: 0.3 };
const PINE_FLARE = { top: 0.8, depth: 0.5, steps: 8, slope: 0.25 };
const BIRCH_FLARE = { top: 0.5, depth: 0.35, steps: 6, slope: 0.2 };

const oakParams = (c: OakConfig) => ({
  'growth model': 'self-organizing (light competition, Borchert–Honda allocation)', periods: c.iterations,
  'growth space (m)': `${c.extent[0] * 2} × ${c.extent[1]} × ${c.extent[2] * 2}`, 'apical control': c.lambda.join(' / '),
  'clear bole (m)': c.boleHeight, 'limb flattening': c.flat.join(' / '), 'shed ratio': c.shedRatio, 'max turn (rad/metamer)': c.maxTurn,
  'height limit (m)': `${c.heightLimit[0]}–${c.heightLimit[1]}`, environment: c.forest ? `closed woodland: canopy from ${c.forest.canopyBase} m, gap radius ${c.forest.room} m` : 'open-grown',
  history: c.events.map((e) => `${e.kind} @ ${e.at}`).join(', '), 'girth radius (m)': c.baseRadius,
  ...(c.outward ? { 'outward pull (secondaries)': c.outward } : {}), ...(c.crownLobes ? { 'crown lobes (m / wavelength m)': c.crownLobes.join(' / ') } : {}),
  ...(c.stemSway ? { 'stem sway (weight / wavelength m)': c.stemSway.join(' / ') } : {}), ...(c.wander ? { 'limb wander': c.wander } : {}),
  ...(c.lowDroop ? { 'shaded low-limb droop': c.lowDroop } : {}), 'structural fairing (iterations)': c.fairIterations ?? 6,
});

const junctionPoi = (sk: Skeleton, trunkY: number, trunkDist: number): Poi => {
  const j = mainJunction(sk);
  return { trunkY, trunkAz: 0.5, trunkDist, junction: j.p, junctionAz: 0.7, junctionEl: 0.2, junctionDist: 2.8 + j.r * 7 };
};

// Wiggentree (magical, seed-defined; Stage A: structure). Placeholder foliage until Stage C: sparse birch-layer leaves.
const WIGGEN_LEAVES: FoliageSpec = {
  // sparse, hanging: small sprays of narrow leaves strung along the weeping streamers (birch sprite layer, drooping)
  type: 'broad', spriteLayer: 1, cardLayer: 4, seed: 61, maxR: 0.009, zone: 2.6, spacing: 0.16, shootLen: [0.08, 0.2], diverge: 0.5,
  perShoot: [2, 4], leafLen: [0.075, 0.12], leafy: 1, toLight: 0.25, droop: 0.95, extinction: 0.35, sideLight: 1, shedBelow: 0.06, density: 0.6,
  spray: { levels: 1, laterals: [1, 2], latLen: [0.35, 0.7], latAngle: [0.5, 0.9], volume: 0.8 },
  leavesPerM: 22, reach: 0.04, fullness: 0.55, interiorCard: 0.15,
  twigR: 0.001, card: [0.18, 0.26], clump: 0.9, clumpCell: 0.8,
};
// the strands, the limb bases and the root crowns are one fused surface; the region comes from the grown specimen
const wiggenMesh = (sk: Skeleton, chains: Chain[], lod: LodSpec, out: MeshOut) => {
  const w = (sk as unknown as { wiggen: WiggenInfo }).wiggen;
  const li = lod.step < 2 ? 0 : lod.step < 4 ? 1 : 2;
  const cells = [0.05, 0.11];
  if (li >= cells.length) { meshChains(sk, chains, lod, wiggenBark as BarkFn, out); return; }
  const o: FusionOpts = { min: w.region.min, max: w.region.max, cell: cells[li] * Math.max(0.6, Math.min(1.4, w.trunkR / 0.6)), minR: Math.max(0.05, w.trunkR * 0.16), bark: wiggenBark as BarkFn, blend: 0.3 - 0.2 * w.genes.grooveDepth, seqSpan: 40, seqBlend: 0.06, ground: groundAt, flare: { top: 0.35, depth: 0.25, steps: 4, slope: 0.1 }, carve: w.hollow ? wiggenHollowCarve(w.hollow) : undefined };
  const starts = tubeStarts(chains, o, FUSE_OVERLAP);
  fuse(sk, o, out);
  meshChains(sk, chains, lod, o.bark, out, { startCut: (c) => starts.get(c) ?? 0 });
};
const smooth01 = (x: number, a: number, b: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** A Wiggentree specimen: seed, age (years or a stage name), and optional site and gene overrides. Ids: 'wiggen'
 *  (seed 1, mature), 'wiggen:<seed>', 'wiggen:<seed>:<stage|years>', 'wiggen:<seed>:<stage|years>:<key=value,…>'
 *  where a key is an environment field (moisture, sun, …) or a numeric gene (twist, limbDroop, …). The id fixes the
 *  tree completely, so the worker, the cache and a shared link all agree. */
export function wiggenId(seed: number, age: number | WiggenStage = 'mature', env: Partial<WiggenEnv> = {}, overrides: Partial<WiggenGenes> = {}): string {
  const kv = [...Object.entries(env), ...Object.entries(overrides)].filter(([, v]) => typeof v === 'number').map(([k, v]) => `${k}=${+(v as number).toFixed(3)}`);
  if (!kv.length && seed === WIGGEN.seed && age === 'mature') return 'wiggen';
  return `wiggen:${seed}:${age}${kv.length ? ':' + kv.join(',') : ''}`;
}
const GENE_GROUPS: [string, (keyof WiggenGenes)[]][] = [
  ['proportions', ['height', 'girth', 'slenderness', 'crownWidth', 'crownHeight', 'asymmetry']],
  ['trunk', ['twist', 'twistDir', 'twistFreq', 'curvature', 'lean', 'irregularity']],
  ['strands', ['strands', 'separation', 'convergence', 'wrappers', 'wrapPitch', 'grooveDepth']],
  ['limbs', ['forkHeight', 'extraLimbs', 'limbRise', 'limbLength', 'limbCurl', 'limbDroop', 'limbUpturn']],
  ['branches', ['branchDensity', 'branchAngle', 'branchDroop', 'branchLength', 'tertiary']],
  ['roots', ['rootsPerStrand', 'rootSpread', 'rootThickness', 'rootCurl', 'rootBranching', 'rootIntertwine', 'rootExposure', 'rootArches']],
  ['bark · foliage (Stage C)', ['barkGroove', 'barkRough', 'knots', 'leafSize', 'leafDensity', 'leafDroop']],
  ['growth · ageing', ['growthRate', 'vigor', 'limbLoss', 'decay', 'hollowTendency', 'scars']],
  ['surface (Stage C)', ['moss', 'lichen']],
];
export { GENE_GROUPS as WIGGEN_GENE_GROUPS };
export function makeWiggenDef(seed = WIGGEN.seed, age: number | WiggenStage = 'mature', id?: string, env: Partial<WiggenEnv> = {}, overrides: Partial<WiggenGenes> = {}): SpeciesDef {
  const years = typeof age === 'number' ? age : WIGGEN_STAGES[age];
  const stageLabel = typeof age === 'number' ? `${age} years (${stageName(age)})` : age;
  const genes = { ...deriveGenes(seed), ...overrides };
  const site = { ...WIGGEN_ENV, ...env };
  const nOv = Object.keys(overrides).length, nEnv = Object.keys(env).length;
  const params: Record<string, string | number> = { 'growth model': 'seed → genetic profile (12 independent streams) → age and site development → fused strands, serpentine limbs, arching roots', seed, age: `${years} years · ${stageName(years)}` };
  for (const [k, v] of Object.entries(site)) params[`site · ${k}${k in env ? ' *' : ''}`] = +(v as number).toFixed(2);
  for (const [grp, keys] of GENE_GROUPS) for (const k of keys) params[`${grp} · ${k}${k in overrides ? ' *' : ''}`] = +(genes[k] as number).toFixed(3);
  return {
    id: id ?? wiggenId(seed, age, env, overrides), species: 'Wiggentree', latin: WIGGEN.latin,
    variant: `Seed ${seed} · ${stageLabel}${nEnv ? ' · custom site' : ''}${nOv ? ` · ${nOv} override${nOv > 1 ? 's' : ''}` : ''}`,
    name: `Wiggentree — seed ${seed}`, status: 'new', material: 'wiggen', matTune: Math.min(0.99, genes.moss * (0.7 + 0.3 * (site.moisture ?? 0.6)) + 0.35 * smooth01(years, 150, 450)),
    summary: 'Magical species, fully procedural from a seed: intertwined spiralling trunk of fused wood strands, serpentine limbs, exposed twisted roots.',
    seed, preset: `growWiggen(seed ${seed}, ${stageLabel})`, crownR: 8, figure: [2.5, 7.5], params,
    grow: () => growWiggen({ seed, age: years, env, overrides }), bark: wiggenBark as BarkFn, foliage: { ...WIGGEN_LEAVES, seed: 61 + seed, density: 1, droop: 0.75 + 0.25 * genes.leafDroop,
      // leaf density from the gene and moisture; the season sheds the least-lit shoots first (bare below 0.02)
      leavesPerM: 22 * (genes.leafDensity / 0.7) * (0.75 + 0.4 * site.moisture),
      shedBelow: site.season < 0.02 ? 9 : site.season > 0.98 ? 0.06 : 0.62 + 0.45 * (1 - site.season) }, mesh: wiggenMesh,
    poi: (sk) => { const w = (sk as unknown as { wiggen: WiggenInfo }).wiggen; return { trunkY: Math.min(1.6, w.forkY * 0.4), trunkAz: 0.5, trunkDist: 2.5 + w.trunkR * 7, junction: [0, w.forkY, 0], junctionAz: 0.7, junctionEl: 0.2, junctionDist: 3 + w.trunkR * 6 }; },
  };
}
export function parseWiggenId(id: string): { seed: number; age: number | WiggenStage; env: Partial<WiggenEnv>; overrides: Partial<WiggenGenes> } | null {
  if (id === 'wiggen') return { seed: WIGGEN.seed, age: 'mature', env: {}, overrides: {} };
  const m = /^wiggen:(\d+)(?::(\w+))?(?::([\w=.,-]+))?$/.exec(id); if (!m) return null;
  const a = m[2]; const age = !a ? 'mature' : /^\d+$/.test(a) ? +a : (a as WiggenStage);
  if (typeof age === 'string' && !(age in WIGGEN_STAGES)) return null;
  const env: Record<string, number> = {}, overrides: Record<string, number> = {};
  const genes = deriveGenes(1) as unknown as Record<string, unknown>;
  for (const kv of (m[3] ?? '').split(',').filter(Boolean)) {
    const [k, v] = kv.split('='); const x = Number(v);
    if (!Number.isFinite(x)) return null;
    if (k in WIGGEN_ENV) env[k] = x; else if (typeof genes[k] === 'number') overrides[k] = x; else return null;
  }
  return { seed: +m[1], age, env, overrides };
}
// ---- Wiggentree V2 (structural proof of concept): column bundles meshed as one implicit surface over the thick wood
const wiggen2Mesh = (sk: Skeleton, chains: Chain[], lod: LodSpec, out: MeshOut) => {
  const w = (sk as unknown as { wiggen2: Wiggen2Info }).wiggen2, minR = (sk as unknown as { wiggen2minR: number }).wiggen2minR;
  const li = lod.step < 2 ? 0 : lod.step < 4 ? 1 : 2;
  if (li >= 2) { meshChains(sk, chains, lod, wiggenBark as BarkFn, out); return; }
  // cell: about a third of a column's radius, coarsened only as far as a ~7 M-cell grid budget requires
  const ext = sub(w.region.max, w.region.min);
  let cell = clamp(w.colR / 4.5, 0.028, 0.08) * (li ? 2.2 : 1);
  while ((ext[0] * ext[1] * ext[2]) / cell ** 3 > 2e7) cell *= 1.06;   // PoC budget (production: cache offline by seed + version)
  const o: FusionOpts = { min: w.region.min, max: w.region.max, cell, minR, bark: wiggenBark as BarkFn, blend: 0.18, seqSpan: 40, seqBlend: 0.06, ground: groundAt, flare: { top: 0.3, depth: 0.2, steps: 3, slope: 0.1 }, carve: w.carve ? wiggen2EntranceCarve(w.carve.entrance) : undefined };
  const starts = tubeStarts(chains, o, FUSE_OVERLAP);
  fuse(sk, o, out);
  meshChains(sk, chains, lod, o.bark, out, { startCut: (c) => starts.get(c) ?? 0 });
};
export function makeWiggen2Def(seed = WIGGEN.seed, age: number | WiggenStage = 'mature', id?: string): SpeciesDef {
  const years = typeof age === 'number' ? age : WIGGEN_STAGES[age];
  const def = makeWiggenDef(seed, age);
  return {
    ...def, id: id ?? `wiggen2:${seed}:${age}`, name: `Wiggentree V2 — seed ${seed}`, status: 'new', variant: `V2 structural PoC · seed ${seed} · ${typeof age === 'number' ? age + ' years' : age}`,
    summary: 'Structural proof of concept: growth columns running from roots through a pressed, lobed trunk into bundled limbs; one implicit surface.',
    preset: `growWiggen2(seed ${seed}, ${years} years)`, params: { ...def.params, generator: WIGGEN2_VERSION },
    grow: () => growWiggen2({ seed, age: years }), mesh: wiggen2Mesh,
    poi: (sk) => { const w = (sk as unknown as { wiggen2: Wiggen2Info }).wiggen2; return { trunkY: Math.min(1.6, w.forkY * 0.4), trunkAz: 0.5, trunkDist: 2.5 + w.trunkR * 7, junction: [0, w.forkY, 0], junctionAz: 0.7, junctionEl: 0.2, junctionDist: 3 + w.trunkR * 6 }; },
  };
}
// ---- Wiggentree V3 heroes (macrogeometry first): 'wiggen3:mature', 'wiggen3:ancient', ':cut' = chamber cutaway
const wiggen3Mesh = (cut: boolean) => (sk: Skeleton, chains: Chain[], lod: LodSpec, out: MeshOut) => {
  const w = (sk as unknown as { wiggen3: Wiggen3Info }).wiggen3, forms = (sk as unknown as { w3form: Parameters<typeof wiggen3Bark>[0] }).w3form;
  const bark = ((sk as unknown as { w3flat: boolean }).w3flat ? () => 0 : wiggen3Bark(forms, (sk as unknown as { w3attach: { p: V3; r: number; k0: number; k1: number }[] }).w3attach)) as BarkFn;
  const li = lod.step < 2 ? 0 : lod.step < 4 ? 1 : 2;
  if (li >= 2) { meshChains(sk, chains, lod, bark, out); return; }
  const ext = sub(w.region.max, w.region.min);
  let cell = (w.kind === 'ancient' ? 0.085 : 0.055) * (li ? 2.2 : 1);
  while ((ext[0] * ext[1] * ext[2]) / cell ** 3 > 2.2e7) cell *= 1.05;
  const o: FusionOpts = { min: w.region.min, max: w.region.max, cell, minR: w.minR, bark, pad: w.kind === 'ancient' ? 1.3 : 0.8, runningR: true, gate: w.kind === 'ancient' ? 1.2 : 0.6, blend: 0.35, seqSpan: 60, seqBlend: 0.05, ground: groundAt, flare: { top: 0.4, depth: 0.3, steps: 3, slope: 0.15 }, carve: w.chamber ? wiggen3Carve(w.chamber) : undefined };
  const starts = tubeStarts(chains, o, FUSE_OVERLAP);
  fuse(sk, o, out);
  meshChains(sk, chains, lod, o.bark, out, { startCut: (c) => starts.get(c) ?? 0 });
  if (cut && w.chamber) {
    // cutaway: drop the triangles in front of the chamber (towards the entrance side, around the bole) to show it
    const c = w.chamber.center, ex = w.chamber.ex, R = w.trunkR + 1.5, top = w.chamber.radii[1] * 2 + 1.2;
    const keep: number[] = [];
    for (let k = 0; k < out.i.length; k += 3) {
      let cx = 0, cy = 0, cz = 0;
      for (let j = 0; j < 3; j++) { const b = out.i[k + j] * 16; cx += out.v[b] / 3; cy += out.v[b + 1] / 3; cz += out.v[b + 2] / 3; }
      const side = (cx - c[0]) * -ex[2] + (cz - c[2]) * ex[0];      // across the entrance axis
      const front = side > 0.05 && Math.hypot(cx - c[0], cz - c[2]) < R && cy < top;
      if (!front) keep.push(out.i[k], out.i[k + 1], out.i[k + 2]);
    }
    out.i = keep;
  }
};
export function makeWiggen3Def(kind: HeroKind, cut = false, flat = false): SpeciesDef {
  const def = makeWiggenDef(HEROES[kind].seed, kind === 'ancient' ? 'ancient' : 'mature');
  return {
    ...def, id: `wiggen3:${kind}${cut ? ':cut' : ''}${flat ? ':flat' : ''}`, name: `Wiggentree V3 — ${kind} hero${cut ? ' (cutaway)' : ''}`, status: 'new', variant: `V3 macrogeometry hero · ${kind}`,
    summary: 'Macrogeometry-first hero: silhouette and mass targets, curvature-programmed limbs, envelopes with growth formations, basal mound, carved chamber.',
    preset: `growWiggen3('${kind}')`, params: { generator: WIGGEN3_VERSION, ...Object.fromEntries(Object.entries(HEROES[kind]).filter(([, v]) => typeof v === 'number')) },
    grow: () => growWiggen3(kind, { flat }), mesh: wiggen3Mesh(cut), crownR: HEROES[kind].crownW / 2, figure: [HEROES[kind].crownW * 0.45, HEROES[kind].crownW * 0.4],
    poi: (sk) => { const w = (sk as unknown as { wiggen3: Wiggen3Info }).wiggen3; return { trunkY: Math.min(2, w.forkY * 0.3), trunkAz: 0.5, trunkDist: 3 + w.trunkR * 5, junction: [0, w.forkY, 0], junctionAz: 0.7, junctionEl: 0.2, junctionDist: 4 + w.trunkR * 5 }; },
  };
}
// ---- Wiggentree V4 heroes: structural blueprints (spline paths) consumed by the volume-envelope mesher.
// ids: 'wiggen4:mature' | 'wiggen4:ancient', optional ':cut' (capped cutaway through the chamber), ':flat' (no relief)
const wiggen4Mesh = (sk: Skeleton, chains: Chain[], lod: LodSpec, out: MeshOut) => {
  const w = (sk as unknown as { w4: Wiggen4Info }).w4, geo = (sk as unknown as { w4geo: Parameters<typeof wiggen4Bark>[0] }).w4geo;
  const flat = (sk as unknown as { w4flat?: boolean }).w4flat;
  const bark = (flat ? () => 0 : wiggen4Bark(geo)) as BarkFn;
  const li = lod.step < 2 ? 0 : lod.step < 4 ? 1 : 2;
  if (li >= 2) { meshChains(sk, chains, lod, bark, out); return; }
  const ext = sub(w.region.max, w.region.min);
  let cell = clamp(w.H * (w.trunkR > 1.5 ? 0.005 : 0.0044), 0.045, 0.09) * (li ? 2.2 : 1);
  while ((ext[0] * ext[1] * ext[2]) / cell ** 3 > 2.2e7) cell *= 1.05;
  const big = w.trunkR > 1.5;
  const o: FusionOpts = { min: w.region.min, max: w.region.max, cell, minR: w.minR, bark, pad: big ? 1.3 : 0.8, runningR: true, gate: big ? 1.2 : 0.65, activePad: big ? 1.5 : 0, blend: 0.13, seqSpan: 60, seqBlend: 0.05, ground: groundAt, flare: { top: 0.4, depth: 0.3, steps: 3, slope: 0.15 }, carve: (w.cavities.length || w.cut) ? wiggen4Carve(w) : undefined };
  const starts = tubeStarts(chains, o, FUSE_OVERLAP);
  fuse(sk, o, out);
  meshChains(sk, chains, lod, o.bark, out, { startCut: (c) => starts.get(c) ?? 0 });
};
export function makeWiggen4Def(kind: 'mature' | 'ancient', cut = false, flat = false): SpeciesDef {
  const bp = kind === 'mature' ? matureBlueprint() : ancientBlueprint();
  const def = makeWiggenDef(1, kind === 'ancient' ? 'ancient' : 'mature');
  return {
    ...def, id: `wiggen4:${kind}${cut ? ':cut' : ''}${flat ? ':flat' : ''}`, name: `${bp.name}${cut ? ' (cutaway)' : ''}`, status: 'new', variant: `V4 blueprint hero · ${kind}`,
    summary: 'Structural blueprint (spline paths: trunk, cords, limbs, roots, buttresses, deadwood, cavities) meshed as one implicit surface.',
    preset: `blueprint '${kind}'`, params: { generator: WIGGEN4_VERSION, paths: bp.paths.length, height: bp.height },
    grow: () => { const r = growWiggen4(bp, { cut }); (r.sk as unknown as { w4flat: boolean }).w4flat = flat; return r; }, mesh: wiggen4Mesh, crownR: bp.height * 0.4, figure: [bp.height * 0.42, bp.height * 0.35],
    poi: (sk) => { const w = (sk as unknown as { w4: Wiggen4Info }).w4; return { trunkY: w.H * 0.25, trunkAz: 0.5, trunkDist: 3 + w.trunkR * 5, junction: [0, w.forkY * 0.75, 0], junctionAz: 0.7, junctionEl: 0.2, junctionDist: 4 + w.trunkR * 5 }; },
  };
}
export function wiggenFromId(id: string): SpeciesDef | null {
  const v4 = /^wiggen4:(mature|ancient)(:cut)?(:flat)?$/.exec(id);
  if (v4) return makeWiggen4Def(v4[1] as 'mature' | 'ancient', !!v4[2], !!v4[3]);
  const v3 = /^wiggen3:(mature|ancient)(:cut)?(:flat)?$/.exec(id);
  if (v3) return makeWiggen3Def(v3[1] as HeroKind, !!v3[2], !!v3[3]);
  const v2 = /^wiggen2:(\d+):(\w+)$/.exec(id);
  if (v2) { const a = /^\d+$/.test(v2[2]) ? +v2[2] : (v2[2] as WiggenStage); if (typeof a === 'string' && !(a in WIGGEN_STAGES)) return null; return makeWiggen2Def(+v2[1], a, id); }
  const p = parseWiggenId(id); if (!p) return null;
  return makeWiggenDef(p.seed, p.age, id, p.env, p.overrides);
}

export const SPECIES: SpeciesDef[] = [
  {
    id: 'oak-a', species: 'Pedunculate oak', latin: OAK.latin, variant: 'Survivor', name: 'Oak A — Survivor', status: 'preserved', material: 'oak',
    summary: 'Open-grown veteran from checkpoint 9c024fe. Storm-lost limb, stag-headed top, basal hollow; the one-sided crown is its history.',
    seed: OAK_A.seed, preset: 'OAK_A (open-grown, storm-damaged)', params: oakParams(OAK_A), crownR: 13,
    grow: () => growOak(OAK_A), bark: oakBark as BarkFn, figure: [4.2, 3.2],
    // a declining veteran: a moderately thinner crown than the others, the dead top and storm-broken limb bare
    foliage: { ...OAK_LEAVES, seed: 101, density: 0.88, shedBelow: 0.18, fullness: 0.8 },
    mesh: fusedMesh(oakBark as BarkFn, region([-6, -0.9, -6], [6, 7, 6], [0.055, 0.12], 0.14, oakBark as BarkFn, 0.55, oakCarve, OAK_FLARE)),
    poi: () => ({ trunkY: 1.6, trunkAz: 0.5, trunkDist: 6.5, junction: [0.3, 4.2, -0.1], junctionAz: 0.7, junctionEl: 0.25, junctionDist: 5.5 }),
  },
  {
    id: 'oak-b', species: 'Pedunculate oak', latin: OAK.latin, variant: 'Ancient Guardian', name: 'Oak B — Ancient Guardian', status: 'refined', material: 'oak',
    summary: 'Parkland oak that lost its leader young and spread instead of climbing: broad, balanced crown of long horizontal limbs.',
    seed: OAK_B.seed, preset: 'OAK_B (open parkland, early crown loss)', params: oakParams(OAK_B), crownR: 14,
    grow: () => growOak(OAK_B), bark: oakBark as BarkFn, figure: [4.6, 3.4],
    // vigorous open-grown parkland oak: dense, full to the crown edge, low limbs leafy
    foliage: { ...OAK_LEAVES, seed: 202, density: 1.15, shedBelow: 0.12, reach: 0.45 },
    mesh: fusedMesh(oakBark as BarkFn, region([-7, -0.9, -7], [7, 7.5, 7], [0.055, 0.12], 0.14, oakBark as BarkFn, 0.55, undefined, OAK_FLARE)),
    poi: (sk) => junctionPoi(sk, 1.6, 7),
  },
  {
    id: 'oak-c', species: 'Pedunculate oak', latin: OAK.latin, variant: 'Forest Veteran', name: 'Oak C — Forest Veteran', status: 'refined', material: 'oak',
    summary: 'Grew up in closed woodland: tall clear stem, high narrow crown shaped by the race for the canopy gap.',
    seed: OAK_C.seed, preset: 'OAK_C (closed woodland, light from above)', params: oakParams(OAK_C), crownR: 8,
    grow: () => growOak(OAK_C), bark: oakBark as BarkFn, figure: [3.2, 2.4],
    // forest-grown: light from above only, so foliage gathers in a full upper crown and the shaded flanks are shed
    foliage: { ...OAK_LEAVES, seed: 303, density: 1.1, sideLight: 0.22, shedBelow: 0.2 },
    mesh: fusedMesh(oakBark as BarkFn, region([-3.4, -0.9, -3.4], [3.4, 13.5, 3.4], [0.06, 0.12], 0.12, oakBark as BarkFn, 0.55, undefined, OAK_FLARE)),
    poi: (sk) => junctionPoi(sk, 1.6, 5.5),
  },
  {
    id: 'pine', species: 'Scots pine', latin: PINE.latin, variant: 'Ancient', name: 'Scots Pine — Ancient', status: 'refined', material: 'pine',
    summary: 'Caledonian-type old pine: long self-pruned stem, flat umbrella crown of a few dominant limbs, deadwood and stubs.',
    seed: PINE.seed, preset: 'growPine (50 periods ≈ 300 years)', crownR: 7,
    params: { 'growth model': 'shoot-level period simulation (whorls, light, self-pruning)', periods: 50, 'dominant limbs': '≤ 6, laid down at periods 14–28', 'whorl skip rate': 0.22, wind: 'from SW', 'girth radius (m)': PINE.baseRadius },
    grow: () => growPine(), bark: pineBark as BarkFn, foliage: PINE_NEEDLES,
    mesh: fusedMesh(pineBark as BarkFn, region([-2.6, -0.8, -2.6], [2.6, 2.8, 2.6], [0.035, 0.08], 0.09, pineBark as BarkFn, 0.6, undefined, PINE_FLARE)),
    poi: (sk) => { const j = mainJunction(sk); return { trunkY: 1.5, trunkAz: 0.6, trunkDist: 4.5, junction: j.p, junctionAz: 0.9, junctionEl: 0.15, junctionDist: 3.2 + j.r * 6 }; },
  },
  {
    id: 'birch', species: 'Silver birch', latin: BIRCH.latin, variant: 'Mature', name: 'Silver Birch — Mature', status: 'refined', material: 'birch',
    summary: 'Mature birch: single stem, arching primaries with a pendulous twig layer, broken lower limbs.',
    seed: BIRCH.seed, preset: 'growBirch (tropism-driven axes)', crownR: 5.2, figure: [2.2, 1.6],
    params: { 'growth model': 'tropism-driven arching primaries + pendulous twig layer', 'crown radius (m)': BIRCH.crownR, 'girth radius (m)': BIRCH.baseRadius },
    grow: () => growBirch(), bark: birchBark as BarkFn, foliage: BIRCH_LEAVES,
    mesh: fusedMesh(birchBark as BarkFn, region([-1.5, -0.7, -1.5], [1.5, 2.2, 1.5], [0.025, 0.06], 0.05, birchBark as BarkFn, 0.6, undefined, BIRCH_FLARE)),
    poi: (sk) => { const j = mainJunction(sk); return { trunkY: 1.4, trunkAz: 0.4, trunkDist: 3.2, junction: j.p, junctionAz: 0.6, junctionEl: 0.1, junctionDist: 2.2 }; },
  },
  makeWiggenDef(),
];
