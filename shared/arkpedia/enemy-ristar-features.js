// SPDX-License-Identifier: GPL-3.0-or-later
// 'Planetary Debris' (enemy_1334_ristar, EnemyRistar), Lone Trail. Evidence: data/arkpedia-gravity-source.json (pinned
// CN battle/enm_pfb_13.ab prefab with its trigger colliders, and the templates). Review: docs/STAGE-GRAVITY-REVIEW.md.
// Runtime: server/sim/content/arkpedia-enemy-ristar.js.
//
// Default mode (0), the only one a stage reaches without the boss Cstlrs (enemy_1543_cstlrs, not implemented; its
// stages stay blocked by it, and the runtime refuses a Ristar on a map that spawns one):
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
import source from '../../data/arkpedia-gravity-source.json' with { type: 'json' };

export const RISTAR = 'enemy_1334_ristar';
export const CSTLRS = 'enemy_1543_cstlrs';
export const isRistar = r => r?.prefabKey === RISTAR && r.key === RISTAR;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const type = a => a?.$type?.split('+')[1]?.split(',')[0];
const types = list => (list ?? []).map(type).join();
const RAILS = ['tile_ristar_road', 'tile_ristar_road_forbidden'];
const DEFAULT_KEYS = ['HitAlly.ally_damage', 'HitAlly.damage_scale', 'HitCounter.anti_duration', 'HitCounter.max_hit_count',
  'HitEnemy.damage_resistance', 'HitEnemy.damage_scale', 'HitEnemy.enemy_damage', 'HitEnemy.force', 'HitEnemy.stun'];

function prefabReviewed(n) {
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

let reviewed;
function nativeReviewed() { return reviewed ??= prefabReviewed(source); }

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
let crossroadsOk;
/** The Crossroads' Ristar abilities against the pinned prefab and templates. */
export function crossroadsRistarReviewed(n = source) {
  return n === source ? crossroadsOk ??= crossroadsReviewed(source) : crossroadsReviewed(n);
}

/** Every level: the record's fixed shape. Level 0 carries every Default-mode number; levels 1 (StarMark only) and 2
 * (a partial Default list that replaces level 0's) are reviewed as records, but no supported stage uses them
 * (compileGravity refuses a Ristar of another level). */
export function ristarNative(r, n = source) {
  if (!isRistar(r) || r.rank !== 'BOSS' || r.applyWay !== 'NONE' || r.stats.motion !== 'WALK' || r.stats.lpr !== 0 || !r.notCountInTotal
    || !same(r.abilities, [{ text: '-', format: 'NORMAL' }]) || !same(r.skills.map(s => s.prefabKey), ['RistarBoom', 'CloseAttack', 'CloseAttack2'])
    || r.skills.some(s => s.cooldown !== 10000 || s.initCooldown !== 10000 || s.spCost !== 0)) return false;
  if (r.level === 0 && !(same(Object.keys(r.talents.bb).filter(k => !/^(StarMark|CloseAura|DeathGlobalBuff)\./.test(k)).sort(), DEFAULT_KEYS)
    && ristarParams(r))) return false;
  return n === source ? nativeReviewed() : prefabReviewed(n);
}

/** The Default-mode numbers of a level-0 record. */
export function ristarParams(r) {
  // A level that overwrites the talent list (level 2) lacks some values: they stay null, and the runtime refuses them
  // (compileGravity already refuses every stage with such a level).
  const bb = r.talents.bb, v = key => Number.isFinite(bb[key]) ? bb[key] : null, p = {
    enemy: { damage: v('HitEnemy.enemy_damage'), scale: v('HitEnemy.damage_scale'), force: v('HitEnemy.force'), stun: v('HitEnemy.stun') },
    ally: { damage: v('HitAlly.ally_damage'), scale: v('HitAlly.damage_scale') },
    maxHit: v('HitCounter.max_hit_count'), antiDuration: v('HitCounter.anti_duration'),
    // Prefab constants (reviewed above).
    radius: .6, cooldown: 2, counterInterval: .03, startDuration: .2, startMove: 1, hitAdd: 1, rails: RAILS,
  };
  const ok = v => v === null || v >= 0;
  return [p.enemy.damage, p.enemy.scale, p.enemy.force, p.enemy.stun, p.ally.damage, p.ally.scale, p.antiDuration].every(ok)
    && (p.maxHit === null || Number.isSafeInteger(p.maxHit) && p.maxHit > 0) ? p : null;
}

const covers = r => ristarNative(r);
const part = note => ({ matchesRecord: isRistar, covers, note });
const DORMANT = 'dormant: only the boss Cstlrs switches the Ristar out of Default mode (its stages stay blocked by it)';
export const RISTAR_FEATURES = Object.freeze({
  'talent:HitCounter': { ...part('Planetary Debris: rails, gravity fall, the hit counter push, collisions (kind ristar)'),
    // HitEnemy, HitAlly, HitCounter wrappers of Default mode and its one common ability; the StarP1/StarP2/AfterBoom
    // wrappers are not reachable (see DORMANT).
    nativeClaim: () => ({ wrappers: 3, active: 1 }),
    ability: r => ({ kind: 'ristar', params: () => ristarParams(r) }) },
  'talent:HitEnemy': part('Planetary Debris: collision with enemies'),
  'talent:HitAlly': part('Planetary Debris: collision with operators on low ground'),
  'talent:StarMark': part(`Star Ring marks (${DORMANT})`),
  'talent:CloseAura': part(`Star Ring aura (${DORMANT})`),
  'talent:DeathGlobalBuff': part(`After the Star Ring blast (${DORMANT})`),
  'skill:RistarBoom': part(`Star Ring blast (${DORMANT})`),
  'skill:CloseAttack': part(`Star Ring close attack (${DORMANT})`),
  'skill:CloseAttack2': part(`Star Ring close attack, second form (${DORMANT})`),
});
/** `ability:-` (the handbook's empty line) for the Ristar. */
export const RISTAR_EMPTY_LINE = part('Planetary Debris: no handbook text; its talents carry the behaviour');
