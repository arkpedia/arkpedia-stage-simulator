// SPDX-License-Identifier: GPL-3.0-or-later
// A level can define an enemy of its own under a second id: the same prefab and the same kit under another name, with
// the level's own stats. 17-18 does it for four enemies of chapter 17 (their texts name the "Fever's source" where the
// database's name the Leak Source) and keeps them off the defeated count. Only the pairs reviewed here are accepted;
// tools/arkpedia/stage-enemy-aliases.mjs checks that the level's definition changes nothing of the kit.
export const RENAMED_ENEMIES = Object.freeze({
  enemy_10201_muinf_2: 'enemy_10201_muinf_2_a', enemy_10203_mumag_2: 'enemy_10203_mumag_2_a',
  enemy_10204_mudia_2: 'enemy_10204_mudia_2_a', enemy_10207_mubrut_2: 'enemy_10207_mubrut_2_a',
  // 16-9's Miner Guerrilla that stays through the scripted fight: 12000 HP, immune to Fear, its fear loss 0.
  enemy_3010_mcreep: 'enemy_3010_mcreep_a',
});
/** What a reviewed second id may change beyond its stats: talent values its kit declares as stage overrides (applied
 * as a level's override of the prefab's record) and the immunities it adds. */
export const RENAMED_ENEMY_CHANGES = Object.freeze({
  enemy_3010_mcreep_a: Object.freeze({ talents: true, addImmunities: Object.freeze(['feared']) }),
});
/** True for a record under its prefab's own id, or under that prefab's reviewed second id. */
export const ownOrRenamed = r => !!r?.prefabKey && (r.key === r.prefabKey || RENAMED_ENEMIES[r.prefabKey] === r.key);
