// SPDX-License-Identifier: GPL-3.0-or-later
// 14-22 "When Sorrow Blooms" (level_main_14-20): Theresia `enemy_3007_lrssia` and Amiya `enemy_3008_lramiy`, reviewed
// from their pinned prefabs, templates and projectiles (data/arkpedia-enemy-native-abilities.json) and their clip clocks
// (data/arkpedia-sorrow-blooms-animations.json). Runtime: server/sim/content/arkpedia-enemy-sorrow.js (kinds
// sorrowTheresia, sorrowAmiya). Review: docs/STAGE-SORROW-BLOOMS-REVIEW.md.
//
// Theresia: four modes (Default, s1, s2, switch2s2). She never attacks (every mode's attack is an EmptyActiveAbility on
// a NeverTrigger) and holds `enemy_lrssia[mark]` (Immune), which Amiya's selectors look for.
// - Default: switch2s1 (EnemySkill, first after `initCooldown`, once): C2_Revive_Start for 1.33 s; at its end
//   `enemy_lrssia[switchMode]` switches her to mode 3 (switch2s2).
// - switch2s2: its passive finishes at once and casts Animation directly: a channel of `Animation.revive_duration_p1`
//   (5 s); at its end `enemy_lrssia[switchMode][2]` (0.1 s), whose finish switches her to mode 1 (s1).
// - s1: on entry AOE (`enemy_lrssia[AOE]`): Pure `AOE.value` to every other unit within 99 tiles, both sides, each also
//   getting `enemy_lrssia[knock_back]` (a push of `AOE.force`, only for enemy-side units) and move speed
//   `AOE.move_speed` for `AOE.move_speed_duration`.
//   Skills (each once, only while s1 is active):
//   - summonShield: C2_Skill_1 in a 2 s cast; at its attack event `enemy_lrssia[summon_shield]` raises ring 1 at once and
//     rings 2-4 0.3, 0.6 and 0.9 s later (ProjectileShieldP1_1..4).
//   - cancelShield: C2_Skill_3 in a 2 s cast; nothing else (its BuffToOwner carries no buff).
//   - summonShield_2: after a 1 s pre-delay `enemy_lrssia[summon_shield][2]` casts ProjectileShieldP1_5 at once and every
//     0.6 s while fewer than `max_time` have been cast.
//   - Each ring: `projectile_count_each_trigger` motes evenly spaced on a circle of `radius` around her, turning at
//     `dynamic_spd` deg/s (rings 1 and 3 counter-clockwise, 2 and 4 clockwise), for `projectile_life_time`. A mote (0.2
//     collider) that touches a unit of either side deals ATK x1 Arts, pushes it (`force`, enemy side only) and sets its
//     move speed `move_speed` for `move_speed_duration`; it is then spent for `cooldown`.
//   - ProjectileShieldP1_5: one mote (0.1 collider) circles her at `radius`, `dynamic_spd` deg/s, for `times` seconds,
//     then flies at Amiya (SelectAmiy) at 1.6 tiles/s and stops at the first unit it touches, with the same effects.
// - Reborn (RebornTalent, once): her first defeat casts RebornP2 (C3_Revive, `RebornP2.revive_duration_p2`, 5 s) into
//   mode 2 (s2), where `enemy_lrssia[p3_invincable]` makes her INVINCIBLE.
//
// Amiya: no attack (her MeleeAttack never triggers). Passive: `enemy_lramiy[mark]` (BLOCK_FREE: not blockable),
// `enemy_lramiy[block_spw_dmg]` (every damage to an enemy-side target, i.e. to her, is cancelled), visuals.
// - Heal (first after `initCooldown`, then every `cooldown`): the Attack clip; at its attack event (0.7 s) ATK x1 to one
//   unit of either side that does not hold Theresia's mark.
// - CaptureLrssia (SelectorTrigger: Theresia within `range_radius`): a 13 s channel. At its start Theresia gets
//   `enemy_lramia[capture]`, which has no end of its own (lifeTimeType 2; its 7.333 s are not used): every 1 s, unless
//   she holds p3_invincable, Pure `value` (no source). At its
//   end Amiya gets `enemy_lramiy[win]` for `win` (3 s); when that finishes the game is won (FinishGame WIN).
import SORROW_CLOCKS from '../../data/arkpedia-sorrow-blooms-animations.json' with { type: 'json' };

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const type = a => a?.$type?.split('+')[1]?.split(',')[0] ?? a?.$type;
const types = list => (list ?? []).map(type).join();
const f32 = Math.fround;

