// SPDX-License-Identifier: GPL-3.0-or-later
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=new URL('../../',import.meta.url);
execFileSync(process.execPath,[fileURLToPath(new URL('tools/arkpedia/enemy-animation.mjs',root)),
 '--enemies','enemy_1327_cbrokt=6869449586458412391,enemy_1327_cbrokt_2=6452375890946763114,enemy_1330_cbrush=2531275366873459427,enemy_1330_cbrush_2=2405800063559427715','--bundle','refs/arts/enm_art_13.ab',
 '--out',fileURLToPath(new URL('data/arkpedia-lone-trail-machines-animations.json',root)),
 ...(process.argv.includes('--write')?[]:['--check'])],{stdio:'inherit'});
