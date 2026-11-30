// SPDX-License-Identifier: GPL-3.0-or-later
// Chapter 17's environment system `env_v073_mainline17_ctrl`. Its serialized configuration is one thing: how a Leak
// Source (`enemy_10211_murad`, PRTS 泄漏源) is put on a tile by `SummonEnemyToTilesByMainline17` (one tile, unharmful,
// not counted as defeated). Nothing else is in it; what makes Leak Sources appear is in the enemies and the Leak
// Marker device.
//
// Built so far: the enemies that only react to a Leak Source (enemy-leak-features.js). A level with a Leak Source, a
// Leak Marker or any enemy that makes or seeks one is refused until those are built, so in the levels that pass
// nothing can ever be "affected by a Leak Source" and the system has nothing to do.
import environments from '../../data/arkpedia-environment-native-source.json' with { type: 'json' };

export const MAINLINE17_SYSTEM = 'env_v073_mainline17_ctrl', LEAK_SOURCE = 'enemy_10211_murad';
/** Enemies whose part in the chapter is built: they do nothing until a Leak Source reaches them. */
export const MAINLINE17_ENEMIES = Object.freeze(['enemy_10201_muinf', 'enemy_10201_muinf_2', 'enemy_10202_mubow', 'enemy_10202_mubow_2']);
const ORDINARY_TILES = ['tile_forbidden', 'tile_start', 'tile_road', 'tile_floor', 'tile_wall', 'tile_end', 'tile_telin', 'tile_telout', 'tile_fence', 'tile_fence_bound', 'tile_hole', 'tile_empty'];

export function mainline17NativeReviewed(e = environments) {
  const rows = (e.envSystems?.[MAINLINE17_SYSTEM] ?? []).map(r => r.data), [system, summon] = rows;
  return rows.length === 2 && system?._sideType === 2 && JSON.stringify(system._blackboard.map(x => [x.key, x.value, x.valueStr])) === '[["value",0,""]]'
    && summon?._enemyKey === LEAK_SOURCE && summon._maxTileNum === 1 && summon._unharmful === 1 && summon._alwaysCountAsKilled === 0
    && summon._waitTime === 0 && summon._offset === 0 && summon._motionMode === 1 && Array.isArray(summon._buffsToEnemy) && !summon._buffsToEnemy.length;
}

/** The level's rune carries only the system's identity. */
export function compileMainline17Rule(rune) {
  const [id, ...rest] = rune?.blackboard ?? [];
  if (!mainline17NativeReviewed() || id?.key !== 'key' || id.valueStr !== MAINLINE17_SYSTEM || id.value !== 0 || rest.length)
    throw Error('Unsupported chapter 17 leak rule');
  return true;
}

/** True when nothing in the original level can make or use a Leak Source: only the reviewed enemies, no device, no
 * supplied card, no branch, only ordinary tiles. */
export function mainline17Supported(level) {
  const insts = [level.predefines, level.hardPredefines].flatMap(x => x?.tokenInsts ?? []);
  const cards = [level.predefines, level.hardPredefines].flatMap(x => x?.tokenCards ?? []);
  const ids = new Set([...(level.enemyDbRefs ?? []).map(r => r.id), ...(level.waves ?? []).flatMap(w => (w.fragments ?? []).flatMap(f => (f.actions ?? [])
    .filter(a => ['SPAWN', 0].includes(a.actionType)).map(a => a.key)))]);
  return !insts.length && !cards.length && !Object.keys(level.branches ?? {}).length && [...ids].every(id => MAINLINE17_ENEMIES.includes(id))
    && !(level.mapData?.tiles ?? []).some(t => !ORDINARY_TILES.includes(t.tileKey));
}
