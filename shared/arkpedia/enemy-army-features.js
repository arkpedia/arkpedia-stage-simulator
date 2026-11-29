// SPDX-License-Identifier: GPL-3.0-or-later
// Chapter 16, the Ursus army's soldiers. Each is reviewed from its pinned prefab and templates. Runtime:
// server/sim/content/arkpedia-enemy-army.js.
//
// Army Infiltrator `enemy_10120_uaghst` (PRTS 集团军潜行兵) and Army Phantom `enemy_10120_uaghst_2` (集团军幽灵兵):
// - Cannot be blocked (the handbook line).
// - Attack: the selector takes one ground unit holding `mark_neutral[effect]` within its radius (1.0), so it attacks only
//   neutral units (PRTS: Ursus civilians, Talulah the Fighter and Miner Guerrillas) and never an operator.
// - BlockMcreep `mainline16_g[block_mcreep]`, every 0.3 s: while it engages fewer than `block_mcreep_cnt` Miner
//   Guerrillas, the nearest ground one holding `enemy_mcreep_able_to_be_blocked` inside a circle of `range_radius`
//   (0.9) gets `block_mcreep[to_mcreep]`: UNMOVABLE, and the soldier gets `block_mcreep[stack]`, also UNMOVABLE.
//   Both stand and fight. That buff checks every 0.3 s that the Miner Guerrilla is still within `range_radius` +
//   `range_radius_add` (1.0), and ends otherwise or when the soldier is gone (a derived buff); the Miner Guerrilla
//   can then be engaged again.
//
// Army Shieldguard `enemy_10124_uashld` (集团军盾卫) and Army Veteran Shieldguard `enemy_10124_uashld_2` (集团军中坚盾卫):
// - Taunt level 1 in the record (the handbook's "more likely to be attacked").
// - Two attacks, both Physical at its ATK: Combat (Attack_A) on the operator blocking it, and Attack (Attack_B) on one
//   marked neutral ground unit within its radius (1.0).
// - BlockMcreep as above, with `block_mcreep_cnt` 3.
// - ExtraPower `uashld_t[limit_damage]`: while it holds the commander's order `enemy_uacomd_extra_power`, Physical and
//   Arts damage it takes is scaled by 1 - `damage_resistance` (0.4). `uashld_a[extra_effect]` only shows that state.
//
// Army Mobile Crossbowman `enemy_10121_uasnip` (集团军机动弩手) and Army Elite Crossbowman `enemy_10121_uasnip_2`
// (集团军精锐弩手):
// - Attack: a Physical bolt (`projectile_enemy_uasnip`, a plain projectile) at ATK x `atk_scale_2` (2.5) on one ground
//   unit in range. Its trigger also needs the buff `uasnip_no_ally_nearby_able_attack`.
// - Combat (animation Skill): a Physical strike at its ATK on the operator blocking it.
// - ExtraPowerListener `uasnip_t[power_listener]`, every 0.1 s: that buff is removed while a player-side unit, or a
//   neutral unit holding `enemy_mcreep_self_mark`, is within `radius_1` (1.5) of it, and given back otherwise. While it
//   holds the commander's order the circle is `radius_2` (0.5).
//
// The commander's order comes from the Army Frontline Commander, which is not built. No published stage has one.
import { NEUTRAL_MARK } from './enemy-miner-guerrilla-features.js';

