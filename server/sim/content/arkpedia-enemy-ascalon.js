// SPDX-License-Identifier: GPL-3.0-or-later
// 15-2's show enemies (kinds ascalon, priestessEyes). Every number arrives in `p` from the reviewed contract
// (shared/arkpedia/enemy-ascalon-features.js). Theresis's side of the fight is arkpedia-stage-sword-bearer.js.
import { timedEnemyCasts } from './arkpedia-enemy-timed-casts.js';

const live = u => u?.alive && u.deployed !== false && !u.hidden;
export const ASCALON_SHIELD = 'enemy_mpascl_shield';

/** `trap_mptxs_s`: finishes Ascalon's shield (she then takes its 70% max HP as Pure damage). False when she has none. */
export function finishAscalonShield(b, e) {
  const a = e?.mem?.ascalon;
  if (!a?.shield || !e.alive) return false;
  a.shield = false; b.removeBuff(e, ASCALON_SHIELD);
  b.dealDamage(null, e, { amount: e.s.maxHp * a.p.shieldRatio, type: 'true', unmodified: true, sourceless: true, canDodge: false, applyWay: 'none', tags: ['ascalon:shield'] });
  return true;
}

export function ascalon(p) {
  const pos = v => Number.isFinite(v) && v > 0;
  const at = p?.attack;
  if (!(at && at.initial >= 0 && pos(at.cooldown) && pos(at.duration) && at.preDelay >= 0 && Number.isSafeInteger(at.hits) && at.hits > 0 && pos(at.gap)
    && at.preDelay + (at.hits - 1) * at.gap <= at.duration && pos(at.scale) && typeof at.target === 'string'
    && pos(p.shieldRatio) && p.shieldRatio <= 1 && pos(p.markRatio) && p.markRatio <= 1 && pos(p.eyesDelay))) throw Error('Invalid Ascalon parameters');
  // GlobalAttack: one MultiMeleeAttack on Theresis, whatever her state (target-free ignored); none without her.
  const casts = timedEnemyCasts([{ initial: at.initial, cooldown: at.cooldown, ability: 'GlobalAttack', duration: at.duration, release: at.preDelay,
    requiresTargets: false, silenceable: false,
    select: b => b.allyUnits.filter(u => live(u) && u.mem.deviceKey === at.target).slice(0, 1),
    fire(b, e, targets) {
      const t = targets[0];
      for (let i = 0; i < at.hits; i++) b.after(i * at.gap, () => {
        if (!e.alive || !live(t)) return;
        e.mem.ascalon.strikes++;
        b.dealDamage(e, t, { amount: e.s.atk * at.scale, type: 'phys', isAttack: false, isSkill: true, applyWay: 'melee', tags: ['ascalon:globalAttack'] });
      }, { owner: e });
    } }]);
  return {
    spawn(b, e, a) {
      casts.spawn(b, e, a);
      // No ordinary attack: her Attack never triggers.
      e.profile.noAttack = true;
      a.p = p; a.shield = true; a.strikes = 0; a.drains = 0; e.mem.ascalon = a;
      b.addBuff(e, { key: ASCALON_SHIELD, persist: true, visible: true });
      // Its ON_BUFF_START turns her to the left (SetBodyDirection); she never walks.
      e.mem.nativeFacing = -1;
      // enemy_mpascl_shield / enemy_mpascl_mark, before any modifier applies: cancelled; without the shield, 11% max HP
      // as Pure damage instead. Their own damage raises no modifier event.
      b.on('hit', c => {
        if (c.target !== e || !e.alive || c.dmg.tags?.some(t => t.startsWith('ascalon:'))) return;
        c.cancel = true;
        if (a.shield) return;
        a.drains++;
        b.dealDamage(null, e, { amount: e.s.maxHp * p.markRatio, type: 'true', unmodified: true, sourceless: true, canDodge: false, applyWay: 'none', tags: ['ascalon:mark'] });
      }, { owner: e });
    },
    tick(b, e, a, dt) { if (e.alive) casts.tick(b, e, a, dt); },
    status(c, b, e, a) { casts.status(c, b, e, a); },
    death(c, b, e, a) {
      casts.death(c, b, e, a);
      // ON_OWNER_FINISH: the Eyes of Priestess lose their effect and are killed 2 s later; on other units the buff ends.
      for (const eyes of b.enemies.filter(u => u !== e && u.alive && u.mem.priestessEyes)) { closeEyes(b, eyes); b.after(p.eyesDelay, () => { if (eyes.alive) b.kill(eyes, null); }); }
    },
  };
}

// The Eyes of Priestess: a presence that only shows. Their Effect holds three looks and shows one at a time: the first from
// the start, the second after `first` seconds, the third `every` seconds later.
const EYES = 'enemy_mpprss_effect_scale', LOOKS = [1, 2, 3].map(n => `enemy_mpprss_effect${n}`);
function look(b, e, nth) {
  for (const key of LOOKS) if (key !== LOOKS[nth]) b.removeBuff(e, key);
  if (LOOKS[nth]) b.addBuff(e, { key: LOOKS[nth], persist: true });
}
/** Ascalon's fall ends their Effect at once; they are killed a moment later. */
function closeEyes(b, e) { e.mem.priestessEyes.closed = true; look(b, e, -1); b.removeBuff(e, EYES); }
export function priestessEyes(p) {
  if (!(p?.first > 0 && p.every > 0)) throw Error('Invalid Eyes of Priestess parameters');
  return {
    spawn(b, e) {
      const state = e.mem.priestessEyes = { closed: false }; e.profile.noAttack = true;
      b.addBuff(e, { key: EYES, persist: true }); look(b, e, 0);
      for (const [nth, at] of [[1, p.first], [2, p.first + p.every]]) b.after(at, () => { if (e.alive && !state.closed) look(b, e, nth); }, { owner: e });
    },
    tick() {},
  };
}
