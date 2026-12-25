// SPDX-License-Identifier: GPL-3.0-or-later
// Gravity (重力): the Lone Trail controller trap_121_gractrl and its Gravity Switches (shared/arkpedia/stage-gravity.js,
// docs/STAGE-GRAVITY-REVIEW.md).
//  - `dir` is the gravity direction (UP / DOWN). A Switch (tile_grvtybtn) is checked every 0.1 s (its UniformRandomTrigger,
//    cd_min = cd_max = 0.1 by default; no CW level sets them): an operator/token on it
//    presses it when its current Block >= activate_block_cnt, else any WALK enemy on it of weight >= 3 does; with neither
//    it is released. A press turns gravity to the Switch's direction only while no other Switch holds the
//    `button_signal` lock; releasing only frees the lock. Each turn adds trap_gractrl_shake (3.3 s) and, outside the cw-p
//    extra, asks the Ristar for its slow start (arkpedia-enemy-ristar.js listens to `gravityChanged`).
//  - Every 0.25 s an operator or token facing with gravity gets ATTACK_SPEED +25, facing against it -25 (dot product of
//    the facing and gravity; LEFT/RIGHT none).
//  - Every 0.1 s a WALK enemy whose last move was with (against) gravity gets MOVE_SPEED FINAL_SCALER
//    factor x move_speed, taken when the buff starts: the Ristar's mass_ristar, else the mass0..mass4 factor of its
//    weight. A turn of direction replaces it; a sideways move removes it.
import { DIR_VEC } from '../../../shared/direction.js';

const ALLY_UP = 'gractrl_s_atk_speed_up', ALLY_DOWN = 'gractrl_s_atk_speed_down';
const ENEMY_UP = 'gractrl_s_speed_up', ENEMY_DOWN = 'gractrl_s_speed_down';
const relation = (gravity, dir) => {
  const g = DIR_VEC[gravity], v = DIR_VEC[dir];
  if (!g || !v) return 0;
  return Math.sign(g[0] * v[0] + g[1] * v[1]);
};
/** ParseDirection of a move: the dominant axis (row = UP/DOWN, col = RIGHT/LEFT). */
export function moveDirection(from, to) {
  const dr = to.y - from.y, dc = to.x - from.x;
  if (Math.abs(dr) < 1e-9 && Math.abs(dc) < 1e-9) return null;
  return Math.abs(dr) > Math.abs(dc) ? (dr > 0 ? 'UP' : 'DOWN') : (dc > 0 ? 'RIGHT' : 'LEFT');
}

