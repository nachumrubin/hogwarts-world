import { buildSpecimen } from '/home/claude/hogwarts-world/dev/tree-lab/src/build.ts';
for (const id of process.argv.slice(2)) {
  const t = performance.now();
  const b = buildSpecimen(id, [0, 1, 2]);
  const S = 16;
  const parts = (li: number) => {
    const { v, i } = b.lods[li]; const c: Record<string, number> = { trunk: 0, roots: 0, primary: 0, secondary: 0 }; const f: Record<string, number> = { fused: 0, tubes: 0 };
    for (let k = 0; k < i.length; k += 3) { const a = i[k] * S, o = v[a + 6], fl = v[a + 7]; const key = o < 0 || (fl & 4) ? 'roots' : o === 0 ? 'trunk' : o === 1 ? 'primary' : 'secondary'; c[key]++; f[(fl & 16) ? 'fused' : 'tubes']++; }
    return { ...c, ...f };
  };
  // morphology: height, crown width (non-root wood above 1.5 m), root spread (root wood), trunk width at 15–35 % height
  const { v } = b.lods[0]; let H = 0, cx0 = 1e9, cx1 = -1e9, cz0 = 1e9, cz1 = -1e9, rx0 = 1e9, rx1 = -1e9, rz0 = 1e9, rz1 = -1e9;
  for (let k = 0; k < v.length; k += S) { const x = v[k], y = v[k + 1], z = v[k + 2], o = v[k + 6], fl = v[k + 7]; H = Math.max(H, y); if (o < 0 || (fl & 4)) { if (y < 1.5) { rx0 = Math.min(rx0, x); rx1 = Math.max(rx1, x); rz0 = Math.min(rz0, z); rz1 = Math.max(rz1, z); } } else if (y > 1.5) { cx0 = Math.min(cx0, x); cx1 = Math.max(cx1, x); cz0 = Math.min(cz0, z); cz1 = Math.max(cz1, z); } }
  let tw = 0; for (const fr of [0.15, 0.25, 0.35]) { const y0 = fr * H; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let k = 0; k < v.length; k += S) { if (Math.abs(v[k + 1] - y0) > 0.05 || v[k + 6] !== 0) continue; x0 = Math.min(x0, v[k]); x1 = Math.max(x1, v[k]); z0 = Math.min(z0, v[k + 2]); z1 = Math.max(z1, v[k + 2]); } tw = Math.max(tw, Math.max(x1 - x0, z1 - z0)); }
  const crown = Math.max(cx1 - cx0, cz1 - cz0), rs = Math.max(rx1 - rx0, rz1 - rz0);
  console.log(`${id}: built ${((performance.now() - t) / 1000).toFixed(1)} s (grow ${b.diag.growMs} ms, mesh ${b.diag.meshMs.join('/')} ms)`);
  console.log(`  H ${H.toFixed(1)} m · trunk width ${tw.toFixed(2)} m (${(100 * tw / H).toFixed(0)} % of H) · crown ${crown.toFixed(1)} m (${(100 * crown / H).toFixed(0)} %) · root spread ${rs.toFixed(1)} m (${(100 * rs / H).toFixed(0)} %)`);
  for (const li of [0, 1, 2]) console.log(`  LOD${li} tris ${b.lods[li].tris.toLocaleString()}: ${JSON.stringify(parts(li))}`);
  console.log('  ' + ((b.diag.info as any).events || []).join(' | '));
}
