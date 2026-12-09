// SPDX-License-Identifier: GPL-3.0-or-later
// 15-2 (Bearer of the Sword): Theresis `trap_228_mptxs` and the Shadows of the Lord `trap_761_skzthx`, reviewed from
// their pinned prefabs, skill, projectiles, templates and table records (data/arkpedia-sword-bearer-native-source.json,
// tools/arkpedia/extract-sword-bearer-native.py); clip clocks from data/arkpedia-theresis-device-animations.json and
// data/arkpedia-lord-shadow-animations.json. Runtime: server/sim/content/arkpedia-stage-sword-bearer.js.
//
// Theresis (ally side; the level places her hidden and its first action switches her on by her key):
// - 10000 HP, ATK 900, DEF 2400, block 0, attack interval 22 s. Talent 1: disarmed (flag 18) for `duration` 22 s.
// - Ability0: `trap_mptxs_shield` and `trap_mptxs_shield_effect` cancel every modifier (UNHURTABLE); one whose source
//   holds `enemy_mpascl_mark` (Ascalon) only shows a hit effect first. `trap_mptxs_mark` (template empty, UNDEADABLE).
//   So nothing harms her.
// - Ability1: a GlobalAura on the Shadows (`_targetId` trap_761_skzthx): `trap_mptxs_mark` (INVINCIBLE), which once,
//   1.5 s after they appear, switches them to the players' side and triggers their ability `Hack`.
// - Ability2: a GlobalAura on the enemy side's ground units: `trap_mptxs_aura`. Before a modifier applies, a unit
//   without `enemy_mpascl_mark` whose attacker holds `trap_mptxs_mark` (Theresis or a Shadow) is killed
//   (InstantKill). So her and the Shadows' sword-qi kills every enemy it reaches except Ascalon.
// - Attack: C1_Attack, a RangedAttack with her own selector (always a target) that, at the clip's attack event, fires
//   `projectile_trap_mptxs`: from her, straight right (const direction RIGHT) at 10 tiles/s for 10 s, radius 0.5,
//   through everything (no stop at a hit), hitting each enemy-side unit, ground or air, once; ATK x1 Physical.
// - Skill `sktok_mptxs_1` (MANUAL; SP 1 per hit taken, cost 13, start 0; duration 10): at the cast start it runs
//   MoveNextLevelBranch on `summon_trap` (the four Shadows appear). A ThreePartChanneling C1_Skill_1_Begin / Loop / End
//   with `_timeMode` 3 over the skill's duration; the same projectile, carrying `trap_mptxs_s` (it finishes Ascalon's
//   `enemy_mpascl_shield`), at the End clip's attack event.
// Shadows of the Lord (enemy side until their mark switches them; invincible):
// - 12000 HP, ATK 1500. Passive: BLOCK_FREE; from its facing, `enemy_skztxs_hack[dir]` picks the one of four Hack
//   attacks that fires `projectile_enemy_skztxs_s_<dir>` (the same geometry as Theresis's, in that direction).
// - Hack (talent 1): ATK x`atk_scale` (1.5) Physical; a ThreePartChanneling Skill_1_Begin / Loop / End over `duration`.
// - `trap_skzthx_life` (suicide_after_buff[sp_show]): after `live_duration` it withdraws.
// - 15-2's rune `char_talent_blackb_assign` sets talent 1's `duration` 8.5 and `live_duration` 10 (the records' 9 and
//   250): the channel ends as the Shadow leaves, 10 s after it appeared, as Theresis's skill ends.
// Readings [inference]:
// - `_timeMode` 3 fits Begin, Loop and End into the duration: the End clip starts at duration - End, and the sword-qi
//   leaves at its attack event. Theresis's skill slash: 10 - 4.167 + 1.9 = 7.73 s after the cast; a Shadow's:
//   1.5 + 8.5 - 4.167 + 1.9 = 7.73 s after it appears, at the same moment (PRTS: "与特雷西斯……同时向前砍出剑气").
// - SP: each hit Ascalon lands on her counts, though her shield cancels its damage (13 hits fill the 13 SP).
// - Her attack: the first starts when the disarm ends (22 s after she appears), then every 22 s; none starts while
//   the skill runs.
// - `trap_mptxs_s` goes on before the hit's damage: Ascalon's shield finishes, then the hit meets her mark.
import native from '../../data/arkpedia-sword-bearer-native-source.json' with { type: 'json' };
import theresisClips from '../../data/arkpedia-theresis-device-animations.json' with { type: 'json' };
import shadowClips from '../../data/arkpedia-lord-shadow-animations.json' with { type: 'json' };

