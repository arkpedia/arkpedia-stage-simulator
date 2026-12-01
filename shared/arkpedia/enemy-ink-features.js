// SPDX-License-Identifier: GPL-3.0-or-later
// The ink event's enemies (PRTS 辞岁行, stages TA), first group. Runtime: server/sim/content/arkpedia-enemy-ink.js.
// The printing itself is the stage's (stage-ink.js, arkpedia-stage-ink.js).
//
// - 操戈 `enemy_10164_tjgxb` (and `_2`; kind inkGiver). Talent `1` (`enemy_tjgxb_buff_other`): another enemy that comes
//   within `range_radius` and has fewer than `max_stack_cnt` layers of `enemy_tjgxb[buff]` gets one layer, and the giver
//   dies at once. A layer is ATK + `atk_scale` of the giver's ATK, DEF + `def_scale` of its DEF and RES +
//   `magic_resistance_scale` of its RES. [PRTS: normal or elite enemies only, never another 操戈, ground only; each
//   further layer repeats the first one's numbers.]
// - 挽弓 `enemy_10165_tjggb` (and `_2`; kind inkArcher): its attack fires three shots (`_additionalTimes` 2, each at
//   one of the clip's three events) and, at equal taunt, picks a unit standing on a character tile first
//   (`_secondaryFilter` 3 on `act49side_on_char_tile`).
// - 拔山 `enemy_10166_tjgdlb` (and `_2`; kind inkWarden). Talent `1` (`enemy_tjgdlb_print_dmg_scale`): the stamp's
//   damage to it is multiplied by `damage_scale`. Standing on a character tile it stops that tile's patch from being
//   printed: that is the system's own list (`_enemyAbleToBlockPrintingKeys`).
// - 饷事 `enemy_3012_tjgcb` (kind inkCarrier): a unit of the players' side (`_sideTypeIndex` 2) that attacks nothing;
//   reaching its route's end it adds `cost` DP (`enemy_tjgcb_charge_cost`, ON_OWNER_REACH_EXIT). It costs no Life
//   Point and is not counted.
import clocks from '../../data/arkpedia-ink-animations.json' with { type: 'json' };
import { INK_SOLDIERS, PRINT_BLOCKERS, INK_FRIEND } from './stage-ink.js';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const type = a => a?.$type?.split('+')[1]?.split(',')[0] ?? a?.$type;
const types = list => (list ?? []).map(type).join();
const own = r => !!r?.prefabKey && r.key === r.prefabKey;
export const INK_ARCHERS = Object.freeze(['enemy_10165_tjggb', 'enemy_10165_tjggb_2']);
export const isInkGiver = r => own(r) && INK_SOLDIERS.includes(r.key);
export const isInkArcher = r => own(r) && INK_ARCHERS.includes(r.key);
export const isInkWarden = r => own(r) && PRINT_BLOCKERS.includes(r.key);
export const isInkCarrier = r => own(r) && r.key === INK_FRIEND;
export const isInkEnemy = r => isInkGiver(r) || isInkArcher(r) || isInkWarden(r) || isInkCarrier(r);
const GIVER_TEXT = '靠近敌方单位后，自身消失并使其获得自身部分攻击力、防御力与法术抗性，每个单位最多生效三次';
const ARCHER_TEXTS = ['三连击', '优先攻击字格上的友方单位'];
const WARDEN_TEXTS = ['受到活字印章拓印的伤害减少', '站在字格上时，使所在字格以及相连的所有字格上的字不被拓印生效'];
const CARRIER_TEXTS = ['友好单位', '进入目标点后提供部署费用'];
const texts = r => r.abilities.map(a => a.text);
const talentBuffs = n => (n?.['1'] ?? []).find(c => c._buffs?.length)?._buffs ?? [];
const root = (r, n) => n?.[r.prefabKey]?.find(x => '_modes' in x);