export class StageGravity {
  constructor(b, program) {
    if (program?.kind !== 'gravity' || !['UP', 'DOWN'].includes(program.direction)) throw Error('Unsupported gravity program');
    this.b = b; this.program = program; this.values = program.values;
    this.dir = program.direction; this.signal = null; this.turns = 0; this.shakeUntil = -Infinity;
    this.pressed = new Set();
    this.buttonAt = 0; this.allyAt = 0; this.enemyAt = 0;
    this.fall = new Set(); // callbacks run with the 0.1 s gravity-fall aura (the Ristar's)
    // cw-p: tapping a rail tile steers the one Planetary Debris there (arkpedia-enemy-ristar.js binds it on spawn).
    const S = program.steering;
    this.steering = S ? { program: S, ristar: null, target: null,
      isRail: (r, c) => b.grid.inBounds(r, c) && S.tiles.includes(b.grid.tile(r, c)?.key) } : null;
    b.on('tick', () => this.tick());
    // lastMoveDirection: the walk (route, attraction); a displacement is not a walk (unconfirmed, see the review).
    b.on('enemyMoved', ({ enemy, from, to, kind }) => { if (kind === 'displace') return; const d = moveDirection(from, to); if (d) enemy.mem.lastMoveDir = d; });
  }
  walkEnemy(e) {
    return e.alive && e.deployed && !e.hidden && !e.removed && e.side === 'enemy' && e.kind === 'enemy' && e.motion === 'WALK' && !e.isFlying;
  }
  buttonPressed(btn) {
    const b = this.b, u = b.unitAt(btn.row, btn.col);
    if (u) return u.alive && u.deployed && (u.s.blockCnt ?? 0) >= btn.blockCnt;
    return b.enemies.some(e => this.walkEnemy(e) && Math.round(e.y) === btn.row && Math.round(e.x) === btn.col
      && e.weight >= this.program.activateMass);
  }
  tick() {
    const b = this.b;
    if (b.finished) return;
    if (b.time + 1e-9 >= this.buttonAt) { this.buttonAt = b.time + this.program.buttonInterval; this.buttons(); }
    if (b.time + 1e-9 >= this.allyAt) { this.allyAt = b.time + this.values.allyInterval; this.allies(); }
    if (b.time + 1e-9 >= this.enemyAt) {
      this.enemyAt = b.time + this.values.enemyInterval;
      this.enemies();
      for (const fn of this.fall) fn(this);
    }
  }
  buttons() {
    for (const btn of this.program.buttons) {
      if (this.buttonPressed(btn)) {
        this.pressed.add(btn);
        if (this.signal === null) { this.signal = btn.dir; this.setDirection(btn.dir, btn); }
      } else {
        this.pressed.delete(btn);
        if (this.signal === btn.dir) this.signal = null;
      }
    }
  }
  setDirection(dir, button = null) {
    if (dir === this.dir) return;
    const from = this.dir;
    this.dir = dir; this.turns++;
    this.shakeUntil = this.b.time + this.program.shake;
    this.b.log?.(`Gravity turns ${dir}`);
    this.b.emit('gravityChanged', { gravity: this, from, to: dir, button });
  }
  allies() {
    const b = this.b, v = this.values.allyAspd;
    for (const u of b.allyUnits) {
      if (!u.alive || !u.deployed || u.kind === 'device') continue;
      const rel = relation(this.dir, u.dir);
      const want = rel > 0 ? ALLY_UP : rel < 0 ? ALLY_DOWN : null;
      for (const key of [ALLY_UP, ALLY_DOWN]) if (key !== want && u.hasBuff(key)) b.removeBuff(u, key);
      if (want && !u.hasBuff(want))
        b.addBuff(u, { key: want, persist: true, visible: true, mods: { aspd: rel > 0 ? v.equal : v.opposite } });
    }
  }
  /** The FINAL_SCALER for an enemy walking with (rel > 0) or against (rel < 0) gravity. */
  speedFactor(e, rel) {
    const side = rel > 0 ? 'equal' : 'opposite', v = this.values;
    const factor = e.mem.ristar ? v.ristar[side] : v.mass[side][Math.min(4, Math.max(0, Math.ceil(e.weight)))];
    return factor * v.moveSpeed[side];
  }
  enemies() {
    const b = this.b;
    for (const e of b.enemies) {
      const walking = this.walkEnemy(e) && !e.mem.gravityExempt && !e.mem.gravitySpeedImmune;
      const rel = walking && e.mem.lastMoveDir ? relation(this.dir, e.mem.lastMoveDir) : 0;
      const want = rel > 0 ? ENEMY_UP : rel < 0 ? ENEMY_DOWN : null;
      for (const key of [ENEMY_UP, ENEMY_DOWN]) if (key !== want && e.hasBuff(key)) b.removeBuff(e, key);
      if (want && !e.hasBuff(want))
        b.addBuff(e, { key: want, persist: true, visible: true, mods: { moveMul: this.speedFactor(e, rel) } });
    }
  }
  /**
   * Act25SideExtraManager._OnTileClicked: steer the Debris to a rail tile. Returns why nothing happened, or null. The game
   * ignores such a tap silently; the message is only for the HUD.
   */
  steer(row, col) {
    const s = this.steering;
    if (!s) throw Error('This stage has no steering');
    if (this.b.finished) return 'The battle is over';
    if (!s.isRail(row, col)) return 'Only a rail tile can be chosen';
    if (!s.ristar) return 'No Planetary Debris to steer';
    return s.ristar.steer(row, col);
  }
  get status() {
    return { gravity: this.dir, locked: this.signal, shaking: this.b.time < this.shakeUntil,
      ...(this.steering ? { steering: { ready: !!this.steering.ristar?.ready(), target: this.steering.target } } : {}),
      buttons: this.program.buttons.map(btn => ({ row: btn.row, col: btn.col, dir: btn.dir, pressed: this.pressed.has(btn) })) };
  }
}