import { LORD_SHADOW, SWORD_BEARER_RUNE, compileSwordBearerRule } from './stage-sword-bearer-rule.js';

export { LORD_SHADOW, SWORD_BEARER_RUNE, compileSwordBearerRule };
export const THERESIS = 'trap_228_mptxs', SWORD_BEARER_SKILL = 'sktok_mptxs_1';
export const SWORD_BEARER_BRANCH = 'summon_trap';
export const THERESIS_MARK = 'trap_mptxs_mark', ASCALON_MARK = 'enemy_mpascl_mark', ASCALON_SHIELD = 'enemy_mpascl_shield';
const f32 = Math.fround;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const type = a => a?.$type?.split('+')[1]?.split(',')[0] ?? a?.$type;
const types = list => (list ?? []).map(type).join();
const near = (a, b) => Math.abs(a - b) < 1e-3;

function prefab(e, key) {
  const rows = e.prefabs?.[key]?.components ?? [];
  return {
    rows,
    at: (path, field) => rows.filter(c => c.path === `${key}${path}` && (!field || field in c.data)).map(c => c.data),
    one: (path, field) => { const found = rows.filter(c => c.path === `${key}${path}` && (!field || field in c.data)); return found.length === 1 ? found[0].data : null; },
    byId: ref => rows.find(c => c.pathId === String(ref?.m_PathID))?.data ?? null,
  };
}
const buffRow = b => [b.buffKey, b.templateKey, b.lifeTimeType, b.attributes?.abnormalFlags, b.durationKey];
/** The sword-qi: straight in `direction` (0 up, 1 right, 2 down, 3 left), 10 tiles/s for 10 s, radius 0.5, piercing,
 * each enemy-side unit (ground or air) once. */
function swordQiReviewed(e, key, direction) {
  const p = prefab(e, key), [life] = p.at('', '_lifeTime'), [move] = p.at('', '_speed'), [hit] = p.at('', '_targetOptions');
  const [circle] = p.rows.filter(c => c.type === 'CircleCollider2D').map(c => c.data);
  return life?._lifeTime === 10 && life._lifeTimeType === 1 && life._hitNumType === 2 && life._maxHitNum === 1 && life._canHitSameTargetMultipleTimes === 0
    && life._stopAfterMaxHit === 0 && life._stopAfterFirstHit === 0
    && move?._speed === 10 && move._useConstDirection === 1 && move._constDirection === direction && move._moveType === 4
    && hit?._targetOptions?.targetSide === 2 && hit._targetOptions.targetMotion === 3 && hit._goThroughWall === 1
    && circle?.m_Radius === .5;
}

