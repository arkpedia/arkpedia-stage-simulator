// SPDX-License-Identifier: GPL-3.0-or-later
// 15-2's two show enemies, reviewed from their pinned prefabs and templates (data/arkpedia-enemy-native-abilities.json).
// Runtime: server/sim/content/arkpedia-enemy-ascalon.js (kinds ascalon, priestessEyes). The devices they meet are
// reviewed in stage-sword-bearer.js.
//
// 'Ascalon' (`enemy_1566_mpascl`, PRTS “阿斯卡纶”):
// - No ordinary attack (her Attack is an EmptyActiveAbility that never triggers).
// - Shield (talent, from her appearance): `enemy_mpascl_shield` cancels every modifier on her (UNHURTABLE) and turns
//   her to face left; when it finishes she takes `hp_ratio` (70%) of her max HP as Pure damage (DamageViaMaxHpRatio,
//   no modifier event). Only Theresis's skill slash finishes it (`trap_mptxs_s`).
//   `enemy_mpascl_mark`: once the shield is gone, every modifier on her is cancelled and she takes
//   `enemy_mpascl_mark.hp_ratio` (11%) of her max HP as Pure damage instead (no modifier event). When she dies
//   (ON_OWNER_FINISH), each enemy-side unit gets `enemy_mpascl_mark_finish`: one that holds
//   `enemy_mpprss_effect_scale` (the Eyes of Priestess) loses that buff and is killed 2 s later (InstantKill); on any
//   other the buff finishes at once.
// - GlobalAttack (EnemySkill, `initCooldown` 30, `cooldown` 999: once): MultiMeleeAttack on Theresis
//   (AdvancedSelectorWithID `_filterID` trap_228_mptxs, ignoring target-free) — after `_preDelay` 2.5 s, 1 + 12 hits
//   0.2 s apart (`_triggerDelta`), ATK x1 Physical each, over the skill's `duration` 8 (ThreePartChanneling
//   Skill_Begin / Loop / End; not slowed). Theresis's shield cancels the damage; each hit is a hit taken for her SP.
// Eyes of Priestess (`enemy_3009_mpprss`): its only talent, Effect (`enemy_mpprss_effect_scale`, first after 48 s,
// then 60 s later), shows one of its three looks after the other; nothing it does reaches the battle. It cannot leave
// (`_canNotExit`) and is not counted.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const type = a => a?.$type?.split('+')[1]?.split(',')[0] ?? a?.$type;
const types = list => (list ?? []).map(type).join();
const f32 = Math.fround;

export const ASCALON = 'enemy_1566_mpascl', PRIESTESS_EYES = 'enemy_3009_mpprss';
export const isAscalon = r => r?.prefabKey === ASCALON && r.key === ASCALON;
export const isPriestessEyes = r => r?.prefabKey === PRIESTESS_EYES && r.key === PRIESTESS_EYES;
const DESCENT = '[Descent] After chanting for a short time, casts Originium Arts to hide herself in smoke while performing multiple attacks';

export function ascalonNative(r, n) {
  const bb = r?.talents?.bb ?? {}, skill = r?.skills?.[0];
  if (!isAscalon(r) || r.stats.motion !== 'WALK' || r.skills.length !== 1 || skill.prefabKey !== 'GlobalAttack' || skill.initCooldown !== 30
    || skill.cooldown !== 999 || skill.spCost !== 0 || !same(skill.bb, { duration: 8 }) || Object.keys(skill.bbStr ?? {}).length
    || !same(bb, { 'Shield.hp_ratio': .7, 'Shield.enemy_mpascl_mark.hp_ratio': .11 }) || Object.keys(r.talents.bbStr ?? {}).length
    || !same(r.abilities?.map(a => a.text), [DESCENT])) return false;
  const T = k => n?.$template?.(k)?.eventToActions, root = n?.[ASCALON]?.[0], mode = (n?.Default ?? [])[0];
  const wrapper = (n?.GlobalAttack ?? []).find(c => '_familyMask' in c), multi = (n?.GlobalAttack ?? []).find(c => '_additionalTimes' in c);
  const channel = [...(n?.GlobalAttack ?? []), ...(n?.$siblings?.(multi) ?? [])].find(c => '_default' in c), selector = n?.$ref?.(multi?._selector);
  const buffs = (n?.Shield ?? []).flatMap(c => c._buffs ?? []);
  const shield = T('enemy_mpascl_shield'), mark = T('enemy_mpascl_mark'), finish = T('enemy_mpascl_mark_finish');
  const end = mark?.ON_OWNER_FINISH?.[0], fin = end?._buff, check = finish?.ON_BUFF_START?.[0];
  return root?._sideTypeIndex === 1 && root._modes?.length === 1 && !root._commonAbilities?.length && !mode?._generalAbilities?.length
    && (n?.Attack ?? []).length === 1 && n.Attack[0]._selector?.m_PathID === '0' && !('_projectileKey' in n.Attack[0]) && wrapper?._familyMask === 3 && wrapper._maxTriggerTime === -1 && wrapper._overwriteInitCooldown === -1
    // AlwaysTrigger: a component with no fields of its own.
    && wrapper._castLikeAttack === 0 && !!n.$ref(wrapper._trigger) && Object.keys(n.$ref(wrapper._trigger)).every(k => k.startsWith('m_'))
    && multi?._preDelay === 2.5 && multi._additionalTimes === 12 && multi._triggerDelta === f32(.2) && multi._timeMode === 3 && multi._animKey === ''
    && multi._atkScale === 1 && multi._damageType === 1 && multi._affectedBySlowDown === 0 && multi._allowNoTarget === 1 && multi._cooldownKey === 'duration'
    && !multi._activeBuffs?.length && selector?._filterID === 'trap_228_mptxs' && selector._ignoreTargetFree === 1 && selector._targetSide === 2
    && selector._targetMotion === 1 && selector._maxNum === 1
    && same(channel?._default, { beginAnim: 'Skill_Begin', endAnim: 'Skill_End', loopAnim: 'Skill_Loop' })
    && same(buffs.map(b => [b.buffKey, b.templateKey, b.lifeTimeType]), [['enemy_mpascl_shield', 'enemy_mpascl_shield', 2], ['enemy_mpascl_mark', 'enemy_mpascl_mark', 2]])
    && types(shield?.ON_BUFF_START) === 'SetBodyDirection' && shield.ON_BUFF_START[0]._direction === 'LEFT'
    && types(shield.ON_BEFORE_APPLYING_MODIFIER) === 'CancelModifier' && shield.ON_BEFORE_APPLYING_MODIFIER[0]._reason === 'UNHURTABLE'
    && types(shield.ON_BUFF_FINISH) === 'DamageViaMaxHpRatio' && shield.ON_BUFF_FINISH[0]._damageType === 'PURE' && shield.ON_BUFF_FINISH[0]._skipModifierEvent === true
    && shield.ON_BUFF_FINISH[0]._targetType === 'BUFF_OWNER' && shield.ON_BUFF_FINISH[0]._getMaxHpFromTarget === false
    && types(mark?.ON_BEFORE_APPLYING_MODIFIER) === 'CheckContainsBuff,IfNot,CancelModifier,DamageViaMaxHpRatio'
    && same(mark.ON_BEFORE_APPLYING_MODIFIER[0]._buffKeys, ['enemy_mpascl_shield']) && mark.ON_BEFORE_APPLYING_MODIFIER[3]._damageType === 'PURE'
    && mark.ON_BEFORE_APPLYING_MODIFIER[3]._skipModifierEvent === true
    && types(mark.ON_OWNER_FINISH) === 'CreateBuffToCertainSideUnits' && end._sideMask === 'ENEMY' && fin?.templateKey === 'enemy_mpascl_mark_finish'
    && fin.triggerLifeType === 'LIMITED' && fin.triggerCnt === 1 && fin.firstTriggerInterval === 2
    && type(check) === 'IfElse' && same(check._conditionNode?._buffKeys, ['enemy_mpprss_effect_scale']) && types(check._succeedNodes) === 'FinishBuffsById'
    && types(check._failNodes) === 'FinishBuff' && types(finish.ON_BUFF_TRIGGER) === 'InstantKill';
}

