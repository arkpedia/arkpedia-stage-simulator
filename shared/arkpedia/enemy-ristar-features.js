// SPDX-License-Identifier: GPL-3.0-or-later
// 'Planetary Debris' (enemy_1334_ristar, EnemyRistar), Lone Trail. Evidence: data/arkpedia-gravity-source.json (pinned
// CN battle/enm_pfb_13.ab prefab with its trigger colliders, and the templates). Review: docs/STAGE-GRAVITY-REVIEW.md.
// Runtime: server/sim/content/arkpedia-enemy-ristar.js.
//
// Default mode (0); the Star Ring modes (1 StarP1, 2 StarP2, 3 AfterBoom) only the boss Kristen (enemy_1543_cstlrs,
// enemy-cstlrs-features.js) reaches. They are reviewed below (starReviewed) and described in the runtime.
// - HitCounter `enemy_ristar_hit_counter` (0.03 s): HP never drops (min_hp_ratio 1); each landed hit records a direction
//   (a non-enemy source: its facing; an enemy: away from it, and the count restarts) and, while it is not moving by
//   itself, adds hit_add (1). At max_hit_count with a rail tile next to it in that direction: RistarMove there, the
//   start buff (0.2 s INVINCIBLE, MOVE_SPEED MULTIPLIER +1) and `enenmy_ristar_anti_gravity` for anti_duration.
// - HitEnemy / HitAlly (trigger circles, radius 0.6; 2 s per target): while it moves by itself, other WALK enemies take
//   enemy_damage Physical x damage_scale and are knocked back (force) along its motion; operators on LOWLAND tiles take
//   ally_damage Physical x damage_scale.
// - `enemy_ristar_passable`: while it stands, its tile is obstacle-like and refuses deployment.
// - hitRangeId x-5: only units on its tile or the 4 next to it select it. Cannot be blocked or shifted (a push makes
//   hit_count max_hit_count instead), immune to Slow, aggression -1.
// The gravity fall (`gractrl_s_ristar`) and the slow start after a turn of gravity belong to the controller
// (stage-gravity.js); the runtime joins them.
import REVIEWS from '../../data/arkpedia-device-reviews.json' with { type: 'json' };

export const RISTAR = 'enemy_1334_ristar';
export const CSTLRS = 'enemy_1543_cstlrs';
export const isRistar = r => r?.prefabKey === RISTAR && r.key === RISTAR;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const type = a => a?.$type?.split('+')[1]?.split(',')[0];
const types = list => (list ?? []).map(type).join();
const RAILS = ['tile_ristar_road', 'tile_ristar_road_forbidden'];
const DEFAULT_KEYS = ['HitAlly.ally_damage', 'HitAlly.damage_scale', 'HitCounter.anti_duration', 'HitCounter.max_hit_count',
  'HitEnemy.damage_resistance', 'HitEnemy.damage_scale', 'HitEnemy.enemy_damage', 'HitEnemy.force', 'HitEnemy.stun'];
// Level 0's Default-mode talents. Levels 1 and 2 list only what differs and are read over these, as for the sparse
// boss levels: the wiki gives CW-P's level 2 collisions as 40 % of 3000 on operators and 320 % on enemies, which only
// the overlay yields. ristarNative checks level 0 against this table.
const LEVEL0_DEFAULT = Object.freeze({ 'HitAlly.ally_damage': 3000, 'HitAlly.damage_scale': 1, 'HitCounter.anti_duration': 0,
  'HitCounter.max_hit_count': 20, 'HitEnemy.damage_resistance': .7, 'HitEnemy.damage_scale': 2.1, 'HitEnemy.enemy_damage': 3000,
  'HitEnemy.force': 1, 'HitEnemy.stun': 0 });
