// SPDX-License-Identifier: GPL-3.0-or-later
// Skeleton clip durations and events of the ink event's enemies whose attacks or skills run on an animation (the archers; the writers' Skill clip).
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=new URL('../../',import.meta.url);
execFileSync(process.execPath,[fileURLToPath(new URL('tools/arkpedia/enemy-animation.mjs',root)),
 '--enemies','enemy_10165_tjggb=5007805614898087080,enemy_10165_tjggb_2=-8933671232932374407,enemy_10167_tjgsfj=-3460691850225594866,enemy_10167_tjgsfj_2=-1270376751118078989',
 '--bundle','refs/arts/enm_art_25.ab',
 '--out',fileURLToPath(new URL('data/arkpedia-ink-animations.json',root)),
 ...(process.argv.includes('--write')?[]:['--check'])],{stdio:'inherit'});