export const ARMY_INFILTRATOR = 'enemy_10120_uaghst', ARMY_PHANTOM = 'enemy_10120_uaghst_2';
export const ARMY_SHIELDGUARDS = Object.freeze(['enemy_10124_uashld', 'enemy_10124_uashld_2']);
export const ARMY_CROSSBOWMEN = Object.freeze(['enemy_10121_uasnip', 'enemy_10121_uasnip_2']);
export const ARMY_ORDER = 'enemy_uacomd_extra_power', MINER_SELF_MARK = 'enemy_mcreep_self_mark';
const UNBLOCKABLE_TEXT = '无法被阻挡', ENGAGE_TEXT = n => `能和${n}名<矿工游击队>交战`;
const SHIELD_TEXT = n => `容易受到我方单位的攻击，${ENGAGE_TEXT(n)}`, SHIELD_ORDER_TEXT = '受到指挥官<@eb.key>指令</>时受到伤害降低';
const BOW_TEXT = '周围有我方单位或<矿工游击队>时被干扰，无法进行远程攻击', BOW_ORDER_TEXT = '受到指挥官<@eb.key>指令</>时干扰范围缩小';
const ENGAGE_KEYS = ['BlockMcreep.block_mcreep_cnt', 'BlockMcreep.range_radius', 'BlockMcreep.range_radius_add'];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const type = a => a?.$type?.split('+')[1]?.split(',')[0] ?? a?.$type;
const types = list => (list ?? []).map(type).join();
const own = (r, keys) => r?.prefabKey === r?.key && keys.includes(r.key);
export const isArmyInfiltrator = r => own(r, [ARMY_INFILTRATOR, ARMY_PHANTOM]);
export const isArmyShieldguard = r => own(r, ARMY_SHIELDGUARDS);
export const isArmyCrossbowman = r => own(r, ARMY_CROSSBOWMEN);
const isEngager = r => isArmyInfiltrator(r) || isArmyShieldguard(r);
const buffKeys = (n, name) => (n?.[name] ?? []).flatMap(c => c._buffs ?? []).map(b => b.buffKey).sort();
const root = (r, n) => { const o = n?.[r.key]?.[0]; return !!o && o._sideTypeIndex === 1 && o._modes?.length === 1; };
const physical = (a, anim, scaleKey = 'atk_scale') => a?._animKey === anim && a._damageType === 1 && a._atkScaleKey === scaleKey && a._atkScale === 1;
// The selector beside the attack trigger: one ground unit of the opposing sides, optionally only one holding `mark`.
const attackSelector = (n, mark) => {
  const trigger = n?.$ref?.((n?.Default ?? [])[0]?._attackTrigger);
  const selector = (trigger ? n.$siblings(trigger) : []).find(c => '_targetSide' in c);
  return selector?._targetSide === 2 && selector._targetMotion === 1 && selector._maxNum === 1 && (selector._buffKey || '') === mark ? trigger : null;
};

// mainline16_g[block_mcreep] and block_mcreep[to_mcreep], shared by every soldier that engages Miner Guerrillas.
function engageNative(r, n) {
  const bb = r?.talents?.bb ?? {};
  if (!(Number.isSafeInteger(bb['BlockMcreep.block_mcreep_cnt']) && bb['BlockMcreep.block_mcreep_cnt'] >= 1)
    || !(bb['BlockMcreep.range_radius'] > 0) || !(bb['BlockMcreep.range_radius_add'] >= 0)) return false;
  const T = k => n?.$template?.(k)?.eventToActions;
  const engage = (n?.Passive ?? []).flatMap(c => c._buffs ?? []).find(b => b.buffKey === 'mainline16_g[block_mcreep]');
  const nearest = n?.$ref?.((n?.SelectNearestMcreep ?? [])[0]?._selector);
  const run = T('mainline16_g[block_mcreep]')?.ON_BUFF_TRIGGER, hold = T('block_mcreep[to_mcreep]');
  return !!engage && Math.abs(engage.triggerInterval - .3) < 1e-6 && engage.triggerLifeType === 2
    && nearest?._targetMotion === 1 && nearest._maxNum === 1 && nearest._buffKey === 'enemy_mcreep_able_to_be_blocked'
    && types(run) === 'FilterByBuffStackCount,CreateBuffUseAbilitySelector'
    && run[0]._buffKey === 'block_mcreep[stack]' && run[0]._stackCountKey === 'block_mcreep_cnt' && run[0]._condType === 'LT'
    && run[1]._abilityName === 'SelectNearestMcreep' && run[1]._buff.templateKey === 'block_mcreep[to_mcreep]'
    && same(run[1]._buff.attributes?.abnormalFlags, ['UNMOVABLE']) && run[1]._isDerivedBuff === true && run[1]._finishDerivedBuffIfParentFinish === true
    && Math.abs(run[1]._buff.triggerInterval - .3) < 1e-6
    && types(hold?.ON_BUFF_START) === 'CreateBuff,FinishBuffsById,BlackboardAdd'
    && hold.ON_BUFF_START[0]._buff.buffKey === 'block_mcreep[stack]' && same(hold.ON_BUFF_START[0]._buff.attributes?.abnormalFlags, ['UNMOVABLE'])
    && hold.ON_BUFF_START[0]._buffOwner === 'BUFF_SOURCE' && hold.ON_BUFF_START[1]._buffKey === 'enemy_mcreep_able_to_be_blocked'
    && hold.ON_BUFF_START[2]._blackboardKey === 'range_radius' && hold.ON_BUFF_START[2]._additionKey === 'range_radius_add'
    && types(hold.ON_BUFF_TRIGGER) === 'CheckTargetInRange,IfNot,FinishBuff' && hold.ON_BUFF_TRIGGER[0]._checkRadius === true
    && types(hold.ON_BUFF_FINISH) === 'CreateBuff,CreateBuff' && hold.ON_BUFF_FINISH[1]._buff.buffKey === 'enemy_mcreep_able_to_be_blocked';
}

