// Lab interface: binds the DOM (index.html) to the Lab controller. Specimen library with thumbnails, comparison
// sets, display modes, camera presets, lighting, LOD, live telemetry, diagnostics, growth history, captures.
import type { Lab, View } from './lab.ts';
import { COMPARISONS, LIGHTS } from './lab.ts';
import { SPECIES, parseWiggenId, wiggenId, WIGGEN_GENE_GROUPS } from '../species/index.ts';
import { WIGGEN_ENV, WIGGEN_STAGES, deriveGenes, stageName, type WiggenEnv, type WiggenGenes, type WiggenStage } from '../species/wiggen.ts';
import { download } from './capture.ts';
import type { Mode } from '../render/viewer.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const h = (tag: string, attrs: Record<string, string> = {}, html = '') => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.innerHTML = html; return e; };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const fmt = (x: number | null | undefined, d = 1) => (x === null || x === undefined || !isFinite(x) ? '—' : x.toFixed(d));

const MODE_BTNS: [Mode, string, string][] = [['clay', 'Clay', 'KeyC'], ['silhouette', 'Silhouette', 'KeyS'], ['wire', 'Wireframe', 'KeyW'], ['normals', 'Normals', 'KeyN'], ['hierarchy', 'Hierarchy', 'KeyH'], ['lit', 'Materials', 'KeyM']];
const VIEW_BTNS: [View, string, string][] = [['front', 'Front', 'Digit1'], ['side', 'Side', 'Digit2'], ['rear', 'Rear', 'Digit3'], ['three', '¾', 'Digit4'], ['top', 'Top', 'Digit5'], ['trunk', 'Trunk', 'Digit6'], ['junction', 'Junction', 'Digit7'], ['broken', 'Broken', 'Digit8']];

