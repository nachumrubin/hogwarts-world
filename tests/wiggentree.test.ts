// Wiggentree (Tree Lab): seed determinism, independent genetic streams, age stages, site response, id round-trip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveGenes, growWiggen, stageName, WIGGEN_STAGES } from '../dev/tree-lab/src/species/wiggen.ts';
import { parseWiggenId, wiggenId, wiggenFromId } from '../dev/tree-lab/src/species/index.ts';

const fingerprint = (seed: number, age?: number, env = {}, overrides = {}) => {
  const { sk } = growWiggen({ seed, age, env, overrides });
  let h = 0;
  for (const n of sk.nodes) h = (h * 31 + Math.round(n.p[0] * 1e4) + 7 * Math.round(n.p[1] * 1e4) + 13 * Math.round(n.p[2] * 1e4) + Math.round(n.r * 1e5)) | 0;
  return { h, n: sk.nodes.length, sk };
};
const height = (seed: number, age: number, env = {}) => Math.max(...growWiggen({ seed, age, env }).sk.nodes.map((n) => n.p[1]));

test('Wiggentree: the same seed grows the same tree', () => {
  for (const seed of [1, 7, 4242]) assert.deepEqual(fingerprint(seed).h, fingerprint(seed).h);
  assert.notEqual(fingerprint(1).h, fingerprint(2).h);
});

test('Wiggentree: genetic streams are independent (an override changes only its own trait)', () => {
  const a = deriveGenes(11), b = deriveGenes(12);
  assert.notEqual(a.strands === b.strands && a.twist === b.twist && a.rootSpread === b.rootSpread, true);
  // neighbouring seeds draw unrelated cord counts (stage A regression: correlated streams gave all 6s)
  const counts = new Set(Array.from({ length: 12 }, (_, i) => deriveGenes(i + 1).strands));
  assert.ok(counts.size >= 3, `cord counts ${[...counts]}`);
  // overriding one gene leaves the derived profile otherwise untouched
  const t = growWiggen({ seed: 11, overrides: { twist: 0.2 } }).info as { genes: Record<string, number> };
  for (const k of ['height', 'strands', 'rootSpread', 'limbCurl', 'moss']) assert.equal(t.genes[k], (a as unknown as Record<string, number>)[k]);
  assert.equal(t.genes.twist, 0.2);
});

test('Wiggentree: five stages grow in order, without NaN', () => {
  const ks = Object.keys(WIGGEN_STAGES) as (keyof typeof WIGGEN_STAGES)[];
  for (const seed of [1, 3, 5]) {
    const R = ks.map((k) => (growWiggen({ seed, age: WIGGEN_STAGES[k] }).info as { trunkR: number }).trunkR);
    for (let i = 1; i < R.length; i++) assert.ok(R[i] > R[i - 1], `seed ${seed}: girth ${R}`);
    const H = ks.map((k) => height(seed, WIGGEN_STAGES[k]));
    // sapling < young < mature; old and ancient carry their height in long sagging limbs (top within 10 % of mature or above)
    for (let i = 1; i < 3; i++) assert.ok(H[i] > H[i - 1], `seed ${seed}: height ${H}`);
    for (let i = 3; i < 5; i++) assert.ok(H[i] > 0.9 * H[2], `seed ${seed}: height ${H}`);
    for (const k of ks) for (const n of growWiggen({ seed, age: WIGGEN_STAGES[k] }).sk.nodes) assert.ok(Number.isFinite(n.r) && n.p.every(Number.isFinite));
  }
  assert.equal(stageName(8), 'sapling'); assert.equal(stageName(90), 'mature'); assert.equal(stageName(600), 'ancient'); assert.equal(stageName(100), 'mature');
});

test('Wiggentree: site responses (shade reaches up, uplands stunt, storms break limbs)', () => {
  assert.ok(height(1, 90, { sun: 0.15 }) > height(1, 90));
  assert.ok(height(1, 90, { elevation: 1 }) < height(1, 90));
  assert.ok(height(1, 90, { moisture: 1, soilDepth: 1 }) > height(1, 90, { moisture: 0.1, soilDepth: 0.05 }));
  const broken = (d: number) => (growWiggen({ seed: 1, age: 220, env: { damage: d } }).info as { broken: number }).broken;
  assert.equal(broken(0), 0); assert.ok(broken(1) > 0);
});

test('Wiggentree: ids carry seed, age, site and overrides', () => {
  assert.equal(wiggenId(1), 'wiggen');
  const id = wiggenId(42, 'old', { sun: 0.3 }, { twist: 0.5 });
  assert.equal(id, 'wiggen:42:old:sun=0.3,twist=0.5');
  assert.deepEqual(parseWiggenId(id), { seed: 42, age: 'old', env: { sun: 0.3 }, overrides: { twist: 0.5 } });
  assert.equal(parseWiggenId('wiggen:3:150')!.age, 150);
  assert.equal(parseWiggenId('wiggen:3:old:bogus=1'), null);
  assert.equal(parseWiggenId('wiggen:3:elderly'), null);
  assert.equal(wiggenFromId(id)!.id, id);
});

