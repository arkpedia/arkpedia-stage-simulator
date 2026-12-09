// SPDX-License-Identifier: GPL-3.0-or-later
// Blood Debt (血债): the Il Siracusano trap_092_vgctrl controller ('Vengeful Mafioso') and its sktok_vgctrl Vengeance.
// Evidence: data/arkpedia-vgctrl-source.json (tools/arkpedia/extract-vgctrl-source.py). Review: docs/STAGE-VGCTRL-REVIEW.md.
// Runtime: server/sim/content/arkpedia-stage-vgctrl.js.
import source from '../../data/arkpedia-vgctrl-source.json' with { type: 'json' };

export const VGCTRL = 'trap_092_vgctrl';
export const VGCTRL_TAG = 'vgctrl';
export const VGCTRL_AURA = 'vgctrl_s[aura]';
export const VGCTRL_BRANCH = 'vgctrl_bro';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const parts = (n, id) => new Map((n.prefabs[id]?.components ?? []).map(c => [c.pathId, c.data]));

function deviceReviewed(n) {
  const P = parts(n, VGCTRL), root = P.get('-3900587137324927039'), mode = P.get('8010027460258248641');
  const inv = P.get('-5655428188867643455')?._buffs ?? [];
  // BossHudTrap: enemy side (SideType 2), TRAP_OR_ITEM (2), tag vgctrl, HP bar hidden, SP bar shown (Blood Debt), the
  // VGCTRL giant-boss panel. Its one mode never attacks; a passive gives it INVINCIBLE (5) and HEAL_FREE (7).
  return root?._sideType === 2 && root._category === 2 && same(root._filterTag, [VGCTRL_TAG]) && root._withdrawable === 0
    && root._hideHpSlider === 1 && root._hideSpSlider === 0 && root._giantBossInfoType === 1
    && same(root._modes, [{ m_FileID: 0, m_PathID: '8010027460258248641' }]) && root._commonAbilities.length === 1
    && mode?._attack?.m_PathID === '-2233308510244096063'
    && inv.length === 1 && same(inv[0].attributes.abnormalFlags, [5, 7]) && inv[0].attributes.attributeModifiers.length === 0
    // The table's talent "1" has no Talent component on the prefab.
    && !(n.prefabs[VGCTRL].components ?? []).some(c => c.data?._talentKey !== undefined)
    && same(n.character?.talents?.[0]?.candidates?.map(c => [c.prefabKey, c.blackboard.length]), [['1', 0]]);
}

function skillReviewed(n) {
  const S = parts(n, 'sktok_vgctrl'), cast = S.get('1618363930041700240'), wrap = S.get('4239415974220648336');
  const aura = S.get('3592453554024206224'), v = S.get('-4448057259020595312')?._targetOptions;
  const buff = aura?._buffs?.[0], passive = (aura?._passiveBuffs ?? []).map(b => [b.buffKey, b.templateKey, b.lifeTimeType,
    b.blackboard.map(x => [x.key, x.valueStr])]);
  const levels = n.skill?.levels ?? [];
  // CastSkill: no SP recovery while affecting, unlimited casts, no silence. The wrapper runs the aura for `duration`.
  return cast?._maxTriggerTime === -1 && cast._allowSpRecoveryWhenAffecting === 0 && cast._canSilenced === 0 && cast._allowNoTarget === 1
    && cast._canCastWithNoSp === 0 && same(wrap?._wrappedAbilities, [{ m_FileID: 0, m_PathID: '3592453554024206224' }])
    && wrap._durationKey === 'duration' && wrap._preDelay === 0 && wrap._isInfinity === 0
    // GlobalAura: same side (ALLY relative = the enemies), every motion, DEFAULT units, target-free ones included; one
    // re-validation a second; buffs removed when the ability detaches.
    && aura._targetValidator?.m_PathID === '-4448057259020595312' && aura._selfOption === 0 && aura._removeBuffWhenAbilityDetached === 1
    && aura._interval === 1 && aura._effects.length === 0
    && v?.targetSide === 1 && v.targetMotion === 3 && v.targetCategory === 1 && v.ignoreTargetFree === 1
    && aura._buffs.length === 1 && buff.buffKey === VGCTRL_AURA && buff.templateKey === 'empty' && buff.maxStackCnt === 1
    && same(buff.attributes.attributeModifiers.map(m => [m.attributeType, m.formulaItem, m.loadFromBlackboard]), [[0, 1, 1], [1, 1, 1], [2, 1, 1]])
    && same(passive, [['vgctrl_call_bro', 'vgctrl_call_bro', 0, [['branch_id', VGCTRL_BRANCH]]], ['vgctrl_screen_eff', 'empty', 2, []],
      ['vgctrl_call_log', 'vgctrl_call_log', 0, []]])
    && levels.length === 3 && levels.every((l, i) => l.prefabId === 'sktok_vgctrl' && l.skillType === 'AUTO' && l.duration === 35
      && l.spData.spType === 'INCREASE_WITH_TIME' && l.spData.spCost === 500 && l.spData.increment === 3
      && l.spData.initSp === [0, 300, 400][i]
      && same(l.blackboard.map(b => [b.key, b.value]), [['max_hp', 0], ['atk', 0.2], ['def', 0.15]]));
}