// What each sparse level may list: level 1 retunes the Star Ring marks only, level 2 the Default-mode hits.
const SPARSE_KEYS = Object.freeze({ 1: /^StarMark\./, 2: /^(HitEnemy|HitAlly|HitCounter)\./ });
// Level 0's Star Ring talents (StarMark, CloseAura, DeathGlobalBuff); level 1 retunes four StarMark keys over them.
const LEVEL0_STAR = Object.freeze({ 'StarMark.max_stack_cnt': 80, 'StarMark.magic_resistance': -80, 'StarMark.def': -4000,
  'StarMark.change1_stack_cnt': 10, 'StarMark.change2_stack_cnt': 30, 'StarMark.change3_stack_cnt': 50, 'CloseAura.attack_speed': -25,
  'DeathGlobalBuff.move_speed': .1, 'StarMark.max_hp': .5, 'StarMark.damage_resistance': .3 });
/** A level's talents read over level 0's tables. */
export const ristarTalents = r => r.level === 0 ? r.talents.bb : { ...LEVEL0_DEFAULT, ...LEVEL0_STAR, ...r.talents.bb };

function prefabReviewed(n) {
  if (!n?.prefabs?.[RISTAR]) return false;
  const P = new Map((n.prefabs[RISTAR]?.components ?? []).map(c => [c.pathId, c.data]));
  const T = k => n.templates?.[k]?.eventToActions;
  const root = P.get('-8800788456267007288');
  const enemyAura = P.get('96389374498486984'), enemyCheck = P.get('-2655322194998740280');
  const allyAura = P.get('2305428181670345416'), allyCheck = P.get('6502739371516934856');
  const counter = P.get('30244696607537864')?._buffs ?? [];
  const radius = id => Math.abs((P.get(id)?.m_Radius ?? 0) - .6) < 1e-6 && P.get(id).m_IsTrigger === true;
  const keys = list => list.map(b => b.buffKey);
  const hit = T('enemy_ristar_hit_counter'), take = hit?.ON_TAKE_DAMAGE ?? [], tick = hit?.ON_BUFF_TRIGGER ?? [];
  const push = tick[2]?._succeedNodes ?? [], start = push[3]?._buff;
  const knock = T('enemy_ristar_knockback')?.ON_BUFF_START?.[0], strike = T('enemy_ristar_enemy_damage')?.ON_BUFF_START?.[0];
  const crush = T('enemy_ristar_ally_damage')?.ON_BUFF_START?.[0]?._succeedNodes ?? [];
  const scaleE = T('enemy_ristar_enemy_passive')?.ON_OUTPUT_MODIFIER ?? [], scaleA = T('enemy_ristar_ally_passive')?.ON_OUTPUT_MODIFIER ?? [];
  const stand = T('enemy_ristar_passable')?.ON_BUFF_TRIGGER?.[0];
  return root?._modes?.length === 4 && root._modes[0].m_PathID === '7495581967244769992'
    // HitEnemy: own side (other enemies), WALK, 2 s per target, a 0.6 trigger circle; HitAlly: the other side, any motion.
    && enemyAura?._targetValidator?.m_PathID === '-2655322194998740280' && enemyAura._selector.m_PathID === '0'
    && enemyCheck?._targetOptions?.targetSide === 1 && enemyCheck._targetOptions.targetMotion === 1 && enemyCheck._cooldown === 2
    && same(keys(enemyAura._buffs), ['enemy_ristar_knockback', 'enemy_ristar_enemy_damage']) && same(keys(enemyAura._passiveBuffs), ['enemy_ristar_enemy_passive'])
    && allyAura?._targetValidator?.m_PathID === '6502739371516934856' && allyAura._selector.m_PathID === '0'
    && allyCheck?._targetOptions?.targetSide === 2 && allyCheck._targetOptions.targetMotion === 3 && allyCheck._cooldown === 2
    && same(keys(allyAura._buffs), ['enemy_ristar_ally_damage']) && same(keys(allyAura._passiveBuffs), ['enemy_ristar_ally_passive'])
    && radius('-6290370817222591800') && radius('-4090578065521657144')
    && same(counter.map(b => [b.buffKey, Math.round(b.triggerInterval * 100) / 100, b.blackboard.map(x => [x.key, x.value])]),
      [['enemy_ristar_hit_counter', .03, [['hit_count', 0], ['hit_add', 1], ['min_hp_ratio', 1]]], ['enemy_ristar_available_mark', .03, []]])
    && types(take) === 'HpNoLessThanCertainPercentModifier,RistarRecordDirection,IfElse' && take[1]._source === 'MODIFIER_SOURCE'
    && same(take[2]._conditionNode._buffKeys, ['enemy_cbsisy_t'])
    && types(take[2]._failNodes) === 'IfEnemyIsMovingBySelf,IfNot,ModifyBlackboard' && take[2]._failNodes[2]._fromBlackboardKeys === 'hit_add'
    && types(tick) === 'SpShowBuff,FilterByExecuteBlackboardValue,IfElse' && tick[1]._blackboardKey === 'hit_count'
    && tick[1]._anotherKeyToCompare === 'max_hit_count' && tick[1]._condType === 'GE'
    && same(tick[2]._conditionNode._tileKeyList, RAILS)
    && types(push) === 'ModifyBlackboard,RistarMove,CreateBuff,CreateBuff,RewriteTileOptions' && push[1]._isAllyTrigger === true
    && push[2]._buff.buffKey === 'enenmy_ristar_anti_gravity' && push[2]._buff.overrideKey === 'gractrl_block' && push[2]._buff.durationKey === 'anti_duration'
    && start?.buffKey === 'enemy_ristar_start' && Math.abs(start.lifeTime - .2) < 1e-6 && same(start.attributes.abnormalFlags, ['INVINCIBLE'])
    && same(start.attributes.attributeModifiers.map(m => [m.attributeType, m.formulaItem, m.value]), [['MOVE_SPEED', 'MULTIPLIER', 1]])
    // Collisions only while it moves by itself; Crossroads is exempt from both.
    && [knock, strike].every(x => type(x) === 'IfElse' && type(x._conditionNode) === 'IfEnemyIsMovingBySelf' && x._conditionNode._targetType === 'BUFF_SOURCE')
    && types(knock._succeedNodes[0]._failNodes) === 'KnockBackWithDirection' && knock._succeedNodes[0]._failNodes[0]._useSourceDirection === true
    && types(strike._succeedNodes[0]._failNodes).startsWith('FixedValueDamage,CreateBuff') && strike._succeedNodes[0]._failNodes[0]._damageType === 'PHYSICAL'
    && strike._succeedNodes[0]._failNodes[0]._damageKey === 'enemy_damage' && strike._succeedNodes[0]._failNodes[1]._buff.buffKey === 'stun'
    && types(crush).startsWith('CheckHeightTypeOfCharacterRootTile,FixedValueDamage') && crush[0]._heightType === 'LOWLAND'
    && crush[1]._damageType === 'PHYSICAL' && crush[1]._damageKey === 'ally_damage'
    && types(scaleE).startsWith('IfTargetSide,DamageScale') && scaleE[0]._sideMask === 'ENEMY'
    && types(scaleA) === 'IfTargetSide,IfElse' && scaleA[0]._sideMask === 'ALLY'
    && type(stand?._conditionNode) === 'IfEnemyIsMovingBySelf' && types(stand._failNodes?.[0]?._failNodes) === 'RewriteTileOptions,CreateBuff'
    && stand._failNodes[0]._failNodes[0]._isObstacleLike === true;
}

