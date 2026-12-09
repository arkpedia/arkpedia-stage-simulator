// SPDX-License-Identifier: GPL-3.0-or-later
// Skeleton clip durations and events of the Emperor's Blade, the Broken (16-9).
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=new URL('../../',import.meta.url);
execFileSync(process.execPath,[fileURLToPath(new URL('tools/arkpedia/enemy-animation.mjs',root)),
 '--enemies','enemy_3011_dyegrd=89941806433385571','--bundle','refs/arts/enm_art_23.ab',
 '--out',fileURLToPath(new URL('data/arkpedia-broken-blade-animations.json',root)),
 ...(process.argv.includes('--write')?[]:['--check'])],{stdio:'inherit'});
