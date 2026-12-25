// SPDX-License-Identifier: GPL-3.0-or-later
// 14-22's Theresia (kind sorrowTheresia) and Amiya (kind sorrowAmiya). Every number arrives in `p` from the reviewed
// contract (shared/arkpedia/enemy-sorrow-features.js), which describes the native kit.
// Readings [inference]:
// - The s1 skills' first cooldowns run from her entering s1 (as 14-21's Theresa's forms are read).
// - A mote touches a unit when their centres are within the mote's collider plus the operator collider (0.25) for an
//   operator, the mote's collider alone for an enemy; it starts on the circle's +x axis and its siblings follow evenly.
// - Knockbacks push away from Theresia; the summoned burst mote takes Amiya's position when its orbit ends.
// - Heal takes the unit with the lowest HP ratio below full; none, no heal.
// - Capture checks Theresia's centre within `range_radius` of Amiya's; Amiya stays put while she channels.
// - Theresia revives with full HP; RebornP2 runs with her untouchable.
import { ALLY_COLLIDER_RADIUS } from '../constants.js';
import { OWN_SHOT, beginCast, effectStops, endCast, inPhase, moment, riseAs, shotStrikes } from './arkpedia-enemy-presentation.js';

const TAU = Math.PI * 2, DEG = Math.PI / 180;
const live = u => u?.alive && u.deployed !== false && !u.hidden;
const P3 = 'enemy_lrssia[p3_invincable]', REVIVE = 'enemy_lrssia[reborn]', SLOW = 'enemy_lrssia[move_speed]';
// Buffs that only show something, by their client names.
const CHANGING = 'enemy_lrssia[switchMode][fx]', SHIELDED = 'enemy_lrssia[summon_shield][fx]', CAPTURED = 'enemy_lramia[capture]', CAPTURING = 'enemy_lramiy[fx]', WON = 'enemy_lramiy[fx][end]';
// A cast stands the caster still for its clip.
const hold = (b, e, dur, key) => { e.skillAnimUntil = b.time + dur; b.addBuff(e, { key, duration: dur, flags: { noMove: true } }); };
const touch = (u, x, y, r) => Math.hypot(u.x - x, u.y - y) <= r + (u.side === 'ally' ? ALLY_COLLIDER_RADIUS : 0) + 1e-9;

/** All units of both sides but `except` and those out of a selector's reach, as the cocoons are. */
function everyone(b, except) {
  return [...b.allies().filter(u => live(u) && u.kind !== 'device'), ...b.enemies.filter(live)].filter(u => u !== except && !u.s.flags.targetFree);
}