export function bindUI(lab: Lab): void {
  const toast = (msg: string) => { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout((t as any)._h); (t as any)._h = setTimeout(() => t.classList.remove('show'), 2600); };
  const busy = (on: boolean, msg = '') => { $('loading').hidden = !on; $('loadingText').textContent = msg; document.querySelector('.dot')!.classList.toggle('busy', on); $('status').textContent = on ? msg : 'Ready · LOD phase 4.4 (summer; no wind)'; };
  lab.onStatus = (msg, b) => busy(b, msg);
  const guard = async (fn: () => Promise<unknown>) => { try { await fn(); } catch (e) { console.error(e); const el = $('error'); el.hidden = false; el.textContent = String((e as Error).message || e); busy(false); } };

  // ---- library cards
  const cards = $('cards');
  for (const def of SPECIES) {
    const c = h('button', { class: 'card', 'data-id': def.id }, `<div class="thumb wait"></div><div><b>${esc(def.name)}</b><em>${esc(def.species)} · <i>${esc(def.latin)}</i></em><div class="meta" data-meta>growing…</div><span class="badge ${def.status}">${def.status}</span></div>`);
    c.onclick = () => guard(() => lab.select(def.id, lab.state.kind === 'compare' ? 'three' : lab.state.view));
    cards.appendChild(c);
  }
  lab.store.onBuilt = (id) => {
    const card = cards.querySelector(`[data-id="${id}"]`); if (!card) return; const d = lab.store.get(id).built!.diag;
    card.querySelector('[data-meta]')!.textContent = `${d.height.toFixed(1)} m tall · ${d.crownWidth.toFixed(1)} m crown`;
    lab.thumbnail(id).then((b) => { const t = card.querySelector('.thumb') as HTMLElement; t.style.backgroundImage = `url(${URL.createObjectURL(b)})`; t.classList.remove('wait'); }).catch(console.error);
  };
  const sets = $('sets');
  for (const s of COMPARISONS) {
    const b = h('button', { class: 'set', 'data-id': s.id }, `${esc(s.label)}<small>${s.members.length} specimens</small>`);
    b.onclick = () => guard(() => lab.compare(s.id));
    sets.appendChild(b);
  }

  // ---- modes, views, tools
  const modes = $('modes');
  for (const [m, label] of MODE_BTNS) { const b = h('button', { 'data-mode': m, role: 'tab' }, label); b.onclick = () => lab.setMode(m); modes.appendChild(b); }
  const views = $('views');
  for (const [v, label] of VIEW_BTNS) { const b = h('button', { class: 'chip', 'data-view': v }, label); b.onclick = () => lab.setView(v); views.appendChild(b); }
  $('flyBtn').onclick = () => { lab.cam.setFree(!lab.cam.free); sync(); toast(lab.cam.free ? 'Free-fly: WASD/QE move, drag to look (touch: two fingers move)' : 'Orbit camera'); };
  $('resetBtn').onclick = () => { lab.resetCamera(); sync(); };
  $('shotBtn').onclick = () => guard(async () => { const b = await lab.screenshot(); download(b, `treelab-${lab.subject().id}-${lab.state.view}-${lab.state.mode}.png`); toast('Screenshot saved'); });
  const lights = $('lights');
  for (const L of LIGHTS) { const b = h('button', { 'data-light': L.id }, L.label); b.onclick = () => lab.setLight(L.id); lights.appendChild(b); }
  ($('lod') as HTMLSelectElement).onchange = (e) => lab.setLod(+(e.target as HTMLSelectElement).value);
  ($('live') as HTMLInputElement).onchange = (e) => lab.setLive((e.target as HTMLInputElement).checked);
  ($('foliage') as HTMLInputElement).onchange = (e) => lab.setFoliage((e.target as HTMLInputElement).checked);
  ($('woodland') as HTMLInputElement).onchange = (e) => lab.setEnv((e.target as HTMLInputElement).checked);
  ($('rep') as HTMLSelectElement).onchange = (e) => lab.setRep((e.target as HTMLSelectElement).value as never);
  $('helpBtn').onclick = () => ($('help') as HTMLDialogElement).showModal();

  // ---- capture
  const capButtons = ['sheetBtn', 'matBtn', 'studyBtn', 'cmpBtn', 'zipBtn'].map((id) => $<HTMLButtonElement>(id));
  const capturing = async (label: string, fn: (p: (m: string) => void) => Promise<void>) => {
    capButtons.forEach((b) => (b.disabled = true));
    const keep = { kind: lab.state.kind, specimen: lab.state.specimen, compare: lab.state.compare, view: lab.state.view };
    try { await fn((m) => busy(true, `${label}: ${m}`)); toast(`${label} saved`); }
    finally { capButtons.forEach((b) => (b.disabled = false)); busy(false); if (keep.kind === 'compare') await lab.compare(keep.compare); else await lab.select(keep.specimen, keep.view); }
  };
  $('sheetBtn').onclick = () => guard(() => capturing('Review sheet', async (p) => {
    const id = lab.subject().id; const r = await lab.review(id, (k, n) => p(`shot ${Math.min(k + 1, n)} of ${n}`)); download(r.sheet, `treelab-${id}-review.png`);
  }));
  $('matBtn').onclick = () => guard(() => capturing('Material sheet', async (p) => {
    const id = lab.subject().id; const r = await lab.materialReview(id, (k, n) => p(`shot ${Math.min(k + 1, n)} of ${n}`)); download(r.sheet, `treelab-${id}-materials.png`);
  }));
  $('studyBtn').onclick = () => guard(() => capturing('Foliage study', async (p) => {
    const id = lab.subject().id; const r = await lab.foliageStudy(id, 800, 600, (k, n) => p(`shot ${Math.min(k + 1, n)} of ${n}`)); download(r.sheet, `treelab-${id}-foliage-study.png`);
  }));
  $('standBtn').onclick = () => guard(async () => { await lab.stand(); lab.setEnv(true); ($('woodland') as HTMLInputElement).checked = true; });
  $('stand200Btn').onclick = () => guard(async () => { busy(true, 'Stand of 200 trees: baking impostors'); try { await lab.standOf(200); lab.setEnv(true); ($('woodland') as HTMLInputElement).checked = true; } finally { busy(false); } });
  $('benchBtn').onclick = () => guard(async () => {
    const [w, hh] = ($('bRes') as HTMLSelectElement).value.split('x').map(Number);
    const o = { width: w, height: hh, shadow: +($('bShadow') as HTMLSelectElement).value, frames: +($('bFrames') as HTMLSelectElement).value };
    const scene = ($('bScene') as HTMLSelectElement).value, camera = ($('bCam') as HTMLSelectElement).value as 'ground' | 'aerial';
    const ch = ($('bChain') as HTMLSelectElement).value, chains = (ch === 'both' ? ['B', 'A'] : [ch]) as ('A' | 'B')[], motion = ($('bMotion') as HTMLSelectElement).value === '1';
    ($('benchBtn') as HTMLButtonElement).disabled = true;
    try {
      busy(true, 'Benchmark running…');
      const res: Record<string, unknown>[] = [];
      if (scene === 'suite') res.push(...await lab.benchSuite({ ...o, chains, motion }, (r) => busy(true, `Benchmark: ${(r.settings as { scene: string }).scene} ${(r.settings as { camera: string }).camera} ${(r.settings as { chain: string }).chain} done`)));
      else for (const chain of chains) res.push(await lab.bench({ scene, camera, chain, motion, ...o }));
      const first = res[0] as { adapter: { name: string; software: boolean }; frameMs: { median: number; p99: number }; gpuMs: { frame: { median: number } } | null };
      $('benchNote').textContent = `${first.adapter.name}${first.adapter.software ? ' (software — not GPU performance)' : ''}: median ${first.frameMs.median?.toFixed(2)} ms, p99 ${first.frameMs.p99?.toFixed(2)} ms${first.gpuMs ? `, GPU ${first.gpuMs.frame?.median?.toFixed(2)} ms` : ''}${res.length > 1 ? ` (first of ${res.length})` : ''}`;
      download(new Blob([JSON.stringify(res, null, 1)], { type: 'application/json' }), `treelab-bench-${scene}-${new Date().toISOString().slice(0, 19).replace(/:/g, '')}.json`);
    } finally { busy(false); ($('benchBtn') as HTMLButtonElement).disabled = false; }
  });
  $('cmpBtn').onclick = () => guard(() => capturing('Oak comparison', async (p) => { p('rendering'); download(await lab.comparisonSheet('oaks'), 'treelab-compare-oaks.png'); }));
  $('zipBtn').onclick = () => guard(() => capturing('Export', async (p) => { download(await lab.exportAll(p), `treelab-review-${new Date().toISOString().slice(0, 10)}.zip`); }));

  // ---- mobile tabs
  const tabs = $('tabs');
  const showTab = (t: string) => { tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t)); document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('on', (p as HTMLElement).dataset.tab === t)); };
  tabs.querySelectorAll('button').forEach((b) => (b.onclick = () => showTab(b.dataset.tab!)));
  showTab('library');

  // ---- keyboard
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'SELECT' || e.metaKey || e.ctrlKey) return;
    if (lab.cam.free && ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE'].includes(e.code)) return;
    const m = MODE_BTNS.find((x) => x[2] === e.code); if (m) { lab.setMode(m[0]); return; }
    const v = VIEW_BTNS.find((x) => x[2] === e.code); if (v) { lab.setView(v[0]); return; }
    if (e.code === 'KeyF') $('flyBtn').click(); if (e.code === 'KeyR') $('resetBtn').click(); if (e.code === 'KeyP') $('shotBtn').click();
  });

  // ---- state → DOM
  const sync = () => {
    const s = lab.state;
    cards.querySelectorAll('.card').forEach((c) => c.classList.toggle('on', s.kind === 'specimen' && (c as HTMLElement).dataset.id === s.specimen));
    sets.querySelectorAll('.set').forEach((c) => c.classList.toggle('on', s.kind === 'compare' && (c as HTMLElement).dataset.id === s.compare));
    modes.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.mode === s.mode));
    views.querySelectorAll('.chip').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.view === s.view && !lab.cam.free));
    lights.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.light === s.light));
    $('flyBtn').classList.toggle('on', lab.cam.free);
    ($('lod') as HTMLSelectElement).value = String(s.lod); ($('live') as HTMLInputElement).checked = s.live;
    const fb = $('focusbar');
    if (s.kind === 'compare') {
      fb.hidden = false; fb.innerHTML = '';
      const all = h('button', {}, 'Whole line-up'); all.classList.toggle('on', !s.focus); all.onclick = () => lab.focus(null); fb.appendChild(all);
      for (const id of lab.members()) { const b = h('button', {}, esc(lab.store.get(id).def.name.split(' — ')[0] + (lab.store.get(id).def.name.includes('—') ? ' ' + lab.store.get(id).def.variant : ''))); b.classList.toggle('on', s.focus === id); b.onclick = () => lab.focus(id); fb.appendChild(b); }
      const set = COMPARISONS.find((c) => c.id === s.compare) ?? { label: `Woodland stand — ${lab.scene.standN} trees · LOD ${lab.scene.lodCounts.slice(0, 4).join('/')} (0/1/2/impostor)` };
      $('capKicker').textContent = 'COMPARISON · TRUE SCALE'; $('capName').textContent = set.label; $('capLatin').textContent = s.focus ? `inspecting ${lab.store.get(s.focus).def.name}` : '';
    } else {
      fb.hidden = true;
      const def = lab.store.get(s.specimen).def;
      $('capKicker').textContent = `SPECIMEN · ${def.status.toUpperCase()}`; $('capName').textContent = def.name; $('capLatin').textContent = `${def.species} · ${def.latin}`;
    }
    inspector();
  };
  const dl = (rows: [string, string][]) => rows.map(([a, b]) => (a ? `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>` : `<dd class="txt">${esc(b)}</dd>`)).join('');
  const inspector = () => {
    const id = lab.subject()?.id ?? lab.state.specimen; const e = lab.store.get(id); const b = e.built; const def = e.def;
    if (!b) return;
    const d = b.diag;
    $('specData').innerHTML = dl([
      ['Specimen', def.name], ['Species', `${def.species} (${def.latin})`], ['Status', def.status],
      ['Height', `${d.height.toFixed(1)} m`], ['Crown width', `${d.crownWidth.toFixed(1)} m`], ['Crown x × z', `${d.crownX.toFixed(1)} × ${d.crownZ.toFixed(1)} m`],
      ['Trunk diameter (1.3 m)', `${d.dbh.toFixed(2)} m`], ['Base diameter', `${d.baseDiameter.toFixed(2)} m`],
      ['Primary limbs (≥20 % trunk r)', String(d.primaryLimbs)], ['Branches off stem', String(d.stemBranches)], ['Total branches', d.branches.toLocaleString()],
      ['Live tips', d.liveTips.toLocaleString()], ['Dead branches / broken ends', `${d.deadBranches} / ${d.brokenEnds}`],
    ]);
    $('specSummary').textContent = def.summary;
    const L = b.lods;
    geo = () => {
      const ps = lab.perf.stats(), v = lab.viewer;
      $('geoData').innerHTML = dl([
        ['Vertices (LOD0/1/2)', L.map((l) => l.verts.toLocaleString()).join(' / ')], ['Triangles (LOD0/1/2)', L.map((l) => l.tris.toLocaleString()).join(' / ')],
        ['Mesh memory (LOD0)', `${((L[0].v.byteLength + L[0].i.byteLength) / 1e6).toFixed(1)} MB`],
        ['Growth time', `${d.growMs} ms`], ['Mesh time (LOD0/1/2)', d.meshMs.join(' / ') + ' ms'],
        ['Scene: draws / triangles', `${v.drawCalls} / ${v.tris.toLocaleString()}`], ['GPU geometry resident', `${(v.geometryBytes / 1e6).toFixed(1)} MB`],
        ['Bark textures', v.tex ? `${v.tex.layers} layers × ${v.tex.size}², ${(v.tex.bytes / 1048576).toFixed(1)} MiB with mips (download ${(v.tex.download / 1048576).toFixed(1)} MiB)` : 'not loaded'],
        ['Frame (mean / p95)', `${fmt(ps.frameMs)} / ${fmt(ps.frameP95)} ms`], ['CPU encode', `${fmt(ps.cpuMs, 2)} ms`], ['GPU pass', v.hasTs ? `${fmt(ps.gpuMs, 2)} ms` : 'not exposed by this browser'],
      ]);
    };
    geo();
    $('growData').innerHTML = dl([['Seed', String(def.seed)], ['Preset', def.preset], ...Object.entries(def.params).map(([k, v]) => [k, String(v)] as [string, string]), ['Skeleton nodes', d.nodes.toLocaleString()]]);
    const mx = Math.max(...d.hierarchy);
    $('hier').innerHTML = d.hierarchy.map((n, i) => `<div style="height:${Math.max(3, (Math.log1p(n) / Math.log1p(mx)) * 100)}%" title="level ${i + 1}: ${n} branches"><span>${n}</span></div>`).join('');
    $('history').innerHTML = (d.history.length ? d.history : ['no recorded events']).map((x) => `<li>${esc(x)}</li>`).join('');
  };
  let geo = () => {};

  // ---- telemetry
  const tel = $('telemetry');
  const T = ['FPS', 'Frame ms', 'GPU ms', 'CPU ms', 'Triangles', 'Vertices', 'Draw calls', 'Geometry'];
  tel.innerHTML = T.map((t) => `<div><small>${t}</small><b>—</b></div>`).join('');
  const cells = [...tel.querySelectorAll('b')];
  let lastTel = 0;
  lab.onFrame = () => {
    const now = performance.now(); if (now - lastTel < 250) return; lastTel = now;
    const ps = lab.perf.stats(), v = lab.viewer;
    const vals = [lab.state.live ? fmt(ps.fps, 0) : 'idle', lab.state.live ? fmt(ps.frameMs) : fmt(ps.cpuMs, 2), v.hasTs ? fmt(ps.gpuMs, 2) : 'n/a', fmt(ps.cpuMs, 2), (v.tris / 1e6).toFixed(2) + 'M', (v.verts / 1e6).toFixed(2) + 'M', String(v.drawCalls), (v.geometryBytes / 1e6).toFixed(0) + ' MB'];
    cells.forEach((c, i) => (c.textContent = vals[i]));
    geo();
  };
  const wsync = bindWiggen(lab, guard);
  lab.onState = () => { sync(); wsync(); };
  $('adapter').textContent = lab.viewer.adapterName;
}

