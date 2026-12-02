// Wiggentree V4 hero blueprints, authored against the reference images. Units: tree height H (x right, y up,
// z towards the front camera). Landmarks read from the references on a normalised grid; depth designed for 3D.
// Explicit tables for the structure that defines the species (trunk centreline, cords, primary limbs, root masses);
// small deterministic helpers for repeated detail (root branching, a few secondaries). Every path is configurable.
import { rng } from '../framework/math.ts';
import type { Blueprint, CP, PathSpec } from './wiggen4.ts';

type P4 = [number, number, number, number];                 // x, y, z, r (units of H)
const abs = (q: P4[]): CP[] => q.map(([x, y, z, r]) => ({ p: [x, y, z], r }));
/** a point on the trunk's surface at height y (trunk parameter from its height span), angle th, radius fraction rho */
const onTrunk = (y: number, th: number, rho: number, r: number, y0 = -0.04, y1 = 0.75): CP => ({ host: 'trunk', t: (y - y0) / (y1 - y0), th, rho, r });

/** Root from the trunk's base surface: out along azimuth a with a drop to the ground, meander, optional arch,
 *  burial towards the tip; branches inherit through host points. */
function rootPaths(id: string, a: number, y0: number, reach: number, r0: number, R: ReturnType<typeof rng>, opts: { arch?: number; branches?: number; host?: string; t?: number; rho?: number; buried?: boolean; start?: [number, number, number]; parent?: string } = {}): PathSpec[] {
  const pts: CP[] = [opts.start ? { p: opts.start, r: r0 } : opts.host ? { host: opts.host, t: opts.t ?? 0.3, th: a, rho: opts.rho ?? 0.4, r: r0 } : onTrunk(y0, a, opts.rho ?? 0.75, r0)];
  const n = 6; let ang = a; let y = y0;
  for (let k = 1; k <= n; k++) {
    const t = k / n;
    ang += R.range(-0.22, 0.22);
    const out = reach / n;
    // drop quickly to the ground, crest along it, an arch lifts a stretch, the tip dives
    const target = k === 1 ? y0 * 0.45 : k === 2 ? y0 * 0.15 : 0.006 + (opts.arch && Math.abs(t - 0.55) < 0.18 ? opts.arch : 0) - (t > 0.8 && opts.buried !== false ? 0.012 : 0);
    const dy = target - y; y = target;
    pts.push({ rel: [Math.cos(ang) * out, dy, Math.sin(ang) * out], r: r0 * (1 - 0.75 * t ** 0.9) });
  }
  const paths: PathSpec[] = [{ id, kind: 'root', parent: opts.parent ?? opts.host ?? 'trunk', at: opts.host ? opts.t ?? 0.3 : opts.start ? 0.5 : (y0 + 0.04) / 0.79, pts, lobes: 2, groove: 0.45, wind: 0.2 }];
  for (let b = 0; b < (opts.branches ?? 0); b++) {
    const t = R.range(0.25, 0.6), side = R() < 0.5 ? -1 : 1;
    const ba = a + side * R.range(0.5, 1.0), bp: CP[] = [{ host: id, t, th: R.range(0, 6.28), rho: 0.2, r: r0 * 0.5 * (1 - t * 0.6) }];
    let yy = 0.01;
    for (let k = 1; k <= 3; k++) { const out = reach * R.range(0.12, 0.18); const ny = k === 3 ? -0.008 : 0.008; bp.push({ rel: [Math.cos(ba + R.range(-0.2, 0.2)) * out, ny - yy, Math.sin(ba + R.range(-0.2, 0.2)) * out], r: r0 * 0.5 * (1 - t * 0.6) * (1 - 0.28 * k) }); yy = ny; }
    paths.push({ id: `${id}.b${b}`, kind: 'root', parent: id, at: t, pts: bp, lobes: 2, groove: 0.35 });
  }
  return paths;
}

/** A secondary branch from a limb: leaves at parameter t, bends once or twice, ends blunt (no hair-like twigs). */
function secondary(id: string, host: string, t: number, th: number, r0: number, steps: [number, number, number][]): PathSpec {
  const pts: CP[] = [{ host, t, th, rho: 0.3, r: r0 }];
  steps.forEach(([dx, dy, dz], k) => pts.push({ rel: [dx, dy, dz], r: r0 * (1 - 0.22 * (k + 1)) }));
  return { id, kind: 'branch', parent: host, at: t, pts, lobes: 2, groove: 0.35, wind: 0.3 };
}

/** Per-kind radius calibration (keeps the authored tables readable as relative profiles). */
export function scaleRadii(paths: PathSpec[], k: Partial<Record<PathSpec['kind'], number>>) {
  for (const p of paths) { const f = k[p.kind]; if (f) p.pts = p.pts.map((c) => ({ ...c, r: c.r * f }) as CP); }
}