export function swordBearerNativeReviewed(e = native, clocks = [theresisClips, shadowClips]) {
  const t = prefab(e, THERESIS), s = prefab(e, LORD_SHADOW), k = prefab(e, SWORD_BEARER_SKILL), T = key => e.templates?.[key]?.eventToActions;
  const root = t.rows[0]?.data, attacks = [...t.at('/Modes/Default/Body/Combat', '_projectileKey'), ...t.at('/Modes/Default/Body/Attack', '_projectileKey')];
  const talent = t.at('/Others/Direction/Talents/1', '_buffs')[0]?._buffs ?? [];
  const self = t.at('/Others/Direction/CommonAbilities/Ability0', '_buffs')[0]?._buffs ?? [];
  const markAura = t.at('/Others/Direction/CommonAbilities/Ability1', '_buffs')[0], markTarget = t.byId(markAura?._targetValidator);
  const killAura = t.at('/Others/Direction/CommonAbilities/Ability2', '_buffs')[0], killTarget = t.byId(killAura?._targetValidator);
  const mark = markAura?._buffs?.[0];
  const shield = T('trap_mptxs_shield')?.ON_BEFORE_APPLYING_MODIFIER, effect = T('trap_mptxs_shield_effect')?.ON_BEFORE_APPLYING_MODIFIER;
  const aura = T('trap_mptxs_aura')?.ON_BEFORE_APPLYING_MODIFIER, markRun = T('trap_mptxs_mark')?.ON_BUFF_TRIGGER, finish = T('trap_mptxs_s')?.ON_BUFF_START;
  const sRoot = s.rows[0]?.data, hack = s.one('/Others/Direction/Talents/1', '_abilities'), life = s.at('/Others/Direction/Talents/1', '_buffs')[0]?._buffs ?? [];
  const passive = s.at('/Others/Direction/CommonAbilities/Ability0', '_buffs')[0]?._buffs ?? [];
  const dirs = ['Up', 'Right', 'Down', 'Left'];
  const hackAttacks = dirs.map(d => s.one(`/Others/Direction/Talents/1/${d}Attack`, '_projectileKey'));
  const hackSelectors = dirs.map(d => s.one(`/Others/Direction/Talents/1/${d}Attack/Selector`, '_buffKeys'));
  const hackChannels = dirs.map(d => s.one(`/Others/Direction/Talents/1/${d}Attack`, '_default'));
  const skillAttack = k.rows.find(c => '_projectileKey' in c.data)?.data, skillChannel = k.rows.find(c => '_default' in c.data)?.data;
  const skillBranch = k.rows.find(c => '_runActionOnEvent' in c.data)?.data;
  const branchRun = skillBranch ? JSON.parse(skillBranch._actions?.SerializedState ?? '[]') : [];
  const rec = e.devices?.[THERESIS], sRec = e.devices?.[LORD_SHADOW], frame = rec?.phases?.[0]?.attributesKeyFrames?.[0]?.data;
  const sFrame = sRec?.phases?.[0]?.attributesKeyFrames?.[0]?.data, level = e.skills?.[SWORD_BEARER_SKILL]?.levels;
  const bb = list => (list ?? []).map(x => [x.key, x.value, x.valueStr]);
  const [tc, sc] = clocks.map((c, i) => c?.enemies?.[[THERESIS, LORD_SHADOW][i]]);
  return root?._sideType === 1 && sRoot?._sideType === 2
    && attacks.length === 2 && attacks.every(a => a._projectileKey === 'projectile_trap_mptxs' && a._animKey === 'Attack' && a._waitForAttackEvent === 1
      && a._atkScale === 1 && a._damageType === 1 && a._timeMode === 0 && !a._activeBuffs.length)
    && same(talent.map(buffRow), [['trap_mptxs_init_disarmed', 'empty', 1, [18], 'duration']])
    && same(self.map(buffRow), [['trap_mptxs_shield', 'trap_mptxs_shield', 2, [], 'duration'], [THERESIS_MARK, 'empty', 2, [6], 'duration'],
      ['trap_mptxs_shield_effect', 'trap_mptxs_shield_effect', 2, [], 'duration']])
    && same(markAura?._buffs?.map(buffRow), [[THERESIS_MARK, THERESIS_MARK, 2, [5], 'duration']]) && markTarget?._targetId === LORD_SHADOW
    && mark.triggerLifeType === 1 && mark.triggerCnt === 1 && mark.firstTriggerInterval === f32(1.5) && mark.waitFirstTriggerInterval === 1
    && same(killAura?._buffs?.map(buffRow), [['trap_mptxs_aura', 'trap_mptxs_aura', 2, [], 'duration']])
    && killTarget?._targetOptions?.targetSide === 2 && killTarget._targetOptions.targetMotion === 1
    && types(shield) === 'CheckContainsBuff,IfNot,CancelModifier' && shield[0]._targetType === 'MODIFIER_SOURCE' && same(shield[0]._buffKeys, [ASCALON_MARK])
    && shield[2]._reason === 'UNHURTABLE'
    && types(effect) === 'CheckContainsBuff,IfElse,AlwaysNext,CancelModifier,FinishBuffsById' && effect[0]._targetType === 'MODIFIER_SOURCE'
    && same(effect[0]._buffKeys, [ASCALON_MARK]) && effect[3]._reason === 'UNHURTABLE'
    && types(aura) === 'CheckContainsBuff,IfNot,CheckContainsBuff,InstantKill' && aura[0]._targetType === 'BUFF_OWNER' && same(aura[0]._buffKeys, [ASCALON_MARK])
    && aura[2]._targetType === 'SOURCE' && same(aura[2]._buffKeys, [THERESIS_MARK]) && aura[3]._targetType === 'BUFF_OWNER'
    && types(markRun) === 'SwitchSide,TriggerAbility' && markRun[0]._sideType === 'ALLY' && markRun[1]._abilityName === 'Hack'
    && types(finish) === 'FinishBuffsById' && finish[0]._buffKey === ASCALON_SHIELD && finish[0]._targetType === 'BUFF_OWNER'
    && hack?._metadata?.namedAsAlias === 'Hack' && hack._abilities?.length === 4
    && hackAttacks.every((a, i) => a?._projectileKey === `projectile_enemy_skztxs_s_${dirs[i].toLowerCase()}` && a._timeMode === 3 && a._waitForAttackEvent === 1
      && a._atkScaleKey === 'atk_scale' && a._cooldownKey === 'duration' && a._damageType === 1 && !a._activeBuffs.length)
    && hackSelectors.every((c, i) => same(c?._buffKeys, [`enemy_skztxs_hack[${dirs[i].toLowerCase()}]`]))
    && hackChannels.every(c => same(c?._default, { beginAnim: 'Skill_1_Begin', loopAnim: 'Skill_1_Loop', endAnim: 'Skill_1_End' }))
    && same(life.map(buffRow), [['trap_skzthx_life', 'suicide_after_buff[sp_show]', 1, [], 'live_duration']])
    && same(passive.map(buffRow), [['trap_skzthx_passive', 'trap_skzthx_passive', 2, [3], 'duration']])
    && types(T('suicide_after_buff[sp_show]')?.ON_BUFF_FINISH) === 'Withdraw'
    && swordQiReviewed(e, 'projectile_trap_mptxs', 1) && dirs.every((d, i) => swordQiReviewed(e, `projectile_enemy_skztxs_s_${d.toLowerCase()}`, i))
    && skillAttack?._projectileKey === 'projectile_trap_mptxs' && skillAttack._timeMode === 3 && skillAttack._waitForAttackEvent === 1
    && skillAttack._atkScale === 1 && skillAttack._damageType === 1 && same(skillAttack._activeBuffs.map(b => [b.buffKey, b.templateKey]), [['trap_mptxs_s', 'trap_mptxs_s']])
    && same(skillChannel?._default, { beginAnim: 'C1_Skill_1_Begin', loopAnim: 'C1_Skill_1_Loop', endAnim: 'C1_Skill_1_End' })
    && skillBranch._runActionOnEvent === 2 && types(branchRun) === 'MoveNextLevelBranch' && branchRun[0]._branchId === SWORD_BEARER_BRANCH && branchRun[0]._isLoop === false
    && rec?.name === '特雷西斯' && rec.profession === 'TRAP' && same(rec.skills.map(x => x.skillId), [SWORD_BEARER_SKILL])
    && same([frame?.maxHp, frame?.atk, frame?.def, frame?.magicResistance, frame?.blockCnt, frame?.baseAttackTime], [10000, 900, 2400, 60, 0, 22])
    && same(bb(rec.talents?.[0]?.candidates?.[0]?.blackboard), [['duration', 22, null]])
    && sRec?.profession === 'TRAP' && !sRec.skills.length && same([sFrame?.maxHp, sFrame?.atk, sFrame?.def, sFrame?.blockCnt], [12000, 1500, 0, 0])
    && same(bb(sRec.talents?.[0]?.candidates?.[0]?.blackboard), [['atk_scale', 1.5, null], ['duration', 9, null], ['live_duration', 250, null]])
    && level?.length === 1 && level[0].skillType === 'MANUAL' && level[0].spData.spType === 'INCREASE_WHEN_TAKEN_DAMAGE' && level[0].spData.spCost === 13
    && level[0].spData.initSp === 0 && level[0].spData.increment === 1 && level[0].duration === 10 && !level[0].blackboard.length
    && near(tc?.durations?.C1_Attack, 5.5) && near(tc.events.C1_Attack?.[0]?.time, 3.2333) && near(tc.durations.C1_Skill_1_End, 4.1667)
    && near(tc.events.C1_Skill_1_End?.[0]?.time, 1.9) && near(sc?.durations?.Skill_1_End, 4.1667) && near(sc.events.Skill_1_End?.[0]?.time, 1.9);
}