function templatesReviewed(n) {
  const bro = n.templates?.vgctrl_call_bro?.eventToActions?.ON_BUFF_START ?? [];
  const sp = n.templates?.['modify_sp[start]']?.eventToActions?.ON_BUFF_START ?? [];
  const civ = n.templates?.speople_t?.eventToActions ?? {};
  const gift = (event, key) => civ[event]?.length === 1 && civ[event][0]._abilityName === 'SelectVg'
    && civ[event][0]._buff.buffKey === key && civ[event][0]._buff.templateKey === 'modify_sp[start]'
    && civ[event][0]._buff.stripBlackboardParamsWithBuffKey === true && civ[event][0]._buff.lifeTimeType === 'IMMEDIATELY';
  return bro.length === 1 && bro[0].$type.includes('MoveNextLevelBranch') && bro[0]._isLoop === true && bro[0]._maxValidEnemyCount === -1
    && sp.length === 1 && sp[0].$type.includes('ModifySp') && sp[0]._spString === 'sp' && sp[0]._forceFlag === false
    && sp[0]._modifyByRatio === false && sp[0]._targetType === 'TARGET'
    && same(Object.keys(civ).sort(), ['ON_BUFF_TRIGGER', 'ON_OWNER_KILLED'])
    && gift('ON_BUFF_TRIGGER', 'speople_modify_vg') && gift('ON_OWNER_KILLED', 'speople_dead_vg');
}

let reviewed;
export function vgctrlNativeReviewed(n = source) {
  if (n !== source) return deviceReviewed(n) && skillReviewed(n) && templatesReviewed(n);
  return reviewed ??= vgctrlNativeReviewed({ ...source });
}

/** One controller's values from its skill level. SP gain is whole points at `increment` per second (Entity.Init). */
export function vgctrlController(instance, n = source) {
  const level = n.skill.levels[instance.mainSkillLvl - 1];
  if (!level || instance.skillIndex !== 0 || instance.overrideSkillBlackboard?.length || instance.overrideTalents != null)
    throw Error('Unsupported Blood Debt controller');
  const bb = Object.fromEntries(level.blackboard.map(b => [b.key, b.value]));
  return { alias: instance.alias ?? null, row: instance.position.row, col: instance.position.col, skillLevel: instance.mainSkillLvl,
    initSp: Math.min(level.spData.initSp, level.spData.spCost), spCost: level.spData.spCost, increment: level.spData.increment,
    duration: level.duration, atk: bb.atk, def: bb.def, maxHp: bb.max_hp };
}

/** The level's controllers present from the start. A hidden one an action activates (IG-2, IG-12) is refused. */
export function compileVgctrl(level, n = source) {
  const insts = (level.predefines?.tokenInsts ?? []).filter(p => p.inst?.characterKey === VGCTRL);
  if (!insts.length) return null;
  const actions = (level.waves ?? []).flatMap(w => w.fragments.flatMap(f => f.actions));
  for (const p of insts) {
    if (actions.some(a => a.key && (a.key === p.alias || a.key === VGCTRL))) throw Error('Scheduled Blood Debt controller is not implemented');
    if (p.inst.level !== 1 || ![0, 'PHASE_0'].includes(p.inst.phase) || p.tmplId) throw Error('Unsupported Blood Debt controller');
  }
  const controllers = insts.filter(p => p.hidden === false).map(p => vgctrlController(p, n));
  if (controllers.length > 1) throw Error('Several Blood Debt controllers');
  const branch = level.branches?.[VGCTRL_BRANCH] ? VGCTRL_BRANCH : null;
  return controllers.length ? { kind: 'blood-debt', controllers, branch } : null;
}