/** Compare the pinned Debris prefab and Star Ring modes against gravity evidence `n`. */
export function ristarEvidenceReviewed(n) {
  return !!n && prefabReviewed(n) && starReviewed(n);
}

// 'Crossroads' (enemy_1331_cbsisy[_2]) against the Debris, from the pinned enemy_1331_cbsisy prefab (both variants
// share the tree: enemy-crossroads-features.js pins their closures as identical). PhysicsRange shapes are trigger
// BoxCollider2D components in map axes (x = column, y = row); they meet the Debris's own 0.4 trigger circle.
// - AntiRistar (aura on the Debris): `enemy_cbsisy_block_gractrl` (overrideKey gractrl_block, holds the gravity fall)
//   and `enemy_cbsisy_move_ristar` every 0.01 s: direction from the Crossroads to the Debris (RistarRecordDirection,
//   aura), and with a rail next to it that way RistarMove there (no start buff). Range: a 0.3 x 2.0 and a 1.5 x 0.3 box.
// - RistarSpeedDown (aura): MOVE_SPEED MULTIPLIER -0.7 (overrideKey gractrl_block) inside a 0.3 x 0.3 box 1.05 above or
//   below.
// - AttackTriggerForRistar: every 0.1 s CloseAttackForRistar on its next OnAttack event: one Debris inside the
//   AntiRistar cross (hit range ignored), Arts, ATK x 1.
// - FourDirAttackForRistar (with the 1 s AttackTrigger cast): four projectile_enemy_cbsisy_2 lasers (speed 6, life 0.2,
//   radius 0.2) that hit only a Debris, Arts, ATK x 1.
// A Crossroads hit on the Debris (enemy_ristar_hit_counter, source with enemy_cbsisy_t): the count is zeroed, and with a
// rail next to it in the recorded direction (away from the Crossroads; a laser's flight) RistarMove there plus the
// start buff; it never adds a hit.
export const CROSSROADS_RISTAR = Object.freeze({
  body: .4, cross: [[.15, 1], [.75, .15]], slowBoxes: [[0, 1.05], [0, -1.05]], slowHalf: .15, slow: -.7,
  pushInterval: .01, closeInterval: .1, closeScale: 1, laserScale: 1, laserRadius: .2,
});
function crossroadsReviewed(n) {
  const C = new Map((n.prefabs?.enemy_1331_cbsisy?.components ?? []).map(c => [c.pathId, c.data]));
  const R = new Map((n.prefabs?.[RISTAR]?.components ?? []).map(c => [c.pathId, c.data]));
  const T = k => n.templates?.[k]?.eventToActions;
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  const box = (id, w, h, y = 0) => { const d = C.get(id); return d?.m_IsTrigger === true && near(d.m_Size?.x, w) && near(d.m_Size?.y, h) && near(d.m_Offset?.x, 0) && near(d.m_Offset?.y, y); };
  const validator = id => C.get(id)?._targetId === RISTAR && C.get(id)._targetOptions?.targetSide === 1 && C.get(id)._targetOptions.targetMotion === 3;
  const buffs = id => (C.get(id)?._buffs ?? []).map(b => [b.buffKey, b.templateKey, b.overrideKey, Math.round(b.triggerInterval * 1000) / 1000,
    (b.attributes?.attributeModifiers ?? []).map(m => [m.attributeType, m.formulaItem, Math.round(m.value * 1e6) / 1e6, m.loadFromBlackboard])]);
  const aura = C.get('-2779664539215401811'), slow = C.get('-7555044745922220883'), close = C.get('1761137557717380269');
  const sel = C.get('-4192610357552681811'), laser = C.get('5449010322126466221');
  const fall = (n.prefabs?.sktok_gractrl?.components ?? []).flatMap(c => c.data._buffs ?? []).find(b => b.buffKey === 'gractrl_s_ristar');
  const push = T('enemy_cbsisy_move_ristar'), close2 = T('enemy_cbsisy_t_2')?.ON_BUFF_TRIGGER ?? [];
  const pushes = ['ON_BUFF_START', 'ON_BUFF_TRIGGER'].map(k => push?.[k] ?? []);
  const hit = T('enemy_ristar_hit_counter')?.ON_TAKE_DAMAGE?.[2]?._succeedNodes ?? [];
  return near(R.get('4039834965606251208')?.m_Radius, .4) && R.get('4039834965606251208').m_IsTrigger === true
    && fall?.overrideKey === 'gractrl_block'
    && aura?._targetValidator?.m_PathID === '6004218213568146605' && validator('6004218213568146605') && aura._removeBuffWhenTargetLeave === 1
    && same(buffs('-2779664539215401811'), [['enemy_cbsisy_block_gractrl', 'empty', 'gractrl_block', -1, []], ['enemy_cbsisy_move_ristar', 'enemy_cbsisy_move_ristar', '', .01, []]])
    && box('3398208476155604141', .3, 2) && box('-6157076801926796115', 1.5, .3)
    && slow?._targetValidator?.m_PathID === '-4962724136339182419' && validator('-4962724136339182419') && slow._removeBuffWhenTargetLeave === 1
    && same(buffs('-7555044745922220883'), [['enemy_cbsisy_ristar_speed_down', 'empty', 'gractrl_block', -1, [[6, 1, -.7, 0]]]])
    && box('7463974560466070701', .3, .3, 1.05) && box('-3782552359105991507', .3, .3, -1.05)
    && same(buffs('-8227178584758424403'), [['enemy_cbsisy_t_2', 'enemy_cbsisy_t_2', '', .1, []]])
    && types(close2) === 'TriggerAbility' && close2[0]._abilityName === 'CloseAttackForRistar' && close2[0]._castDirectly === true
    && close?._selector?.m_PathID === '-4192610357552681811' && close._waitForAttackEvent === 1 && close._damageType === 2
    && close._preDelay === 0 && close._atkScale === 1 && close._allowNoTarget === 1
    && sel?._buffKey === 'enemy_ristar_hit_counter' && sel._maxNum === 1 && sel._excludeOwner === 1
    && box('-9096127710033285971', .3, 2) && box('5980549181501795501', 1.5, .3)
    && laser?._projectileKey === 'projectile_enemy_cbsisy_2' && laser._atkScale === 1 && laser._damageType === 2 && laser._atkScaleKey === ''
    && pushes.every(l => types(l) === 'RistarRecordDirection,AssignBuffBlackboardFromOthers,IfElse' && l[0]._isAura === true
      && l[0]._source === 'BUFF_SOURCE' && same(l[2]._conditionNode._tileKeyList, RAILS)
      && types(l[2]._succeedNodes) === 'RistarMove,RewriteTileOptions' && l[2]._succeedNodes[0]._isAllyTrigger === true)
    && types(hit) === 'ModifyBlackboard,IfElse' && hit[0]._blackboardKeys === 'hit_count' && hit[0]._value === 0
    && types(hit[1]._succeedNodes) === 'RistarMove,CreateBuff,RewriteTileOptions' && hit[1]._succeedNodes[1]._buff?.buffKey === 'enemy_ristar_start';
}
/** The Crossroads' Ristar abilities against the pinned prefab and templates (or the pre-verified review table). */
export function crossroadsRistarReviewed(n) {
  return n === undefined ? REVIEWS.crossroadsRistar === true : !!n && crossroadsReviewed(n);
}