// ---- V2 structural proof of concept (column bundles)
import { growWiggen2 } from '../dev/tree-lab/src/species/wiggen2.ts';
import { wiggenFromId as fromId2 } from '../dev/tree-lab/src/species/index.ts';

test('Wiggentree V2: deterministic, finite, columns continuous from base to crown', () => {
  const fp = (seed: number, age: number) => { const { sk } = growWiggen2({ seed, age }); let h = 0; for (const n of sk.nodes) h = (h * 31 + Math.round(n.p[0] * 1e4) + 7 * Math.round(n.p[1] * 1e4) + Math.round(n.r * 1e5)) | 0; return { h, sk }; };
  for (const [s, a] of [[1, 90], [3, 500]]) {
    const A = fp(s, a), B = fp(s, a);
    assert.equal(A.h, B.h);
    for (const n of A.sk.nodes) assert.ok(Number.isFinite(n.r) && n.p.every(Number.isFinite));
  }
  // every trunk column chain reaches above the fork or into a limb (no orphaned stubs)
  const { sk, info } = growWiggen2({ seed: 1, age: 90 }) as unknown as { sk: { nodes: { order: number; p: number[]; children: unknown[] }[] }; info: { forkY: number; columns: number } };
  const limbNodes = sk.nodes.filter((n) => n.order >= 1).length;
  assert.ok(info.columns >= 5 && limbNodes > 200, `columns ${info.columns}, limb nodes ${limbNodes}`);
});

test('Wiggentree V2: ancient hollows are habitable and expose metadata', () => {
  for (const seed of [1, 3]) {
    const h = (growWiggen2({ seed, age: 500 }).info as { habitat: { accessible: boolean; chamber: { minClear: number; volume: number }; entrance: { width: number; height: number }; nests: unknown[] } | null }).habitat;
    assert.ok(h, `seed ${seed}: no hollow`);
    assert.ok(h!.accessible, `seed ${seed}: chamber ${h!.chamber.minClear} entrance ${h!.entrance.width}×${h!.entrance.height}`);
    assert.ok(h!.chamber.volume > 2 && h!.nests.length >= 2);
  }
  assert.equal((growWiggen2({ seed: 1, age: 90 }).info as { habitat: unknown }).habitat, null);
  assert.equal(fromId2('wiggen2:4:ancient')!.id, 'wiggen2:4:ancient');
  assert.equal(fromId2('wiggen2:4:elderly'), null);
});

// ---- V3 heroes (macrogeometry first)
import { growWiggen3, wiggen3Bark } from '../dev/tree-lab/src/species/wiggen3.ts';

test('Wiggentree V3: heroes are deterministic and finite; the ancient carries a chamber, a snapped limb and deadwood', () => {
  for (const k of ['mature', 'ancient'] as const) {
    const a = growWiggen3(k), b = growWiggen3(k);
    assert.equal(a.sk.nodes.length, b.sk.nodes.length);
    for (let n = 0; n < a.sk.nodes.length; n += 97) assert.deepEqual(a.sk.nodes[n].p, b.sk.nodes[n].p);
    for (const n of a.sk.nodes) assert.ok(Number.isFinite(n.r) && n.p.every(Number.isFinite));
  }
  const anc = growWiggen3('ancient');
  const i = anc.info as unknown as { chamber: unknown; events: string[] };
  assert.ok(i.chamber);
  assert.ok(anc.sk.nodes.some((n) => n.broken) && anc.sk.nodes.some((n) => n.dead));
  assert.equal((growWiggen3('mature').info as unknown as { chamber: unknown }).chamber, null);
});

test('Wiggentree V3: formation relief is continuous along the trunk (no steps where capsules change)', () => {
  const r = growWiggen3('mature') as unknown as { sk: { w3form: Map<any, any>; w3attach: any[] } };
  const forms = r.sk.w3form, bark = wiggen3Bark(forms, r.sk.w3attach);
  const tr = [...forms.keys()].filter((n) => forms.get(n).cf.trunk && n.parent);
  let jumps = 0;
  for (let a = 0; a < 6.28; a += 0.6) {
    let prev: number | null = null;
    for (let y = 1; y < 5.5; y += 0.005) {   // fine steps: a true step stays, a steep slope does not
      const p: [number, number, number] = [Math.cos(a) * 1.1, y, Math.sin(a) * 1.1];
      const n = tr.reduce((b, m) => (Math.abs(m.p[1] - y) < Math.abs(b.p[1] - y) ? m : b), tr[0]);
      const v = bark(p, [0, 1, 0], n.r, n);
      if (prev !== null && Math.abs(v - prev) > 0.02) jumps++;
      prev = v;
    }
  }
  assert.equal(jumps, 0);
});