export const THERESIA = 'enemy_3007_lrssia', AMIYA = 'enemy_3008_lramiy';
export const isTheresia = r => r?.prefabKey === THERESIA && r.key === THERESIA;
export const isSorrowAmiya = r => r?.prefabKey === AMIYA && r.key === AMIYA;
export const isSorrow = r => isTheresia(r) || isSorrowAmiya(r);
const RINGS = ['ProjectileShieldP1_1', 'ProjectileShieldP1_2', 'ProjectileShieldP1_3', 'ProjectileShieldP1_4'];
const BURST = 'ProjectileShieldP1_5';
const THERESIA_STATS = { maxHp: 20000, atk: 1500, def: 2000, res: 80, moveSpeed: .8, motion: 'WALK', blockCnt: 1, massLevel: 3 };
const THERESIA_BB = {
  'Animation.revive_duration_p1': 5, 'AOE.value': 1000, 'AOE.force': 5, 'AOE.move_speed': -1, 'AOE.move_speed_duration': 1.5,
  'RebornP2.revive_duration_p2': 5, 'Reborn.duration': 5,
  ...Object.fromEntries(RINGS.flatMap((g, i) => [[`${g}.projectile_count_each_trigger`, 5], [`${g}.dynamic_spd`, 80],
    [`${g}.cooldown`, i === 1 ? 22 : 20], [`${g}.projectile_life_time`, [13.4, 12.8, 12.2, 11.5][i]], [`${g}.force`, 1],
    [`${g}.move_speed`, -.8], [`${g}.move_speed_duration`, .5]])),
  [`${BURST}.dynamic_spd`]: 60, [`${BURST}.times`]: 5, [`${BURST}.force`]: 1, [`${BURST}.move_speed`]: -.95, [`${BURST}.move_speed_duration`]: 1,
  ...Object.fromEntries([...RINGS, BURST].map((g, i) => [`${g}.radius`, i + 1])),
};
const THERESIA_SKILLS = [['switch2s1', 5, {}], ['summonShield', 5, {}], ['cancelShield', 17.5, {}], ['summonShield_2', 20, { max_time: 15 }]]
  .map(([prefabKey, initCooldown, bb]) => ({ prefabKey, priority: 0, cooldown: 9999, initCooldown, spCost: 0, bb, bbStr: {} }));
const AMIYA_STATS = { maxHp: 20000, atk: 1500, def: 2000, res: 80, moveSpeed: .3, motion: 'FLY', blockCnt: 1, massLevel: 5 };
const AMIYA_SKILLS = [
  { prefabKey: 'Heal', priority: 10, cooldown: 9999, initCooldown: 13, spCost: 0, bb: {}, bbStr: {} },
  { prefabKey: 'CaptureLrssia', priority: 0, cooldown: 0, initCooldown: 0, spCost: 0, bb: { range_radius: 1.2, win: 3, value: 1000 }, bbStr: {} },
];

