// Wiggentree V3 hero review: orthographic elevations framed to the tree, three-quarter perspective, silhouettes,
// a scale shot, close-ups, chamber cutaway and interior. Studio light, foliage and scale props off unless noted.
// window.__args: { ids, shots: [name...], size }
const lab = window.__lab, a = window.__args || {};
const N = a.size || 900;
const out = {};
for (const id of a.ids) {
  await lab.select(id, 'front'); lab.setFoliage(false); lab.setEnv(false);
  const b = lab.store.get(id).built, bb = b.bounds, W = b.diag.info;
  const top = bb.max[1], wid = Math.max(bb.max[0] - bb.min[0], bb.max[2] - bb.min[2]);
  // the tree (ground to crown top) fills ~87 % of the frame height; wide crowns set the scale instead
  const halfH = Math.max(top / (a.fill || 0.87), wid / 0.97) / 2;
  const ctr = [(bb.min[0] + bb.max[0]) / 2, halfH * 0.97, (bb.min[2] + bb.max[2]) / 2];
  const ch = W.chamber, ex = ch ? (ch.ex || ch.axis) : [1, 0, 0];
  if (ch && !ch.radii) { ch.radii = [ch.radius, ch.height / 2, ch.radius]; ch.ex = ex; }
  const v4 = !!(ch && ch.axis), cy = (f) => v4 ? ch.center[1] + (f - 1) * ch.radii[1] : f * ch.radii[1];
  const exAz = Math.atan2(ex[0], ex[2]);
  const shots = {
    ortho_front: { az: 0, el: 0, ortho: true }, ortho_side: { az: Math.PI / 2, el: 0, ortho: true }, ortho_rear: { az: Math.PI, el: 0, ortho: true },
    persp_three: { az: 0.75, el: 0.12, dist: halfH * 2 * 1.55, target: ctr },
    hier_front: { az: 0, el: 0, ortho: true, mode: 'hierarchy' },
    env_front: { az: 0, el: 0, ortho: true, flat: true }, env_three: { az: 0.75, el: 0.12, dist: halfH * 2 * 1.55, target: ctr, flat: true },
    sil_front: { az: 0, el: 0, ortho: true, mode: 'silhouette' }, sil_side: { az: Math.PI / 2, el: 0, ortho: true, mode: 'silhouette' },
    scale: { az: 0.75, el: 0.1, dist: halfH * 2 * 1.65, target: ctr, props: true, light: 'day' },
    close_trunk_normals: { az: 0.5, el: 0.12, dist: W.trunkR * 4 + 3, target: [0, W.forkY * 0.35, 0], mode: 'normals' },
    close_trunk_noshadow: { az: 0.5, el: 0.12, dist: W.trunkR * 4 + 3, target: [0, W.forkY * 0.35, 0], light: 'overcast' },
    close_trunk: { az: 0.5, el: 0.12, dist: W.trunkR * 4 + 3, target: [0, W.forkY * 0.35, 0] },
    close_junction: { az: 2.2, el: 0.35, dist: W.trunkR * 4 + 4, target: [0, W.forkY * 0.85, 0] },
    close_roots: { az: 1.3, el: 0.55, dist: W.trunkR * 5 + 5, target: [0, 0.4, 0] },
    entrance: ch ? { az: exAz, el: 0.06, dist: W.trunkR * 2.6 + 4, target: [ch.center[0] + ex[0] * W.trunkR, cy(0.75), ch.center[2] + ex[2] * W.trunkR] } : null,
    // cutaway (the :cut variant): from the side the triangles were removed on, lit by the studio key light
    cutaway: ch ? { az: exAz - Math.PI / 2, el: 0.12, dist: v4 ? ch.radii[0] * 8.5 : W.trunkR * 2.4 + 5, target: [ch.center[0], cy(1), ch.center[2]], cut: true } : null,
    // interior: camera inside the room by the entrance, looking at the back wall and its ledges (cutaway lit)
    interior: ch ? (v4 ? { az: exAz - Math.PI / 2 + 0.3, el: 0.06, dist: ch.radii[0] * 3.2, target: [ch.center[0] - ex[0] * ch.radii[0] * 0.3, cy(0.85), ch.center[2] - ex[2] * ch.radii[0] * 0.3], cut: true } : { az: exAz, el: 0.02, dist: ch.radii[0] * 1.25, target: [ch.center[0] - ex[0] * ch.radii[0] * 0.55, ch.radii[1] * 0.9, ch.center[2] - ex[2] * ch.radii[0] * 0.55], cut: true }) : null,
  };
  for (const name of a.shots || Object.keys(shots)) {
    const s = shots[name]; if (!s) continue;
    const sid = s.cut ? id + ':cut' : s.flat ? id + ':flat' : id;
    if (lab.state.specimen !== sid) { await lab.select(sid, 'front'); lab.setFoliage(false); lab.setEnv(false); }
    const orbit = s.ortho ? { target: ctr, az: s.az, el: s.el, dist: 400 } : { target: s.target, az: s.az, el: s.el, dist: s.dist };
    const blob = await lab.shoot('three', s.mode || 'clay', { width: N, height: N, light: s.light || 'studio', orbit, ortho: s.ortho ? halfH : undefined, props: !!s.props });
    window.__emit(`w3/${id.replace(/:/g, '_')}-${name}.png`, await window.__b64(blob));
  }
  out[id] = { tris: b.lods.map((l) => l.tris), height: b.diag.height, crown: b.diag.crownWidth, halfH, events: W.events };
  window.__emit('w3/stats.json', out);
}
return {};
