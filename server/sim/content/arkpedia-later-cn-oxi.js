// SPDX-License-Identifier: GPL-3.0-or-later
// Talulah (Primal Guard): burn injury, burning footprints, counterstrikes and heatwaves.
import { canTargetEnemy } from '../targeting.js';
import { resolveHit } from '../ai.js';
import { COLS } from '../constants.js';
import { attack, cast, form, injure, live, model, next, rate, slot, talent, timed } from './arkpedia-later-cn-shared.js';

const STACK = 'oxi:stack', ARCANE = 'oxi:arcane', LIT = 'oxi:lit';
const tileOf = e => Math.round(e.y) * COLS + Math.round(e.x);

/** One row of a heatwave: a fire that starts behind her at the edge of the map and bursts on the first enemy it meets. */
function sendFire(b, u, bb, row, wave) {
  const [fr, fc] = u.fwd, side = [Math.abs(fc), Math.abs(fr)];
  let r = u.tileR + side[0] * row, c = u.tileC + side[1] * row;
  if (!b.grid.inRect(r, c)) return;
  while (b.grid.inRect(r - fr, c - fc)) { r -= fr; c -= fc; }
  let er = r, ec = c; while (b.grid.inRect(er + fr, ec + fc)) { er += fr; ec += fc; }
  b.addProjectile({ from: { x: c, y: r }, source: u, to: { x: ec + fc, y: er + fr }, speed: bb.wave_speed, maxAge: 25, visual: 'orb',
    data: { arkpediaTrackedVisual: true, skillShot: true },
    onMove: ({ projectile: p, x, y }) => {
      if (!b.foesInRadius(x, y, bb.projectile_range).some(e => live(e) && e.side === 'enemy')) return;
      p.removed = true;
      b.fx('zone', { x, y, radius: bb.range_radius, dur: .6, id: u.id, skill: 'oxi', effect: 'oxi:burst' });
      for (const e of b.foesInRadius(x, y, bb.range_radius)) {
        if (!live(e) || e.side !== 'enemy') continue;
        const again = wave.has(e); wave.add(e);
        b.dealDamage(u, e, { amount: u.s.atk * u.s.atkScaleMul * bb.heatwave_atk_scale * (again ? bb.same_wave_repeat_damage_scale : 1),
          type: e.findBuff('burnBurst') ? 'elemental' : 'arts', element: 'burn', isSkill: true, isProjectile: true, applyWay: 'ranged', tags: ['oxi:wave'] });
      }
    } });
}

