// SPDX-License-Identifier: GPL-3.0-or-later
// Gravity (重力): the Lone Trail (act25side) hidden trap_121_gractrl controller, its sktok_gractrl skill and the Gravity
// Switches (tile_grvtybtn, GravityButtonTile). Evidence: data/arkpedia-gravity-source.json
// (tools/arkpedia/extract-gravity-source.py). Review: docs/STAGE-GRAVITY-REVIEW.md. Runtime:
// server/sim/content/arkpedia-stage-gravity.js.
//  - The controller's facing IS the gravity direction (every consumer reads Map.GetTile(0,0).GetCharacter().direction).
//  - A Switch is pressed by an operator on it whose current Block >= activate_block_cnt (1), else by a WALK enemy of
//    weight >= _activateMass (3). The first held Switch writes its source_direction into the skill's button_signal and
//    turns gravity; the other cannot until it is released. Releasing never turns gravity back.
//  - Three global auras: operators facing with/against gravity +/-25 ASPD (0.25 s); WALK enemies walking with/against it
//    MOVE_SPEED FINAL_SCALER mass factor x move_speed, taken at buff start (0.1 s); the Ristar's gravity fall (0.1 s).
import source from '../../data/arkpedia-gravity-source.json' with { type: 'json' };
import { crossroadsRistarReviewed } from './enemy-ristar-features.js';

export const GRACTRL = 'trap_121_gractrl';
export const GRAVITY_BUTTON = 'tile_grvtybtn';
export const RISTAR_ROAD = 'tile_ristar_road';
export const RISTAR_ROAD_FORBIDDEN = 'tile_ristar_road_forbidden';
export const RISTAR_TILES = Object.freeze([RISTAR_ROAD, RISTAR_ROAD_FORBIDDEN]);
// GravityButtonTile serialized constants (decoded EN prefab; the tile's CN bundle is not cached): _activateMass 3,
// _activateBlockCnt 1, the trap_gractrl_shake life time 3.3 s. See the review.
export const BUTTON_ACTIVATE_MASS = 3;
export const BUTTON_ACTIVATE_BLOCK_CNT = 1;
export const GRAVITY_SHAKE = 3.3;
// The Switch's UniformRandomTrigger interval: tile keys cd_min / cd_max, both 0.1 when absent (every CW level).
export const BUTTON_INTERVAL = .1;
/** Direction enum (SharedConsts): 0 UP, 1 RIGHT, 2 DOWN, 3 LEFT. */
export const DIRECTION_INDEX = Object.freeze(['UP', 'RIGHT', 'DOWN', 'LEFT']);

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const parts = (n, id) => new Map((n.prefabs[id]?.components ?? []).map(c => [c.pathId, c.data]));
const close = (a, b) => Math.abs(a - b) < 1e-6;

function skillReviewed(n) {
  const S = parts(n, 'sktok_gractrl'), group = S.get('1399007594136093674'), passive = S.get('2307260388552295402');
  const ally = S.get('4044437094070961130'), enemy = S.get('7689240782018069482'), ristar = S.get('-2185278945708981270');
  const v = id => S.get(id)?._targetOptions;
  const buffs = a => (a?._buffs ?? []).map(b => [b.buffKey, b.templateKey, b.overrideKey, b.lifeTimeType, Math.round(b.triggerInterval * 100) / 100,
    b.stripBlackboardParamsWithBuffKey, b.blackboard.map(x => [x.key, Math.round(x.value * 100) / 100])]);
  const levels = n.skill?.levels ?? [];
  const bb = l => Object.fromEntries(l.blackboard.map(b => [b.key, b.value]));
  return passive?._hidden === 1 && passive._maxTriggerTime === -1
    && same(group?._abilities?.map(a => a.m_PathID), ['4044437094070961130', '7689240782018069482', '-2185278945708981270'])
    // Allies: same side as the controller, every motion, target-free ones too. Enemies and the Ristar: the other side, WALK.
    && v('4231694893754958826')?.targetSide === 1 && v('4231694893754958826').targetMotion === 3 && v('4231694893754958826').ignoreTargetFree === 1
    && v('5645047540189774826')?.targetSide === 2 && v('5645047540189774826').targetMotion === 1
    && v('-3170451132884565014')?.targetSide === 2 && v('-3170451132884565014').targetMotion === 1
    && [ally, enemy, ristar].every(a => a?._removeBuffWhenAbilityDetached === 1 && a._selfOption === 0)
    && same(buffs(ally), [['gractrl_s_ally[equal]', 'gractrl_s_ally[equal]', '', 2, .25, 1, []], ['gractrl_s_ally[opposite]', 'gractrl_s_ally[opposite]', '', 2, .25, 1, []]])
    && same(buffs(enemy), [['gractrl_s_enemy[equal]', 'gractrl_s_enemy[equal]', '', 2, .1, 1, [['mass0', .9], ['mass1', 1], ['mass2', 1.1], ['mass3', 2], ['mass4', 2.2]]],
      ['gractrl_s_enemy[opposite]', 'gractrl_s_enemy[opposite]', '', 2, .1, 1, [['mass0', 1.5], ['mass1', 1.1], ['mass2', 1], ['mass3', .6], ['mass4', .5]]]])
    && same(buffs(ristar), [['gractrl_s_ristar', 'gractrl_s_ristar', 'gractrl_block', 2, .1, 0, []]])
    && levels.length === 2 && levels.every((l, i) => l.prefabId === 'sktok_gractrl' && l.skillType === 'AUTO' && l.spData.spCost === 0
      && close(bb(l).button_signal, -1) && close(bb(l)['gractrl_s_ally[equal].attack_speed'], 25) && close(bb(l)['gractrl_s_ally[opposite].attack_speed'], -25)
      && close(bb(l)['gractrl_s_enemy[equal].move_speed'], 1.2) && close(bb(l)['gractrl_s_enemy[opposite].move_speed'], .6)
      && close(bb(l)['gractrl_s_enemy[equal].mass_ristar'], [2, .9][i]) && close(bb(l)['gractrl_s_enemy[opposite].mass_ristar'], [.9, 1.5][i]));
}