// ---------------------------------------------------------------- mature hero
// Landmarks read from the mature reference (units of H; x right, y up, z towards the camera): trunk half-width
// 0.15 at 0.1 H, 0.12 at 0.2, 0.10 at 0.3, 0.08 at 0.4, 0.07 at 0.5, 0.065 at 0.6, 0.05 at 0.7, 0.035 at 0.8; centreline
// weaving ±0.05; primaries leaving at 0.42 (right), 0.52 (left), 0.58 (right), 0.71 (right), 0.74 (left), a leader
// and an upper curl; wood extent ≈ 0.65 H; roots flaring from 0.1–0.2 H to a spread of ≈ 0.64 H.
const MATURE_W: [number, number][] = [[0, 0.17], [0.05, 0.16], [0.1, 0.15], [0.15, 0.13], [0.2, 0.12], [0.3, 0.1], [0.4, 0.08], [0.5, 0.07], [0.6, 0.065], [0.7, 0.05], [0.8, 0.035], [0.9, 0.022]];
const MATURE_CX: [number, number, number][] = [[-0.04, 0.01, 0], [0.1, 0.01, 0.01], [0.2, 0.02, 0.015], [0.3, -0.02, 0.01], [0.4, 0.0, -0.01], [0.5, 0.01, -0.02], [0.55, -0.02, -0.01], [0.6, -0.05, 0.0], [0.65, -0.04, 0.01], [0.7, 0.0, 0.015], [0.75, 0.01, 0.01], [0.8, 0.0, 0.0]];
const lerpTab = <T extends number[]>(tab: T[], y: number, k: number) => { if (y <= tab[0][0]) return tab[0][k]; for (let i = 1; i < tab.length; i++) if (y <= tab[i][0]) { const f = (y - tab[i - 1][0]) / (tab[i][0] - tab[i - 1][0]); return tab[i - 1][k] + (tab[i][k] - tab[i - 1][k]) * f; } return tab[tab.length - 1][k]; };

/** A growth cord: rises from the ground as a root (tip → flare), winds round the trunk core along explicit
 *  (height, angle) keys — irregular, reversing, crossing — then either leaves as a limb (limb points) or merges back
 *  into the core. Its radius follows the trunk's envelope (share of the half-width) and tapers along the limb. */
interface Profile { W: [number, number][]; CX: [number, number, number][] }
const MATURE: Profile = { W: MATURE_W, CX: MATURE_CX };
function cord(id: string, o: { root?: [number, number]; keys: [number, number][]; share: number; limb?: [number, number, number, number][]; merge?: boolean; bulges?: [number, number, number][]; dead?: boolean; broken?: boolean; rootY?: number }, prof: Profile = MATURE): PathSpec[] {
  const W = (y: number) => lerpTab(prof.W, y, 1), C = (y: number): [number, number] => [lerpTab(prof.CX, y, 1), lerpTab(prof.CX, y, 2)];
  const pts: CP[] = [];
  const out: PathSpec[] = [];
  // the cord sits with its centre near the envelope's surface (centre at W − 0.8 r), so it stands out as a lobe
  // cords on a slightly smaller envelope (0.86 W), standing out by ~0.55 r: crests reach ≈ W, grooves cut deep
  const at = (y: number, th: number, share: number): CP => { const w = W(y) * 0.84, r = share * w, rho = w - 0.22 * r, c = C(y); return { p: [c[0] + Math.cos(th) * rho, y, c[1] + Math.sin(th) * rho], r }; };
  o.keys.forEach(([y, th], k) => {
    const merging = o.merge && k === o.keys.length - 1;
    const c = at(y, th, o.share * (merging ? 0.35 : 1));
    if (merging && 'p' in c) { const w = W(y), cc = C(y); c.p = [cc[0] + Math.cos(th) * w * 0.35, y, cc[1] + Math.sin(th) * w * 0.35]; }
    pts.push(c);
  });
  if (o.limb) o.limb.forEach(([x, y, z, r]) => pts.push({ p: [x, y, z], r }));
  out.push({ id, kind: o.dead ? 'dead' : 'limb', parent: 'trunk', at: 0.05, pts, lobes: 3, groove: 0.4, wind: 0.25, bulges: o.bulges, dead: o.dead, broken: o.broken });
  // the limb is itself twisted: a companion strand winds round it over most of its length (irregular pitch)
  if (o.limb && !o.dead) {
    // where the limb starts along the path, by arc length (the trunk part is long, the limb shorter)
    const xyz = (c: CP) => ('p' in c ? c.p : [0, 0, 0]) as number[];
    let sTrunk = 0, sAll = 0;
    for (let k = 1; k < pts.length; k++) { const a = xyz(pts[k - 1]), b = xyz(pts[k]); const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); sAll += d; if (k < o.keys.length) sTrunk += d; }
    const t0 = sTrunk / sAll, sp: CP[] = [];
    const turns = 1.1 + 0.4 * Math.sin(id.length * 1.7), ph = id.charCodeAt(1) * 0.9;
    for (let k = 0; k <= 9; k++) { const u = k / 9, t = t0 - 0.02 + (0.9 - t0 + 0.02) * u; sp.push({ host: id, t, th: ph + turns * 6.28 * (u + 0.12 * Math.sin(u * 9)), rho: 0.95, r: 0.0 }); }
    out.push({ id: id + '.s', kind: 'branch', parent: id, at: t0 - 0.02, pts: sp.map((c, k) => ({ ...c, r: 0.0 })) as CP[], lobes: 0, groove: 0, strandOf: id, strandShare: [0.4, 0.22] } as PathSpec);
  }
  // its root: from the cord's foot down and out along the ground (continuing the cord's ridges)
  if (o.root) {
    const [az, reach] = o.root, y0 = o.keys[0][0], f = at(y0, o.keys[0][1], o.share) as { p: [number, number, number]; r: number };
    const rp: CP[] = [{ p: f.p, r: f.r }];
    let ang = az, x = f.p[0], z = f.p[2];
    const ry = o.rootY ?? 0, steps: [number, number, number][] = [[0.25, ry * 0.7 + 0.035, 0.9], [0.45, ry * 0.4 + 0.012, 0.72], [0.65, ry * 0.15 + 0.006, 0.55], [0.82, 0.004, 0.38], [1.0, -0.006, 0.2]];
    let prevD = 0;
    for (const [t, y, rf] of steps) { const d = reach * t; ang += 0.12 * Math.sin(t * 7 + az * 3); x += Math.cos(ang) * (d - prevD); z += Math.sin(ang) * (d - prevD); prevD = d; rp.push({ p: [x, y, z], r: f.r * rf }); }
    out.push({ id: id + '.root', kind: 'root', parent: id, at: 0, pts: rp, lobes: 2, groove: 0.4, wind: 0.2 });
    // a twisting companion strand along the root's upper half (roots twist like the cords they continue)
    const rs: CP[] = []; for (let k = 0; k <= 6; k++) { const u = k / 6; rs.push({ host: id + '.root', t: 0.05 + 0.6 * u, th: az + 1.5 + 5.5 * u, rho: 0.9, r: 0 }); }
    out.push({ id: id + '.root.s', kind: 'root', parent: id + '.root', at: 0.05, pts: rs, lobes: 0, groove: 0, strandOf: id + '.root', strandShare: [0.45, 0.25] });
  }
  return out;
}
/** Terminal division of a limb: two short tapering forks from its tip (no hair-like twigs). */
function forks(host: string, tip: [number, number, number], dirs: [number, number, number][], r0: number): PathSpec[] {
  return dirs.map(([dx, dy, dz], i) => ({ id: `${host}.f${i}`, kind: 'branch' as const, parent: host, at: 1, pts: [{ p: tip, r: r0 }, { p: [tip[0] + dx * 0.5, tip[1] + dy * 0.5 + 0.004, tip[2] + dz * 0.5], r: r0 * 0.75 }, { p: [tip[0] + dx, tip[1] + dy, tip[2] + dz], r: r0 * 0.35 }] as CP[], lobes: 0, groove: 0 }));
}

