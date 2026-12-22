// SPDX-License-Identifier: GPL-3.0-or-later
// The six-star operators of the CN client 26-12-16. Same sources as arkpedia-later-cn.js.
//
// Declared local readings, where the client's compiled code is not visible:
// - Talulah's footprints start on the tile where the burst happens; a new one on a burning tile renews it.
// - Heatwave fires start at the edge of the map behind her and end when they leave it.
// - Clementia counts an enemy as in front of her when it is on her line or further along her direction.
// - Территория counts S2 uses per deployment.
// - Where the client only says "random", the battle's own seeded generator decides.
import { talulah } from './arkpedia-later-cn-oxi.js';
import { clementia } from './arkpedia-later-cn-clemnt.js';
import { territory } from './arkpedia-later-cn-dminon.js';
import { toska } from './arkpedia-later-cn-tocka.js';
import { morpheus } from './arkpedia-later-cn-morphs.js';

export const SIX_STAR_KITS = { char_4247_oxi: talulah, char_4231_clemnt: clementia, char_4246_dminon: territory, char_4244_tocka: toska, char_4152_morphs: morpheus };
