// SPDX-License-Identifier: GPL-3.0-or-later
// The ink event's enemies (kinds inkGiver, inkArcher, inkWarden, inkCarrier, inkWriter, inkCook).
// Reviewed in shared/arkpedia/enemy-ink-features.js. The printing itself is arkpedia-stage-ink.js.
//
// An ability's object is also its state: no state field takes the name of a hook or of the engine's skill clock.
import { ordinaryEnemyAttackSequence, validateEnemyAttackAnimation } from './arkpedia-enemy-attack-sequence.js';

const live = u => !!u && u.alive && u.deployed !== false && !u.hidden;
const grounded = u => !(u.flying || u.isFlying || u.s?.flags?.flying);
const BOOST = 'enemy_tjgxb[buff]';

/** 操戈: another enemy within its radius gains a layer of its stats, and it dies. */
export function inkGiver(p) {
  if (!(p?.radius > 0 && Number.isSafeInteger(p.max) && p.max >= 1 && p.atk > 0 && p.def > 0 && p.res > 0 && Array.isArray(p.family))) throw Error('Invalid ink giver parameters');
  // PRTS: a normal or elite enemy that is no 操戈, on the ground.
  const takes = (e, u) => u !== e && live(u) && u.side === 'enemy' && u.kind !== 'device' && grounded(u) && !p.family.includes(u.defId)
    && ['NORMAL', 'ELITE'].includes(u.def?.rank ?? u.def?.raw?.rank ?? 'NORMAL') && (u.mem.inkBoost?.layers ?? 0) < p.max
    && Math.hypot(u.x - e.x, u.y - e.y) <= p.radius + 1e-9;
  return {
    spawn(b, e, a) { a.given = false; },
    tick(b, e, a) {
      if (!e.alive || a.given) return;
      const u = b.enemies.filter(x => takes(e, x)).sort((m, n) => Math.hypot(m.x - e.x, m.y - e.y) - Math.hypot(n.x - e.x, n.y - e.y) || m.spawnSeq - n.spawnSeq)[0];
      if (!u) return;
      // The first layer's numbers are kept: each further layer repeats them, whoever gives it.
      const boost = u.mem.inkBoost ??= { layers: 0, atk: e.s.atk * p.atk, def: e.s.def * p.def, res: e.s.res * p.res };
      boost.layers += 1; a.given = true;
      b.addBuff(u, { key: BOOST, persist: true, visible: true, refresh: 'replace', source: e,
        mods: { atkFlat: boost.atk * boost.layers, defFlat: boost.def * boost.layers, resFlat: boost.res * boost.layers } });
      b.kill(e, null);
    },
  };
}

/** 挽弓: three shots an attack; at equal taunt a unit standing on a character tile goes first. */
export function inkArcher(p) {
  const animation = { clip: p?.clip, duration: p?.duration, releases: p?.releases };
  validateEnemyAttackAnimation(animation);
  if (animation.releases.length !== 3 || !(p.speed > 0)) throw Error('Invalid ink archer parameters');
  // Simplification: each shot lands as it is released (the projectile flies 10 tiles a second over at most its 1.9 range).
  const sequence = ordinaryEnemyAttackSequence(() => animation, (b, e, u, c) =>
    b.dealDamage(e, u, { amount: e.s.atk, type: 'phys', isAttack: true, isSkill: false, attackId: c.attackId, applyWay: 'ranged', tags: ['inkArcher'] }));
  return { ...sequence,
    spawn(b, e, a) {
      sequence.spawn(b, e, a);
      const marked = u => (b.stageInk?.onTile(u) ? 1 : 0);
      e.profile.sameTauntPriority = (x, y) => marked(y) - marked(x);
      e.def = { ...e.def, attackAnim: { dur: animation.duration, hit: animation.releases[0] } };
    } };
}

/** 拔山: the stamp's damage to it is scaled. (That it stops a print is the system's own list.) */
export function inkWarden(p) {
  if (!(p?.scale > 0 && p.scale < 1)) throw Error('Invalid ink warden parameters');
  return { spawn(b, e) { e.mem.inkStampScale = p.scale; } };
}

/** 饷事: a friendly unit; at its route's end it gives DP. */
export function inkCarrier(p) {
  if (!(Number.isSafeInteger(p?.dp) && p.dp > 0)) throw Error('Invalid ink carrier parameters');
  return {
    spawn(b, e, a) {
      e.profile.noAttack = true; e.profile.neutralExit = true; e.profile.holdsBattle = false; e.lpr = 0; a.paid = false;
      // The exit's own event: the listener is taken off once it has fired, or when the unit dies on the way.
      a.off = b.on('enemyLeak', ({ enemy }) => { if (enemy !== e || a.paid) return; a.paid = true; b.addDp('arkpedia', p.dp); b.off(a.off); });
    },
    death(c, b, e, a) { if (e.removeReason !== 'leak') b.off(a.off); },
  };
}

/** 挟潮: on the first empty character tile it stands on, it stops and writes the Soldier character there. Once. */
export function inkWriter(p) {
  if (!(p?.interval > 0 && p.duration > p.at && p.at > 0 && p.from === 'Empty' && p.to === 'Camp')) throw Error('Invalid ink writer parameters');
  const CAST = 'enemy_tjgsfj[write]';
  const here = (b, e) => { const row = Math.round(e.y), col = Math.round(e.x); return b.stageInk?.character(row, col) === p.from ? [row, col] : null; };
  return {
    spawn(b, e, a) { a.writable = true; a.wait = p.interval; a.cast = null; },
    tick(b, e, a, dt) {
      if (!e.alive || !a.writable) return;
      if (a.cast) {
        const before = a.cast.t; a.cast.t += dt;
        // The clip's event: the tile takes the character if it is still empty, and the writer is done for good.
        if (before < p.at - 1e-9 && a.cast.t >= p.at - 1e-9) { const at = here(b, e); if (at && b.stageInk.write(at[0], at[1], p.to)) a.writable = false; }
        if (a.cast.t >= p.duration - 1e-9) a.cast = null;
        return;
      }
      a.wait -= dt;
      if (a.wait > 1e-9) return;
      a.wait += p.interval;
      if (!here(b, e)) return;
      a.cast = { t: 0 };
      b.addBuff(e, { key: CAST, duration: p.duration, persist: true, flags: { noMove: true, disarm: true } });
      e.mem.regularFormVisual = { clip: p.clip, loop: false };
    },
  };
}

/** 炊事: a friendly unit; the first operator within its radius gains SP and it leaves. */
export function inkCook(p) {
  if (!(p?.radius > 0 && Number.isSafeInteger(p.sp) && p.sp > 0)) throw Error('Invalid ink cook parameters');
  const near = (e, u) => live(u) && u.kind === 'op' && Math.hypot(u.x - e.x, u.y - e.y) <= p.radius + 1e-9;
  return {
    spawn(b, e) { e.profile.noAttack = true; e.profile.neutralExit = true; e.profile.holdsBattle = false; e.lpr = 0; },
    tick(b, e) {
      if (!e.alive) return;
      const u = b.allyUnits.filter(x => near(e, x)).sort((m, n) => Math.hypot(m.x - e.x, m.y - e.y) - Math.hypot(n.x - e.x, n.y - e.y) || m.deploySeq - n.deploySeq)[0];
      if (!u) return;
      u.skill?.gainSp(p.sp, 'external');
      b.kill(e, null);
    },
  };
}