/** Every level: the record's fixed shape. Level 0 carries every Default-mode number (and must equal LEVEL0_DEFAULT);
 * levels 1 (StarMark only) and 2 (Default-mode hits only) are read over it. */
export function ristarNative(r, n) {
  if (!isRistar(r) || r.rank !== 'BOSS' || r.applyWay !== 'NONE' || r.stats.motion !== 'WALK' || r.stats.lpr !== 0 || !r.notCountInTotal
    || !same(r.abilities, [{ text: '-', format: 'NORMAL' }]) || !same(r.skills.map(s => s.prefabKey), ['RistarBoom', 'CloseAttack', 'CloseAttack2'])
    || r.skills.some(s => s.cooldown !== 10000 || s.initCooldown !== 10000 || s.spCost !== 0)) return false;
  if (r.level === 0 && !(same(Object.keys(r.talents.bb).filter(k => !/^(StarMark|CloseAura|DeathGlobalBuff)\./.test(k)).sort(), DEFAULT_KEYS)
    && DEFAULT_KEYS.every(k => r.talents.bb[k] === LEVEL0_DEFAULT[k])
    && same(Object.keys(r.talents.bb).filter(k => /^(StarMark|CloseAura|DeathGlobalBuff)\./.test(k)).sort(), Object.keys(LEVEL0_STAR).sort())
    && Object.entries(LEVEL0_STAR).every(([k, v]) => r.talents.bb[k] === v) && ristarParams(r))) return false;
  if (r.level > 0 && !(SPARSE_KEYS[r.level] && Object.keys(r.talents.bb).every(k => SPARSE_KEYS[r.level].test(k)) && ristarParams(r))) return false;
  return n === undefined ? REVIEWS.ristar === true : !!n && prefabReviewed(n) && starReviewed(n);
}

