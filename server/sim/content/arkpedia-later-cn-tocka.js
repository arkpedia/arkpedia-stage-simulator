// SPDX-License-Identifier: GPL-3.0-or-later
// Тоска (Supporter): effects that wait on an ally and go off by themselves.
import { attack, cast, facing, form, live, model, rate, slot, talent, timed } from './arkpedia-later-cn-shared.js';
import { COLS } from '../constants.js';

const HELD = { s1: 'tocka:guard', s2: 'tocka:urge', s3: 'tocka:spring' }, NEXT = 'tocka:next', SPRING = 'tocka:bloom', HASTE = 'tocka:haste';
const inReach = (b, u) => b.allyUnits.filter(a => live(a) && a.kind === 'op' && b.allySelectable(a, u) && (a === u || u.rangeKeySet?.has(a.tileR * COLS + a.tileC)));
const usable = a => a.skill && !a.skill.noSkill && a.skill.kind !== 'passive';
const share = a => { const s = a.skill; return s.maxCharges > 0 && s.charges >= s.maxCharges ? 1 : s.spCost > 0 ? Math.min(1, s.sp / s.spCost) : 1; };

export const toska = {
  customize({ b, u, kit }) {
    const s = u.def.skill, bb = s.bb, n = Number(s.id.at(-1)), mem = u.mem;
    const loop = a => slot(a) === 3 ? 'Skill_3_Loop' : facing(a) === 'DOWN' ? 'Attack_Down_Loop' : 'Attack_Loop';
    // The first arrow after a pause needs the draw of the bow.
    const draw = a => slot(a) !== 3 && b.time - (a.lastAttackAt ?? -9) > a.s.interval + .2 ? model(a).durations.Attack_Begin : 0;
    const t2 = talent(u, 'attack@projectile_range'), shot = attack(b, { clip: loop, speed: 10, visual: 'arrow' });
    kit.trait = { ...shot, windup: (_b, a) => draw(a) + model(a).hits[loop(a)][0] / rate(a),
      launchAttack: (_b, a, p, target, info) => {
        const marked = t2 && a.findBuff(NEXT);
        const q = marked ? { ...p, art: 'tocka:snow', splashRadius: t2['attack@projectile_range'], splashHitsFly: true, onEachHit: (_c, _a, e) => mark(b, a, e, t2) } : p;
        // Every arrow of one attack carries the mark; the attack uses it up.
        b.after(0, () => b.removeBuff(a, NEXT), { owner: a });
        shot.launchAttack(b, a, q, target, info);
      } };
    if (n === 3) {
      const pose = form(b, u, 'Skill_3', 'Skill_3_Loop');
      kit.skill = timed(u, { mods: { aspd: bb.attack_speed }, targeting: { maxTargets: bb['attack@max_target'] }, onEnd: pose.end,
        onStart: () => { pose.start(); mem.tocka.spring(); },
        attack: { atkScale: bb['attack@atk_scale'], onEachHit: ({ target }) => { if (live(target)) b.applyStatus(target, 'stun', { source: u, duration: bb['attack@stun'] }); } } });
      return;
    }
    const free = () => mem.tocka.candidates().length > 0;
    kit.skill = { id: s.id, name: s.name, kind: 'instant', trigger: { rule: 'SP_FULL' }, canActivate: () => u.canAct && !u.s.flags.disarm && u.atkCd <= 1e-9 && free(),
      onStart: () => { u.atkCd = u.s.interval; cast(b, u, `Skill_${n}`, () => {
        const list = mem.tocka.candidates().slice(0, bb.max_target); if (!list.length) u.skill.addCharge(1);
        for (const a of list) {
          const put = () => { if (live(a) && !a.findBuff(HELD[`s${n}`])) mem.tocka.give(a, `s${n}`); };
          if (a === u) put(); else b.addProjectile({ from: u, source: u, target: a, speed: 10, visual: 'orb', data: { arkpediaTrackedVisual: true, art: `tocka:s${n}` }, onHit: ({ target }) => { if (target) put(); } });
        }
      }, () => u.skill.addCharge(1)); } };
  },
  install({ b, u }) {
    const silence = talent(u, 'heal_scale'), n = Number(u.def.skill.id.at(-1)), bb = u.def.skill.bb, key = HELD[`s${n}`];
    const holders = () => b.allyUnits.filter(a => live(a) && a.findBuff(key)?.source === u);
    const give = (a, kind) => {
      b.addBuff(a, { key: HELD[kind], source: u, visible: true });
      if (talent(u, 'attack@projectile_range')) b.addBuff(u, { key: NEXT });
    };
    // Night's Silence: each effect that goes off gives SP and heals someone in range.
    const fired = () => {
      if (!live(u) || !silence) return;
      u.skill.gainSp(silence.sp, 'talent');
      const a = b.injuredAlliesInKeys(u.rangeKeys, u)[0]; if (a) b.heal(u, a, u.s.atk * silence.heal_scale, { tags: ['tocka:heal'] });
    };
    const candidates = () => {
      if (n === 1) return inReach(b, u).filter(a => !a.findBuff(key)).sort((a, c) => a.deploySeq - c.deploySeq);
      return b.allyUnits.filter(a => live(a) && a.kind === 'op' && b.allySelectable(a, u) && usable(a) && !a.findBuff(key) && !a.findBuff(HASTE))
        .sort((a, c) => (a === u) - (c === u) || a.deploySeq - c.deploySeq);
    };
    // Lonely Spring: whoever holds the effect and starts a skill hands it on.
    const heir = except => inReach(b, u).filter(a => a !== u && a !== except && usable(a) && !(a.skill.active && a.skill.isTimed)).sort((a, c) => share(c) - share(a) || a.deploySeq - c.deploySeq)[0];
    const bloom = a => {
      const start = b.time;
      b.addBuff(a, { key: SPRING, source: u, duration: bb.bonus_duration, refresh: 'replace', mods: { atkPct: bb.bonus_init_atk }, interval: 1, visible: true,
        onTick: ({ buff, unit }) => { buff.mods = { atkPct: Math.max(0, bb.bonus_init_atk - bb.bonus_atk_dec_per_sec * Math.round(b.time - start)) }; unit.markDirty(); } });
    };
    const pass = from => {
      const to = heir(from); if (!to) return;
      b.addProjectile({ from, source: u, target: to, speed: 6, visual: 'orb', data: { arkpediaTrackedVisual: true, art: 'tocka:pass' },
        onHit: ({ target }) => { if (target && live(to) && live(u) && !to.findBuff(key)) give(to, 's3'); } });
    };
    const flare = a => { b.removeBuff(a, key); bloom(a); if (a !== u && live(u)) bloom(u); fired(); pass(a); };
    const spring = () => { const [a] = holders(); if (a) flare(a); else { const to = heir(null); if (to) give(to, 's3'); } };
    u.mem.tocka = { give, candidates, spring };

    if (n === 1) b.on('damaged', c => {
      const a = c.target; if (a.side !== 'ally' || !(c.dmg?.isAttack) || a.findBuff?.(key)?.source !== u) return;
      b.removeBuff(a, key);
      const start = b.time, full = u.s.atk * bb.shield_atk_scale;
      b.after(0, () => { if (live(a)) b.addBuff(a, { key: 'tocka:shield', source: u, duration: bb.shield_time, refresh: 'replace', shield: full, interval: .1, visible: true,
        onTick: ({ buff }) => { buff.shield = Math.min(buff.shield, full * Math.max(0, 1 - (b.time - start) / bb.shield_time)); } }); });
      if (c.source?.side === 'enemy' && live(c.source)) b.applyStatus(c.source, 'stun', { source: u, duration: bb.stun });
      fired();
    }, { owner: u });
    if (n === 2) {
      const urge = a => { b.removeBuff(a, key); b.addBuff(a, { key: HASTE, source: u, duration: bb.buff_duration, mods: { aspd: bb.attack_speed }, visible: true }); fired(); };
      let wait = 0;
      b.on('tick', () => {
        for (const a of holders()) if (a.skill?.ready || a.skill?.active && a.skill.isTimed) urge(a);
        if ((wait -= b.dt) > 1e-9) return; wait = .2;
        for (const a of b.allyUnits) if (live(a) && a.findBuff(HASTE)?.source === u && a.skill?.manual && a.skill.ready && a.canAct && !a.skill.silenceBlocked && !a.skill.active) a.skill.activate('manual');
      }, { owner: u });
    }
    if (n === 3) {
      b.on('skillStart', ({ unit }) => { if (unit !== u && unit.findBuff(key)?.source === u) flare(unit); }, { owner: u });
      let second = 0;
      b.on('tick', () => {
        if (slot(u) !== 3) { second = 0; return; }
        second += b.dt; if (second + 1e-9 < 1) return; second = 0;
        for (const a of holders()) a.skill?.gainSp(bb.bonus_sp, 'gift');
      }, { owner: u });
    }
    b.on('death', ({ unit }) => { if (unit === u) for (const a of holders()) b.removeBuff(a, key); }, { owner: u });
  },
};
/** Traces of Snow: weakened and hurt every second for a while. */
function mark(b, u, e, t) {
  if (!live(e)) return;
  const duration = t['attack@t2_buff_duration'], scale = t['attack@t2_magic_atk_scale'];
  b.applyStatus(e, 'weaken', { source: u, duration, value: -t['attack@t2_atk'] });
  b.addBuff(e, { key: 'tocka:snow', source: u, duration, refresh: 'extend', interval: 1, visible: true,
    onTick: () => { if (live(e)) b.dealDamage(u, e, { amount: u.s.atk * scale, type: 'arts', canDodge: false, applyWay: 'none', tags: ['dot', 'tocka:snow'] }); } });
}
