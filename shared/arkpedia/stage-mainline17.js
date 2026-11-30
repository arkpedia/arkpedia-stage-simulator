// SPDX-License-Identifier: GPL-3.0-or-later
// Chapter 17's environment system `env_v073_mainline17_ctrl`. Its serialized configuration is one thing: how a Leak
// Source (`enemy_10211_murad`, PRTS 泄漏源) is put on a tile by `SummonEnemyToTilesByMainline17` (one tile, unharmful,
// not counted as defeated; a tile that can be built on and walked across, `_tileOptions`). Nothing else is in it; what
// makes Leak Sources appear is in the Leak Marker device (stage-mainline17-devices.js) and in some enemies.
//
// Built so far: the Leak Source and the Leak Marker, the enemies that only react to a Leak Source and the Xenofungus
// that charges a Marker (enemy-leak-features.js). A level with any other chapter 17 enemy (one that makes, seeks or
// removes Leak Sources) is refused until those are built.
import environments from '../../data/arkpedia-environment-native-source.json' with { type: 'json' };

export const MAINLINE17_SYSTEM = 'env_v073_mainline17_ctrl', LEAK_SOURCE = 'enemy_10211_murad';
/** Enemies whose part in the chapter is built: they do nothing until a Leak Source reaches them. */
export const MAINLINE17_ENEMIES = Object.freeze(['enemy_10201_muinf', 'enemy_10201_muinf_2', 'enemy_10202_mubow', 'enemy_10202_mubow_2',
  'enemy_10203_mumag', 'enemy_10203_mumag_2', 'enemy_10204_mudia', 'enemy_10204_mudia_2', 'enemy_10205_mufly', 'enemy_10205_mufly_2',
  'enemy_10206_muveg', 'enemy_10206_muveg_2', 'enemy_10207_mubrut', 'enemy_10207_mubrut_2', 'enemy_10208_mucow', 'enemy_10208_mucow_2',
  'enemy_10209_mubag', 'enemy_10209_mubag_2', 'enemy_10210_muwiz', 'enemy_1590_muama', 'enemy_1591_mutwin', 'enemy_1591_mutwin_2', LEAK_SOURCE]);
/** A supplied Roadblock is an ordinary device: a Leak Source is never put on its tile, and no ray stops at it. */
export const MAINLINE17_CARDS = Object.freeze(['trap_001_crate']);
const LEAK_MARKER = 'trap_329_rift';
const ORDINARY_TILES = ['tile_forbidden', 'tile_start', 'tile_road', 'tile_floor', 'tile_wall', 'tile_end', 'tile_telin', 'tile_telout', 'tile_fence', 'tile_fence_bound', 'tile_hole', 'tile_empty', 'tile_flystart',
  // Active Originium (17-9): an ordinary tile here; no operator can be deployed on it, so the system never picks it.
  'tile_infection'];

export function mainline17NativeReviewed(e = environments) {
  const rows = (e.envSystems?.[MAINLINE17_SYSTEM] ?? []).map(r => r.data), [system, summon] = rows;
  return rows.length === 2 && system?._sideType === 2 && JSON.stringify(system._blackboard.map(x => [x.key, x.value, x.valueStr])) === '[["value",0,""]]'
    && summon?._enemyKey === LEAK_SOURCE && summon._maxTileNum === 1 && summon._unharmful === 1 && summon._alwaysCountAsKilled === 0
    && summon._waitTime === 0 && summon._offset === 0 && summon._motionMode === 1 && Array.isArray(summon._buffsToEnemy) && !summon._buffsToEnemy.length
    // Any buildable type, crossed on foot; no other condition on the tile.
    && JSON.stringify(Object.entries(summon._tileOptions ?? {}).filter(([, v]) => v !== 0 && v !== '').sort()) === '[["advancedBuildableMask",1],["buildableType",3],["modeIndex",-1],["passableMask",1],["tileTypesMask",1]]';
}

/** The level's rune carries only the system's identity. */
export function compileMainline17Rule(rune) {
  const [id, ...rest] = rune?.blackboard ?? [];
  if (!mainline17NativeReviewed() || id?.key !== 'key' || id.valueStr !== MAINLINE17_SYSTEM || id.value !== 0 || rest.length)
    throw Error('Unsupported chapter 17 leak rule');
  return true;
}

/** True when everything in the original level that makes or uses a Leak Source is built: only the reviewed enemies
 * (a wave may send a Leak Source: it stays where its route starts), no device but Leak Markers standing from the
 * start, no supplied card but the Roadblock, no branch, only ordinary tiles.
 * A level whose waves place its own operators (TR-28, the chapter's scripted lesson) is refused: skipped by the owner's
 * decision of 2026-11-30, like the watch-only scenes. */
export function mainline17Supported(level) {
  const insts = [level.predefines, level.hardPredefines].flatMap(x => x?.tokenInsts ?? []);
  const cards = [level.predefines, level.hardPredefines].flatMap(x => x?.tokenCards ?? []);
  const sent = (level.waves ?? []).flatMap(w => (w.fragments ?? []).flatMap(f => (f.actions ?? []).filter(a => ['SPAWN', 0].includes(a.actionType)).map(a => a.key)));
  const ids = new Set([...(level.enemyDbRefs ?? []).map(r => r.id), ...sent]);
  const scripted = (level.waves ?? []).some(w => (w.fragments ?? []).some(f => (f.actions ?? []).some(a => a.actionType === 'ACTIVATE_PREDEFINED')));
  // A hidden Leak Marker that no wave action names never appears (17-13's second one): the stage build leaves it out.
  // One that an action switches on is not built.
  const named = new Set((level.waves ?? []).flatMap(w => (w.fragments ?? []).flatMap(f => (f.actions ?? []).map(a => a.key))));
  return !scripted && insts.every(t => t.inst?.characterKey === LEAK_MARKER && (t.hidden !== true || typeof t.alias === 'string' && !named.has(t.alias))) && cards.every(c => MAINLINE17_CARDS.includes(c.inst?.characterKey) && c.hidden !== true) && !Object.keys(level.branches ?? {}).length
    && [...ids].every(id => MAINLINE17_ENEMIES.includes(id))
    // A Leak Source's own data is the database's: a level that rewrites it is not reviewed.
    && !(level.enemyDbRefs ?? []).some(r => r.id === LEAK_SOURCE && (r.overwrittenData != null || ![0, undefined].includes(r.level)))
    && !(level.mapData?.tiles ?? []).some(t => !ORDINARY_TILES.includes(t.tileKey));
}
