// SPDX-License-Identifier: GPL-3.0-or-later
// Blood Debt (血债): the 'Vengeful Mafioso' controller trap_092_vgctrl (shared/arkpedia/stage-vgctrl.js,
// docs/STAGE-VGCTRL-REVIEW.md).
//  - An invisible enemy-side device tagged `vgctrl`, holding the stage's Blood Debt as its SP (0..500). It gains whole
//    points, `increment` (3) a second; Capo deaths, civilians and every other ModifySp reach it through the shared
//    tagged-device SP gauge (arkpedia-device-sp.js).
//  - At 500 it casts Vengeance at once (AUTO): the gauge empties, and for `duration` (35 s) every enemy-side unit gets
//    `vgctrl_s[aura]` (ATK +20%, DEF +15%, MAX HP +0%; units that appear meanwhile get it too), and the level's
//    `vgctrl_bro` branch runs its next phase, looping (MoveNextLevelBranch). While Vengeance lasts the gauge stays
//    still: time gain stops and every positive change is dropped (SP_RECOVER_STOPPED); losses still apply.
import { registerDeviceSp } from './arkpedia-device-sp.js';
import { VGCTRL_AURA, VGCTRL_TAG } from '../../../shared/arkpedia/stage-vgctrl.js';

export class StageVgctrl {
  constructor(b, program) {
    if (program?.kind !== 'blood-debt' || program.controllers?.length !== 1) throw Error('Unsupported Blood Debt program');
    this.b = b; this.program = program;
    const c = program.controllers[0];
    this.c = c; this.sp = c.initSp; this.carry = 0; this.active = null; this.casts = 0; this.unit = null;
    this.owned = new Map();
    b.on('battleStart', () => this.install(), { priority: 50 });
    if (b.started) this.install();
    b.on('tick', () => this.tick());
    b.on('enemySpawn', ({ enemy }) => { if (this.active) this.apply(enemy); });
  }
  install() {
    if (this.unit) return;
    const b = this.b, c = this.c;
    const u = b.spawnDevice(`device:trap_092_vgctrl`, c.row, c.col, { side: 'enemy', hp: 100, blockCnt: 0, name: 'Vengeful Mafioso' });
    if (!u) throw Error('Blood Debt controller tile is occupied');
    u.tags.add(VGCTRL_TAG);
    u.mem.effectOnly = true; // no body on the board; the HUD shows the gauge
    u.mem.stageVgctrl = true;
    b.addBuff(u, { key: 'vgtrl_passive', persist: true, flags: { noHeal: true } });
    registerDeviceSp(b, u, { get: () => this.sp, add: n => this.modify(n), remove: n => this.remove(n) });
    this.unit = u;
  }
  /** ModifySp: whole points; a gain is dropped while Vengeance lasts, a loss always applies. Returns the change. */
  modify(n) {
    const amount = Math.trunc(n);
    if (amount > 0 && this.active) return 0;
    const before = this.sp;
    this.sp = Math.max(0, Math.min(this.c.spCost, this.sp + amount));
    return this.sp - before;
  }
  /** The signed gift of a Siracusan Civilian (−1 a second, +40 when killed). */
  remove(n) { return -this.modify(-Math.abs(n)); }
  target(u) {
    return u.alive && u.deployed && !u.removed && u.side === 'enemy' && u.kind !== 'device' && !u.mem?.stageUnitDevice
      && !u.s.flags.isolated;
  }
  apply(u) {
    if (!this.target(u) || this.owned.has(u)) return;
    const buff = this.b.addBuff(u, { key: VGCTRL_AURA, source: this.unit, persist: true, visible: true,
      mods: { atkPct: this.c.atk, defPct: this.c.def, hpPct: this.c.maxHp } });
    if (buff) this.owned.set(u, buff);
  }
  clear() {
    for (const [u, buff] of this.owned) this.b.removeBuff(u, buff);
    this.owned.clear();
  }
  tick() {
    const b = this.b;
    if (!this.unit || b.finished) return;
    if (this.active) {
      for (const u of b.enemies) this.apply(u);
      for (const [u, buff] of this.owned) if (!u.alive || !u.buffs.includes(buff)) this.owned.delete(u);
      if (b.time + 1e-9 < this.active.until) return;
      this.active = null; this.clear(); this.carry = 0;
    }
    if (this.sp < this.c.spCost) {
      this.carry += b.dt * this.c.increment;
      const whole = Math.floor(this.carry + 1e-9);
      if (whole > 0) { this.carry -= whole; this.sp = Math.min(this.c.spCost, this.sp + whole); }
    }
    if (this.sp >= this.c.spCost) this.cast();
  }
  cast() {
    const b = this.b;
    this.sp = 0; this.carry = 0; this.casts++;
    this.active = { at: b.time, until: b.time + this.c.duration };
    for (const u of b.enemies) this.apply(u);
    b.log?.(`Vengeance: Blood Debt full, enemies gain ATK and DEF for ${this.c.duration}s`);
    if (this.program.branch) b.stageBranches?.advanceSpawns(this.program.branch, { loop: true });
  }
  /** HUD reading. */
  get status() {
    return this.active ? { active: true, remaining: Math.max(0, this.active.until - this.b.time), sp: this.sp, max: this.c.spCost }
      : { active: false, sp: this.sp, max: this.c.spCost };
  }
}