export function inkGiverNative(r, n) {
  const bb = r?.talents?.bb ?? {}, T = n?.$template?.('enemy_tjgxb_buff_other')?.eventToActions?.ON_BUFF_START, made = T?.[4]?._buff;
  return isInkGiver(r) && r.applyWay === 'MELEE' && r.stats.motion === 'WALK' && !r.skills.length && same(texts(r), [GIVER_TEXT])
    && same(Object.keys(bb).sort(), ['1.atk_scale', '1.def_scale', '1.magic_resistance_scale', '1.max_stack_cnt', '1.range_radius'])
    && bb['1.atk_scale'] > 0 && bb['1.def_scale'] > 0 && bb['1.magic_resistance_scale'] > 0 && Number.isSafeInteger(bb['1.max_stack_cnt']) && bb['1.max_stack_cnt'] >= 1 && bb['1.range_radius'] > 0
    && root(r, n)?._sideTypeIndex === 1 && root(r, n)._modes.length === 3 && talentBuffs(n)[0]?.templateKey === 'enemy_tjgxb_buff_other'
    && types(T) === 'FilterByBuffStackCount,AssignAttributeToBB,AssignAttributeToBB,AssignAttributeToBB,CreateBuff,CreateBuff,SwitchMode,InstantKill'
    && T[7]._targetType === 'BUFF_SOURCE' && T[7]._skipReborn === true
    && T[0]._buffKey === 'enemy_tjgxb[buff]' && T[0]._stackCountKey === 'max_stack_cnt' && T[0]._condType === 'LT'
    && same(T.slice(1, 4).map(x => [x._targetType, x._attributeType, x._scaleVar]), [['BUFF_SOURCE', 'ATK', 'atk_scale'], ['BUFF_SOURCE', 'DEF', 'def_scale'], ['BUFF_SOURCE', 'MAGIC_RESISTANCE', 'magic_resistance_scale']])
    && made?.buffKey === 'enemy_tjgxb[buff]' && made.overrideType === 'STACK' && made.lifeTimeType === 'INFINITY'
    && same(made.attributes.attributeModifiers.map(m => [m.attributeType, m.formulaItem]), [['ATK', 'ADDITION'], ['DEF', 'ADDITION'], ['MAGIC_RESISTANCE', 'ADDITION']]);
}
const archerClock = (key, c = clocks) => { const e = c.enemies?.[key], at = e?.events?.Attack ?? []; return { duration: e?.durations?.Attack, releases: at.filter(x => x.name === 'OnAttack').map(x => x.time) }; };
export function inkArcherNative(r, n, c = clocks) {
  const attack = (n?.Attack ?? []).find(x => '_additionalTimes' in x), pick = (n?.$siblings?.(n?.Default?.[0]?._attackTrigger) ?? []).find(x => '_secondaryFilter' in x), clock = archerClock(r?.prefabKey, c);
  const shot = n?.$projectile?.('projectile_enemy_tjggb') ?? [];
  return isInkArcher(r) && r.applyWay === 'RANGED' && r.stats.motion === 'WALK' && r.stats.rangeRadius > 0 && !r.skills.length && !Object.keys(r.talents.bb).length && same(texts(r), ARCHER_TEXTS)
    && root(r, n)?._sideTypeIndex === 1 && root(r, n)._modes.length === 1
    && attack?._additionalTimes === 2 && attack._waitAttackEventForAllAttacks === 1 && attack._projectileKey === 'projectile_enemy_tjggb' && attack._damageType === 1 && attack._atkScale === 1 && attack._animKey === 'Attack'
    && pick?._secondaryFilter === 3 && pick._buffKey === 'act49side_on_char_tile' && pick._targetSide === 2 && pick._targetMotion === 1 && pick._maxNum === 1
    && shot.some(x => x._speed === 10) && clock.releases.length === 3 && clock.duration > clock.releases[2] && clock.releases[0] > 0;
}
export function inkWardenNative(r, n) {
  const bb = r?.talents?.bb ?? {}, T = n?.$template?.('enemy_tjgdlb_print_dmg_scale')?.eventToActions?.ON_TAKE_DAMAGE;
  return isInkWarden(r) && r.applyWay === 'MELEE' && r.stats.motion === 'WALK' && !r.skills.length && same(texts(r), WARDEN_TEXTS)
    && same(Object.keys(bb), ['1.damage_scale']) && bb['1.damage_scale'] > 0 && bb['1.damage_scale'] < 1
    && root(r, n)?._sideTypeIndex === 1 && root(r, n)._modes.length === 1
    && same(talentBuffs(n).map(b => [b.buffKey, b.templateKey, b.lifeTimeType]), [['enemy_tjgdlb_print_dmg_scale', 'enemy_tjgdlb_print_dmg_scale', 2]])
    && types(T) === 'CheckModifierContainsKey,DamageScale' && T[0]._customKey === 'act49side_print_dmg';
}
export function inkCarrierNative(r, n) {
  const bb = r?.talents?.bb ?? {}, T = n?.$template?.('enemy_tjgcb_charge_cost')?.eventToActions?.ON_OWNER_REACH_EXIT;
  return isInkCarrier(r) && r.applyWay === 'NONE' && r.stats.motion === 'WALK' && r.stats.lpr === 0 && r.notCountInTotal === true && !r.skills.length && same(texts(r), CARRIER_TEXTS)
    && same(Object.keys(bb), ['1.cost']) && Number.isSafeInteger(bb['1.cost']) && bb['1.cost'] > 0
    && root(r, n)?._sideTypeIndex === 2 && talentBuffs(n).some(b => b.templateKey === 'enemy_tjgcb_charge_cost')
    && types(T) === 'ModifyCost' && T[0]._blackboardKey === 'cost' && T[0]._sourceType === 'BUFF_OWNER';
}
export const inkEnemyNative = (r, n) => isInkGiver(r) ? inkGiverNative(r, n) : isInkArcher(r) ? inkArcherNative(r, n) : isInkWarden(r) ? inkWardenNative(r, n) : isInkCarrier(r) ? inkCarrierNative(r, n) : false;
/** The ability a record's talent `1` carries (enemy-features.js sends each record of that shared key to its review). */
export function inkTalentAbility(r) {
  const bb = r.talents.bb;
  if (isInkGiver(r)) return { kind: 'inkGiver', params: () => ({ radius: bb['1.range_radius'], max: bb['1.max_stack_cnt'], atk: bb['1.atk_scale'], def: bb['1.def_scale'], res: bb['1.magic_resistance_scale'], family: [...INK_SOLDIERS] }) };
  if (isInkWarden(r)) return { kind: 'inkWarden', params: () => ({ scale: bb['1.damage_scale'] }) };
  if (isInkCarrier(r)) return { kind: 'inkCarrier', params: () => ({ dp: bb['1.cost'] }) };
  return null;
}
const part = (match, native, note) => ({ matchesRecord: match, covers: native, note });
export const INK_FEATURES = Object.freeze({
  [`ability:${GIVER_TEXT}`]: { ...part(isInkGiver, inkGiverNative, '操戈: gives another enemy part of its stats and dies (kind inkGiver, on its talent)'), explains: text => text === GIVER_TEXT },
  [`ability:${ARCHER_TEXTS[0]}`]: { ...part(isInkArcher, inkArcherNative, '挽弓: three shots an attack, a unit on a character tile first (kind inkArcher)'), explains: text => ARCHER_TEXTS.includes(text),
    ability: r => ({ kind: 'inkArcher', params: () => ({ clip: 'Attack', ...archerClock(r.prefabKey), speed: 10, mark: 'act49side_on_char_tile' }) }) },
  [`ability:${ARCHER_TEXTS[1]}`]: part(isInkArcher, inkArcherNative, '挽弓: its preference'),
  [`ability:${WARDEN_TEXTS[0]}`]: { ...part(isInkWarden, inkWardenNative, '拔山: takes less from the stamp and keeps its patch of tiles from being printed (kind inkWarden, on its talent)'), explains: text => WARDEN_TEXTS.includes(text) },
  [`ability:${WARDEN_TEXTS[1]}`]: part(isInkWarden, inkWardenNative, '拔山: the print it stops'),
  [`ability:${CARRIER_TEXTS[0]}`]: { ...part(isInkCarrier, inkCarrierNative, '饷事: a friendly unit that gives DP at its route\'s end (kind inkCarrier, on its talent)'), explains: text => CARRIER_TEXTS.includes(text),
    unitProperties: { side: 'neutral' } },
  [`ability:${CARRIER_TEXTS[1]}`]: part(isInkCarrier, inkCarrierNative, '饷事: the DP'),
});