export function ascalonParams(r) {
  const s = r.skills[0], bb = r.talents.bb;
  return { attack: { initial: s.initCooldown, cooldown: s.cooldown, duration: s.bb.duration, preDelay: 2.5, hits: 13, gap: .2, scale: 1, target: 'trap_228_mptxs' },
    shieldRatio: bb['Shield.hp_ratio'], markRatio: bb['Shield.enemy_mpascl_mark.hp_ratio'], eyesDelay: 2 };
}

export function priestessEyesNative(r, n) {
  if (!isPriestessEyes(r) || r.stats.motion !== 'FLY' || r.skills.length || r.abilities?.length || r.notCountInTotal !== true
    || !same(r.talents?.bb, { 'Effect.first_trigger_interval': 48, 'Effect.interval': 60 })) return false;
  const root = n?.[PRIESTESS_EYES]?.[0], buffs = (n?.Effect ?? []).flatMap(c => c._buffs ?? []), t = n?.$template?.('enemy_mpprss_effect_scale')?.eventToActions;
  const visual = list => (list ?? []).every(x => ['CreateEffect', 'AssignValueToBB'].includes(type(x))
    || type(x) === 'CreateBuff' && x._buff?.templateKey === 'empty' && Object.values(x._buff.attributes ?? {}).every(v => !v?.length)
    || type(x) === 'IfElse' && type(x._conditionNode) === 'IsBlackboardZero' && visual(x._succeedNodes) && visual(x._failNodes));
  return root?._canNotExit === 1 && root._modes?.length === 1 && !root._commonAbilities?.length
    && same(buffs.map(b => [b.buffKey, b.templateKey, b.triggerCnt]), [['enemy_mpprss_effect_scale', 'enemy_mpprss_effect_scale', 2]])
    && same(Object.keys(t ?? {}).sort(), ['ON_BUFF_FINISH', 'ON_BUFF_LATE_ENABLE', 'ON_BUFF_START', 'ON_BUFF_TRIGGER']) && Object.values(t).every(visual);
}

const ascalon = note => ({ matchesRecord: isAscalon, covers: ascalonNative, note });
export const ASCALON_FEATURES = Object.freeze({
  'skill:GlobalAttack': { ...ascalon("'Ascalon': 13 strikes on Theresis (they fill her skill); unhurtable until Theresis's skill slash (then -70% max HP), afterwards each hit drains 11% max HP (kind ascalon)"),
    explains: text => text === DESCENT, nativeClaim: () => ({ wrappers: 1 }), ability: r => ({ kind: 'ascalon', params: () => ascalonParams(r) }) },
  'talent:Effect': { matchesRecord: isPriestessEyes, covers: priestessEyesNative, note: 'Eyes of Priestess: presentation only (kind priestessEyes)',
    ability: () => ({ kind: 'priestessEyes', params: r => ({ first: r.talents.bb['Effect.first_trigger_interval'], every: r.talents.bb['Effect.interval'] }) }) },
});
/** 'talent:Shield' is a shared key (enemy-features.js): Ascalon's shield and mark, run by her GlobalAttack's kit. */
export const ASCALON_SHARED_FEATURES = Object.freeze({
  'talent:Shield': ascalon("'Ascalon': her shield and mark (kind ascalon, with her GlobalAttack)"),
});
