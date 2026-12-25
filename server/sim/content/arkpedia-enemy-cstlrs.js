// SPDX-License-Identifier: GPL-3.0-or-later
// 'Kristen Wright' (enemy_1543_cstlrs). Every number arrives in `p` from the reviewed contract
// (shared/arkpedia/enemy-cstlrs-features.js); the Star Rings themselves live in arkpedia-enemy-ristar.js and are driven
// through each Debris's `e.mem.ristarApi`. Kristen answers the Rings through `e.mem.cstlrsApi` (enemy_ristar_boss_buff).
import { rebornAbility } from './arkpedia-enemy-forms.js';
import { enforceBlockCapacity } from '../ai.js';
import { applyEnemyAttackProfile, setEnemyAttackMode } from '../../../shared/arkpedia/enemy-attack-profile.js';

const CAST = 'ab:cstlrsCast', IMMUNE_P1 = 'enemy_cstlrs_immune_p1', P2_BUFF = 'enemy_cstlrs_p2_buff';
const BOSS_BUFF = 'enemy_ristar_boss_buff';
const live = u => !!u && u.alive && u.deployed !== false && !u.removed;
const debris = b => b.enemies.filter(o => live(o) && o.mem.ristarApi?.mode);

export function kristen(p) {
  validate(p);

  // --- Ordinary attacks: unified EnemyAttackProfile (Form 1 Attack_A 1 target, Form 2 Attack_B 2 targets) ---
  const attackProfile = {
    modes: [
      {
        clock: { clip: p.look.form1.attack, duration: p.form1.attackAnim.dur, releases: [p.form1.attackAnim.hit], maxAnimScale: 1 },
        applyWay: 'ranged', dmgType: 'arts', maxTargets: p.form1.targets,
        projectile: { speed: p.shotSpeed, visual: 'enemy', minDistance: 0 },
      },
      {
        clock: { clip: p.look.form2.attack, duration: p.form2.attackAnim.dur, releases: [p.form2.attackAnim.hit], maxAnimScale: 1 },
        applyWay: 'ranged', dmgType: 'arts', maxTargets: p.form2.targets,
        projectile: { speed: p.shotSpeed, visual: 'enemy', minDistance: 0 },
      },
    ],
    initialMode: 0,
  };

  // --- The board's clip sets (snapshot e.mem.regularFormVisual) ---
  const form = (e, a) => { e.mem.regularFormVisual = { ...(a.form === 2 ? p.look.form2 : p.look.form1), loop: true, replace: true }; };
  const once = (e, a, clip) => { e.mem.regularFormVisual = { clip, loop: false, speed: 1, playId: `cstlrs:${++a.seq}` }; };

  // --- BecomeStar (first form) ---
  const finishCast = (b, e, a) => {
    if (!a.cast) return;
    a.cast = null; e.profile.noAttack = false; e.skillAnimUntil = b.time; b.removeBuff(e, CAST);
    if (e.alive && a.state !== 'reborn') form(e, a);
  };
  /** _postFilter 25 (HatredDesDistFartherFirst): the highest taunt, then the farthest from Kristen. */
  const pick = (b, e) => debris(b).filter(o => o.mem.ristarApi.available())
    .sort((x, y) => (y.s.taunt || 0) - (x.s.taunt || 0) || Math.hypot(y.x - e.x, y.y - e.y) - Math.hypot(x.x - e.x, x.y - e.y))[0] ?? null;
  const tickCast = (b, e, a, dt) => {
    const cast = a.cast;
    cast.elapsed += dt * e.s.slowDownRate;
    if (!cast.released && cast.elapsed + 1e-9 >= p.star.anim.release) {
      cast.released = true;
      // enemy_cstlrs_star_1 at the OnAttack event; its start takes the mark.
      pick(b, e)?.mem.ristarApi.capture(1);
    }
    e.skillAnimUntil = b.time + Math.max(0, p.star.anim.duration - cast.elapsed) / Math.max(.001, e.s.slowDownRate);
    if (cast.elapsed + 1e-9 >= p.star.anim.duration) finishCast(b, e, a);
  };

  // --- enemy_ristar_boss_buff: one per Ring, +1 block volume and damage taken x (1 - damage_resistance) ---
  const rings = (b, e, a) => {
    e.blockWeight = a.baseWeight + a.rings.size;
    if (e.blockedBy) enforceBlockCapacity(b, e.blockedBy);
  };
  const api = (b, e, a) => ({
    ringStart(r, dr) {
      if (!live(e) || a.rings.has(r)) return;
      a.rings.set(r, dr);
      b.addBuff(e, { key: `${BOSS_BUFF}:${r.id}`, persist: true, visible: true, mods: { dmgTakenMul: 1 - dr } });
      rings(b, e, a);
    },
    ringEnd(r) {
      if (!a.rings.delete(r)) return;
      if (e.alive) b.removeBuff(e, `${BOSS_BUFF}:${r.id}`);
      rings(b, e, a);
    },
  });

  // --- Heat Death and the second form ---
  const boomAll = (b, mode) => { for (const o of debris(b)) o.mem.ristarApi.triggerBoom(mode); };
  const setImmune = (e, on) => {
    const base = e.mem.cstlrsBaseImmune ??= e.def.immune ?? null;
    e.def = { ...e.def, immune: on ? new Set([...(base ?? []), ...p.immune]) : base };
    e.mem.cstlrsImmuneP1 = on;
  };
  const rebirth = rebornAbility({
    dur: p.reborn.dur, hpRatio: p.reborn.hpRatio, invincible: p.reborn.invincible,
    onKo(b, e, a) {
      finishCast(b, e, a);
      e.mem._pendingAttack = null; e.atkStandUntil = -Infinity;
      a.revive = 0; once(e, a, p.look.revive[0]);
      // Reborning's start: enemy_cstlrs_trigger_all_boom (mode 0) on every Debris.
      boomAll(b, 0);
    },
    // Revive_1 (its length), Revive_2 held, Revive_3 timed to end with the revive.
    during(b, e, a, elapsed) {
      if (a.revive === 0 && elapsed + 1e-9 >= p.reborn.clips.start) {
        a.revive = 1; e.mem.regularFormVisual = { clip: p.look.revive[1], move: p.look.revive[1], loop: true, replace: true };
      }
      if (a.revive === 1 && elapsed + 1e-9 >= p.reborn.dur - p.reborn.clips.end) { a.revive = 2; once(e, a, p.look.revive[2]); }
    },
    onReborn(b, e, a) {
      // Reborning's end (event 3): BecomeStar2 and FinishCurrentWave (no tracking); then the second form.
      a.form = 2; form(e, a);
      e.profile.noAttack = false;
      setImmune(e, false);
      b.removeBuff(e, IMMUNE_P1);
      b.addBuff(e, { key: P2_BUFF, persist: true, visible: true, mods: { atkPct: p.form2.atk } });
      setEnemyAttackMode(e, 1);
      e.profile.maxTargets = p.form2.targets;
      for (const o of debris(b)) if (o.mem.ristarApi.available()) o.mem.ristarApi.capture(2, p.capture2.invincible);
      b.stageWaveScheduler?.releaseCurrentWave(e, { trackSourceAtNextWave: false });
    },
  });

  return {
    ...rebirth,
    iv: 0,
    spawn(b, e, a) {
      Object.assign(a, { form: 1, seq: 0, cast: null, starLeft: p.star.initial, ringAt: b.time, rings: new Map(), baseWeight: e.blockWeight ?? 1 });
      form(e, a);
      e.profile.melee = false;
      e.profile.maxTargets = p.form1.targets;
      applyEnemyAttackProfile(e, attackProfile);
      e.mem.cstlrsApi = api(b, e, a);
      setImmune(e, true);
      b.addBuff(e, { key: IMMUNE_P1, persist: true, visible: true });
      // enemy_cstlrs_block_cnt[effect]: its abnormal flag 8 (UNBALANCE_IMMUNE) has no counterpart here (no unbalance state).
      b.addBuff(e, { key: 'enemy_cstlrs_block_cnt[effect]', persist: true });
      // Rings already on the field (none in the reviewed stages) count from the start.
      for (const o of debris(b)) if (o.mem.ristarApi.ring()) e.mem.cstlrsApi.ringStart(o, o.mem.ristarState.p.star.dr);
    },
    tick(b, e, a, dt) {
      // RistarAttackTrigger: every 1 s while she stands (CheckEntityDisappeared fails), each Ring's close attack.
      while (b.time + 1e-9 >= a.ringAt) {
        a.ringAt += p.ringAttackInterval;
        if (a.state !== 'reborn') for (const o of debris(b)) if (o.mem.ristarApi.ring()) o.mem.ristarApi.closeAttack();
      }
      if (a.state === 'reborn' || a.form !== 1) return;
      if (a.cast) { if (!e.canAct) finishCast(b, e, a); else tickCast(b, e, a, dt); return; }
      a.starLeft -= dt;
      if (a.starLeft > 1e-9 || !e.canAct || !pick(b, e)) return;
      a.starLeft = p.star.cooldown;
      a.cast = { elapsed: 0, released: false };
      e.mem._pendingAttack = null; e.atkStandUntil = -Infinity;
      e.profile.noAttack = true; e.skillAnimUntil = b.time + p.star.anim.duration; once(e, a, p.look.skill);
      b.addBuff(e, { key: CAST, persist: true, flags: { noMove: true } });
    },
    killed(c, b, e, a) { return a.form === 2 ? false : rebirth.killed(c, b, e, a); },
    death(c, b, e, a) {
      finishCast(b, e, a);
      for (const r of [...a.rings.keys()]) e.mem.cstlrsApi.ringEnd(r);
      // DeathBoomAll (second form, unless Silenced): projectile_enemy_cstlre_boom reaches every Debris after 1 s with
      // enemy_cstlrs_trigger_all_boom (mode 3).
      if (a.form === 2 && c?.reason === 'killed' && !e.s.flags.silence) b.after(p.deathBoom.delay, () => boomAll(b, 3));
    },
  };
}