/** The Default-mode numbers of a record (a sparse level read over level 0). */
export function ristarParams(r) {
  const bb = ristarTalents(r), v = key => Number.isFinite(bb[key]) ? bb[key] : null, p = {
    enemy: { damage: v('HitEnemy.enemy_damage'), scale: v('HitEnemy.damage_scale'), force: v('HitEnemy.force'), stun: v('HitEnemy.stun'),
      resistance: v('HitEnemy.damage_resistance') },
    ally: { damage: v('HitAlly.ally_damage'), scale: v('HitAlly.damage_scale') },
    maxHit: v('HitCounter.max_hit_count'), antiDuration: v('HitCounter.anti_duration'),
    // Prefab constants (reviewed above).
    radius: .6, cooldown: 2, counterInterval: .03, startDuration: .2, startMove: 1, hitAdd: 1, rails: RAILS,
    star: starParams(r, bb),
  };
  const ok = v => v !== null && v >= 0;
  return [p.enemy.damage, p.enemy.scale, p.enemy.force, p.enemy.stun, p.enemy.resistance, p.ally.damage, p.ally.scale, p.antiDuration].every(ok)
    && p.enemy.resistance < 1 && Number.isSafeInteger(p.maxHit) && p.maxHit > 0 && p.star ? p : null;
}

