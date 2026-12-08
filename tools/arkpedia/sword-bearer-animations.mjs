// SPDX-License-Identifier: GPL-3.0-or-later
// Skeleton clip durations and events of 15-2's Theresis device and Shadows of the Lord (each in its own token bundle).
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=new URL('../../',import.meta.url);
for(const [id,bundle,out] of [
  ['trap_228_mptxs=1418006903499732716','pkgrps/btl_pfb_tokens_2.ab','data/arkpedia-theresis-device-animations.json'],
  ['trap_761_skzthx=-4758676521076968466','pkgrps/btl_pfb_tokens_3.ab','data/arkpedia-lord-shadow-animations.json'],
])execFileSync(process.execPath,[fileURLToPath(new URL('tools/arkpedia/enemy-animation.mjs',root)),
 '--enemies',id,'--bundle',bundle,'--out',fileURLToPath(new URL(out,root)),
 ...(process.argv.includes('--write')?[]:['--check'])],{stdio:'inherit'});
