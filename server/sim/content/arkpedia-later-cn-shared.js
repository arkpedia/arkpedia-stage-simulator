// SPDX-License-Identifier: GPL-3.0-or-later
// What the kits of the operators in shared/arkpedia/later-cn-operators.js share: clips and hit times of the client's
// models, attacks, running skills and single casts.
import data from '../../../data/arkpedia-later-cn-clocks.json' with { type: 'json' };
import { resolveHit } from '../ai.js';
import { canTargetEnemy } from '../targeting.js';
import { bodyInKeys } from '../body.js';

export const live = u => !!u?.alive && u.deployed && !u.hidden;
export const facing = u => u.mem.regularVisualDirection ?? u.dir;
export const model = u => data.clocks[u.defId][facing(u) === 'UP' ? 'Back' : 'Front'];
export const rate = u => Math.min(1, u.base.bat / u.s.interval);
export const talent = (u, key) => u.def.talents.find(t => t.bb[key] != null)?.bb;
export const slot = u => u.skill?.active ? Number(u.skill.id.at(-1)) : 0;
export const inRange = (b, u) => b.enemies.filter(e => live(e) && e.side === 'enemy' && bodyInKeys(e, u.rangeKeySet));

/** The attack: which clip it plays, when it hits, and what flies. `clip` may depend on the running skill. */
export function attack(b, { clip, speed = 0, dmgType = 'phys', fly = true, visual = 'orb', ...rest }) {
  const name = u => typeof clip === 'function' ? clip(u) : clip;
  return {
    attack: speed ? 'ranged' : 'melee', projectile: 'none', dmgType, canHitFly: fly, maxTargets: 1, maxTargetsByBlock: false,
    hits: 1, heal: null, splashRadius: 0, chain: null, allInRange: false, rangeAoe: false, install: null, interruptOnSkillChange: true,
    windup: (_b, u) => model(u).hits[name(u)][0] / rate(u), attackVisual: (_b, u) => name(u),
    ...(speed ? { launchAttack: (_b, u, p, target, info) => shoot(b, u, p, target, info, speed, visual) } : {}), ...rest,
  };
}
export function shoot(b, u, p, target, info, speed, visual) {
  b.addProjectile({ from: u, source: u, target, speed, visual, data: { arkpediaTrackedVisual: true },
    onHit: ({ target: e }) => { if (e && canTargetEnemy(u, e, p)) resolveHit(b, u, p, e, info, e.x, e.y); } });
}
/** A skill that runs for a time: its begin, idle and end clips, and no attack while the begin clip plays. */
export function form(b, u, stem, attackClip) {
  const play = (clip, then) => {
    const seq = u.deploySeq, act = u.skill.activations; u.mem.regularFormVisual = { clip, loop: false };
    b.after(model(u).durations[clip], () => { if (live(u) && u.deploySeq === seq && u.skill.activations === act) then(); }, { owner: u });
  };
  const idle = () => { u.mem.regularFormVisual = u.skill.active ? { clip: `${stem}_Idle`, loop: true, attack: attackClip } : null; };
  return {
    start() { b.addBuff(u, { key: 'later-cn:begin', duration: model(u).durations[`${stem}_Begin`], flags: { disarm: true } }); play(`${stem}_Begin`, idle); },
    end({ reason } = {}) {
      b.removeBuff(u, 'later-cn:begin');
      if (!live(u) || ['death', 'retreat'].includes(reason)) u.mem.regularFormVisual = null; else play(`${stem}_End`, () => { u.mem.regularFormVisual = null; });
    },
  };
}
export const timed = (u, spec) => ({ id: u.def.skill.id, name: u.def.skill.name, kind: 'duration', trigger: 'NEVER', duration: u.def.skill.duration, ...spec });
export const next = (u, spec) => ({ id: u.def.skill.id, name: u.def.skill.name, kind: 'instant', attack: spec });
/** One clip outside the attack loop, with its effect at the clip's hit; `cancelled` runs when it is interrupted first. */
export function cast(b, u, clip, effect, cancelled = () => {}) {
  const seq = u.deploySeq, lock = `later-cn:cast`;
  u.mem.regularFormVisual = { clip, loop: false };
  b.addBuff(u, { key: lock, flags: { disarm: true } });
  const epoch = u.attackControlEpoch, valid = () => live(u) && u.deploySeq === seq && u.canAct && u.attackControlEpoch === epoch;
  let done = false;
  const stop = () => { if (done) return; done = true; watch.cancel(); if (u.deploySeq === seq) { b.removeBuff(u, lock); u.mem.regularFormVisual = null; } };
  const watch = b.every(b.dt, () => { if (!valid()) { stop(); cancelled(); } }, { owner: u });
  b.after(model(u).hits[clip][0] / rate(u), () => { if (!done && valid()) { watch.cancel(); cancelled = () => {}; effect(); } }, { owner: u });
  b.after(model(u).durations[clip] / rate(u), stop, { owner: u });
}