export const talulah = {
  customize({ b, u, kit }) {
    const s = u.def.skill, bb = s.bb, n = Number(s.id.at(-1));
    kit.trait = attack(b, { clip: a => a.findBuff(STACK) ? 'Skill_2_Attack' : 'Attack', dmgType: 'arts', fly: false,
      // While her counterstrike's bonus lasts she strikes everyone she blocks.
      acquireTargets: (_b, a, p) => { const held = a.findBuff(STACK) ? a.blocking.filter(e => canTargetEnemy(a, e, p)) : []; return held.length ? held : null; } });
    if (n === 1) {
      kit.skill = next(u, { atkScale: bb.atk_scale, attackVisual: 'Skill_1', windup: (_b, a) => model(a).hits.Skill_1[0] / rate(a),
        launchAttack: (_b, a, p, target, info) => {
          const tile = tileOf(target);
          for (const e of [...b.enemies]) if (live(e) && tileOf(e) === tile && canTargetEnemy(a, e, p)) resolveHit(b, a, p, e, info, e.x, e.y);
        },
        onEachHit: ({ target }) => { if (live(target)) b.applyStatus(target, 'fear', { source: u, duration: bb.fear }); } });
      return;
    }
    if (n === 2) { kit.skill = { id: s.id, name: s.name, kind: 'instant', trigger: 'NEVER', canActivate: () => u.canAct && u.mem.oxiStruck === true }; return; }
    const pose = form(b, u, 'Skill_3', 'Skill_3_Loop', 'Skill_3_Loop'); let since = 0, every = 0;
    kit.skill = timed(u, { manualCancel: true, mods: { atkPct: bb.atk }, attack: { noAttack: true, canAttack: () => false }, onEnd: pose.end,
      onStart: () => { since = 0; every = 0; pose.start(); },
      onTick: ({ skill, dt }) => {
        since += dt; const begin = model(u).durations.Skill_3_Begin; if (since + 1e-9 < begin) return;
        const over = s.duration - skill.timeLeft >= s.duration / 2 - 1e-9; every -= dt;
        if (every > 1e-9) return;
        every += over ? bb.overload_interval : bb.normal_interval;
        const half = over ? bb.overload_half_width : bb.normal_half_width, wave = new Set();
        for (let row = -half; row <= half; row++) sendFire(b, u, bb, row, wave);
      } });
  },
  install({ b, u }) {
    const t = talent(u, 'arcane_max'), fire = talent(u, 'field_atk_scale'), bb = u.def.skill.bb;
    let idle = 0, step = 0;
    b.on('deploy', ({ unit }) => { if (unit === u) { idle = 0; step = 0; } }, { owner: u });
    // Uncompromising: arts damage also burns; the longer she holds back, the harder arts and elemental damage hit.
    b.on('damaged', c => { if (t && c.source === u && c.type === 'arts' && c.target?.side === 'enemy' && c.amount > 0) injure(b, u, c.target, c.amount * t.ep_damage_ratio, 'burn', 'oxi:burn'); }, { owner: u });
    if (t) {
      const most = Math.round(t.arcane_max / t.arcane_step), stacks = () => u.findBuff(ARCANE)?.stacks ?? 0;
      const set = n => { b.removeBuff(u, ARCANE); if (n > 0) b.addBuff(u, { key: ARCANE, stacks: n, maxStacks: most, tags: n === most ? ['oxi:arcane-full'] : [] }); };
      b.on('damageFinal', c => { if (c.source === u && ['arts', 'elemental'].includes(c.dmg.type)) c.amount *= 1 + t.arcane_step * stacks(); }, { owner: u });
      b.on('attack', ({ attacker }) => { if (attacker === u) { idle = 0; step = 0; set(stacks() - 1); } }, { owner: u });
      b.on('tick', () => {
        if (!live(u)) return;
        idle += b.dt; if (idle + 1e-9 < t.arcane_idle_delay) return;
        step += b.dt; if (step + 1e-9 >= t.arcane_step_interval) { step = 0; if (stacks() < most) set(stacks() + 1); }
      }, { owner: u });
    }
    // I Am the Flame: an enemy whose burn bursts leaves burning ground behind for a while.
    if (fire) {
      const burning = new Map(), hurt = new Map();
      const light = e => {
        const key = tileOf(e), r = Math.floor(key / COLS), c = key % COLS;
        if (e.mem.oxiTile === key || !b.grid.inRect(r, c)) return; e.mem.oxiTile = key;
        if (!b.grid.groundPassable(r, c) || b.grid.tile(r, c).key === 'tile_hole' || !burning.has(key) && burning.size >= fire.max_count) return;
        burning.set(key, b.time + fire.field_duration);
        b.fx('zone', { x: c, y: r, radius: .5, dur: fire.field_duration, id: u.id, skill: 'oxi', effect: 'oxi:fire' });
      };
      b.on('elementBurst', ({ target, element }) => {
        if (element !== 'burn' || target.side !== 'enemy' || !live(u)) return;
        delete target.mem.oxiTile; b.addBuff(target, { key: LIT, source: u, duration: 5 }); light(target);
      }, { owner: u });
      b.on('tick', () => {
        for (const e of b.enemies) if (live(e) && e.findBuff(LIT)) light(e);
        for (const [key, end] of burning) if (b.time + 1e-9 >= end) burning.delete(key);
        if (!burning.size && !hurt.size) return;
        for (const e of [...b.enemies]) {
          if (!live(e) || e.side !== 'enemy' || e.isFlying || !burning.has(tileOf(e))) { hurt.delete(e); continue; }
          const time = (hurt.get(e) ?? 0) + b.dt; hurt.set(e, time);
          if (time + 1e-9 < fire.field_interval) continue;
          hurt.set(e, time - fire.field_interval);
          b.dealDamage(u, e, { amount: u.s.atk * fire.field_atk_scale, type: 'arts', canDodge: false, isSkill: false, applyWay: 'none', tags: ['dot', 'oxi:fire'] });
        }
        for (const e of hurt.keys()) if (!live(e)) hurt.delete(e);
      }, { owner: u });
    }
    // Sundering Snow: an attack on her sets off a charge. It protects her at once and strikes back around the attacker.
    if (u.def.skill.id.endsWith('_2')) {
      let from = -Infinity;
      const shelter = () => {
        const age = b.time - from, hold = bb.shelter_hold_duration; if (!live(u) || age + 1e-9 >= bb.skill_duration) return;
        const value = bb.damage_resistance * Math.min(1, 1 - (age - hold) / (bb.skill_duration - hold));
        if (value > 0) b.applyStatus(u, 'sanctuary', { source: u, value, duration: b.dt + 1e-6 });
      };
      b.on('targetDamageModifier', c => {
        const { source: e, dmg } = c;
        if (c.target !== u || e?.side !== 'enemy' || !['phys', 'arts'].includes(dmg.type) || !(dmg.isAttack || dmg.isSkill)) return;
        if (b.time - from + 1e-9 < bb.skill_duration || u.skill.silenceBlocked) return;
        u.mem.oxiStruck = true; const set = u.skill.ready && u.skill.activate('TAKE_DAMAGE'); u.mem.oxiStruck = false; if (!set) return;
        from = b.time; shelter();
        cast(b, u, 'Skill_2_Cambat', () => {
          let dealt = 0;
          for (const v of b.foesInRadius(e.x, e.y, bb.ability_range_radius)) if (live(v) && v.side === 'enemy')
            dealt += b.dealDamage(u, v, { amount: u.s.atk * u.s.atkScaleMul * bb.retaliate_atk_scale, type: 'arts', isSkill: true, applyWay: 'melee', tags: ['oxi:counter'] });
          if (dealt > 0) b.heal(u, u, dealt * bb.heal_ratio);
        }, undefined, bb.skill_duration);
        b.addBuff(u, { key: STACK, source: u, duration: bb.stack_duration, refresh: 'stack', stacks: 1, maxStacks: bb.max_stack_cnt, mods: { atkPct: bb.atk, defPct: bb.def } });
      }, { owner: u });
      b.on('tick', shelter, { owner: u });
    }
  },
};