function validate(p) {
  const pos = v => Number.isFinite(v) && v > 0, nn = v => Number.isFinite(v) && v >= 0;
  const clip = a => a && pos(a.dur) && nn(a.hit) && a.hit <= a.dur;
  if (!p || !pos(p.shotSpeed) || !clip(p.form1?.attackAnim) || !clip(p.form2?.attackAnim) || p.form1.targets !== 1 || p.form2.targets !== 2
    || !pos(p.form2.atk) || !Array.isArray(p.immune) || !pos(p.star?.cooldown) || !nn(p.star.initial) || !pos(p.star.anim?.duration)
    || !(nn(p.star.anim.release) && p.star.anim.release <= p.star.anim.duration) || !pos(p.capture2?.invincible) || !pos(p.ringAttackInterval)
    || !pos(p.reborn?.dur) || !(p.reborn.hpRatio > 0 && p.reborn.hpRatio <= 1) || !nn(p.reborn.invincible) || !pos(p.deathBoom?.delay)
    || !(pos(p.reborn.clips?.start) && pos(p.reborn.clips.end) && p.reborn.clips.start + p.reborn.clips.end <= p.reborn.dur)
    || ![p.look?.form1, p.look?.form2].every(f => f && ['clip', 'move', 'attack', 'die'].every(k => typeof f[k] === 'string'))
    || typeof p.look.skill !== 'string' || !(Array.isArray(p.look.revive) && p.look.revive.length === 3 && p.look.revive.every(c => typeof c === 'string')))
    throw Error('Invalid Kristen');
}
kristen.validate = validate;