/** Star Ring numbers: StarMark/CloseAura/DeathGlobalBuff talents, the three skills' scales, the reviewed constants. */
function starParams(r, bb) {
  const sk = k => r.skills.find(s => s.prefabKey === k)?.bb ?? {};
  const star = {
    close: [sk('CloseAttack').CloseAttackATKScale, sk('CloseAttack2').CloseAttack2ATKScale], boom: sk('RistarBoom').RistarBoomATKScale,
    aspd: bb['CloseAura.attack_speed'], def: bb['StarMark.def'], res: bb['StarMark.magic_resistance'], maxStack: bb['StarMark.max_stack_cnt'],
    dr: bb['StarMark.damage_resistance'], maxHp: bb['StarMark.max_hp'], move: bb['DeathGlobalBuff.move_speed'],
    // Pinned (starReviewed): the count stack's maxStackCnt and _useOneAsMinCnt, RistarBoom's _preDelay, the 0.5 s
    // INVINCIBLE after a Ring ends, the 2.5 s boom warning / boom_wait fallback, the captures' 0.2 s trigger interval.
    stackCap: 100, minStacks: 2, boomDelay: 2, revertInvincible: .5, boomWait: 2.5, captureInterval: .2,
  };
  const fin = v => Number.isFinite(v);
  return star.close.every(v => fin(v) && v > 0) && fin(star.boom) && star.boom > 0 && fin(star.aspd) && star.aspd <= 0
    && fin(star.def) && star.def <= 0 && fin(star.res) && star.res <= 0 && Number.isSafeInteger(star.maxStack) && star.maxStack > 0
    && fin(star.dr) && star.dr >= 0 && star.dr < 1 && fin(star.maxHp) && star.maxHp >= 0 && fin(star.move) && star.move >= 0 ? star : null;
}