export function matureBlueprint(): Blueprint {
  const paths: PathSpec[] = [];
  // core: the trunk's inner mass (≈ 0.62 of the envelope), weaving with the reference centreline, rising into the leader
  const coreY = [-0.04, 0.05, 0.12, 0.2, 0.3, 0.4, 0.5, 0.55, 0.6, 0.65, 0.7, 0.76];
  paths.push({ id: 'trunk', kind: 'trunk', lobes: 3, groove: 0.22, wind: 0.3, pts: coreY.map((y) => ({ p: [lerpTab(MATURE_CX, y, 1), y, lerpTab(MATURE_CX, y, 2)], r: lerpTab(MATURE_W, y, 1) * 0.5 })), bulges: [[0.7, 0.1, 0.07]] });
  // five structural cords wind (irregularly, reversing, crossing) and leave as the primaries; two merge back
  paths.push(...cord('C1', { root: [5.6, 0.22], share: 0.46, keys: [[0.06, 3.7], [0.14, 4.3], [0.22, 5.1], [0.3, 5.55], [0.36, 5.85], [0.41, 6.2]],
    limb: [[0.075, 0.435, 0.0, 0.024], [0.12, 0.47, 0.02, 0.022], [0.165, 0.497, 0.035, 0.02], [0.205, 0.5, 0.03, 0.018], [0.245, 0.487, 0.015, 0.016], [0.285, 0.463, 0.0, 0.013], [0.315, 0.44, -0.015, 0.011], [0.335, 0.41, -0.02, 0.009]], bulges: [[0.55, 0.15, 0.05]] }));
  paths.push(...cord('C2', { root: [1.9, 0.25], share: 0.5, keys: [[0.07, 2.3], [0.16, 1.9], [0.26, 1.35], [0.36, 0.9], [0.46, 0.55], [0.54, 0.3], [0.58, 0.1]],
    limb: [[0.085, 0.6, 0.01, 0.027], [0.13, 0.618, 0.0, 0.025], [0.18, 0.627, -0.02, 0.023], [0.23, 0.618, -0.03, 0.021], [0.27, 0.605, -0.025, 0.019], [0.295, 0.63, -0.01, 0.017], [0.315, 0.665, 0.005, 0.015], [0.34, 0.66, 0.015, 0.013], [0.355, 0.625, 0.01, 0.011], [0.36, 0.585, 0.0, 0.009]], bulges: [[0.62, 0.18, 0.05]] }));
  paths.push(...cord('C3', { root: [0.4, 0.27], share: 0.44, keys: [[0.06, 0.25], [0.15, 0.7], [0.24, 1.25], [0.33, 1.9], [0.42, 2.5], [0.49, 2.95], [0.52, 3.1]],
    limb: [[-0.09, 0.535, 0.015, 0.023], [-0.13, 0.535, 0.03, 0.021], [-0.165, 0.553, 0.035, 0.019], [-0.195, 0.56, 0.025, 0.017], [-0.22, 0.535, 0.01, 0.015], [-0.245, 0.495, 0.0, 0.013], [-0.275, 0.455, -0.01, 0.011], [-0.3, 0.42, -0.015, 0.009]] }));
  paths.push(...cord('C4', { root: [4.6, 0.24], share: 0.42, keys: [[0.1, 4.9], [0.22, 4.5], [0.34, 4.05], [0.46, 3.6], [0.56, 3.2], [0.62, 3.05], [0.68, 3.35], [0.73, 3.5]],
    limb: [[-0.075, 0.755, -0.01, 0.019], [-0.12, 0.785, -0.02, 0.017], [-0.17, 0.8, -0.025, 0.016], [-0.22, 0.795, -0.02, 0.014], [-0.26, 0.775, -0.01, 0.012], [-0.29, 0.745, 0.0, 0.01]] }));
  paths.push(...cord('C5', { root: [2.8, 0.26], share: 0.4, keys: [[0.1, 2.9], [0.22, 2.4], [0.34, 1.9], [0.46, 1.3], [0.56, 0.75], [0.64, 0.35], [0.7, 6.1]],
    limb: [[0.07, 0.715, -0.02, 0.019], [0.115, 0.722, -0.03, 0.018], [0.16, 0.712, -0.035, 0.016], [0.2, 0.725, -0.03, 0.015], [0.235, 0.765, -0.02, 0.013], [0.27, 0.795, -0.01, 0.012], [0.3, 0.8, 0.0, 0.011], [0.325, 0.775, 0.01, 0.009]] }));
  // merging cords (emerge low, absorbed mid-trunk) and a back limb
  paths.push(...cord('C6', { root: [3.6, 0.2], share: 0.36, keys: [[0.04, 3.4], [0.12, 3.15], [0.2, 2.95], [0.27, 2.85]], merge: true }));
  paths.push(...cord('C7', { root: [1.2, 0.21], share: 0.34, keys: [[0.05, 1.0], [0.13, 0.6], [0.21, 0.2], [0.29, 6.1]], merge: true }));
  paths.push(...cord('C8', { share: 0.3, keys: [[0.3, 4.9], [0.42, 5.1], [0.54, 4.85], [0.64, 4.7]],
    limb: [[-0.01, 0.67, -0.075, 0.017], [0.01, 0.715, -0.13, 0.016], [0.03, 0.765, -0.18, 0.014], [0.02, 0.815, -0.22, 0.012], [0.0, 0.835, -0.25, 0.01], [-0.02, 0.81, -0.27, 0.008]] }));
  // leader and its curls; a front limb
  paths.push({ id: 'L6', kind: 'limb', parent: 'trunk', at: 1, lobes: 3, groove: 0.4, wind: 0.4, pts: [{ p: [0.01, 0.76, 0.01], r: 0.021 }, { p: [-0.02, 0.81, 0.0], r: 0.019 }, { p: [-0.035, 0.86, -0.005], r: 0.017 }, { p: [-0.03, 0.91, 0.0], r: 0.014 }, { p: [-0.012, 0.955, 0.008], r: 0.011 }, { p: [0.008, 0.985, 0.012], r: 0.009 }], bulges: [[0.3, 0.12, 0.08]] });
  paths.push({ id: 'L7', kind: 'limb', parent: 'L6', at: 0.3, lobes: 3, groove: 0.35, pts: [{ host: 'L6', t: 0.3, th: 0.3, rho: 0.3, r: 0.014 }, { p: [0.03, 0.835, 0.02], r: 0.013 }, { p: [0.07, 0.86, 0.03], r: 0.012 }, { p: [0.105, 0.872, 0.025], r: 0.011 }, { p: [0.125, 0.85, 0.015], r: 0.009 }, { p: [0.115, 0.815, 0.005], r: 0.008 }] });
  paths.push({ id: 'L9', kind: 'limb', parent: 'trunk', at: 0.85, lobes: 3, groove: 0.35, pts: [{ host: 'trunk', t: 0.85, th: 1.6, rho: 0.7, r: 0.016 }, { p: [-0.01, 0.69, 0.08], r: 0.015 }, { p: [-0.03, 0.735, 0.14], r: 0.014 }, { p: [-0.055, 0.77, 0.19], r: 0.012 }, { p: [-0.07, 0.755, 0.235], r: 0.01 }, { p: [-0.065, 0.715, 0.26], r: 0.008 }] });
  // heavy secondaries (bend once or twice; blunt-tapering) and terminal forks
  const sec: [string, number, number, [number, number, number][]][] = [
    ['C2', 0.72, 1.2, [[0.0, 0.05, 0.02], [0.03, 0.05, 0.01], [0.05, 0.02, 0.0]]], ['C2', 0.86, 4.5, [[0.03, 0.04, -0.02], [0.05, 0.0, -0.03], [0.03, -0.04, -0.02]]],
    ['C3', 0.75, 1.6, [[-0.02, 0.06, 0.02], [-0.05, 0.05, 0.02], [-0.07, 0.01, 0.0]]], ['C1', 0.78, 4.4, [[0.02, -0.04, -0.02], [0.04, -0.05, -0.03]]],
    ['C5', 0.8, 1.4, [[0.0, 0.06, 0.03], [0.03, 0.05, 0.04], [0.06, 0.02, 0.03]]], ['C4', 0.78, 1.3, [[0.0, 0.06, 0.02], [-0.04, 0.05, 0.02], [-0.07, 0.01, 0.0]]],
    ['L6', 0.6, 3.5, [[-0.05, 0.03, -0.02], [-0.09, 0.02, -0.03], [-0.12, -0.02, -0.02]]], ['C8', 0.8, 0.5, [[0.05, 0.03, -0.02], [0.08, 0.0, -0.04]]],
  ];
  sec.forEach(([h, t, th, st], i) => paths.push(secondary(`S${i}`, h, t, th, 0.009, st)));
  const tips: [string, [number, number, number], number][] = [['C1', [0.335, 0.41, -0.02], 0.009], ['C2', [0.36, 0.585, 0.0], 0.009], ['C3', [-0.3, 0.42, -0.015], 0.009], ['C4', [-0.29, 0.745, 0.0], 0.01], ['C5', [0.325, 0.775, 0.01], 0.009], ['C8', [-0.02, 0.81, -0.27], 0.008], ['L6', [0.008, 0.985, 0.012], 0.009], ['L7', [0.115, 0.815, 0.005], 0.008], ['L9', [-0.065, 0.715, 0.26], 0.008]];
  for (const [h, p, r] of tips) paths.push(...forks(h, p, [[0.03, -0.045, 0.015], [-0.01, -0.05, -0.02]], r * 0.8));
  // further roots between the cords' roots (overlapping, branching toes); buttress flanges
  const R = rng(4011);
  [0.9, 2.3, 3.2, 4.2, 5.2, 6.0].forEach((a, i) => paths.push(...rootPaths(`R${i}`, a + R.range(-0.12, 0.12), R.range(0.1, 0.15), R.range(0.18, 0.28), R.range(0.022, 0.03), R, { arch: i % 3 === 1 ? 0.018 : 0, branches: 1, rho: 0.95 })));
  [0.45, 1.6, 2.8, 3.9, 5.2].forEach((a, i) => paths.push({ id: `B${i}`, kind: 'buttress', parent: 'trunk', at: 0.2, pts: [onTrunk(0.16, a, 0.9, 0.035), { rel: [Math.cos(a) * 0.06, -0.08, Math.sin(a) * 0.06], r: 0.03 }, { rel: [Math.cos(a) * 0.06, -0.06, Math.sin(a) * 0.06], r: 0.02 }, { rel: [Math.cos(a) * 0.04, -0.02, Math.sin(a) * 0.04], r: 0.012 }], lobes: 2, groove: 0.35 }));
  return { name: 'Wiggentree V4 — mature hero', height: 13, seed: 4011, paths, cavities: [], chamber: null };
}

