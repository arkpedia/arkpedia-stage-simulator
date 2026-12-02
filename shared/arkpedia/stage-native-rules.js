// SPDX-License-Identifier: GPL-3.0-or-later
import evidence from '../../data/arkpedia-native-stage-rules.json' with { type: 'json' };

const IMMUNITY_ABILITIES = Object.freeze({ stunimmue: ['common_stun_immue', 0], frozenimmue: ['common_frozen_immue', 16], attractedimmune: ['common_attracted_immune', 41] });
const DAMAGE_SCALES = Object.freeze({ 'enemy_damage_scale[phy][additive]': 'phy', 'enemy_damage_scale[mag][additive]': 'mag' });
const components = (source, key) => source.prefabs[key]?.components.map(c => c.data) ?? [];
const zero = ref => ref?.m_FileID === 0 && ref.m_PathID === '0';
const emptyAttributes = (a, except) => a && Object.entries(a).every(([k, v]) => k === except || (Array.isArray(v) && !v.length));
const passive = buff => buff?.loadFromDB === 0 && buff.templateKey === 'empty' && buff.lifeTimeType === 2
  && buff.isSilenceable === 0 && buff.isStunnable === 0 && buff.isFreezable === 0
  && buff.isLevitatable === 0 && buff.isGroundBoundable === 0 && buff.blackboard?.length === 0;

/** Deliberately narrow native contracts. New rule IDs require their own review;
 * an unknown ability must never silently become a generic stat modifier. */
