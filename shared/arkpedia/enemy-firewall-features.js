// SPDX-License-Identifier: GPL-3.0-or-later
// Chapter 17's firewall bosses. Runtime: server/sim/content/arkpedia-enemy-firewall.js. The firewall itself belongs to
// the boss system (stage-mainline17-boss.js), whose rules come from PRTS; what is in the boss's own data is here.
//
// AMa-10 `enemy_1590_muama` (kind firewallBoss): it cannot move.
// - Attack: `projectile_enemy_muama` (Arts, speed 10).
// - SameTargetAtkUp: each attack on the same target as the last adds `atk` (100) ATK, up to `max_stack_cnt` (4); another
//   target, and it starts over at one.
// - DamageResistance `enemy_muama_t[damage_resistance]` ON_TAKE_DAMAGE: CheckFirewallDamageSource, then Physical and
//   Arts damage scaled by one minus `damage_resistance` (0.9): what comes through a standing wall is cut to 10%.
// - HorizontalLineAttack / VerticalLine (clips Skill_Begin 1 s, Skill_Loop 1.5 s, Skill_End 2 s with its event at
//   0.633 s; needs a ground unit of the players' side in its three rows / columns): one shot along each of the three
//   rows (columns) toward the target's side, `projectile_enemy_muama_line_h` / `_v`: speed 10, at most 10 s, a 0.25
//   circle, the first ground unit it passes whether or not it can be selected. That unit takes ATK as Physical damage
//   and `enemy_muama_line_buff` for `stun` s: Stun, and `value` True damage each second.
// - Blink (cannot be silenced): to its next checkpoint (BlinkNode `_toNextCheckpoint`, never to the route's end), 2 s
//   before (clip Move) and 1.5 s after (clip Start). `enemy_muama_blink` for 5 s: when its tile changes,
//   `enemy_muama_trriger_env` triggers the boss system 0.1 s later (its wall is whole again around it).
import clocks from '../../data/arkpedia-leak-animations.json' with { type: 'json' };
import { mainline17BossNativeReviewed } from './stage-mainline17-boss.js';

const f32 = Math.fround;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const type = a => a?.$type?.split('+')[1]?.split(',')[0] ?? a?.$type;
const types = list => (list ?? []).map(type).join();
const sorted = o => Object.keys(o ?? {}).sort();
export const AMA10 = 'enemy_1590_muama';
const AMA_TEXTS = ['无法移动，无法被传送', '攻击同一目标时攻击力逐渐提升', '【防火墙】自身周围8格的边界拥有“防火墙”，受到来自“防火墙”外的物理与法术伤害大幅降低；“防火墙”内无法直接部署我方单位',
  '【刷新】每隔一段时间将自己转移至指定地块，并重新生成“防火墙”', '【信息洪流】对一个方向内三格发射信息洪流，使首个击中的单位<$ba.stun>晕眩</>一段时间，期间持续受到真实伤害'];
export const isAma10 = r => r?.prefabKey === AMA10 && r.key === AMA10;
const bossClock = (key, c = clocks) => {
  const e = c.enemies?.[key], d = e?.durations ?? {}, at = name => { const ev = e?.events?.[name] ?? []; return ev.length === 1 && ev[0].name === 'OnAttack' ? ev[0].time : NaN; };
  return { line: { fire: d.Skill_Begin + d.Skill_Loop + at('Skill_End'), duration: d.Skill_Begin + d.Skill_Loop + d.Skill_End }, blink: { before: d.Move, after: d.Start } };
};
const validClock = k => [k.line.fire, k.line.duration, k.blink.before, k.blink.after].every(v => v > 0) && k.line.fire < k.line.duration;