function statsOk(r, want) {
  return Object.entries(want).every(([k, v]) => r.stats?.[k] === v) && r.notCountInTotal === true && !r.abilities?.length
    && Object.keys(r.talents?.bbStr ?? {}).length === 0;
}
// The components of one GameObject (indexed by its name, plus the referenced siblings).
function objectOf(n, name) {
  const xs = n?.[name] ?? [];
  return [...new Set([...xs, ...xs.flatMap(c => n.$siblings(c))])];
}
const withField = (list, field) => list.filter(c => field in c);
const buffRow = b => [b.buffKey, b.templateKey, b.lifeTimeType, b.durationKey, f32(b.lifeTime ?? 0)];
// EnemySkill wrapper on an AlwaysTrigger, once (`_maxTriggerTime` 1), only while its mode is active when `parent`.
function onceWrapper(n, list, parent) {
  const [w] = withField(list, '_familyMask'), trigger = n.$ref(w?._trigger);
  return w?._familyMask === 3 && w._maxTriggerTime === 1 && w._checkParentActive === (parent ? 1 : 0) && w._castLikeAttack === 0
    && !!trigger && Object.keys(trigger).every(k => k.startsWith('m_'));
}
function cast(list, anim, duration, { attackEvent = false, preDelay = 0, timeMode = 2 } = {}) {
  const [c] = withField(list, '_animKey');
  return c?._animKey === anim && c._cooldown === f32(duration) && c._cooldownKey === 'duration' && c._preDelay === f32(preDelay)
    && c._waitForAttackEvent === (attackEvent ? 1 : 0) && c._timeMode === timeMode && c._allowNoTarget === 1 && c._affectedBySlowDown === 0;
}
function toOwner(list, event) {
  const rows = withField(list, '_runActionOnEvent');
  return rows.length === 1 && rows[0]._runActionOnEvent === event ? rows[0]._buffs ?? [] : null;
}
function ringNative(n, g, i) {
  const list = objectOf(n, g), [a] = withField(list, '_projectileKey'), self = n.$ref(a?._selector);
  const reverse = i % 2 === 1, key = g === BURST ? 'projectile_enemy_lrssia_p1_2' : reverse ? 'projectile_enemy_lrssia_p1_1_reverse' : 'projectile_enemy_lrssia_p1_1';
  const buffs = (a?._activeBuffs ?? []).map(b => [b.buffKey, b.templateKey, b.lifeTimeType, b.durationKey,
    (b.attributes?.attributeModifiers ?? []).map(m => [m.attributeType, m.formulaItem, m.loadFromBlackboard])]);
  return a?._projectileKey === key && a._radiusKey === 'radius' && a._initCountKey === 'projectile_count_each_trigger'
    && a._initCount === (g === BURST ? 1 : 6) && a._damageType === 2 && a._atkScale === 1 && a._atkScaleKey === 'atk_scale'
    && a._preDelay === 0 && a._timeMode === 2 && a._selectTargetSource === 2 && a._metadata?.namedAsAlias === g
    && !!self && Object.keys(self).every(k => k.startsWith('m_')) && same(toOwner(list, 2), [])
    && same(buffs, [['enemy_lrssia[knock_back]', 'enemy_lrssia[knock_back]', 0, '', []],
      ['enemy_lrssia[move_speed]', 'empty', 1, 'move_speed_duration', [[6, 0, 1]]]]);
}
// The shield and burst motes: their collider, lifetime, hit rule, and movement.
function motesNative(n) {
  const proj = key => n.$projectile(key);
  const orbit = (key, clockwise) => {
    const p = proj(key), mv = p.find(c => '_aroundSpeed' in c), main = p.find(c => '_getLifeTimeFromBB' in c), col = p.find(c => 'm_Radius' in c);
    const hit = p.find(c => '_targetOptions' in c)?._targetOptions;
    return mv?._clockwise === (clockwise ? 1 : 0) && mv._rotateAndMoving === 0 && main?._getLifeTimeFromBB === 1 && main._lifeTimeType === 1
      && main._maxHitNum === 1 && main._hitNumType === 2 && main._stopAfterFirstHit === 0 && col?.m_Radius === f32(.2)
      && hit?.targetSide === 3 && hit.ignoreTargetSide === 1 && hit.targetMotion === 3;
  };
  const burst = proj('projectile_enemy_lrssia_p1_2'), sw = burst.find(c => '_periodTimeBBKeys' in c);
  const fly = burst.find(c => '_speed' in c), circle = burst.find(c => '_aroundSpeed' in c), main = burst.find(c => '_stopAfterFirstHit' in c);
  return orbit('projectile_enemy_lrssia_p1_1', false) && orbit('projectile_enemy_lrssia_p1_1_reverse', true)
    && same(sw?._abilityNames, ['', 'SelectAmiy']) && same(sw._periodTimeBBKeys, ['times']) && sw._switchWhenNearTarget === 0
    && circle?._clockwise === 0 && fly?._moveType === 1 && fly._speed === f32(1.6) && fly._delayToStart === 0
    && main?._stopAfterFirstHit === 1 && main._alwaysHitTraceTargetInTheEnd === 1 && main._maxHitNum === 1
    && burst.find(c => 'm_Radius' in c)?.m_Radius === f32(.1);
}
function theresiaTemplates(n) {
  const T = k => n.$template(k)?.eventToActions;
  const aoe = T('enemy_lrssia[AOE]')?.ON_BUFF_START, dmg = aoe?.[1], kb = T('enemy_lrssia[knock_back]')?.ON_BUFF_START;
  const sum = T('enemy_lrssia[summon_shield]')?.ON_BUFF_START, later = (sum ?? []).slice(1).map(x => [x._buff?.templateKey, f32(x._buff?.lifeTime ?? 0),
    x._buff?.blackboard?.[0]?.valueStr]);
  const s2 = T('enemy_lrssia[summon_shield][2]'), check = s2?.ON_BUFF_TRIGGER?.[0];
  return types(aoe) === 'CreateEffect,AOEDamage' && dmg._damageType === 'PURE' && dmg._useDamageFromBB === true && dmg._damageKey === 'value'
    && dmg._radius === 99 && dmg._excludeTarget === true && dmg._targetOptions?.targetSide === 'BOTH_ALLY_AND_ENEMY'
    && same(dmg._buffs?.map(b => [b.templateKey, b.durationKey ?? null]), [['enemy_lrssia[knock_back]', null], ['empty', 'move_speed_duration']])
    && types(kb) === 'IfTargetSide,Knockback' && kb[0]._sideMask === 'ENEMY' && kb[1]._decreaseForceLevelWhenNotInDirection === 2
    && types(sum) === 'TriggerAbility,CreateBuff,CreateBuff,CreateBuff' && sum[0]._abilityName === 'ProjectileShieldP1_1'
    && same(later, [['enemy_lrssia[summon_shield][3]', f32(.3), 'ProjectileShieldP1_2'], ['enemy_lrssia[summon_shield][3]', f32(.6), 'ProjectileShieldP1_3'],
      ['enemy_lrssia[summon_shield][3]', f32(.9), 'ProjectileShieldP1_4']])
    && types(T('enemy_lrssia[summon_shield][3]')?.ON_BUFF_FINISH) === 'TriggerAbility'
    && types(s2?.ON_BUFF_START) === 'TriggerAbility,AddBuffBlackboard' && s2.ON_BUFF_START[0]._abilityName === BURST
    && type(check) === 'IfElse' && check._conditionNode?._blackboardKey === 'cur_times' && check._conditionNode._anotherKeyToCompare === 'max_time'
    && check._conditionNode._condType === 'LT' && types(check._succeedNodes) === 'TriggerAbility,AddBuffBlackboard' && types(check._failNodes) === 'FinishBuff'
    && types(T('enemy_lrssia[switchMode]')?.ON_BUFF_START) === 'SwitchMode' && T('enemy_lrssia[switchMode]').ON_BUFF_START[0]._modeIndex === 3
    && types(T('enemy_lrssia[switchMode][2]')?.ON_BUFF_FINISH) === 'SwitchMode,FinishBuffsById' && T('enemy_lrssia[switchMode][2]').ON_BUFF_FINISH[0]._modeIndex === 1
    && types(T('enemy_lrtsia[triggerAbility]')?.ON_BUFF_FINISH) === 'TriggerAbility' && T('enemy_lrtsia[triggerAbility]').ON_BUFF_FINISH[0]._abilityName === 'Animation';
}

