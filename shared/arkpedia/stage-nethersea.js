// SPDX-License-Identifier: GPL-3.0-or-later
// Nethersea Brand (溟痕): the trap_061_creep controller, its sktok_creep tile trigger and the CreepTile prefabs
// (tile_creep / tile_creepf). Evidence: data/arkpedia-nethersea-source.json (tools/arkpedia/extract-nethersea-source.py).
// Review: docs/STAGE-NETHERSEA-REVIEW.md. Runtime: server/sim/content/arkpedia-stage-nethersea.js.
import source from '../../data/arkpedia-nethersea-source.json' with { type: 'json' };

export const BRAND_TILE_KEYS = Object.freeze(['tile_creep', 'tile_creepf']);
export const BRAND_DEVICE = 'trap_061_creep';
const TILE_KEYS = Object.freeze(['mode', 'cooldown', 'block_volume']);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function componentsByPath(n, id) {
  return new Map((n.prefabs[id]?.components ?? []).map(c => [c.pathId, c.data]));
}

function tileReviewed(n, key) {
  const parts = n.tiles?.[key]?.components ?? [];
  const tile = parts.find(c => c.className === 'Torappu.Battle.Tiles.CreepTile')?.data;
  const range = parts.find(c => c.className === 'Torappu.Battle.ConstBoxRange')?.data;
  const dyn = tile?._dynamicBuffs, stop = tile?._stopCreepCharacterOption, opts = tile?._targetOptions;
  return parts.length === 2 && tile?._tileKey === key && range?._rangeId === 'x-5' && tile._creepRange?.m_PathID === parts.find(c => c.data === range).pathId
    && tile._defaultMode === 0 && tile._creepMode === 1 && tile._creepProtectTime === 10 && tile._modeIndex === 0
    && tile._buffs.length === 0 && dyn?.length === 2 && dyn[0].buffs.length === 0 && dyn[1].buffs.length === 1
    && dyn[1].buffs[0].buffKey === 'buff_creep[tile]' && dyn[1].buffs[0].templateKey === 'empty'
    && stop?.targetSide === 1 && stop.targetMotion === 3 && stop.targetCategory === 5 && stop.enableAdvancedOptions === 0
    && opts?.targetSide === 3 && opts.targetMotion === 1 && opts.targetCategory === 1
    && tile._applyToEnemyWhenSwitchMode === 1 && tile._clearBuffsWhenLeft === 1;
}

function deviceReviewed(n) {
  const P = componentsByPath(n, BRAND_DEVICE), root = P.get('-7551447446845484469');
  const flow = P.get('-3389560381666192821')?._config ?? [];
  const aura = (abilityPath, validatorPath, buffKey, templateKey, side, motion) => {
    const a = P.get(abilityPath), v = P.get(validatorPath), b = a?._buffs?.[0];
    return a?._buffs.length === 1 && a._targetValidator?.m_PathID === validatorPath && a._forceRemoveAllBuffsByKey === 0
      && b.buffKey === buffKey && b.templateKey === templateKey && b.maxStackCnt === 1 && b.overrideType === 0
      && b.independentCharacterSource === 0 && b.disableOverride === 0 && b.blackboard.length === 0 && b.triggerInterval === 1
      && same(v?._buffs, ['buff_creep[tile]']) && v._targetOptions.targetSide === side && v._targetOptions.targetMotion === motion
      && v._targetOptions.targetCategory === 1;
  };
  const copies = flow.map(f => [f._source, f._sourceKey, f._target, f._targetTalentKey, f._targetKey, f._type, f._formulaType]);
  return root?._sideType === 2 && root._category === 2 && root._modes.length === 1
    && aura('-8234844932567494069', '2211987273139982923', 'creep_t_1', 'trap_creep_t_1', 2, 3)
    && aura('299128742977049163', '7390611392313528907', 'creep_t_2', 'trap_creep_ep_damage_scale', 1, 1)
    // UnitDataFlowConfig: the device's own skill values are copied into its talents (SKILL -> TALENT, assignment).
    && same(copies, [[1, 'damage', 0, '1', 'damage', 0, 0], [1, 'element_damage', 0, '1', 'element_damage', 0, 0],
      [1, 'ep_damage_scale', 0, '2', 'ep_damage_scale', 0, 0]]);
}

function skillReviewed(n) {
  const S = componentsByPath(n, 'sktok_creep'), sel = S.get('-5183995315001894814');
  const levels = n.skill?.levels ?? [];
  return sel?._filterType === 8 && same(sel._tileOrTokenIdListPreferred, BRAND_TILE_KEYS) && sel._maxNum === 1
    && sel._targetSide === 0 && sel._excludeAllCharacter === 0 && sel._randomBeforeShrink === 0
    && levels.length === 3 && levels.every((l, i) => l.prefabId === 'sktok_creep' && l.skillType === 'AUTO'
      && l.spData.spType === 'INCREASE_WITH_TIME' && l.spData.initSp === 0 && l.spData.increment === 1
      && l.spData.spCost === [12, 12, 24][i]
      && same(l.blackboard.map(b => b.key), ['damage', 'element_damage', 'ep_damage_scale']));
}