// ---- Wiggentree generator: every control rebuilds the id (seed, age, site, overrides) and selects it
const SITE: [keyof WiggenEnv, string, number, number, number][] = [
  ['moisture', 'Moisture', 0, 1, 0.05], ['soilDepth', 'Soil depth', 0, 1, 0.05], ['slope', 'Slope (rad)', 0, 0.6, 0.02], ['slopeDir', 'Downhill az', 0, 6.28, 0.1],
  ['elevation', 'Elevation', 0, 1, 0.05], ['sun', 'Sunlight', 0, 1, 0.05], ['wind', 'Wind', 0, 1, 0.05], ['windDir', 'Wind az', 0, 6.28, 0.1], ['damage', 'Damage', 0, 1, 0.05], ['season', 'Leaf season', 0, 1, 0.05],
];
function bindWiggen(lab: Lab, guard: (fn: () => Promise<unknown>) => Promise<void>): () => void {
  const root = $('wgen');
  let seed = 1, age: number | WiggenStage = 'mature', env: Partial<WiggenEnv> = {}, ov: Partial<WiggenGenes> = {};
  root.innerHTML = `
    <div class="row"><label>Seed</label><span><input type="number" id="wSeed" min="1" max="999999" value="1"> <button class="chip" id="wRand" title="Random seed">Randomize</button></span></div>
    <div class="seg5" id="wStages">${Object.keys(WIGGEN_STAGES).map((k) => `<button data-st="${k}">${k}</button>`).join('')}</div>
    <div class="sl"><span>Age</span><input type="range" id="wAge" min="1" max="600" step="1"><output id="wAgeO"></output></div>
    <details id="wSite"><summary>Site &amp; environment</summary><div>${SITE.map(([k, l, a, b, st]) => `<div class="sl" data-k="${k}"><span>${l}</span><input type="range" min="${a}" max="${b}" step="${st}"><output></output></div>`).join('')}
      <button class="chip" id="wSiteReset">Default site</button></div></details>
    <details id="wGenes"><summary>Genetic overrides</summary><div>
      <select id="wGene">${WIGGEN_GENE_GROUPS.map(([g, ks]) => `<optgroup label="${g}">${ks.map((k) => `<option>${k}</option>`).join('')}</optgroup>`).join('')}</select>
      <div class="sl"><span id="wGeneSeed">seed: —</span><input type="number" id="wGeneV" step="0.01"><button class="chip" id="wGeneSet">Set</button></div>
      <div class="ovs" id="wOvs"></div><button class="chip" id="wOvReset">Clear overrides</button></div></details>
    <code id="wId"></code>`;
  const seedI = $<HTMLInputElement>('wSeed'), ageI = $<HTMLInputElement>('wAge');
  let timer = 0;
  const grow = (now = false) => { clearTimeout(timer); const go = () => guard(() => lab.select(wiggenId(seed, age, env, ov), lab.state.view)); if (now) go(); else timer = window.setTimeout(go, 250); };
  const years = () => (typeof age === 'number' ? age : WIGGEN_STAGES[age]);
  const paint = () => {
    seedI.value = String(seed);
    root.querySelectorAll<HTMLElement>('[data-st]').forEach((b) => b.classList.toggle('on', b.dataset.st === age));
    ageI.value = String(years()); $('wAgeO').textContent = `${years()} y`;
    const site = { ...WIGGEN_ENV, ...env };
    root.querySelectorAll<HTMLElement>('#wSite .sl').forEach((r) => { const k = r.dataset.k as keyof WiggenEnv; (r.querySelector('input') as HTMLInputElement).value = String(site[k]); r.querySelector('output')!.textContent = site[k].toFixed(2); r.classList.toggle('set', k in env); });
    const g = deriveGenes(seed) as unknown as Record<string, number>, k = ($('wGene') as HTMLSelectElement).value;
    $('wGeneSeed').textContent = `seed: ${(+g[k]).toFixed(3)}`;
    if (document.activeElement !== $('wGeneV')) ($('wGeneV') as HTMLInputElement).value = String(+((ov as Record<string, number>)[k] ?? g[k]).toFixed(3));
    $('wOvs').innerHTML = Object.entries(ov).map(([k, v]) => `<button data-ov="${k}" title="Remove override">${k} = ${(+v!).toFixed(3)} ×</button>`).join('');
    $('wOvs').querySelectorAll<HTMLElement>('[data-ov]').forEach((b) => (b.onclick = () => { delete (ov as Record<string, number>)[b.dataset.ov!]; paint(); grow(true); }));
    $('wId').textContent = `${wiggenId(seed, age, env, ov)} · ${stageName(years())}`;
  };
  seedI.onchange = () => { seed = Math.max(1, Math.min(999999, Math.round(+seedI.value) || 1)); paint(); grow(true); };
  $('wRand').onclick = () => { seed = 1 + Math.floor(Math.random() * 99999); paint(); grow(true); };
  root.querySelectorAll<HTMLElement>('[data-st]').forEach((b) => (b.onclick = () => { age = b.dataset.st as WiggenStage; paint(); grow(true); }));
  ageI.oninput = () => { $('wAgeO').textContent = `${ageI.value} y`; };
  ageI.onchange = () => { const a = +ageI.value; const st = (Object.entries(WIGGEN_STAGES).find(([, y]) => y === a)?.[0] as WiggenStage | undefined); age = st ?? a; paint(); grow(); };
  root.querySelectorAll<HTMLElement>('#wSite .sl').forEach((r) => {
    const i = r.querySelector('input') as HTMLInputElement, k = r.dataset.k as keyof WiggenEnv;
    i.oninput = () => { r.querySelector('output')!.textContent = (+i.value).toFixed(2); };
    i.onchange = () => { const v = +i.value; if (Math.abs(v - WIGGEN_ENV[k]) < 1e-6) delete env[k]; else env[k] = v; paint(); grow(); };
  });
  $('wSiteReset').onclick = () => { env = {}; paint(); grow(true); };
  ($('wGene') as HTMLSelectElement).onchange = () => paint();
  $('wGeneSet').onclick = () => { const k = ($('wGene') as HTMLSelectElement).value, v = +($('wGeneV') as HTMLInputElement).value; if (!Number.isFinite(v)) return; (ov as Record<string, number>)[k] = k === 'strands' ? Math.max(2, Math.min(7, Math.round(v))) : k === 'wrappers' || k === 'extraLimbs' ? Math.max(0, Math.round(v)) : v; paint(); grow(true); };
  $('wOvReset').onclick = () => { ov = {}; paint(); grow(true); };
  paint();
  // selecting a Wiggentree elsewhere (library card, link) loads its parameters into the controls
  return () => {
    const s = lab.state; if (s.kind !== 'specimen') return;
    const p = parseWiggenId(s.specimen); if (!p) return;
    seed = p.seed; age = p.age; env = { ...p.env }; ov = { ...p.overrides }; paint();
  };
}