export function theresiaNative(r, n) {
  if (!isTheresia(r) || !statsOk(r, THERESIA_STATS) || !same(r.talents.bb, THERESIA_BB) || !same(r.skills, THERESIA_SKILLS)) return false;
  const root = n?.[THERESIA]?.[0], modes = (root?._modes ?? []).map(m => n.$ref(m));
  const common = (root?._commonAbilities ?? []).map(m => n.$ref(m));
  const immune = common[0]?._buffs ?? [], select = n.$ref(common[1]?._selector);
  const sw = objectOf(n, 'switch2s1'), anim = objectOf(n, 'Animation'), passive = objectOf(n, 'Passive');
  const channel = withField(anim, '_default')[0], reborn = withField(objectOf(n, 'Reborn'), '_maxRespawnCnt')[0];
  const rebornCast = objectOf(n, 'RebornP2'), p3 = objectOf(n, 'PassiveP3')[0]?._buffs ?? [], aoe = objectOf(n, 'AOE')[0]?._buffs ?? [];
  const summon = objectOf(n, 'summonShield'), cancel = objectOf(n, 'cancelShield'), burst = objectOf(n, 'summonShield_2');
  const [animCast] = withField(anim, '_animKey'), [rebornAbility] = withField(rebornCast, '_animKey');
  return modes.length === 4 && modes[0] === n.Default?.[0] && modes[1] === n.s1?.[0] && modes[2] === n.s2?.[0] && modes[3] === n.switch2s2?.[0]
    && same(immune.map(buffRow), [['enemy_lrssia[mark]', 'empty', 2, '', 0]]) && select?._buffKey === 'enemy_lramiy[mark]'
    // Default: switch2s1, then mode 3.
    && onceWrapper(n, sw, false) && cast(sw, 'C2_Revive_Start', 1.33) && same(toOwner(sw, 3)?.map(b => b.templateKey), ['enemy_lrssia[switchMode]', 'empty'])
    // switch2s2: the passive casts Animation directly; at its end mode 1.
    && same(passive.flatMap(c => c._buffs ?? []).map(b => [b.templateKey, b.lifeTimeType]), [['enemy_lrtsia[triggerAbility]', 0]])
    && animCast?._timeMode === 3 && animCast._cooldownKey === 'revive_duration_p1' && animCast._animKey === '' && animCast._preDelay === 0
    && same(channel?._default, { beginAnim: '', endAnim: 'C2_Revive_End', loopAnim: 'C2_Revive_Loop' })
    && same(toOwner(anim, 3)?.map(buffRow), [['enemy_lrssia[switchMode][2]', 'enemy_lrssia[switchMode][2]', 1, 'triogger_animation_interval', f32(.1)]])
    // s1: the AOE on entry, three skills, five shields.
    && same(aoe.map(b => [b.templateKey, b.lifeTimeType]), [['enemy_lrssia[AOE]', 0]])
    && onceWrapper(n, summon, true) && cast(summon, 'C2_Skill_1', 2, { attackEvent: true })
    && same(toOwner(summon, 4)?.map(b => b.templateKey), ['enemy_lrssia[summon_shield]', 'empty'])
    && onceWrapper(n, cancel, true) && cast(cancel, 'C2_Skill_3', 2, { attackEvent: true }) && same(toOwner(cancel, 3), [])
    && onceWrapper(n, burst, true) && cast(burst, 'C2_Skill_1', 2, { preDelay: 1 })
    && same(toOwner(burst, 4)?.map(b => [b.templateKey, b.lifeTimeType, b.triggerLifeType, f32(b.triggerInterval)]), [['enemy_lrssia[summon_shield][2]', 2, 2, f32(.6)]])
    && [...RINGS, BURST].every((g, i) => ringNative(n, g, i)) && motesNative(n)
    // Reborn into s2, invincible there.
    && reborn?._maxRespawnCnt === 1 && reborn._modeIndex === 2 && reborn._useAbilityToHandle === 1 && reborn._abilityName === 'RebornP2'
    && rebornAbility?._animKey === 'C3_Revive' && rebornAbility._timeMode === 3 && rebornAbility._cooldownKey === 'revive_duration_p2'
    && same(p3.map(b => [b.buffKey, b.attributes?.abnormalFlags]), [['enemy_lrssia[p3_invincable]', [5]]])
    && theresiaTemplates(n);
}