// ---------------------------------------------------------------- ancient hero
// Landmarks read from the ancient reference (units of H): a raised root foundation up to ≈ 0.2–0.25 H spreading to
// ≈ 0.9 H; the bole ≈ 0.44 H wide at 0.3 H, 0.35 at 0.5, 0.26 at 0.6, 0.18 at 0.7, 0.13 at 0.8, leaning left above;
// an entrance arch from a raised floor at ≈ 0.2 H up to 0.42 H, ≈ 0.22 H wide, framed by two cords that cross above
// it, a deep tunnel with back windows; a collapsed dead mass with jagged stubs on the lower left, a snapped splinter
// on the upper right; heavy limbs at ≈ 0.58 (right), 0.62 (left), 0.72 (left), 0.78 (right), 0.85 (upper left) and
// looping cords at the top. Designed depth: the upper bole leans towards the back-left (≈ 0.08 H), a past
// configuration (the collapsed mass) and recovery growth beside it.
const ANC_W: [number, number][] = [[0.15, 0.25], [0.2, 0.245], [0.3, 0.22], [0.4, 0.205], [0.5, 0.175], [0.6, 0.13], [0.7, 0.09], [0.8, 0.065], [0.9, 0.04]];
const ANC_CX: [number, number, number][] = [[0.15, 0.02, 0], [0.3, 0.02, 0], [0.4, 0.0, -0.01], [0.5, 0.0, -0.025], [0.6, -0.03, -0.04], [0.7, -0.02, -0.06], [0.8, -0.03, -0.07], [0.9, -0.05, -0.08]];
const ANC: Profile = { W: ANC_W, CX: ANC_CX };

