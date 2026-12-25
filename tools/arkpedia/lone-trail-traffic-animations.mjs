// SPDX-License-Identifier: GPL-3.0-or-later
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=new URL('../../',import.meta.url);
execFileSync(process.execPath,[fileURLToPath(new URL('tools/arkpedia/enemy-animation.mjs',root)),
 '--enemies','enemy_1332_cbterm=1017714643850045231,enemy_1332_cbterm_2=-1911333329963184304,enemy_1333_cbbgen=3864522091234600709,enemy_1333_cbbgen_2=-7274599583833401886','--bundle','refs/arts/enm_art_13.ab',
 '--out',fileURLToPath(new URL('data/arkpedia-lone-trail-traffic-animations.json',root)),
 ...(process.argv.includes('--write')?[]:['--check'])],{stdio:'inherit'});