export function amiyaNative(r, n) {
  if (!isSorrowAmiya(r) || !statsOk(r, AMIYA_STATS) || Object.keys(r.talents.bb).length || !same(r.skills, AMIYA_SKILLS)) return false;
  const T = k => n?.$template(k)?.eventToActions;
  const root = n?.[AMIYA]?.[0], common = (root?._commonAbilities ?? []).map(m => n.$ref(m)), passive = common[0]?._buffs ?? [];
  const mode = n.$ref(root?._modes?.[0]), attack = n.$ref(mode?._attack), trigger = n.$ref(mode?._attackTrigger);
  const heal = objectOf(n, 'Heal'), [healWrapper] = withField(heal, '_familyMask'), healCast = heal.find(c => '_isHpRatio' in c);
  const healSelect = n.$ref(healCast?._selector), healTrigger = n.$ref(healWrapper?._trigger);
  const cap = objectOf(n, 'CaptureLrssia'), [capWrapper] = withField(cap, '_familyMask'), [capCast] = withField(cap, '_escapeTime');
  const capTrigger = n.$ref(capWrapper?._trigger), capSelect = n.$ref(capCast?._selector), owner = event => withField(cap, '_runActionOnEvent').filter(c => c._runActionOnEvent === event);
  const capture = T('enemy_lramia[capture]')?.ON_BUFF_TRIGGER, block = T('enemy_lramiy[block_spw_dmg]')?.ON_BEFORE_APPLYING_MODIFIER;
  const capBuff = capCast?._activeBuffs?.[0];
  return root?._modes?.length === 1 && common.length === 1 && !!attack && !!trigger && Object.keys(trigger).every(k => k.startsWith('m_'))
    && same(passive.map(b => [b.buffKey, b.templateKey, b.attributes?.abnormalFlags]), [['enemy_lramiy[mark]', 'empty', [3]],
      ['enemy_lramiy[fx_passive]', 'empty', []], ['enemy_lramiy[block_spw_dmg]', 'enemy_lramiy[block_spw_dmg]', []]])
    && types(block) === 'IsDamage,IfDamageTargetSide,CancelModifier' && block[1]._sideMask === 'ENEMY' && block[2]._reason === 'UNHURTABLE'
    // Heal: an AlwaysTrigger skill; the Attack clip's event; one unit of either side without Theresia's mark.
    && healWrapper?._familyMask === 3 && healWrapper._maxTriggerTime === -1 && !!healTrigger && Object.keys(healTrigger).every(k => k.startsWith('m_'))
    && healCast?._animKey === 'Attack' && healCast._waitForAttackEvent === 1 && healCast._isHpRatio === 0 && healCast._timeMode === 1
    && healSelect?._targetSide === 3 && healSelect._buffKey === 'enemy_lrssia[mark]' && healSelect._buffKeyExcluded === 1 && healSelect._maxNum === 1
    // CaptureLrssia: a SelectorTrigger on Theresia's mark; the 13 s channel; capture, fx at the start, win at the end.
    && capWrapper?._familyMask === 3 && capTrigger?._minTargetNum === 1 && capSelect?._buffKey === 'enemy_lrssia[mark]' && capSelect._targetSide === 1
    && capCast._cooldown === 13 && capCast._escapeTime === 13 && capCast._timeMode === 2 && capCast._affectedBySlowDown === 0
    && capBuff?.templateKey === 'enemy_lramia[capture]' && capBuff.lifeTimeType === 2 && capBuff.triggerLifeType === 2
    && capBuff.triggerInterval === 1 && capBuff.waitFirstTriggerInterval === 1
    && same(owner(3).flatMap(c => c._buffs).map(buffRow), [['enemy_lramiy[win]', 'enemy_lramiy[win]', 1, 'win', 0]])
    && same(owner(2).flatMap(c => c._buffs).map(b => [b.templateKey, b.triggerCnt, b.firstTriggerInterval]), [['enemy_lramiy[fx]', 1, 11.5]])
    && same((T('enemy_lramiy[fx]')?.ON_BUFF_TRIGGER ?? []).filter(x => x._buff).map(x => [x._buff.buffKey, x._buff.lifeTime]), [['enemy_lramiy[fx][end]', 2]])
    && types(capture) === 'CheckContainsBuff,IfNot,FixedValueDamage' && same(capture[0]._buffKeys, ['enemy_lrssia[p3_invincable]'])
    && capture[2]._damageType === 'PURE' && capture[2]._damageKey === 'value' && capture[2]._noSourceDamage === true && capture[2]._skipModifierEvent === true
    && types(T('enemy_lramiy[win]')?.ON_BUFF_FINISH) === 'FinishGame' && T('enemy_lramiy[win]').ON_BUFF_FINISH[0]._gameResult === 'WIN';
}

