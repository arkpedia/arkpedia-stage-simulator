// SPDX-License-Identifier: GPL-3.0-or-later
// "Emperor's Blade", the Broken (`enemy_3011_dyegrd`, PRTS “皇帝的利刃”，折戟者; 16-9). Reviewed from its pinned prefab
// and templates (data/arkpedia-enemy-native-abilities.json); clip clocks from data/arkpedia-broken-blade-animations.json.
// Runtime: server/sim/content/arkpedia-enemy-broken-blade.js (kind brokenBlade).
// - Attack (Attack02): its ordinary Physical attack, from the record (the generic enemy attack).
// - AOE (skill, `initCooldown` and `cooldown` 10): once ready, with a unit of the players' side within its attack range
//   (the trigger's own selection, `_minTargetNum` 1), it casts Skill_01; at the clip's attack event its active buff
//   `dyegrd_s[aoe]` goes on that target, and AOEDamage centred on it hits every ground unit of the players' side
//   (WALK_ONLY, the target too) within `range_radius` (2) for `damage_scale` (2) x ATK Physical damage. The node's
//   `_radius` is 0 with `_useRadius`: the radius is the blackboard's, as Manfred's aura reads its own (an [ASSUMED]
//   reading shared with enemy-manfred-features.js). Silence and anything that stops it acting cancel the cast.
// - DelayBloodDot: from its appearance, `dyegrd_t[delay_dot]` lasts `delay_duration` (75 s; not paused by Stun or
//   Freeze). When it ends, `dyegrd_t[delay_dot_core]`: it can no longer move (UNMOVABLE_PRIVATE) and every 1 s it takes
//   `hp_ratio` (5%) of its own max HP as True damage (DamageViaMaxHpRatio, PURE): about 20 s more.
// - FogExist gives every Miner Guerrilla the mark `gyegrd_a[exist]` (template `empty`); nothing reviewed reads it.
import clocks from '../../data/arkpedia-broken-blade-animations.json' with { type: 'json' };

export const BROKEN_BLADE = 'enemy_3011_dyegrd';
const anim = clocks.enemies[BROKEN_BLADE];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const type = a => a?.$type?.split('+')[1]?.split(',')[0] ?? a?.$type;
const empty = attrs => Object.values(attrs ?? {}).every(v => Array.isArray(v) && !v.length);
export const isBrokenBlade = r => r?.prefabKey === BROKEN_BLADE && r.key === BROKEN_BLADE;