/** One clause for each part, so a failing one names itself. */
export function ama10Checks(r, n, c = clocks) {
  const skill = k => r?.skills?.find(s => s.prefabKey === k), bb = r?.talents?.bb ?? {};
  const [h, v, blink] = ['HorizontalLineAttack', 'VerticalLine', 'Blink'].map(k => r?.skills && skill(k));
  const line = s => s && same(sorted(s.bb), ['stun', 'value']) && s.bb.stun > 0 && s.bb.value > 0 && s.cooldown > 0 && s.initCooldown >= 0 && s.spCost === 0;
  const record = isAma10(r) && r.applyWay === 'RANGED' && r.stats.motion === 'WALK' && r.stats.dmgType === 'arts' && r.stats.rangeRadius > 0
    && same(r.skills.map(s => s.prefabKey), ['HorizontalLineAttack', 'VerticalLine', 'Blink']) && line(h) && line(v)
    && !Object.keys(blink.bb).length && blink.cooldown > 0 && blink.initCooldown >= 0 && blink.spCost === 0
    && same(sorted(bb), ['DamageResistance.damage_resistance', 'SameTargetAtkUp.atk', 'SameTargetAtkUp.max_stack_cnt'])
    && bb['DamageResistance.damage_resistance'] > 0 && bb['DamageResistance.damage_resistance'] < 1 && bb['SameTargetAtkUp.atk'] > 0
    && Number.isSafeInteger(bb['SameTargetAtkUp.max_stack_cnt']) && bb['SameTargetAtkUp.max_stack_cnt'] >= 1
    && !Object.keys(r.talents.bbStr ?? {}).length && same(r.abilities.map(a => a.text), AMA_TEXTS);
  if (!record) return { record };
  const T = k => n?.$template?.(k)?.eventToActions, ref = x => n?.$ref?.(x), root = n?.[r.prefabKey]?.find(x => '_modes' in x), attack = ref(ref(root?._modes?.[0])?._combat);
  const rows = name => n?.[name] ?? [], wrap = name => rows(name).find(x => '_maxTriggerTime' in x), cast = name => rows(name).find(x => x._projectileKey);
  const shot = key => { const p = n?.$projectile?.(key) ?? [], pick = p.find(x => '_ignoreTargetFree' in x);
    return p.some(x => x.m_Radius === .25) && p.some(x => x._speed === 10 && x._moveType === 4) && p.some(x => x._hitPasserby === 1) && p.some(x => x._lifeTime === 10 && x._maxHitNum === 1 && x._stopAfterMaxHit === 1)
      && pick?._targetSide === 2 && pick._targetMotion === 1 && pick._ignoreTargetFree === 1 && pick._maxNum === 1; };
  const lineCast = (name, key) => { const x = cast(name), clip = rows(name).find(y => '_beginAnim' in y);
    return wrap(name)?._maxTriggerTime === -1 && wrap(name)._ignoreSilence === 0 && x?._projectileKey === key && x._duoProjectileKey === key && x._multiProjectilePerTarget === 1 && x._damageType === 1
      && same((x._activeBuffs ?? []).map(b => [b.buffKey, b.templateKey, b.lifeTimeType, b.durationKey, b.triggerInterval]), [['enemy_muama_line_buff', 'enemy_muama_line_buff', 1, 'stun', 1]])
      && same([clip?._beginAnim, clip?._oneshotAnim, clip?._endAnim], ['Skill_Begin', 'Skill_Loop', 'Skill_End']) && shot(key); };
  const buff = T('enemy_muama_line_buff'), blinkBuffs = rows('Blink').find(x => x._buffs?.length)?._buffs ?? [];
  const cut = T('enemy_muama_t[damage_resistance]')?.ON_TAKE_DAMAGE, wall = rows('DamageResistance').find(x => x._buffs?.length)?._buffs ?? [];
  const stack = rows('SameTargetAtkUp').find(x => x._stackBuff)?._stackBuff, clock = bossClock(r.prefabKey, c);
  return { record,
    body: root?._modes?.length === 1 && root._sideTypeIndex === 1 && attack?._projectileKey === 'projectile_enemy_muama' && attack._damageType === 2
      && (n.$projectile?.('projectile_enemy_muama') ?? []).some(x => x._speed === 10),
    sameTarget: stack?.buffKey === 'enemy_muama_t' && stack.lifeTimeType === 2 && same(stack.attributes.attributeModifiers.map(m => [m.attributeType, m.formulaItem, m.loadFromBlackboard]), [[1, 0, 1]]),
    wall: mainline17BossNativeReviewed() && wall[0]?.buffKey === 'enemy_muama_t[damage_resistance]' && wall[0].lifeTimeType === 2
      && types(cut) === 'CheckFirewallDamageSource,DamageScale' && cut[1]._filterDamageType === true && cut[1]._damageMask === 'PHYSICAL_AND_MAGICAL' && cut[1]._isOneMinus === true,
    lines: lineCast('HorizontalLineAttack', 'projectile_enemy_muama_line_h') && lineCast('VerticalLine', 'projectile_enemy_muama_line_v')
      && types(buff?.ON_BUFF_START) === 'CreateBuff' && buff.ON_BUFF_START[0]._buff.buffKey === 'stun' && buff.ON_BUFF_START[0]._isDerivedBuff === true
      && types(buff.ON_BUFF_TRIGGER) === 'FixedValueDamage' && buff.ON_BUFF_TRIGGER[0]._damageType === 'PURE' && buff.ON_BUFF_TRIGGER[0]._damageKey === 'value',
    blink: wrap('Blink')?._maxTriggerTime === -1 && wrap('Blink')._ignoreSilence === 1
      && same(blinkBuffs.map(b => [b.buffKey, b.templateKey, b.lifeTimeType, b.lifeTime]), [['enemy_muama_blink', 'enemy_muama_blink_buff', 1, 5]])
      // (The component holding the BlinkNode itself, to the next checkpoint and never to the route's end, is not kept by
      // the native view; it is in the prefab dump.)
      && types(T('enemy_muama_blink_buff')?.ON_OWNER_ROOT_TILE_CHANGED) === 'CreateBuff,PlayAudio'
      && T('enemy_muama_blink_buff').ON_OWNER_ROOT_TILE_CHANGED[0]._buff.templateKey === 'enemy_muama_trriger_env' && T('enemy_muama_blink_buff').ON_OWNER_ROOT_TILE_CHANGED[0]._buff.triggerInterval === f32(.1)
      && type(T('enemy_muama_trriger_env')?.ON_BUFF_TRIGGER?.[0]) === 'TriggerEnvSystem' && T('enemy_muama_trriger_env').ON_BUFF_TRIGGER[0]._envKey === 'env_v073_mainline17_boss_ctrl',
    clocks: validClock(clock) };
}
export const ama10Native = (r, n, c = clocks) => Object.values(ama10Checks(r, n, c)).every(v => v === true);
export function firewallBossParams(r) {
  const skill = k => r.skills.find(s => s.prefabKey === k), bb = r.talents.bb, clock = bossClock(r.prefabKey);
  const line = k => ({ cooldown: skill(k).cooldown, init: skill(k).initCooldown, stun: skill(k).bb.stun, value: skill(k).bb.value });
  return { sameTarget: { atk: bb['SameTargetAtkUp.atk'], max: bb['SameTargetAtkUp.max_stack_cnt'] }, cut: Math.round((1 - bb['DamageResistance.damage_resistance']) * 1e6) / 1e6,
    shot: { speed: 10, radius: .25, life: 10, every: 1, ...clock.line }, rows: line('HorizontalLineAttack'), columns: line('VerticalLine'),
    blink: { cooldown: skill('Blink').cooldown, init: skill('Blink').initCooldown, ...clock.blink, reset: .1 } };
}

const part = note => ({ matchesRecord: isAma10, covers: ama10Native, note });
const timing = { cooldown: v => Number.isFinite(v) && v > 0, initCooldown: v => Number.isFinite(v) && v >= 0 };
export const FIREWALL_FEATURES = Object.freeze({
  'talent:DamageResistance': { ...part('AMa-10: its firewall, its same-target ATK, its two line attacks and its blink (kind firewallBoss)'),
    nativeClaim: () => ({ wrappers: 3 }), explains: text => AMA_TEXTS.includes(text),
    // H17-4 sets when each skill comes.
    stageSkillTimingOverrides: { HorizontalLineAttack: timing, VerticalLine: timing, Blink: timing },
    ability: r => ({ kind: 'firewallBoss', params: () => firewallBossParams(r) }) },
  'talent:SameTargetAtkUp': part('AMa-10: ATK on the same target'),
  'skill:HorizontalLineAttack': part('AMa-10: the shots along its rows'),
  'skill:VerticalLine': part('AMa-10: the shots along its columns'),
});
/** `skill:Blink` is also 'Awaken''s key: enemy-features.js sends each record to its own review. */
export const FIREWALL_BLINK = Object.freeze(part('AMa-10: its blink'));