function templatesReviewed(n) {
  const t1 = n.templates?.trap_creep_t_1?.eventToActions?.ON_BUFF_TRIGGER ?? [];
  const t2 = n.templates?.trap_creep_ep_damage_scale?.eventToActions?.ON_OUTPUT_MODIFIER ?? [];
  const hit = t1[0], elem = t1[2];
  return hit?._damageType === 'MAGICAL' && hit._damageKey === 'damage' && hit._ignoreForSp === true && hit._isEnvDamage === false
    && elem?._elementDamageType === 'SANITY' && elem._isFixedEpDamage === true && elem._fixedEpDamageKey === 'element_damage'
    && elem._noSource === true && elem._fixedEpDamageScale === ''
    && t2.length === 2 && t2[0].$type.includes('IsElementDamage') && t2[1]._scaleKey === 'ep_damage_scale';
}

let reviewed;
export function netherseaNativeReviewed(n = source) {
  if (n !== source) return BRAND_TILE_KEYS.every(k => tileReviewed(n, k)) && deviceReviewed(n) && skillReviewed(n) && templatesReviewed(n);
  return reviewed ??= netherseaNativeReviewed({ ...source });
}

/** One controller's values: its own skill level's blackboard (UnitDataFlowConfig copies it into the talents). */
export function brandController(instance, n = source) {
  const level = n.skill.levels[instance.mainSkillLvl - 1];
  if (!level || instance.skillIndex !== 0 || instance.overrideSkillBlackboard?.length) throw Error('Unsupported Nethersea Brand controller');
  const bb = Object.fromEntries(level.blackboard.map(b => [b.key, b.value]));
  return { alias: instance.alias ?? null, skillLevel: instance.mainSkillLvl, spCost: level.spData.spCost,
    damage: bb.damage, elementDamage: bb.element_damage, epScale: bb.ep_damage_scale };
}

/** Level tiles and visible controllers. Hidden controllers never spawn unless an action activates them (refused). */
export function compileNethersea(level, geometry, n = source) {
  const tiles = [], width = level.mapData?.map?.[0]?.length ?? 0;
  (level.mapData?.map ?? []).forEach((cells, r) => cells.forEach((index, c) => {
    const t = level.mapData.tiles[index];
    if (!BRAND_TILE_KEYS.includes(t?.tileKey)) return;
    const bb = Object.fromEntries((t.blackboard ?? []).map(x => [x.key, x.value]));
    if (Object.keys(bb).some(k => !TILE_KEYS.includes(k)) || (t.effects ?? []).length)
      throw Error(`Unsupported Nethersea Brand tile parameters: ${Object.keys(bb).join(',')}`);
    const mode = bb.mode ?? 0, cooldown = bb.cooldown ?? 10, blockVolume = bb.block_volume ?? 0;
    if (![0, 1].includes(mode) || !(cooldown >= 0) || !Number.isSafeInteger(blockVolume) || blockVolume < 0)
      throw Error('Invalid Nethersea Brand tile parameters');
    // mapData.map lists rows top to bottom; the compiled board, like every level position, counts from the bottom.
    const row = level.mapData.map.length - 1 - r;
    if (geometry.tileLegend[geometry.tileGrid[row]?.[c]]?.key !== t.tileKey) throw Error('Nethersea Brand tile differs from the board');
    tiles.push({ row, col: c, key: t.tileKey, mode, cooldown, blockVolume });
  }));
  if (!width) throw Error('Missing level map');
  const insts = (level.predefines?.tokenInsts ?? []).filter(p => p.inst?.characterKey === BRAND_DEVICE);
  const actions = (level.waves ?? []).flatMap(w => w.fragments.flatMap(f => f.actions));
  for (const p of insts) if (actions.some(a => a.key && (a.key === p.alias || a.key === BRAND_DEVICE)))
    throw Error('Scheduled Nethersea Brand controller is not implemented');
  for (const p of insts) if (p.inst.level !== 1 || ![0, 'PHASE_0'].includes(p.inst.phase) || p.overrideTalents != null || p.tmplId)
    throw Error('Unsupported Nethersea Brand controller');
  const controllers = insts.filter(p => p.hidden === false).map(p => brandController(p, n));
  // VEC-SP15 places a controller on a map without Brand tiles: its selector never finds a target.
  return tiles.length || controllers.length ? { kind: 'nethersea-brand', tiles, controllers } : null;
}