export function sorrowTheresia(p) {
  const pos = v => Number.isFinite(v) && v > 0;
  if (!(pos(p?.switch?.init) && pos(p.switch.dur) && pos(p.revive1) && pos(p.modeDelay) && pos(p.aoe?.value) && pos(p.shield?.dur)
    && p.shield.rings?.length === 4 && p.shield.rings.every(r => Number.isInteger(r.count) && r.count > 0 && pos(r.radius) && pos(r.life) && pos(r.speed))
    && pos(p.burst?.count) && pos(p.burst.every) && pos(p.burst.fly) && pos(p.mote?.collider) && pos(p.reborn?.dur)))
    throw Error('Invalid Theresia parameters');

  // A mote's effects on the unit it touches: ATK x1 Arts, the push (enemy side) and the move speed change.
  const strike = (b, e, u, fx) => {
    b.dealDamage(e, u, { amount: e.s.atk * p.mote.atkScale, type: 'arts', isAttack: false, isSkill: true, applyWay: 'ranged', tags: ['lrssia:shield', OWN_SHOT] });
    if (!u.alive) return;
    if (u.side === 'enemy') b.push(u, fx.force, { from: e });
    b.addBuff(u, { key: SLOW, duration: fx.slowFor, mods: { moveFlat: fx.slow } });
  };
  const raise = (b, e, a, ring) => {
    const shot = `ProjectileShieldP1_${p.shield.rings.indexOf(ring) + 1}`;
    for (let i = 0; i < ring.count; i++) a.motes.push({ ring, shot, id: a.raised++, phase: TAU * i / ring.count, t0: b.time, until: b.time + ring.life, back: 0 });
  };
  const burst = (b, e, a) => {
    a.motes.push({ shot: 'ProjectileShieldP1_5', id: a.raised++, ring: { radius: p.burst.radius, speed: p.burst.speed, clockwise: false }, phase: 0, t0: b.time,
      orbitUntil: b.time + p.burst.orbitFor, burst: true, until: Infinity, back: 0 });
  };
  const around = (e, m, time) => {
    const th = m.phase + (m.ring.clockwise ? -1 : 1) * m.ring.speed * DEG * (time - m.t0);
    return { x: e.x + m.ring.radius * Math.cos(th), y: e.y - m.ring.radius * Math.sin(th) };
  };
  /** Where they are, for the picture. One that has struck is out until its cooldown is over [inference: its `_coolDownEffect` is its light going out]. */
  const show = (b, e, a) => { e.mem.enemyShots = a.motes.filter(m => b.time < m.until && b.time >= m.back).map(m => ({ id: m.id, shot: m.shot, ...(m.x == null ? around(e, m, b.time) : { x: m.x, y: m.y }) })); };
  const motes = (b, e, a, dt) => {
    a.motes = a.motes.filter(m => b.time < m.until);
    for (const m of a.motes) {
      if (m.burst && b.time >= m.orbitUntil) {
        // SelectAmiy: fly at her, 1.6 tiles/s; stop at the first unit touched (or on reaching her).
        if (m.x == null) Object.assign(m, around(e, m, m.orbitUntil));
        const amiya = b.enemies.find(u => live(u) && u.mem.sorrowAmiya);
        if (!amiya) { m.until = b.time; continue; }
        const d = Math.hypot(amiya.x - m.x, amiya.y - m.y), step = Math.min(d, p.burst.fly * dt);
        if (d > 1e-9) { m.x += (amiya.x - m.x) / d * step; m.y += (amiya.y - m.y) / d * step; }
        const hit = everyone(b, e).find(u => touch(u, m.x, m.y, p.burst.collider)) ?? (d <= step + 1e-9 ? amiya : null);
        if (hit) { m.until = b.time; shotStrikes(b, e, m, m.x, m.y); strike(b, e, hit, p.burst); }
        continue;
      }
      if (b.time < m.back) continue;
      if (m.burst) continue;
      const { x, y } = around(e, m, b.time);
      const hit = everyone(b, e).find(u => touch(u, x, y, p.mote.collider));
      if (!hit) continue;
      m.back = b.time + m.ring.cooldown; shotStrikes(b, e, m, x, y);
      strike(b, e, hit, m.ring);
    }
  };

  // One cast at a time; each runs its effect at `at` into the cast.
  const enterS1 = (b, e, a) => {
    a.mode = 's1'; inPhase(e, 's1'); b.removeBuff(e, CHANGING); moment(b, e, 'enemy_lrssia[AOE]');
    // enemy_lrssia[AOE]: Pure damage to every other unit, both sides; enemy-side units pushed; all slowed.
    for (const u of everyone(b, e)) {
      b.dealDamage(e, u, { amount: p.aoe.value, type: 'true', isAttack: false, isSkill: true, applyWay: 'none', canDodge: false, tags: ['lrssia:aoe'] });
      if (!u.alive) continue;
      if (u.side === 'enemy') b.push(u, p.aoe.force, { from: e });
      b.addBuff(u, { key: SLOW, duration: p.aoe.slowFor, mods: { moveFlat: p.aoe.slow } });
    }
    a.queue = [
      { at: b.time + p.shield.init, ability: 'summonShield', dur: p.shield.dur, hit: p.shield.release, run: () => { b.addBuff(e, { key: SHIELDED, persist: true }); p.shield.rings.forEach(ring => b.after(ring.at, () => { if (e.alive && a.mode === 's1') raise(b, e, a, ring); }, { owner: e })); } },
      { at: b.time + p.cancel.init, ability: 'cancelShield', dur: p.cancel.dur, hit: p.cancel.dur, run: () => {} },
      { at: b.time + p.burst.init, ability: 'summonShield_2', dur: p.burst.dur, hit: p.burst.preDelay, run: () => {
        for (let k = 0; k < p.burst.count; k++) b.after(k * p.burst.every, () => { if (e.alive && a.mode === 's1') burst(b, e, a); }, { owner: e });
      } },
    ];
  };

  return {
    spawn(b, e, a) {
      e.profile.noAttack = true; e.mem.lrssia = a;
      a.mode = 'default'; a.motes = []; a.raised = 0; a.queue = []; a.cast = null; a.reborn = false; inPhase(e, 'Default');
      // Default: switch2s1, then switch2s2 (the Animation channel), then s1.
      b.after(p.switch.init, () => {
        if (!e.alive) return;
        a.mode = 'switch'; hold(b, e, p.switch.dur + p.revive1, 'enemy_lrssia[cast]'); beginCast(b, e, 'switch2s1', p.switch.dur);
        b.after(p.switch.dur, () => { if (!e.alive || a.mode !== 'switch') return; inPhase(e, 'switch2s2'); beginCast(b, e, 'Animation', p.revive1); b.addBuff(e, { key: CHANGING, persist: true }); }, { owner: e });
        b.after(p.switch.dur + p.revive1 + p.modeDelay, () => { if (e.alive && a.mode === 'switch') enterS1(b, e, a); }, { owner: e });
      }, { owner: e });
    },
    killed(c, b, e, a) {
      if (a.mode === 'revive' || a.mode === 's2') return true;
      if (a.reborn) return false;
      // RebornTalent: once, RebornP2 into s2 (INVINCIBLE).
      a.reborn = true; a.mode = 'revive'; a.queue = []; a.cast = null; e.hp = 1;
      b.addBuff(e, { key: REVIVE, duration: p.reborn.dur, persist: true, flags: { invulnerable: true, untargetable: true } });
      b.removeBuff(e, 'enemy_lrssia[cast]'); hold(b, e, p.reborn.dur, 'enemy_lrssia[cast]');
      for (const key of [CHANGING, SHIELDED, CAPTURED]) b.removeBuff(e, key);
      riseAs(b, e, 's2', 'RebornP2', p.reborn.dur);
      b.after(p.reborn.dur, () => {
        if (!e.alive) return;
        b.removeBuff(e, REVIVE); e.hp = e.s.maxHp; a.mode = 's2'; endCast(e);
        b.addBuff(e, { key: P3, persist: true, visible: true, flags: { invulnerable: true } });
      }, { owner: e });
      return true;
    },
    tick(b, e, a, dt) {
      if (!e.alive) return;
      motes(b, e, a, dt); show(b, e, a);
      if (a.mode !== 's1') return;
      if (!a.cast && a.queue.length && b.time + 1e-9 >= a.queue[0].at) {
        a.cast = { ...a.queue.shift(), start: b.time, done: false };
        hold(b, e, a.cast.dur, 'enemy_lrssia[cast]'); beginCast(b, e, a.cast.ability, a.cast.dur, a.cast.hit);
      }
      const c = a.cast;
      if (!c) return;
      if (!c.done && b.time + 1e-9 >= c.start + c.hit) { c.done = true; c.run(); }
      if (b.time + 1e-9 >= c.start + c.dur) { a.cast = null; endCast(e); }
    },
    status() {},
  };
}