function templatesReviewed(n) {
  const T = n.templates ?? {};
  const derived = (key, buffKey) => {
    const node = T[key]?.eventToActions?.ON_BUFF_TRIGGER ?? [];
    return JSON.stringify(node).includes(`"buffKey":"${buffKey}"`);
  };
  const ally = key => {
    const s = JSON.stringify(T[key]?.eventToActions ?? {});
    return s.includes('CheckDirection') && s.includes('FinishDerivedBuff');
  };
  const speed = JSON.stringify(T.gractrl_s_speed?.eventToActions ?? {});
  const shake = JSON.stringify(T.trap_gractrl_shake?.eventToActions ?? {});
  const fall = JSON.stringify(T.gractrl_s_ristar?.eventToActions ?? {});
  return ally('gractrl_s_ally[equal]') && ally('gractrl_s_ally[opposite]')
    && derived('gractrl_s_ally[equal]', 'gractrl_s_atk_speed_up') && derived('gractrl_s_ally[opposite]', 'gractrl_s_atk_speed_down')
    && derived('gractrl_s_enemy[equal]', 'gractrl_s_speed_up') && derived('gractrl_s_enemy[opposite]', 'gractrl_s_speed_down')
    // The speed: MOVE_SPEED FINAL_SCALER, the Ristar's mass_ristar or the mass0..mass4 factor by MASS_LEVEL, x move_speed.
    && speed.includes('"_attributeType":"MOVE_SPEED"') && speed.includes('"_formulaType":"FINAL_SCALER"')
    && ['mass_ristar', 'mass0', 'mass4', 'move_speed'].every(k => speed.includes(`"${k}"`))
    // The shake asks for the Ristar's slow start unless the map is the cw-p extra (act25side_extra).
    && shake.includes('act25side_extra') && shake.includes('ristar_slow_start')
    && fall.includes('HasTileAlongDirection') && fall.includes('"_isGravity":true') && fall.includes('RistarMove')
    && RISTAR_TILES.every(k => fall.includes(k));
}

let reviewed;
export function gravityNativeReviewed(n = source) {
  if (n !== source) return skillReviewed(n) && templatesReviewed(n);
  return reviewed ??= gravityNativeReviewed({ ...source });
}

/** The gravity values of one controller skill level (blackboard plus the prefab's mass factors). */
export function gravityValues(skillLevel, n = source) {
  const level = n.skill.levels[skillLevel - 1];
  if (!level) throw Error('Unsupported gravity controller level');
  const bb = Object.fromEntries(level.blackboard.map(b => [b.key, b.value]));
  const S = parts(n, 'sktok_gractrl'), factors = S.get('7689240782018069482')._buffs.map(b => b.blackboard.map(x => x.value));
  return Object.freeze({
    skillLevel,
    allyAspd: Object.freeze({ equal: bb['gractrl_s_ally[equal].attack_speed'], opposite: bb['gractrl_s_ally[opposite].attack_speed'] }),
    moveSpeed: Object.freeze({ equal: bb['gractrl_s_enemy[equal].move_speed'], opposite: bb['gractrl_s_enemy[opposite].move_speed'] }),
    ristar: Object.freeze({ equal: bb['gractrl_s_enemy[equal].mass_ristar'], opposite: bb['gractrl_s_enemy[opposite].mass_ristar'] }),
    mass: Object.freeze({ equal: Object.freeze(factors[0]), opposite: Object.freeze(factors[1]) }),
    allyInterval: .25, enemyInterval: .1, fallInterval: .1,
  });
}

