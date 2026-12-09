// SPDX-License-Identifier: GPL-3.0-or-later
// Skeleton clip durations and events of 14-22's Theresia (enemy_3007_lrssia) and Amiya (enemy_3008_lramiy).
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=new URL('../../',import.meta.url);
execFileSync(process.execPath,[fileURLToPath(new URL('tools/arkpedia/enemy-animation.mjs',root)),
 '--enemies','enemy_3007_lrssia=6349545398256313462,enemy_3008_lramiy=-6421539421783425064','--bundle','refs/arts/enm_art_19.ab',
 '--out',fileURLToPath(new URL('data/arkpedia-sorrow-blooms-animations.json',root)),
 ...(process.argv.includes('--write')?[]:['--check'])],{stdio:'inherit'});