export function sorrowAmiya(p) {
  const pos = v => Number.isFinite(v) && v > 0;
  if (!(p?.heal && p.heal.init >= 0 && pos(p.heal.cooldown) && pos(p.heal.dur) && p.heal.release >= 0 && p.heal.release <= p.heal.dur
    && pos(p.capture?.radius) && pos(p.capture.dur) && pos(p.capture.tick) && pos(p.capture.value) && pos(p.capture.win) && pos(p.capture.glow) && pos(p.capture.glowEnd)))
    throw Error('Invalid Amiya parameters');
  const theresia = b => b.enemies.find(u => live(u) && u.mem.lrssia);
  return {
    spawn(b, e, a) {
      e.profile.noAttack = true; e.mem.sorrowAmiya = a;
      // enemy_lramiy[mark] (BLOCK_FREE); block_spw_dmg (hitIn below).
      b.addBuff(e, { key: 'enemy_lramiy[mark]', persist: true, flags: { unblockable: true } });
      a.healAt = b.time + p.heal.init; a.cast = null; a.captured = false;
    },
    hitIn(c) { c.dmg.cancel = true; },
    tick(b, e, a) {
      if (!e.alive) return;
      if (a.cast) {
        if (!a.cast.done && b.time + 1e-9 >= a.cast.start + a.cast.hit) { a.cast.done = true; a.cast.run(); }
        if (b.time + 1e-9 >= a.cast.start + a.cast.dur) { const end = a.cast.end; a.cast = null; endCast(e); end?.(); }
        return;
      }
      const t = theresia(b);
      if (!a.captured && t && Math.hypot(t.x - e.x, t.y - e.y) <= p.capture.radius + 1e-9) {
        // CaptureLrssia: the 13 s channel; the capture ticks on Theresia; the win buff at its end.
        a.captured = true;
        a.cast = { start: b.time, dur: p.capture.dur, hit: 0, done: false, run: () => {
          // The buff has no end of its own: it goes on until she rises again.
          for (let k = 1; k * p.capture.tick < p.capture.dur + p.capture.win + 1e-9; k++) b.after(k * p.capture.tick, () => {
            const v = theresia(b);
            if (!v || v.mem.lrssia?.mode === 's2' || v.mem.lrssia?.mode === 'revive') return;
            b.dealDamage(null, v, { amount: p.capture.value, type: 'true', unmodified: true, sourceless: true, canDodge: false, applyWay: 'none', tags: ['lramiy:capture'] });
          }, { owner: e });
        }, end: () => b.after(p.capture.win, () => b._finish?.('cleared'), { holdsBattle: true }) };
        hold(b, e, p.capture.dur, 'enemy_lramiy[cast]'); beginCast(b, e, 'CaptureLrssia', p.capture.dur);
        b.addBuff(t, { key: CAPTURED, persist: true }); b.addBuff(e, { key: CAPTURING, persist: true }); effectStops(e, CAPTURING);
        b.after(p.capture.glow, () => { if (!e.alive) return; b.removeBuff(e, CAPTURING); b.addBuff(e, { key: WON, duration: p.capture.glowEnd }); }, { owner: e });
        return;
      }
      if (b.time + 1e-9 >= a.healAt) {
        a.healAt = b.time + p.heal.cooldown;
        a.cast = { start: b.time, dur: p.heal.dur, hit: p.heal.release, done: false, run: () => {
          const hurt = everyone(b, null).filter(u => !u.mem.lrssia && u.hp < u.s.maxHp).sort((x, y) => x.hp / x.s.maxHp - y.hp / y.s.maxHp);
          if (hurt[0]) b.heal(e, hurt[0], e.s.atk * p.heal.scale);
        } };
        hold(b, e, p.heal.dur, 'enemy_lramiy[cast]'); beginCast(b, e, 'Heal', p.heal.dur, p.heal.release);
      }
    },
    status() {},
  };
}