export function brokenBladeNative(r, n) {
  const bb = r?.talents?.bb ?? {}, skill = r?.skills?.[0];
  if (!isBrokenBlade(r) || r.stats.motion !== 'WALK' || r.stats.dmgType !== 'phys' || !(r.stats.rangeRadius > 0) || r.skills.length !== 1
    || skill.prefabKey !== 'AOE' || skill.priority !== 0 || !(skill.cooldown > 0) || !(skill.initCooldown >= 0) || skill.spCost !== 0
    || !same(Object.keys(skill.bb).sort(), ['damage_scale', 'range_radius']) || !(skill.bb.damage_scale > 0) || !(skill.bb.range_radius > 0)
    || Object.keys(skill.bbStr ?? {}).length || r.abilities?.length
    || !same(Object.keys(bb).sort(), ['DelayBloodDot.delay_duration', 'DelayBloodDot.hp_ratio'])
    || !(bb['DelayBloodDot.delay_duration'] > 0) || !(bb['DelayBloodDot.hp_ratio'] > 0) || bb['DelayBloodDot.hp_ratio'] > 1
    || Object.keys(r.talents.bbStr ?? {}).length) return false;
  const T = k => n?.$template?.(k)?.eventToActions, root = n?.[BROKEN_BLADE]?.[0], mode = (n?.Default ?? [])[0];
  const attack = (n?.Attack ?? [])[0], wrapper = (n?.AOE ?? []).find(c => '_familyMask' in c), cast = (n?.AOE ?? []).find(c => '_activeBuffs' in c);
  const trigger = n?.$ref?.(wrapper?._trigger), delay = (n?.DelayBloodDot ?? [])[0]?._buffs ?? [], fog = (n?.FogExist ?? [])[0];
  const aoe = T('dyegrd_s[aoe]'), hit = aoe?.ON_BUFF_START?.[0], end = T('dyegrd_t[delay_dot]')?.ON_BUFF_DISABLE, core = end?.[0]?._buff;
  const tick = T('dyegrd_t[delay_dot_core]'), bleed = tick?.ON_BUFF_TRIGGER?.[0], mark = n?.$ref?.(fog?._targetValidator);
  return !!root && root._sideTypeIndex === 1 && root._modes?.length === 1 && !root._commonAbilities?.length
    && mode?._generalAbilities?.length === 1 && n.$ref(mode._generalAbilities[0])?._metadata?.namedAsAlias === 'FogExist'
    && n.$ref(mode._attack)?._animKey === 'Attack02'
    && attack?._animKey === 'Attack02' && attack._damageType === 1 && attack._atkScale === 1 && attack._waitForAttackEvent === 1 && !attack._activeBuffs?.length
    && wrapper?._familyMask === 1 && wrapper._maxTriggerTime === -1 && wrapper._ignoreSilence === 0 && wrapper._overwriteInitCooldown === -1
    && wrapper._castLikeAttack === 0 && trigger?._minTargetNum === 1 && trigger._keepTarget === 0
    && cast?._animKey === 'Skill_01' && cast._waitForAttackEvent === 1 && cast._preDelay === 0 && cast._selectTargetSource === 2
    && cast._selector?.m_PathID === '0' && cast._affectedBySlowDown === 1 && cast._activeBuffs?.length === 1
    && cast._activeBuffs[0].templateKey === 'dyegrd_s[aoe]' && cast._activeBuffs[0].lifeTimeType === 0 && empty(cast._activeBuffs[0].attributes)
    && aoe?.ON_BUFF_START?.length === 1 && Object.keys(aoe).length === 1 && type(hit) === 'AOEDamage'
    && hit._sourceType === 'BUFF_SOURCE' && hit._targetType === 'BUFF_OWNER' && hit._damageType === 'PHYSICAL' && hit._sourceApplyWay === 'NONE'
    && hit._targetOptions?.targetSide === 'ENEMY' && hit._targetOptions.targetMotion === 'WALK_ONLY' && hit._targetOptions.ignoreTargetFree === false
    && hit._targetOptions.enableAdvancedOptions === false && hit._excludeTarget === false && hit._useRadius === true && hit._radius === 0
    && hit._rangeId == null && hit._useAbilitySelector === false && hit._damageScale === 'damage_scale' && !hit._buffs?.length
    && hit._attackType === 'NORMAL' && hit._useDamageFromBB === false && hit._isNoSourceDamage === false && hit._checkTargetAlive === false
    && delay.length === 1 && delay[0].templateKey === 'dyegrd_t[delay_dot]' && delay[0].durationKey === 'delay_duration' && delay[0].lifeTimeType === 1
    && delay[0].isStunnable === 0 && delay[0].isFreezable === 0 && delay[0].isSilenceable === 0 && empty(delay[0].attributes)
    && Object.keys(T('dyegrd_t[delay_dot]') ?? {}).join() === 'ON_BUFF_DISABLE'
    && same(end.map(type), ['CreateBuff', 'PlayAudio', 'FinishBuff']) && end[0]._buffOwner === 'BUFF_OWNER'
    && core?.templateKey === 'dyegrd_t[delay_dot_core]' && same(core.attributes?.abnormalFlags, ['UNMOVABLE_PRIVATE'])
    && core.lifeTimeType === 'INFINITY' && core.triggerLifeType === 'INFINITY' && core.triggerInterval === 1 && core.waitFirstTriggerInterval === true
    && core.isStunnable === false && core.isFreezable === false
    && Object.keys(tick ?? {}).join() === 'ON_BUFF_TRIGGER' && tick.ON_BUFF_TRIGGER.length === 1 && type(bleed) === 'DamageViaMaxHpRatio'
    && bleed._damageType === 'PURE' && bleed._getMaxHpFromTarget === false && bleed._multiplyByKey === false && bleed._isUndeadable === false
    && fog?._buffs?.length === 1 && fog._buffs[0].buffKey === 'gyegrd_a[exist]' && fog._buffs[0].templateKey === 'empty'
    && same(mark?._buffs, ['enemy_mcreep_self_mark'])
    && Math.abs(anim.durations.Skill_01 - 1.7667) < .01 && Math.abs(anim.events.Skill_01[0].time - 1.0667) < .01;
}

export function brokenBladeParams(r) {
  const s = r.skills[0], bb = r.talents.bb;
  return {
    aoe: { initial: s.initCooldown, cooldown: s.cooldown, clip: 'Skill_01', duration: anim.durations.Skill_01,
      release: anim.events.Skill_01.find(e => e.name === 'OnAttack').time, range: r.stats.rangeRadius, radius: s.bb.range_radius, scale: s.bb.damage_scale },
    bleed: { delay: bb['DelayBloodDot.delay_duration'], interval: 1, ratio: bb['DelayBloodDot.hp_ratio'] },
  };
}

const blade = note => ({ matchesRecord: isBrokenBlade, covers: brokenBladeNative, note });
export const BROKEN_BLADE_FEATURES = Object.freeze({
  'talent:DelayBloodDot': { ...blade("'Emperor's Blade', the Broken: after 75 s it stands and bleeds 5% max HP a second; its area strike (kind brokenBlade)"),
    nativeClaim: () => ({ wrappers: 1, active: 1 }), ability: r => ({ kind: 'brokenBlade', params: () => brokenBladeParams(r) }) },
  'skill:AOE': blade("'Emperor's Blade', the Broken: Physical damage around a unit in its attack range"),
});