export function theresiaParams(r, clocks) {
  const bb = r.talents.bb, skill = k => r.skills.find(s => s.prefabKey === k), c = clocks.enemies[THERESIA];
  const ring = (g, i) => ({ at: [0, .3, .6, .9][i], count: bb[`${g}.projectile_count_each_trigger`], radius: bb[`${g}.radius`],
    speed: bb[`${g}.dynamic_spd`], life: bb[`${g}.projectile_life_time`], clockwise: i % 2 === 1, cooldown: bb[`${g}.cooldown`],
    force: bb[`${g}.force`], slow: bb[`${g}.move_speed`], slowFor: bb[`${g}.move_speed_duration`] });
  return {
    switch: { init: skill('switch2s1').initCooldown, dur: f32(1.33) }, revive1: bb['Animation.revive_duration_p1'], modeDelay: f32(.1),
    aoe: { value: bb['AOE.value'], force: bb['AOE.force'], slow: bb['AOE.move_speed'], slowFor: bb['AOE.move_speed_duration'] },
    shield: { init: skill('summonShield').initCooldown, dur: 2, release: c.events.C2_Skill_1[0].time, rings: RINGS.map(ring) },
    cancel: { init: skill('cancelShield').initCooldown, dur: 2 },
    burst: { init: skill('summonShield_2').initCooldown, dur: 2, preDelay: 1, count: skill('summonShield_2').bb.max_time, every: f32(.6),
      radius: bb[`${BURST}.radius`], speed: bb[`${BURST}.dynamic_spd`], orbitFor: bb[`${BURST}.times`], fly: f32(1.6), collider: f32(.1),
      force: bb[`${BURST}.force`], slow: bb[`${BURST}.move_speed`], slowFor: bb[`${BURST}.move_speed_duration`] },
    mote: { collider: f32(.2), atkScale: 1 },
    reborn: { dur: bb['RebornP2.revive_duration_p2'] },
  };
}
export function amiyaParams(r, clocks) {
  const heal = r.skills.find(s => s.prefabKey === 'Heal'), cap = r.skills.find(s => s.prefabKey === 'CaptureLrssia'), c = clocks.enemies[AMIYA];
  return { heal: { init: heal.initCooldown, cooldown: heal.cooldown, dur: c.durations.Attack, release: c.events.Attack[0].time, scale: 1 },
    capture: { radius: cap.bb.range_radius, dur: 13, tick: 1, value: cap.bb.value, win: cap.bb.win, glow: 11.5, glowEnd: 2 } };
}

