// Wiggentree review renders: for each id, clay (or lit / wire) shots from the lab's views, foliage off by default.
// window.__args: { ids, views, mode, w, h, foliage }
const lab = window.__lab, a = window.__args || {};
const stats = {};
for (const id of a.ids || ['wiggen']) {
  await lab.select(id, 'three'); lab.setFoliage(!!a.foliage); lab.setEnv(false);
  const b0 = lab.store.get(id).built, bb = b0.bounds, W = b0.diag.info;
  // a.scale: one fixed frame for every id (true relative size across ages); otherwise framed on the specimen
  const c = a.scale ? [0, a.scale * 0.42, 0] : [(bb.min[0] + bb.max[0]) / 2, (bb.max[1]) * 0.5, (bb.min[2] + bb.max[2]) / 2], ext = a.scale || Math.max(bb.max[1], bb.max[0] - bb.min[0], bb.max[2] - bb.min[2]);
  const VIEWS = { front: [0, 0.1, 2.1], side: [Math.PI / 2, 0.1, 2.1], rear: [Math.PI, 0.1, 2.1], three: [0.75, 0.22, 2.2], trunk: [0.5, 0.15, 0], roots: [0.9, 0.55, 0], crown: [2.3, 0.35, 1.3] };
  for (const v of a.views || ['three']) {
    if (v === 'hollow' && !W.hollow) continue;
    const [az, el, k] = v === 'hollow' ? [Math.PI / 2 - W.hollow.az, 0.1, 0] : VIEWS[v];
    const tgt = v === 'hollow' ? [0, W.hollow.h * 0.7, 0] : v === 'trunk' ? [0, W.forkY * 0.45, 0] : v === 'roots' ? [0, 0.2, 0] : c;
    const dist = v === 'hollow' ? W.trunkR * 5 + 3 : v === 'trunk' ? W.forkY * 0.9 + W.trunkR * 4 : v === 'roots' ? W.trunkR * 12 + 3 : ext * k;
    const blob = await lab.shoot('three', a.mode || 'clay', { width: a.w || 640, height: a.h || 640, light: 'day', orbit: { target: tgt, az, el, dist } });
    window.__emit(`wiggen/${id.replace(/:/g, '_')}-${v}-${a.mode || 'clay'}.png`, await window.__b64(blob));
  }
  const b = lab.store.get(id).built;
  stats[id] = { tris: b.lods.map((l) => l.tris), height: b.diag.height, crown: b.diag.crownWidth, info: { strands: b.diag.info.genes.strands, wrappers: b.diag.info.genes.wrappers, forkY: b.diag.info.forkY, trunkR: b.diag.info.trunkR }, growMs: b.diag.growMs, meshMs: b.diag.meshMs };
  window.__emit('wiggen/stats.json', stats);
}
return {};
