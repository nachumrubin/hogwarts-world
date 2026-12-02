import { growWiggen4 } from '../../../src/species/wiggen4.ts';
import * as heroes from '../../../src/species/wiggen4-heroes.ts';
import { writeFileSync } from 'node:fs';
const which = process.argv[2], out = process.argv[3];
const bp = (heroes as any)[which + 'Blueprint']();
const r = growWiggen4(bp);
const info = (r.sk as any).w4;
writeFileSync(out, JSON.stringify({ H: info.H, paths: info.paths.map((p: any) => ({ id: p.id, kind: p.kind, dead: p.dead, p: p.p.map((q: number[]) => q.map((x) => +x.toFixed(3))), r: p.r.map((x: number) => +x.toFixed(3)) })) }));
console.log(which, 'paths', info.paths.length, 'nodes', r.sk.nodes.length, 'grow', (r.info as any).growMs, 'ms');