// The level's literal overrides of Theresia's talents: the same keys, values of the same kind.
const positive = v => Number.isFinite(v) && v > 0, nonPositive = v => Number.isFinite(v) && v <= 0;
const count = v => Number.isInteger(v) && v >= 1 && v <= 12;
const THERESIA_OVERRIDES = Object.freeze(Object.fromEntries([...RINGS, BURST].flatMap(g => [
  [`${g}.radius`, positive], [`${g}.cooldown`, positive], [`${g}.move_speed`, nonPositive], [`${g}.dynamic_spd`, positive],
  [`${g}.projectile_count_each_trigger`, count], [`${g}.projectile_life_time`, positive], [`${g}.move_speed_duration`, positive]])
  .filter(([k]) => Object.hasOwn(THERESIA_BB, k))));

export const SORROW_FEATURES = Object.freeze({
  'talent:AOE': { matchesRecord: isTheresia, covers: theresiaNative,
    note: 'Theresia (14-22): mode chain, the AOE on entering s1, four shield rings, the burst on Amiya, one reborn into the invincible s2 (kind sorrowTheresia)',
    nativeClaim: () => ({ wrappers: 4, active: 2 }), stageOverrides: THERESIA_OVERRIDES,
    ability: r => ({ kind: 'sorrowTheresia', params: rec => theresiaParams(rec, SORROW_CLOCKS) }) },
  ...Object.fromEntries([...RINGS, BURST].map(g => [`talent:${g}`, { matchesRecord: isTheresia, covers: theresiaNative, note: `${g} (talent:AOE)` }])),
  ...Object.fromEntries(['switch2s1', 'summonShield', 'cancelShield', 'summonShield_2'].map(s =>
    [`skill:${s}`, { matchesRecord: isTheresia, covers: theresiaNative, note: `${s} (talent:AOE)` }])),
  'skill:CaptureLrssia': { matchesRecord: isSorrowAmiya, covers: amiyaNative,
    note: 'Amiya (14-22): unhurtable and unblockable; Heal; capturing Theresia wins the game 16 s later (kind sorrowAmiya)',
    nativeClaim: () => ({ wrappers: 2, active: 1 }),
    stageSkillOverrides: { CaptureLrssia: { range_radius: positive, win: positive, value: positive } },
    stageSkillTimingOverrides: { Heal: { cooldown: positive, initCooldown: v => Number.isFinite(v) && v >= 0 } },
    ability: r => ({ kind: 'sorrowAmiya', params: rec => amiyaParams(rec, SORROW_CLOCKS) }) },
});
/** Shared keys (enemy-features.js): Theresa's Animation/RebornP2 and another Heal. */
export const SORROW_SHARED_FEATURES = Object.freeze({
  'talent:Animation': { matchesRecord: isTheresia, covers: theresiaNative, note: 'Theresia 14-22 (talent:AOE)' },
  'talent:RebornP2': { matchesRecord: isTheresia, covers: theresiaNative, note: 'Theresia 14-22 (talent:AOE)' },
  'skill:Heal': { matchesRecord: isSorrowAmiya, covers: amiyaNative, note: 'Amiya 14-22 (skill:CaptureLrssia)' },
});