/** Rows of mapData.map run top-down: the level row is H-1-i. */
function tilesByKey(level) {
  const map = level.mapData?.map ?? [], tiles = level.mapData?.tiles ?? [], out = new Map();
  map.forEach((line, i) => line.forEach((idx, col) => {
    const t = tiles[idx]; if (!t) return;
    if (!out.has(t.tileKey)) out.set(t.tileKey, []);
    out.get(t.tileKey).push({ row: map.length - 1 - i, col, tile: t });
  }));
  return out;
}

/**
 * The level's gravity program, or null without a controller. Refused: a scheduled or hidden-then-shown controller, one
 * not at (0,0), other than exactly two Switches (one UP, one DOWN), the cw-p extra (env_006_act25side_extra, steering by
 * clicking road tiles), and any unknown Switch blackboard.
 */
export function compileGravity(level, n = source) {
  const insts = (level.predefines?.tokenInsts ?? []).filter(p => p.inst?.characterKey === GRACTRL);
  if (!insts.length) return null;
  if (insts.length !== 1) throw Error('Several gravity controllers');
  const p = insts[0];
  const actions = (level.waves ?? []).flatMap(w => w.fragments.flatMap(f => f.actions));
  if (actions.some(a => a.key && (a.key === p.alias || a.key === GRACTRL))) throw Error('Scheduled gravity controller is not implemented');
  if (p.position?.row !== 0 || p.position?.col !== 0 || p.inst.level !== 1 || ![0, 'PHASE_0'].includes(p.inst.phase) || p.tmplId
    || p.skillIndex !== 0 || p.overrideSkillBlackboard?.length || p.overrideTalents != null)
    throw Error('Unsupported gravity controller');
  if (!['UP', 'DOWN'].includes(p.direction)) throw Error('Unsupported gravity direction');
  if (JSON.stringify(level.runes ?? []).includes('act25side_extra') || JSON.stringify(level.mapData?.tags ?? []).includes('act25side_extra'))
    throw Error('Lone Trail steering (env_006_act25side_extra) is not implemented');
  const values = gravityValues(p.mainSkillLvl, n);
  // The Ristar's Default mode is reviewed for its level-0 record only (levels 1 and 2 replace its talent list);
  // Crossroads' Ristar pushes (enemy-ristar-features.js CROSSROADS_RISTAR) need their pinned review.
  const refs = level.enemyDbRefs ?? [];
  if (refs.some(r => r.id === 'enemy_1334_ristar' && (r.level !== 0 || r.overwrittenData?.talentBlackboard != null)))
    throw Error('Planetary Debris other than level 0 is not implemented');
  if (refs.some(r => /^enemy_1331_cbsisy/.test(r.id)) && (level.mapData?.tiles ?? []).some(t => RISTAR_TILES.includes(t.tileKey))
    && !crossroadsRistarReviewed()) throw Error('Crossroads pushing Planetary Debris is not reviewed');
  const byKey = tilesByKey(level);
  const buttons = (byKey.get(GRAVITY_BUTTON) ?? []).map(({ row, col, tile }) => {
    const bb = Object.fromEntries((tile.blackboard ?? []).map(b => [b.key, b.value]));
    // cd_min / cd_max would make the trigger interval random; no CW level sets them.
    if (Object.keys(bb).some(k => !['source_direction', 'activate_block_cnt'].includes(k))) throw Error('Unsupported Gravity Switch blackboard');
    const dir = DIRECTION_INDEX[bb.source_direction ?? 0];
    const blockCnt = bb.activate_block_cnt ?? BUTTON_ACTIVATE_BLOCK_CNT;
    if (!['UP', 'DOWN'].includes(dir) || !Number.isSafeInteger(blockCnt) || blockCnt < 0) throw Error('Unsupported Gravity Switch');
    return Object.freeze({ row, col, dir, blockCnt });
  });
  if (buttons.length !== 2 || new Set(buttons.map(b => b.dir)).size !== 2) throw Error('Unsupported Gravity Switch layout');
  const roads = RISTAR_TILES.flatMap(key => (byKey.get(key) ?? []).map(({ row, col }) => Object.freeze({ row, col, key })));
  return Object.freeze({ kind: 'gravity', direction: p.direction, values, buttons: Object.freeze(buttons), roads: Object.freeze(roads),
    activateMass: BUTTON_ACTIVATE_MASS, buttonInterval: BUTTON_INTERVAL, shake: GRAVITY_SHAKE });
}