/** A device's numbers at level 1 (the level places both at level 1, skill level 1). */
export function swordBearerDefinition(key, instance) {
  if (!swordBearerNativeReviewed() || instance?.level !== 1 || instance.skillLevel !== 1) throw Error(`Unsupported sword-bearer device: ${key}`);
  const t = theresisClips.enemies[THERESIS], s = shadowClips.enemies[LORD_SHADOW];
  const qi = { speed: 10, lifetime: 10, radius: .5 };
  if (key === THERESIS) {
    const frame = native.devices[THERESIS].phases[0].attributesKeyFrames[0].data, level = native.skills[SWORD_BEARER_SKILL].levels[0];
    return { hp: frame.maxHp, atk: frame.atk, def: frame.def, res: frame.magicResistance, block: frame.blockCnt, interval: frame.baseAttackTime,
      disarmed: native.devices[THERESIS].talents[0].candidates[0].blackboard[0].value,
      attack: { clip: 'C1_Attack', duration: t.durations.C1_Attack, release: t.events.C1_Attack[0].time, scale: 1 },
      skill: { spCost: level.spData.spCost, initSp: level.spData.initSp, duration: level.duration, scale: 1,
        clips: ['C1_Skill_1_Begin', 'C1_Skill_1_Loop', 'C1_Skill_1_End'], end: t.durations.C1_Skill_1_End, release: t.events.C1_Skill_1_End[0].time },
      qi: { ...qi, direction: 'RIGHT' } };
  }
  if (key === LORD_SHADOW) {
    const frame = native.devices[LORD_SHADOW].phases[0].attributesKeyFrames[0].data;
    const bb = Object.fromEntries(native.devices[LORD_SHADOW].talents[0].candidates[0].blackboard.map(x => [x.key, x.value]));
    return { hp: frame.maxHp, atk: frame.atk, block: frame.blockCnt, scale: bb.atk_scale, duration: bb.duration, liveDuration: bb.live_duration,
      markDelay: 1.5, clips: ['Skill_1_Begin', 'Skill_1_Loop', 'Skill_1_End'], end: s.durations.Skill_1_End, release: s.events.Skill_1_End[0].time, qi };
  }
  throw Error(`Unsupported sword-bearer device: ${key}`);
}