export function armyInfiltratorNative(r, n) {
  const bb = r?.talents?.bb ?? {};
  if (!isArmyInfiltrator(r) || r.stats.motion !== 'WALK' || r.stats.rawRangeRadius !== 1 || r.applyWay !== 'NONE' || r.skills.length
    || !same(Object.keys(bb).sort(), ENGAGE_KEYS)
    || !same(r.abilities.map(a => a.text), [UNBLOCKABLE_TEXT, ENGAGE_TEXT(bb['BlockMcreep.block_mcreep_cnt'])])) return false;
  const attack = (n?.Attack ?? [])[0];
  return root(r, n) && engageNative(r, n) && !n.Combat
    && same(buffKeys(n, 'Passive'), ['enemy_field_army_self_mark', 'mainline16_g[block_mcreep]'])
    && physical(attack, 'Attack') && !attack._projectileKey && !!attackSelector(n, NEUTRAL_MARK);
}

export function armyShieldguardNative(r, n) {
  const bb = r?.talents?.bb ?? {}, dr = bb['ExtraPower.damage_resistance'];
  if (!isArmyShieldguard(r) || r.stats.motion !== 'WALK' || r.stats.rawRangeRadius !== 1 || r.applyWay !== 'MELEE' || r.skills.length
    || r.stats.tauntLevel !== 1 || !(dr > 0 && dr < 1) || !same(Object.keys(bb).sort(), [...ENGAGE_KEYS, 'ExtraPower.damage_resistance'])
    || !same(r.abilities.map(a => a.text), [SHIELD_TEXT(bb['BlockMcreep.block_mcreep_cnt']), SHIELD_ORDER_TEXT])) return false;
  const combat = (n?.Combat ?? [])[0], attack = (n?.Attack ?? [])[0];
  const limit = n?.$template?.('uashld_t[limit_damage]')?.eventToActions, shown = n?.$template?.('uashld_a[extra_effect]')?.eventToActions;
  const take = limit?.ON_TAKE_DAMAGE, show = shown?.ON_BUFF_TRIGGER;
  return root(r, n) && engageNative(r, n)
    && same(buffKeys(n, 'Passive'), ['enemy_field_army_self_mark', 'mainline16_g[block_mcreep]', 'uashld_a[extra_effect]'])
    && same(buffKeys(n, 'ExtraPower'), ['uashld_t[limit_damage]'])
    && physical(combat, 'Attack_A') && !combat._projectileKey && physical(attack, 'Attack_B') && !attack._projectileKey
    && !!attackSelector(n, NEUTRAL_MARK)
    && same(Object.keys(limit ?? {}), ['ON_TAKE_DAMAGE']) && types(take) === 'CheckContainsBuff,DamageScale'
    && same(take[0]._buffKeys, [ARMY_ORDER]) && take[0]._targetType === 'BUFF_OWNER'
    && take[1]._filterDamageType === true && take[1]._damageMask === 'PHYSICAL_AND_MAGICAL' && take[1]._isOneMinus === true
    && take[1]._filterApplyWay === false && take[1]._filterModifierKey === false && !take[1]._customKey
    // The second passive buff only adds and removes an empty marker for the effect.
    && same(Object.keys(shown ?? {}), ['ON_BUFF_TRIGGER']) && types(show) === 'IfElse'
    && types(show[0]._succeedNodes) === 'CheckContainsBuff,IfNot,CreateBuff' && show[0]._succeedNodes[2]._buff.templateKey === 'empty'
    && types(show[0]._failNodes) === 'FinishBuffsById';
}

