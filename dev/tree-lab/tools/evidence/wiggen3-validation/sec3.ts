// Sections of a V3 specimen's LOD0 mesh: horizontal at given heights, and vertical through the chamber along its axis.
import { buildSpecimen } from '/home/claude/hogwarts-world/dev/tree-lab/src/build.ts';
import { writeFileSync } from 'node:fs';
const [id, out, ...hs] = process.argv.slice(2);
const b = buildSpecimen(id, [0]); const { v, i } = b.lods[0]; const S = 16; const info = b.diag.info as any;
const ch = info.chamber, c = ch ? ch.center : [0, 0, 0], ex = ch ? ch.ex : [1, 0, 0];
const res: any = { horiz: {}, vert: [], chamber: ch };
for (let t = 0; t < i.length; t += 3) {
  const P = [i[t], i[t + 1], i[t + 2]].map((k) => [v[k * S], v[k * S + 1], v[k * S + 2]]);
  for (const hStr of hs) { const h = +hStr; const pts: number[][] = []; for (let e = 0; e < 3; e++) { const a = P[e], q = P[(e + 1) % 3]; if ((a[1] - h) * (q[1] - h) < 0) { const f = (h - a[1]) / (q[1] - a[1]); pts.push([a[0] + (q[0] - a[0]) * f - c[0], a[2] + (q[2] - a[2]) * f - c[2]]); } } if (pts.length === 2 && Math.hypot(pts[0][0], pts[0][1]) < 7) (res.horiz[hStr] ??= []).push([...pts[0], ...pts[1]]); }
  const nrm = [-ex[2], 0, ex[0]]; const sd = P.map((p) => (p[0] - c[0]) * nrm[0] + (p[2] - c[2]) * nrm[2]); const pts: number[][] = [];
  for (let e = 0; e < 3; e++) { const a = e, q = (e + 1) % 3; if (sd[a] * sd[q] < 0) { const f = sd[a] / (sd[a] - sd[q]); const p = P[a].map((x, k) => x + (P[q][k] - x) * f); pts.push([(p[0] - c[0]) * ex[0] + (p[2] - c[2]) * ex[2], p[1]]); } }
  if (pts.length === 2 && Math.abs(pts[0][0]) < 7 && pts[0][1] < 9) res.vert.push([...pts[0], ...pts[1]]);
}
writeFileSync(out, JSON.stringify(res)); console.log(id, Object.entries(res.horiz).map(([h, s]: any) => `${h}: ${s.length}`).join(', '), 'vert', res.vert.length);