// The Star Ring modes against the pinned prefab and templates: what the runtime and starParams rely on.
function starReviewed(n) {
  if (!n?.prefabs?.[RISTAR]) return false;
  const P = new Map((n.prefabs[RISTAR]?.components ?? []).map(c => [c.pathId, c.data]));
  const T = k => n.templates?.[k]?.eventToActions;
  const root = P.get('-8800788456267007288');
  const keys = list => (list ?? []).map(b => b.buffKey);
  const mods = b => (b?.attributes?.attributeModifiers ?? []).map(m => [m.attributeType, m.formulaItem, m.value, m.loadFromBlackboard]);
  const everyone = id => { const s = P.get(id); return s?._targetSide === 2 && s._targetMotion === 3 && !s._limitTargetNum; };
  const square = id => P.get(id)?._rangeId === 'x-4';
  const attack = (id, sel, range, key) => { const a = P.get(id); return a?._selector?.m_PathID === sel && everyone(sel) && square(range)
    && a._atkScaleKey === key && a._damageType === 2 && a._preDelay === 0 && a._cooldown === 0; };
  const aura = (id, range) => { const a = P.get(id); return same(keys(a?._buffs), ['enemy_ristar_close_debuff']) && same(mods(a._buffs[0]), [[7, 0, 0, 1]])
    && a._removeBuffWhenTargetLeave === 1 && square(range); };
  const mark = (id, first) => { const b = P.get(id)?._buffs; return same(keys(b), [first, 'enemy_ristar_def_reduce', 'enemy_ristar_boss_buff_trigger'])
    && same(mods(b[1]), [[20, 0, 1, 0]]); };
  const boom = P.get('4740349649431935688'), death = P.get('-2978505233822401848'), deathCheck = P.get('-8486681705526281528');
  const lethal = k => { const t = T(k)?.ON_TAKE_DAMAGE?.[0]; return type(t) === 'IfElse' && type(t._conditionNode) === 'CompareModifierValueWithTargetType'
    && t._conditionNode._condType === 'GE' && t._conditionNode._targetType === 'HP' && t._conditionNode._ratio === 1 ? t._succeedNodes : null; };
  const l1 = lethal('enemy_ristar_star_mode'), l2 = lethal('enemy_ristar_star_mode_2');
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  const reduce = T('enemy_ristar_def_reduce')?.ON_TAKE_DAMAGE ?? [], heal = T('enemy_ristar_mode_heal')?.ON_BUFF_START ?? [];
  const bossBuff = T('enemy_ristar_boss_buff'), fall = T('gractrl_s_ristar')?.ON_BUFF_TRIGGER?.[0];
  return same(root?._modes?.map(m => m.m_PathID), ['7495581967244769992', '-1457233298934613304', '-112834290248926520', '-904184899942237496'])
    && attack('7355289987548822216', '-8487708831438030136', '4893714482992691912', 'CloseAttackATKScale')
    && attack('-6353568711143933240', '-1110094790686491960', '283472135767243464', 'CloseAttack2ATKScale')
    && aura('-8255493846805464376', '4076396330455644872') && aura('-7626703346797659448', '-5513585379707077944')
    && mark('-3799609626044286264', 'enemy_ristar_star_mode') && mark('1729408522909301448', 'enemy_ristar_star_mode_2')
    && same(mods(P.get('1729408522909301448')._buffs[0]), [[0, 1, 0, 1]])
    && boom?._selector?.m_PathID === '-2537654868406191416' && everyone('-2537654868406191416') && boom._preDelay === 2
    && boom._affectedBySlowDown === 0 && boom._atkScaleKey === 'RistarBoomATKScale' && boom._damageType === 2
    && same(keys(death?._buffs), ['enemy_ristar_death_buff']) && same(mods(death._buffs[0]), [[6, 1, 0, 1]]) && death._buffs[0].maxStackCnt === 99
    && death._targetValidator?.m_PathID === '-8486681705526281528' && deathCheck?._targetOptions?.targetSide === 1
    && deathCheck._excludeKey === 1 && same(deathCheck._buffs, ['enemy_ristar_immune'])
    && same(keys(P.get('4848301168620321480')?._buffs), ['enemy_ristar_hit_counter'])
    && types(l1) === 'CancelModifier,FinishBuffsById,AlwaysNext,SwitchMode,CreateBuff' && !l1[3]._modeIndex
    && near(l1[4]._buff.lifeTime, .5) && same(l1[4]._buff.attributes.abnormalFlags, ['INVINCIBLE']) && l1[4]._buff.templateKey === 'enemy_ristar_mode_heal'
    && types(l2) === 'CancelModifier,FinishBuffsById,AlwaysNext,SwitchMode,CreateBuff,CreateBuff,TriggerAbility' && l2[3]._modeIndex === 3
    && near(l2[4]._buff.lifeTime, .5) && near(l2[5]._buff.lifeTime, 2.5) && same(l2[5]._buff.attributes.abnormalFlags, ['UNMOVABLE_PRIVATE', 'INVINCIBLE'])
    && l2[6]._abilityName === 'RistarBoom'
    && types(reduce).startsWith('CreateBuff,AttributeModifierWithCertainBuffCount,AttributeModifierWithCertainBuffCount')
    && reduce[0]._buff.buffKey === 'enemy_ristar_def_reduce_cnt' && reduce[0]._buff.maxStackCnt === 100 && reduce[0]._buff.overrideType === 'STACK'
    && reduce[1]._attributeType === 'DEF' && reduce[2]._attributeType === 'MAGIC_RESISTANCE' && !reduce[1]._useOneAsMinCnt
    && types(heal) === 'HealViaMaxHpRatio,FinishBuffsById' && heal[1]._buffKey === 'enemy_ristar_def_reduce_cnt'
    && types(bossBuff?.ON_BUFF_START) === 'AddEnemyBlockVolume' && bossBuff.ON_BUFF_START[0]._additionVolume === 1
    && types(bossBuff.ON_TAKE_DAMAGE) === 'DamageScale' && bossBuff.ON_TAKE_DAMAGE[0]._isOneMinus === true
    && type(fall?._conditionNode) === 'CheckContainsBuff' && same(fall._conditionNode._buffKeys, ['enemy_ristar_hit_counter']);
}
const covers = r => ristarNative(r);
const part = note => ({ matchesRecord: isRistar, covers, note });
const DORMANT = 'with Kristen on the field (enemy-cstlrs-features.js), kind ristar';
export const RISTAR_FEATURES = Object.freeze({
  'talent:HitCounter': { ...part('Planetary Debris: rails, gravity fall, the hit counter push, collisions (kind ristar)'),
    // HitEnemy, HitAlly, HitCounter wrappers of Default mode and its one common ability; the StarP1/StarP2/AfterBoom
    // wrappers belong to the same kind (Kristen switches them).
    nativeClaim: () => ({ wrappers: 3, active: 1 }),
    ability: r => ({ kind: 'ristar', params: () => ristarParams(r) }) },
  'talent:HitEnemy': part('Planetary Debris: collision with enemies'),
  'talent:HitAlly': part('Planetary Debris: collision with operators on low ground'),
  // Level 1 lists only StarMark: the kind rides on it when the record has no HitCounter group.
  // CW-S-4 Challenge adds to CloseAura.attack_speed and StarMark.damage_resistance (enemy_talent_blackb_add) on level 1,
  // which lists neither of the first: the base is the level read over level 0. starParams reads the sums.
  'talent:StarMark': { ...part(`Star Ring marks (${DORMANT})`),
    ability: r => r.talents.groups?.HitCounter ? null : { kind: 'ristar', params: () => ristarParams(r) },
    stageTalentBase: r => ristarTalents(r),
    stageAdditions: { 'CloseAura.attack_speed': v => Number.isFinite(v) && v <= 0 && v >= -100,
      'StarMark.damage_resistance': v => Number.isFinite(v) && v >= 0 && v < 1 } },
  'talent:CloseAura': part(`Star Ring aura (${DORMANT})`),
  'talent:DeathGlobalBuff': part(`After the Star Ring blast (${DORMANT})`),
  'skill:RistarBoom': part(`Star Ring blast (${DORMANT})`),
  'skill:CloseAttack': part(`Star Ring close attack (${DORMANT})`),
  'skill:CloseAttack2': part(`Star Ring close attack, second form (${DORMANT})`),
});
/** `ability:-` (the handbook's empty line) for the Ristar. */
export const RISTAR_EMPTY_LINE = part('Planetary Debris: no handbook text; its talents carry the behaviour');