// One interference check of uasnip_t[power_listener]: either kind of unit inside the circle `radiusKey` ends the
// buff that allows the ranged attack; with neither it is given back.
const ABLE = 'uasnip_no_ally_nearby_able_attack';
function interference(node, radiusKey) {
  const c = node?._conditionsNode ?? [], give = node?._failNodes?.at(-1);
  return type(node) === 'IfConditions' && node._isAnd === false && c.length === 2
    && c.every(x => type(x) === 'CheckHasUnitInRange' && x._targetType === 'BUFF_OWNER' && x._checkRadius === true && x._radiusKey === radiusKey
      && x._checkRangeId === false && x._checkSideType === true)
    && c[0]._targetSide === 'ALLY' && c[0]._checkContainsBuff === false
    && c[1]._targetSide === 'NEUTRAL' && c[1]._checkContainsBuff === true && c[1]._buffKey === MINER_SELF_MARK
    && types(node._succeedNodes) === 'FinishBuffsById' && node._succeedNodes[0]._buffKey === ABLE
    && types(node._failNodes) === 'CheckContainsBuff,IfNot,CreateBuff' && give._buff.buffKey === ABLE && give._buff.templateKey === 'empty';
}

export function armyCrossbowmanNative(r, n) {
  const bb = r?.talents?.bb ?? {}, K = 'ExtraPowerListener.';
  if (!isArmyCrossbowman(r) || r.stats.motion !== 'WALK' || !(r.stats.rawRangeRadius > 0) || r.applyWay !== 'RANGED' || r.skills.length
    || !same(Object.keys(bb).sort(), [K + 'attack@atk_scale_2', K + 'radius_1', K + 'radius_2'])
    || !(bb[K + 'attack@atk_scale_2'] > 0) || !(bb[K + 'radius_2'] > 0) || !(bb[K + 'radius_1'] >= bb[K + 'radius_2'])
    || !same(r.abilities.map(a => a.text), [BOW_TEXT, BOW_ORDER_TEXT])) return false;
  const combat = (n?.Combat ?? [])[0], attack = (n?.Attack ?? [])[0], trigger = attackSelector(n, '');
  const listen = (n?.ExtraPowerListener ?? []).flatMap(c => c._buffs ?? [])[0];
  const events = n?.$template?.('uasnip_t[power_listener]')?.eventToActions, run = events?.ON_BUFF_TRIGGER;
  const bolt = n?.$projectile?.('projectile_enemy_uasnip') ?? [];
  return root(r, n) && same(buffKeys(n, 'Passive'), ['enemy_field_army_self_mark'])
    && same(buffKeys(n, 'ExtraPowerListener'), ['uasnip_t[power_listener]'])
    && Math.abs(listen.triggerInterval - .1) < 1e-6 && listen.triggerLifeType === 2
    && physical(combat, 'Skill') && !combat._projectileKey
    && physical(attack, 'Attack', 'atk_scale_2') && attack._projectileKey === 'projectile_enemy_uasnip'
    && !!trigger && trigger._checkContainBuffs === 1 && same(trigger._buffKeys, [ABLE]) && trigger._excludeBuffs === 0
    // A plain bolt: it adds no buff and hits only the unit it was fired at.
    && bolt.length === 3 && bolt.every(c => !c._buffs?.length && !c._actionController?._extraBuffsInTheEnd?.length)
    && same(Object.keys(events ?? {}), ['ON_BUFF_TRIGGER']) && types(run) === 'IfElse'
    && type(run[0]._conditionNode) === 'CheckContainsBuff' && same(run[0]._conditionNode._buffKeys, [ARMY_ORDER])
    && types(run[0]._succeedNodes) === 'IfElse,IfConditions' && interference(run[0]._succeedNodes[1], 'radius_2')
    && types(run[0]._failNodes) === 'FinishBuffsById,AlwaysNext,IfConditions' && interference(run[0]._failNodes[2], 'radius_1');
}