export function ancientBlueprint(): Blueprint {
  const paths: PathSpec[] = [];
  const R = rng(9023);
  const W = (y: number) => lerpTab(ANC_W, y, 1), C = (y: number): [number, number, number] => [lerpTab(ANC_CX, y, 1), y, lerpTab(ANC_CX, y, 2)];
  // the trunk core exists only above the chamber (the lower bole is a ring of cords around a cavern); a floor mass
  // fills the mound below the chamber floor
  // the core runs from the ground (inside the cord ring; the cavities hollow it): it carries the bole's mass between
  // the cords and is the reference the relief field measures against (cords keep their own relief only away from it)
  const coreY = [-0.03, 0.08, 0.18, 0.28, 0.36, 0.44, 0.5, 0.56, 0.62, 0.68, 0.74, 0.8, 0.84];
  paths.push({ id: 'trunk', kind: 'trunk', lobes: 4, groove: 0.3, wind: 0.4, pts: coreY.map((y) => ({ p: C(Math.max(0.15, y)), r: W(Math.max(0.15, y)) * (y < 0.44 ? 0.46 : 0.5) })).map((c, k) => ({ ...c, p: [c.p[0], coreY[k], c.p[2]] as [number, number, number] })), bulges: [[0.62, 0.12, 0.08], [0.88, 0.1, 0.06]] });
  paths.push({ id: 'floor', kind: 'mass', parent: 'trunk', at: 0, pts: [{ p: [0.02, -0.03, -0.02], r: 0.15 }, { p: [0.02, 0.08, -0.02], r: 0.15 }, { p: [0.02, 0.135, -0.03], r: 0.11 }], lobes: 0, groove: 0 });
  // chamber-walling cords (front = +z = angle π/2 stays open below 0.45 H); A1 and A2 cross above the entrance
  // living limbs are massive (≈ 1.2 × the drawn radius): weathered, heavy, not tentacles
  const cA = (id: string, o: Parameters<typeof cord>[1]) => paths.push(...cord(id, { rootY: 0.2, ...o, limb: o.limb && o.limb.map(([x, y, z, r]) => [x, y, z, o.dead ? r : r * 1.2] as [number, number, number, number]) }, ANC));
  cA('A1', { root: [2.25, 0.27], share: 0.44, keys: [[0.18, 2.35], [0.27, 2.3], [0.36, 2.15], [0.43, 1.85], [0.48, 1.4], [0.52, 0.9], [0.56, 0.45], [0.59, 0.2]],
    limb: [[0.15, 0.6, 0.02, 0.042], [0.22, 0.62, 0.04, 0.038], [0.29, 0.612, 0.03, 0.034], [0.33, 0.575, 0.0, 0.03], [0.35, 0.525, -0.02, 0.026], [0.37, 0.475, -0.02, 0.021], [0.4, 0.445, 0.0, 0.017], [0.43, 0.45, 0.02, 0.013]], bulges: [[0.5, 0.12, 0.05]] });
  cA('A2', { root: [0.85, 0.28], share: 0.44, keys: [[0.18, 0.8], [0.27, 0.9], [0.36, 1.0], [0.43, 1.3], [0.48, 1.75], [0.53, 2.25], [0.58, 2.75], [0.62, 3.0]],
    limb: [[-0.15, 0.625, 0.02, 0.04], [-0.22, 0.615, 0.04, 0.036], [-0.3, 0.6, 0.03, 0.032], [-0.37, 0.58, 0.01, 0.027], [-0.43, 0.55, 0.0, 0.022], [-0.47, 0.505, -0.01, 0.017], [-0.48, 0.47, -0.01, 0.013]] });
  cA('A3', { root: [3.4, 0.3], share: 0.42, keys: [[0.18, 3.5], [0.3, 3.25], [0.42, 3.45], [0.54, 3.7], [0.64, 3.55], [0.72, 3.3]],
    limb: [[-0.1, 0.725, -0.08, 0.034], [-0.18, 0.745, -0.1, 0.031], [-0.26, 0.762, -0.1, 0.028], [-0.34, 0.782, -0.09, 0.024], [-0.42, 0.8, -0.07, 0.019], [-0.47, 0.782, -0.05, 0.014]] });
  cA('A4', { root: [4.5, 0.26], share: 0.4, keys: [[0.18, 4.3], [0.32, 4.7], [0.46, 5.0], [0.58, 4.8], [0.66, 4.65]],
    limb: [[-0.02, 0.68, -0.17, 0.032], [0.02, 0.72, -0.25, 0.029], [0.06, 0.765, -0.32, 0.025], [0.07, 0.8, -0.38, 0.021], [0.05, 0.79, -0.43, 0.016], [0.03, 0.75, -0.45, 0.012]] });
  cA('A5', { root: [5.5, 0.28], share: 0.42, keys: [[0.18, 5.4], [0.32, 5.85], [0.46, 6.1], [0.6, 0.15], [0.7, 6.2], [0.78, 0.05]],
    limb: [[0.1, 0.785, -0.07, 0.034], [0.17, 0.8, -0.08, 0.031], [0.25, 0.805, -0.08, 0.028], [0.33, 0.822, -0.07, 0.024], [0.4, 0.842, -0.05, 0.019], [0.46, 0.852, -0.04, 0.014]] });
  // A6: dead — rises on the right and ends in the snapped splinter (a living past limb)
  cA('A6', { root: [6.1, 0.24], share: 0.36, dead: true, broken: true, keys: [[0.18, 6.15], [0.32, 0.35], [0.46, 0.5], [0.56, 0.55]],
    limb: [[0.11, 0.62, 0.03, 0.03], [0.125, 0.68, 0.03, 0.026], [0.135, 0.74, 0.025, 0.02], [0.14, 0.77, 0.02, 0.014]] });
  cA('A7', { root: [2.9, 0.3], share: 0.4, keys: [[0.18, 2.9], [0.32, 3.0], [0.46, 2.8], [0.58, 2.45], [0.68, 2.1], [0.74, 1.8]],
    limb: [[0.01, 0.75, 0.07, 0.03], [0.02, 0.78, 0.17, 0.027], [0.0, 0.8, 0.26, 0.024], [-0.03, 0.795, 0.34, 0.02], [-0.06, 0.76, 0.39, 0.015], [-0.07, 0.72, 0.4, 0.012]] });
  cA('A8', { root: [4.0, 0.22], share: 0.38, keys: [[0.18, 3.95], [0.3, 4.1], [0.42, 4.3]], merge: true });
  cA('A9', { share: 0.36, keys: [[0.46, 5.5], [0.58, 5.2], [0.7, 4.9], [0.8, 4.4], [0.85, 4.0]],
    limb: [[-0.08, 0.86, -0.1, 0.026], [-0.15, 0.895, -0.11, 0.024], [-0.22, 0.92, -0.1, 0.021], [-0.3, 0.94, -0.08, 0.017], [-0.35, 0.93, -0.06, 0.013]] });
  // looping cord at the crown top (leaves the core and grows back into it), and the leader
  paths.push({ id: 'T1', kind: 'limb', parent: 'trunk', at: 0.9, lobes: 3, groove: 0.4, pts: [{ p: [-0.02, 0.8, -0.07], r: 0.03 }, { p: [0.02, 0.86, -0.04], r: 0.028 }, { p: [0.08, 0.88, -0.03], r: 0.026 }, { p: [0.11, 0.85, -0.04], r: 0.024 }, { p: [0.08, 0.8, -0.06], r: 0.024 }, { p: [0.03, 0.77, -0.07], r: 0.026 }] });
  paths.push({ id: 'L0', kind: 'limb', parent: 'trunk', at: 1, lobes: 3, groove: 0.4, pts: [{ p: [-0.03, 0.84, -0.07], r: 0.03 }, { p: [-0.06, 0.9, -0.08], r: 0.026 }, { p: [-0.05, 0.95, -0.08], r: 0.021 }, { p: [-0.02, 0.985, -0.07], r: 0.016 }, { p: [0.01, 0.99, -0.06], r: 0.012 }] });
  // the collapsed lower-left mass (dead, broken, with jagged stubs) and the recovery growth that rose beside it
  paths.push({ id: 'M1', kind: 'mass', parent: 'trunk', at: 0, lobes: 3, groove: 0.4, dead: true, broken: true, pts: [{ p: [-0.15, 0.24, 0.0], r: 0.075 }, { p: [-0.21, 0.29, 0.02], r: 0.065 }, { p: [-0.27, 0.33, 0.03], r: 0.055 }, { p: [-0.31, 0.36, 0.03], r: 0.045 }, { p: [-0.33, 0.39, 0.02], r: 0.035 }] });
  [[-0.31, 0.39, 0.02, -0.33, 0.47, 0.04], [-0.32, 0.38, 0.0, -0.36, 0.44, -0.02], [-0.29, 0.37, 0.05, -0.28, 0.45, 0.07]].forEach(([x0, y0, z0, x1, y1, z1], i) =>
    paths.push({ id: `M1.stub${i}`, kind: 'dead', parent: 'M1', at: 1, dead: true, broken: true, lobes: 0, groove: 0, pts: [{ p: [x0, y0, z0], r: 0.016 }, { p: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], r: 0.011 }, { p: [x1, y1, z1], r: 0.006 }] }));
  [[-0.2, 0.42, 0.03, -0.25, 0.5, 0.05, -0.31, 0.56, 0.04], [-0.18, 0.44, -0.04, -0.22, 0.53, -0.06, -0.26, 0.6, -0.05]].forEach(([a, b, c, d, e, f, g, h, k], i) =>
    paths.push({ id: `REC${i}`, kind: 'limb', parent: 'trunk', at: 0.1, lobes: 2, groove: 0.35, pts: [{ p: [a, b, c], r: 0.022 }, { p: [d, e, f], r: 0.018 }, { p: [g, h, k], r: 0.012 }, { p: [g - 0.04, h + 0.02, k], r: 0.008 }] }));
  // a right-side growth bulge (a surviving mass fused into the bole)
  paths.push({ id: 'M2', kind: 'mass', parent: 'trunk', at: 0, lobes: 3, groove: 0.35, pts: [{ p: [0.16, 0.2, -0.04], r: 0.07 }, { p: [0.2, 0.3, -0.03], r: 0.075 }, { p: [0.19, 0.4, -0.04], r: 0.065 }, { p: [0.15, 0.48, -0.05], r: 0.05 }] });
  // heavy secondaries and terminal forks on the living limbs
  const sec: [string, number, number, [number, number, number][]][] = [
    ['A1', 0.8, 1.3, [[0.0, 0.06, 0.02], [0.04, 0.05, 0.02], [0.07, 0.01, 0.0]]], ['A2', 0.82, 1.6, [[-0.02, 0.06, 0.02], [-0.06, 0.05, 0.02], [-0.09, 0.01, 0.0]]],
    ['A3', 0.82, 1.3, [[0.0, 0.06, 0.02], [-0.04, 0.06, 0.01], [-0.08, 0.02, 0.0]]], ['A5', 0.85, 1.4, [[0.0, 0.06, 0.03], [0.04, 0.05, 0.04], [0.07, 0.01, 0.03]]],
    ['A9', 0.85, 1.3, [[-0.02, 0.05, 0.0], [-0.06, 0.04, -0.01]]], ['A7', 0.85, 4.5, [[0.04, 0.04, 0.03], [0.08, 0.01, 0.04]]], ['A4', 0.85, 0.5, [[0.05, 0.03, -0.02], [0.09, 0.0, -0.04]]],
  ];
  sec.forEach(([h, t, th, st], i) => paths.push(secondary(`S${i}`, h, t, th, 0.013, st)));
  const tips: [string, [number, number, number], number][] = [['A1', [0.43, 0.45, 0.02], 0.012], ['A2', [-0.48, 0.47, -0.01], 0.012], ['A3', [-0.47, 0.782, -0.05], 0.013], ['A4', [0.03, 0.75, -0.45], 0.012], ['A5', [0.46, 0.852, -0.04], 0.013], ['A7', [-0.07, 0.72, 0.4], 0.011], ['A9', [-0.35, 0.93, -0.06], 0.012], ['L0', [0.01, 0.99, -0.06], 0.011]];
  // stout, drooping terminal forks (no upturned spikes)
  for (const [h, p, r] of tips) paths.push(...forks(h, p, [[0.05, -0.03, 0.03], [-0.03, -0.05, -0.03]], r * 0.9));
  // ---- root foundation, in layers
  const front = (a: number) => Math.abs(Math.atan2(Math.sin(a - Math.PI / 2), Math.cos(a - Math.PI / 2))) < 0.5;
  // 1. primary buttress masses: broad, from the bole's foot over the mound to the ground (a fin beneath each)
  [0.2, 0.95, 2.3, 3.0, 3.75, 4.5, 5.2, 5.85].forEach((a0, i) => {
    const a = a0 + R.range(-0.1, 0.1); if (front(a)) return;
    const pt = (rho: number, y: number, r: number): CP => ({ p: [Math.cos(a) * rho + 0.02, y, Math.sin(a) * rho], r });
    paths.push({ id: `BM${i}`, kind: 'buttress', parent: 'trunk', at: 0, lobes: 3, groove: 0.35, pts: [pt(0.14, 0.24, 0.085), pt(0.21, 0.19, 0.08), pt(0.28, 0.12, 0.065), pt(0.34, 0.06, 0.045), pt(0.39, 0.015, 0.025)] });
    paths.push({ id: `BF${i}`, kind: 'buttress', parent: `BM${i}`, at: 0.1, lobes: 0, groove: 0, pts: [pt(0.17, 0.12, 0.07), pt(0.25, 0.06, 0.06), pt(0.32, 0.025, 0.04)] });
  });
  // the ramp up to the raised entrance (roots worn into a sloping floor)
  paths.push({ id: 'RAMP', kind: 'buttress', parent: 'floor', at: 1, lobes: 2, groove: 0.25, pts: [{ p: [0.02, 0.13, 0.12], r: 0.075 }, { p: [0.02, 0.085, 0.24], r: 0.07 }, { p: [0.02, 0.035, 0.34], r: 0.055 }, { p: [0.02, 0.0, 0.42], r: 0.035 }] });
  // 2–5. large overlapping roots over the masses (arching, crossing), secondary roots, small exposed rootlets, burial
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * 6.28 + R.range(-0.2, 0.2); if (front(a) && i % 2) continue;
    const y0 = R.range(0.15, 0.21), rho0 = R.range(0.17, 0.22);
    paths.push(...rootPaths(`RR${i}`, a, y0, R.range(0.26, 0.36), R.range(0.028, 0.04), R, { arch: i % 3 === 0 ? 0.03 : 0, branches: 2, start: [Math.cos(a) * rho0 + 0.02, y0, Math.sin(a) * rho0], parent: 'floor' }));
  }
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * 6.28 + R.range(-0.15, 0.15); if (front(a)) continue;
    const rho = R.range(0.3, 0.38), x = Math.cos(a) * rho, z = Math.sin(a) * rho;
    paths.push({ id: `RL${i}`, kind: 'root', parent: 'trunk', at: 0, lobes: 0, groove: 0, pts: [{ p: [x, 0.03, z], r: 0.012 }, { p: [x + Math.cos(a + 0.3) * 0.05, 0.012, z + Math.sin(a + 0.3) * 0.05], r: 0.009 }, { p: [x + Math.cos(a - 0.1) * 0.1, -0.004, z + Math.sin(a - 0.1) * 0.1], r: 0.005 }] });
  }
  const H = 18;
  return {
    name: 'Wiggentree V4 — ancient hero', height: H, seed: 9023, paths,
    // the cavern: a room in the core-less bole, a tunnel out through the entrance (front), two small back windows
    cavities: [
      { kind: 'room', a: [0.02, 0.24, -0.02], b: [0.02, 0.33, -0.03], r: [0.105, 0.1, 0.11], noise: 0.18 },
      // the entrance: a tall, leaning throat (not a bore) — a narrow high cleft, a wide low mouth over the ramp, and a
      // side pocket under the crossing cords, each irregular; one small window high at the back-right, off the axis
      { kind: 'tunnel', a: [0.03, 0.31, 0.02], b: [0.0, 0.33, 0.34], r: [0.06, 0.12, 0.1], noise: 0.3 },
      { kind: 'tunnel', a: [0.02, 0.25, 0.02], b: [0.04, 0.235, 0.36], r: [0.105, 0.065, 0.1], noise: 0.32 },
      { kind: 'tunnel', a: [-0.03, 0.3, 0.05], b: [-0.07, 0.33, 0.3], r: [0.045, 0.07, 0.08], noise: 0.35 },
      { kind: 'tunnel', a: [0.06, 0.34, -0.06], b: [0.16, 0.37, -0.28], r: [0.018, 0.026, 0.03], noise: 0.2 },
    ],
    chamber: { center: [0.02, 0.28, -0.02], axis: [0, 0, 1], radius: 0.1, height: 0.2 },
  };
}