export function nativeStageRuleReviewed(key, source = evidence) {
  const rows = components(source, key);
  if (key === 'silenceimmue') {
    const [p] = rows, [buff] = p?._buffs ?? [];
    return rows.length === 1 && p.m_Script.m_PathID === '3800760148018415462'
      && zero(p._selector) && p._buffs.length === 1 && passive(buff)
      && buff.buffKey === 'common_silence_immue' && buff.attributes.abnormalImmunes?.join() === '12'
      && emptyAttributes(buff.attributes, 'abnormalImmunes');
  }
  // Contingency Contract immunities: one passive buff, one immunity each (0 stun, 16 freeze, 41 attraction).
  if (Object.hasOwn(IMMUNITY_ABILITIES, key)) {
    const [p] = rows, [buff] = p?._buffs ?? [], [buffKey, code] = IMMUNITY_ABILITIES[key];
    return rows.length === 1 && p.m_Script.m_PathID === '3800760148018415462'
      && zero(p._selector) && p._buffs.length === 1 && passive(buff)
      && buff.buffKey === buffKey && buff.attributes.abnormalImmunes?.join() === String(code)
      && emptyAttributes(buff.attributes, 'abnormalImmunes');
  }
  // `enemy_block_free`: enemies get the BLOCK_FREE flag (3) for good. The rune names which enemies.
  if (key === 'enemy_block_free') {
    const [p] = rows, [buff] = p?._buffs ?? [], opts = p?._options;
    return rows.length === 1 && opts?.targetSide === 2 && opts.targetMotion === 3 && opts.targetCategory === 1 && opts.professionMask === 0
      && p._buffs.length === 1 && passive(buff) && buff.buffKey === key && buff.disableOverride === 1
      && buff.attributes.abnormalFlags?.join() === '3' && emptyAttributes(buff.attributes, 'abnormalFlags');
  }
  // `enemy_damage_scale[phy|mag][additive]`: every enemy holds one `damage_scale[phy|mag]` buff whose scale is
  // 1 + the sum of the values given (`damage_scale`, negative for a reduction).
  if (Object.hasOwn(DAMAGE_SCALES, key)) {
    const kind = DAMAGE_SCALES[key], name = `[g]damage_scale[${kind}][additive]`, [p] = rows, [buff] = p?._buffs ?? [], opts = p?._options;
    const steps = source.templates[name]?.eventToActions?.ON_BUFF_START ?? [], types = steps.map(n => n.$type?.split('+')[1]?.split(',')[0]).join();
    const hold = steps[3], made = hold?._failNodes?.[0]?._buff, more = hold?._succeedNodes ?? [];
    return rows.length === 1 && opts?.targetSide === 2 && opts.targetMotion === 3 && opts.targetCategory === 1 && opts.enableAdvancedOptions === 0 && opts.professionMask === 0
      && p._buffs.length === 1 && buff.buffKey === name && buff.templateKey === name && buff.disableOverride === 1 && buff.blackboard?.length === 0 && emptyAttributes(buff.attributes)
      && Object.keys(source.templates[name]?.eventToActions ?? {}).join() === 'ON_BUFF_START'
      && types === 'EnsureBlackboardDefaultValue,CalculateBlackboardValueViaParams,CalculateBlackboardValueViaParams,IfElse'
      && steps[1]._inputKey === 'damage_scale' && steps[1]._outputKey === 'damage_scale' && steps[1]._addParamKey === 'one'
      && steps[2]._outputKey === 'damage_scale_minus_one' && steps[2]._minusParamKey === 'one'
      && hold._conditionNode?._buffKeys?.join() === `${name}[holder]` && made?.buffKey === `${name}[holder]` && made.templateKey === `damage_scale[${kind}]` && made.lifeTimeType === 'INFINITY'
      && more.length === 2 && more[1].$type?.includes('+AddBuffBlackboard,') && more[1]._blackboardKey === 'damage_scale' && more[1]._additionKey === 'damage_scale_minus_one';
  }
  if (key === 'invisible') {
    const checker = rows.find(p => '_restoreDelay' in p), toggle = rows.find(p => '_checker' in p);
    const [buff] = toggle?._buffs ?? [];
    return rows.length === 2 && checker?._isInitToggled === 1 && checker._disableWhenBlocked === 1
      && checker._restoreDelay === 3
      && Object.entries(checker).filter(([k]) => k.startsWith('_disable') && k !== '_disableWhenBlocked').every(([, v]) => v === 0)
      && toggle?._isInverseToggle === 0 && toggle._buffsWhenToggleOff?.length === 0
      && toggle._buffs.length === 1 && zero(toggle._selector) && passive(buff)
      && source.prefabs[key].components.find(c => c.data === checker)?.pathId === toggle._checker.m_PathID
      && buff.buffKey === 'common_invisible' && buff.attributes.abnormalFlags?.join() === '9'
      && emptyAttributes(buff.attributes, 'abnormalFlags');
  }
  if (key === 'common_char_melee_built') {
    const [p] = rows, [buff] = p?._buffs ?? [], opts = p?._options;
    const template = source.templates[key], events = template?.eventToActions;
    const root = events?.ON_BUFF_START?.[0], melee = root?._succeedNodes?.[0], all = melee?._failNodes?.[0];
    const isLog = n => n?.$type?.includes('+LogExtraBattleInfoWithNoTarget,') && n._key === 'melee_built'
      && n._additionValue === 1 && n._loadKeyFromBlackBoard === false && n._logType === 'SIMPLE';
    const build = (n, type) => n?._conditionNode?.$type?.includes('+CheckBuildableType,')
      && n._conditionNode._target === 'BUFF_OWNER' && n._conditionNode._buildableType === type
      && n._conditionNode._checkOriginCondition === false;
    return rows.length === 1 && opts?.targetSide === 1 && opts.targetMotion === 3 && opts.targetCategory === 1
      && opts.enableAdvancedOptions === 1 && opts.professionMask === 639
      && opts.ignoreTargetFree === 1 && opts.ignoreAllyTargetFree === 1 && opts.ignoreHealFree === 1
      && p._buffs.length === 1 && buff.templateKey === key && buff.lifeTimeType === 0 && buff.disableOverride === 1
      && emptyAttributes(buff.attributes) && Object.keys(events ?? {}).join() === 'ON_BUFF_START'
      && events.ON_BUFF_START.length === 1 && root._conditionNode?._heightType === 'LOWLAND'
      && root._conditionNode?._targetType === 'BUFF_OWNER' && root._failNodes === null
      && root._succeedNodes.length === 1 && build(melee, 'MELEE') && build(all, 'ALL')
      && melee._succeedNodes.length === 1 && isLog(melee._succeedNodes[0])
      && melee._failNodes.length === 1 && all._succeedNodes.length === 1 && isLog(all._succeedNodes[0]) && all._failNodes === null;
  }
  if (key === 'deploy_damage') {
    const [p] = rows, [buff] = p?._buffs ?? [], opts = p?._options;
    const events = source.templates[key]?.eventToActions, [damage] = events?.ON_OWNER_POST_BORN ?? [];
    return rows.length === 1 && opts?.targetSide === 1 && opts.targetMotion === 3 && opts.targetCategory === 1
      && opts.enableAdvancedOptions === 0 && opts.ignoreTargetFree === 0 && opts.ignoreAllyTargetFree === 0
      && p._buffs.length === 1 && buff.templateKey === key && buff.buffKey === '[g]deploy_damage'
      && buff.lifeTimeType === 2 && buff.disableOverride === 1 && buff.isDamageMissable === 0
      && buff.isSilenceable === 0 && emptyAttributes(buff.attributes) && buff.blackboard.length === 0
      && Object.keys(events ?? {}).join() === 'ON_OWNER_POST_BORN' && events.ON_OWNER_POST_BORN.length === 1
      && damage.$type?.includes('+DamageViaMaxHpRatio,') && damage._targetType === 'BUFF_OWNER'
      && damage._getMaxHpFromTarget === false && damage._damageType === 'PURE' && damage._applyWay === 'NONE'
      && damage._ignoreForSp === false && damage._isUndeadable === false && damage._attackType === 'NORMAL'
      && damage._skipModifierEvent === false && damage._multiplyByKey === false && damage._noSourceDamage === false;
  }
  if (key === 'apply_elemental_damage') {
    // env_gbuff_new_with_verify (12-20): every listed enemy carries apply_elemental_damage[enemy]. On each damage it
    // outputs (ON_OUTPUT_DAMAGE) it adds WATER (Corrosion) element damage of ep_damage_ratio x that damage, not of ATK.
    const [p] = rows, [buff] = p?._buffs ?? [], tkey = 'apply_elemental_damage[enemy]';
    const events = source.templates[tkey]?.eventToActions, [apply] = events?.ON_OUTPUT_DAMAGE ?? [];
    const [isChar, finish] = events?.ON_BUFF_START ?? [];
    return rows.length === 1 && p.m_Script.m_PathID === '-6296718861144211397' && p._key === ''
      && p._deckBuffs.length === 0 && p._sourceType === 0 && p._overrideCameraEffect === ''
      && p._options?.targetSide === 2 && p._options.targetMotion === 3 && p._options.targetCategory === 1
      && p._options.enableAdvancedOptions === 0 && p._buffs.length === 1
      && buff.buffKey === tkey && buff.templateKey === tkey && buff.lifeTimeType === 2 && buff.disableOverride === 1
      && buff.loadFromDB === 0 && emptyAttributes(buff.attributes) && buff.blackboard.length === 0
      && Object.keys(events ?? {}).sort().join() === 'ON_BUFF_START,ON_OUTPUT_DAMAGE'
      && events.ON_OUTPUT_DAMAGE.length === 1 && apply.$type?.includes('+ApplyElementDamage,')
      && apply._elementDamageType === 'WATER' && apply._sourceType === 'BUFF_OWNER' && apply._targetType === 'MODIFIER_TARGET'
      && apply._isFixedEpDamage === false && apply._baseOnHostAtk === false && apply._baseOnEnemyHostAtk === false
      && apply._noSource === false && apply._multiplyWithBuffValidStackCnt === false && apply._isEnvElementDamage === false
      && apply._loadElementTypeFromBb === false && apply._epDamageScale === 'ep_damage_ratio' && apply._fixedEpDamageScale === ''
      && events.ON_BUFF_START.length === 2 && isChar?.$type?.includes('+IsCharacterOrTokenOrTrap,')
      && isChar._targetType === 'BUFF_OWNER' && finish?.$type?.includes('+FinishBuff,');
  }
  return false;
}

export const STAGE_DYNAMIC_ABILITIES = Object.freeze(['silenceimmue', 'invisible', 'stunimmue', 'frozenimmue', 'attractedimmune']);
/** What a dynamic ability or an immunity rune writes onto an enemy's record: `immunities` holds the five the records
 * name; anything else goes to `otherImmunities`. */
export const ENEMY_IMMUNITY = Object.freeze({ silenceimmue: 'silence', stunimmue: 'stun', frozenimmue: 'frozen', attractedimmune: 'attract', sleeping: 'sleep' });
export function withEnemyImmunities(record, names) {
  if (!names?.length) return record;
  const immunities = { ...record.stats.immunities }, other = [...(record.stats.otherImmunities ?? [])];
  for (const name of names) { const what = ENEMY_IMMUNITY[name]; if (!what) continue; if (Object.hasOwn(immunities, what)) immunities[what] = true; else if (!other.includes(what)) other.push(what); }
  return { ...record, stats: { ...record.stats, immunities, otherImmunities: other } };
}