const engageOf = r => { const bb = r.talents.bb;
  return { interval: .3, radius: bb['BlockMcreep.range_radius'], add: bb['BlockMcreep.range_radius_add'], count: bb['BlockMcreep.block_mcreep_cnt'] }; };
export function minerEngageParams(r) {
  // The Infiltrator's only attack takes marked neutral units. The Shieldguard strikes its blocker, and otherwise a
  // marked neutral unit within `reach`.
  return isArmyShieldguard(r) ? { mark: NEUTRAL_MARK, neutralOnly: false, reach: r.stats.rawRangeRadius, engage: engageOf(r) }
    : { mark: NEUTRAL_MARK, neutralOnly: true, engage: engageOf(r) };
}
export const orderedProtectionParams = r => ({ order: ARMY_ORDER, reduction: r.talents.bb['ExtraPower.damage_resistance'] });
export function interferedShotParams(r) {
  const bb = r.talents.bb, K = 'ExtraPowerListener.';
  return { order: ARMY_ORDER, interval: .1, radius: bb[K + 'radius_1'], orderedRadius: bb[K + 'radius_2'], shotScale: bb[K + 'attack@atk_scale_2'] };
}

const engagerNative = (r, n) => isArmyInfiltrator(r) ? armyInfiltratorNative(r, n) : armyShieldguardNative(r, n);
export const ARMY_FEATURES = Object.freeze({
  // The Infiltrator's unblockable handbook line is the shared key 'ability:无法被阻挡' (enemy-reactive-features.js).
  'talent:BlockMcreep': { matchesRecord: isEngager, covers: engagerNative,
    note: 'Army Infiltrator, Phantom and Shieldguards: engage Miner Guerrillas in reach (both stand); the Infiltrators attack only neutral units',
    nativeClaim: () => ({ active: 1 }),
    explains: (text, r) => text === (isArmyShieldguard(r) ? SHIELD_TEXT : ENGAGE_TEXT)(r.talents.bb['BlockMcreep.block_mcreep_cnt']),
    ability: r => ({ kind: 'minerEngage', params: () => minerEngageParams(r) }) },
  'talent:ExtraPower': { matchesRecord: isArmyShieldguard, covers: armyShieldguardNative,
    note: 'Army Shieldguards: Physical and Arts damage taken is reduced while they hold the commander\'s order',
    explains: text => text === SHIELD_ORDER_TEXT,
    ability: r => ({ kind: 'orderedProtection', params: () => orderedProtectionParams(r) }) },
  'talent:ExtraPowerListener': { matchesRecord: isArmyCrossbowman, covers: armyCrossbowmanNative,
    note: 'Army Crossbowmen: no ranged attack while a player unit or Miner Guerrilla is near; the circle shrinks under the commander\'s order',
    nativeClaim: () => ({ active: 1 }), explains: text => text === BOW_TEXT || text === BOW_ORDER_TEXT,
    ability: r => ({ kind: 'interferedShot', params: () => interferedShotParams(r) }) },
});
