// SPDX-License-Identifier: GPL-3.0-or-later
// 'Planetary Debris' (enemy_1334_ristar), Default mode. Numbers arrive in `p` from shared/arkpedia/enemy-ristar-features.js;
// the gravity fall and the slow start come from the controller (arkpedia-stage-gravity.js). Review:
// docs/STAGE-GRAVITY-REVIEW.md.
// - RistarMove(dir): from its tile, the farthest tile of the unbroken run of rails (tile_ristar_road[_forbidden])
//   starting next to it; occupancy is not checked. Its route becomes MOVE there (straight) and WAIT 99999 s; the hit
//   count clears. No rail next to it, or already bound there: nothing.
// - Gravity fall: every 0.1 s, RistarMove(gravity), unless anti-gravity (anti_duration after a push) holds it.
// - Hits: each landed hit (any amount, HP stays full) records a direction — a non-enemy source's facing; an enemy
//   source: away from it, and the count restarts — and adds 1 while it stands. Every 0.03 s, at max_hit_count with a
//   rail next to it that way: RistarMove that way, 0.2 s INVINCIBLE and +100 % move speed, anti-gravity. A push it
//   refuses (cannot be shifted) sets the count to max_hit_count.
// - While it moves by itself: other WALK enemies within 0.6 (+ their 0.1 body) take enemy_damage x damage_scale
//   Physical and a knockback along its motion; operators on low ground within 0.6 (+ 0.25) take ally_damage x
//   damage_scale Physical; each unit at most once per 2 s per circle.
// - While it stands, its tile is obstacle-like for enemies and refuses deployment.
// - Only units on its tile or the 4 next to it select it (targeting.js `plusHitRange`). Not blockable, not shiftable,
//   immune to Slow, aggression -1.
// - After a turn of gravity: two `enemy_ristar_gractrl_speed` buffs, each MOVE_SPEED MULTIPLIER -0.64 x remaining
//   ratio of 2.2 s, while it moves vertically (wiki: -128 % decaying to 0 over 2.2 s).
// - Crossroads (arkpedia-enemy-crossroads.js) acts through `e.mem.ristarApi`: its auras hold the gravity fall
//   (gractrl_block) and slow it while it is in range, its aura pushes it away (no start buff), and its hits zero the
//   count and push it at once with the start buff (never adding a hit).
// Star Rings (modes 1 and 2; only Kristen, arkpedia-enemy-cstlrs.js, switches them, through `e.mem.ristarApi`):
// - The hit counter, its HP floor and the gravity fall belong to Default (0) and AfterBoom (3): a Ring stands where it
//   was captured and takes damage. Kristen picks Debris carrying `enemy_ristar_available_mark` (Default's HitCounter).
// - StarMark: taunt +1; each hit received adds one `enemy_ristar_def_reduce_cnt` (stack 100) and from two counts the
//   Ring loses def/max_stack_cnt DEF and magic_resistance/max_stack_cnt RES per count (the Traffic Tower's modifier);
//   one `enemy_ristar_boss_buff` on Kristen while it lasts. Mode 2 adds MAX_HP MULTIPLIER max_hp (+50 %).
// - A hit that would take all its HP is cancelled: mode 1 returns to Default, mode 2 goes to AfterBoom with a 2.5 s
//   warning (INVINCIBLE, unmovable) and RistarBoom; either way 0.5 s INVINCIBLE, a full heal, the count cleared.
// - CloseAura: ASPD attack_speed (-25) to operators in its 3x3 square (x-4). CloseAttack (mode 1) / CloseAttack2
//   (mode 2): when Kristen's RistarAttackTrigger fires (every 1 s), Arts ATK x scale to every operator in that square.
// - RistarBoom: 2 s after it is triggered, Arts ATK x RistarBoomATKScale to every operator on the field.
// - AfterBoom's DeathGlobalBuff: every other enemy, Debris excepted, MOVE_SPEED MULTIPLIER +move_speed per AfterBoom
//   Debris on the field (stack 99).
import { ALLY_COLLIDER_RADIUS } from '../constants.js';
import { DIR_VEC } from '../../../shared/direction.js';
import { moveDirection } from './arkpedia-stage-gravity.js';

const STEERING_CHECK = .05; // [env]block_gractrl's trigger interval

const BODY = .1; // an enemy unit's own collider (the engine's convention, arkpedia-enemy-mirbst.js)
const IMMUNE = 'enemy_ristar_immune', START = 'enemy_ristar_start', SLOW = 'enemy_ristar_gractrl_speed';
const CB_SLOW = 'enemy_cbsisy_ristar_speed_down';
const SLOW_START = Object.freeze({ duration: 2.2, value: -.64, count: 2, interval: .05 });
const STAR_INVINCIBLE = 'enemy_cstlrs_star_invincible', HIT = 'enemy_ristar_hit_counter', CLOSE = 'enemy_ristar_close_debuff';
const DEATH = 'enemy_ristar_death_buff', MODE_HEAL = 'enemy_ristar_mode_heal', WARN = 'enemy_ristar_boom_warning';
const REDUCE = 'enemy_ristar_def_reduce';
const installed = new WeakSet();
const live = u => !!u && u.alive && u.deployed !== false && !u.hidden && !u.removed;

function install(b) {
  if (installed.has(b)) return;
  installed.add(b);
  b.on('beforeStatus', c => { if (c.target?.mem?.ristar && (c.status === 'slow' || c.status === 'sluggish')) c.cancel = true; });
  b.on('pushAttempt', ({ enemy }) => { const a = enemy?.mem?.ristarState; if (a && live(enemy)) a.hit = Math.max(a.hit, a.p.maxHit); });
  b.on('gravityChanged', () => {
    // trap_gractrl_shake asks for the slow start only off the cw-p maps (CheckConatinsMapTags act25side_extra, IfNot).
    if (b.stageGravity?.steering) return;
    for (const e of b.enemies) if (e.mem.ristarState && live(e)) e.mem.ristarState.slowUntil = b.time + SLOW_START.duration;
  });
  // enemy_ristar_star_mode[_2]: CompareModifierValueWithTargetType (the modifier >= its HP) cancels the hit and ends
  // the Ring, before shields and HP.
  b.on('damageFinal', ctx => {
    const a = ctx.target?.mem?.ristarState;
    if (!a || !ring(a) || !(ctx.amount >= ctx.target.hp)) return;
    ctx.cancel = true;
    a.lethal();
  });
}
const ring = a => a.mode === 1 || a.mode === 2;
/** CloseAura / CloseAttack targets: operators in the 3x3 square (x-4) around the Debris tile. */
const square = (b, e) => {
  const r = Math.round(e.y), c = Math.round(e.x);
  return b.allies().filter(u => live(u) && u.kind !== 'device' && Math.abs((u.tileR ?? Math.round(u.y)) - r) <= 1
    && Math.abs((u.tileC ?? Math.round(u.x)) - c) <= 1);
};
/** One CloseAura debuff per operator, held while any Ring covers it (maxStackCnt 1). */
function setAura(b, e, units, aspd) {
  const M = b._ristarCloseAura ??= new Map();
  for (const [u, from] of M) if (from.has(e) && !units.includes(u)) {
    from.delete(e);
    if (!from.size) { M.delete(u); if (u.alive) b.removeBuff(u, CLOSE); }
  }
  for (const u of units) {
    let from = M.get(u);
    if (!from) { M.set(u, from = new Set()); b.addBuff(u, { key: CLOSE, persist: true, visible: true, mods: { aspd } }); }
    from.add(e);
  }
}
/** DeathGlobalBuff: one stack per AfterBoom Debris on every other enemy, refreshed once per step. */
function deathAura(b, move) {
  if (b._ristarDeathAt === b.time) return;
  b._ristarDeathAt = b.time;
  const n = Math.min(99, b.enemies.filter(o => live(o) && o.mem.ristarState?.mode === 3).length);
  for (const o of b.enemies) {
    if (!live(o) || o.mem.ristar) continue;
    const buff = o.findBuff(DEATH);
    if (!n) { if (buff) b.removeBuff(o, DEATH); continue; }
    if (buff?.data?.n !== n) b.addBuff(o, { key: DEATH, persist: true, visible: true, refresh: 'replace', data: { n }, mods: { movePct: move * n } });
  }
}

export function ristar(p) {
  const pos = v => Number.isFinite(v) && v >= 0;
  // Levels 1 and 2 arrive read over level 0 (enemy-ristar-features.js), so every value is present.
  if (!p || ![p.enemy?.damage, p.enemy.scale, p.enemy.force, p.enemy.stun, p.ally?.damage, p.ally.scale, p.antiDuration].every(pos)
    || !(Number.isSafeInteger(p.maxHit) && p.maxHit >= 1) || p.radius !== .6 || p.cooldown !== 2 || !(p.counterInterval > 0)
    || !(p.startDuration > 0) || !(p.startMove > 0) || !Array.isArray(p.rails) || !p.rails.length)
    throw Error('Invalid Planetary Debris parameters');
  const S = p.star;
  if (!S || ![S.close?.[0], S.close?.[1], S.boom, S.def, S.res, S.dr, S.maxHp, S.move].every(Number.isFinite) || !(S.aspd <= 0)
    || !(Number.isSafeInteger(S.maxStack) && S.maxStack > 0) || S.stackCap !== 100 || S.minStacks !== 2 || !(S.boomDelay > 0)
    || !(S.revertInvincible > 0) || !(S.boomWait > 0) || !(S.captureInterval > 0) || !(S.dr >= 0 && S.dr < 1))
    throw Error('Invalid Star Ring parameters');
  const rail = (b, r, c) => b.grid.inBounds(r, c) && p.rails.includes(b.grid.tile(r, c)?.key);
  /** RistarMove: true when the route was rewritten. */
  const move = (b, e, a, dir) => {
    // RistarMove needs the controller at (0,0); without it the Debris only walks its route.
    const v = DIR_VEC[dir];
    if (!v || !b.stageGravity) return false;
    let r = Math.round(e.y), c = Math.round(e.x), end = null;
    while (rail(b, r + v[0], c + v[1])) { r += v[0]; c += v[1]; end = [r, c]; }
    if (!end) return false;
    const R = e.route, leg = R?.legs?.[R.legIdx];
    if (!R || leg?.t === 'move' && leg.r === end[0] && leg.c === end[1]) return false;
    R.legs = [{ t: 'move', r: end[0], c: end[1], straight: true }, { t: 'wait', time: 99999 }, ...R.legs.filter(l => l.final)];
    R.legIdx = 0; R.pts = null; R.waitLeft = null;
    a.hit = 0;
    unpark(b, a);
    return true;
  };
  const park = (b, e, a) => {
    const r = Math.round(e.y), c = Math.round(e.x);
    if (a.parked?.[0] === r && a.parked[1] === c) return;
    unpark(b, a);
    a.parked = [r, c];
    b.grid.setObstacle(r, c, true, 'crate');
    (b.noDeployTiles ??= new Set()).add(`${r},${c}`);
  };
  const unpark = (b, a) => {
    if (!a.parked) return;
    const [r, c] = a.parked;
    a.parked = null;
    // Another Ristar may stand on the same tile only in transit; the last one to leave clears it.
    if (b.enemies.some(o => o.mem.ristarState?.parked?.[0] === r && o.mem.ristarState.parked[1] === c)) return;
    b.grid.setObstacle(r, c, false, 'crate');
    b.noDeployTiles?.delete(`${r},${c}`);
  };
  const ready = (a, key, u, now) => {
    const at = a.cool.get(key).get(u);
    if (at != null && now < at) return false;
    a.cool.get(key).set(u, now + p.cooldown);
    return true;
  };
  const collide = (b, e, a, motion) => {
    const now = b.time;
    for (const t of b.enemies) {
      if (t === e || !live(t) || t.motion !== 'WALK' || t.isFlying || t.findBuff?.('enemy_cbsisy_t')) continue;
      if (Math.hypot(t.x - e.x, t.y - e.y) > p.radius + BODY + 1e-9 || !ready(a, 'enemy', t, now)) continue;
      // enemy_ristar_enemy_passive: x (1 - damage_resistance) against Kristen's first form (enemy_cstlrs_immune_p1).
      const resisted = t.mem.cstlrsImmuneP1 ? 1 - p.enemy.resistance : 1;
      b.dealDamage(e, t, { amount: p.enemy.damage * p.enemy.scale * resisted, type: 'phys', isAttack: false, tags: ['ristarCollision'] });
      if (live(t) && motion) b.push(t, p.enemy.force, { dir: { x: motion.x, y: motion.y } });
      if (live(t) && p.enemy.stun > 0) b.applyStatus(t, 'stun', { duration: p.enemy.stun, source: e });
    }
    for (const u of b.alliesInRadius(e.x, e.y, p.radius + ALLY_COLLIDER_RADIUS)) {
      if (!live(u) || u.kind === 'device' || !b.grid.isLow(u.tileR ?? Math.round(u.y), u.tileC ?? Math.round(u.x))) continue;
      if (!ready(a, 'ally', u, now)) continue;
      b.dealDamage(e, u, { amount: p.ally.damage * p.ally.scale, type: 'phys', isAttack: false, tags: ['ristarCollision'] });
    }
  };
  /** Act25SideExtraManager._OnTileClicked for the bound Debris (the rail and the battle are checked by the caller). */
  const steering = (b, e, a, g) => ({
    e,
    ready: () => live(e) && !a.steer && b.time >= a.steerProtectUntil && (e.route?.legIdx ?? 0) !== g.steering.program.movingCursor,
    steer(row, col) {
      const S = g.steering.program;
      if (!live(e)) return 'The Planetary Debris is gone';
      // tile.GetCharacter(): a unit standing on the tile.
      if (b.unitAt(row, col)) return 'Something stands on that tile';
      // _cantMoveMark: [env]block_gractrl (steering) and [env]block_gractrl_delay (0.4 s after it arrives).
      if (a.steer || b.time < a.steerProtectUntil) return 'The Planetary Debris is still moving';
      // DirectionCursor.cursorIndex == _movingCursorIndex (0): its first checkpoint (the spawn wait, or a RistarMove's move).
      const R = e.route;
      if (!R || R.legIdx === S.movingCursor) return 'The Planetary Debris is still moving';
      // Checkpoints 0 and 1 go to the tile: MOVE there (the map's pathfinding) and WAIT 99999 s.
      R.legs = [{ t: 'move', r: row, c: col }, { t: 'wait', time: 99999 }, ...R.legs.filter(l => l.final)];
      R.legIdx = 0; R.pts = null; R.waitLeft = null;
      // The old tile's options are restored before the routes are rebuilt.
      unpark(b, a);
      g.steering.target = [row, col];
      // OnEnvChanged(move): [env]block_gractrl. Its start: immune to the gravity speed auras (overrideKey gractrl_speed)
      // and the two slow-start buffs as derived buffs, which end with it.
      a.steer = { at: b.time + S.checkInterval, row, col };
      e.mem.gravitySpeedImmune = true;
      for (const key of ['gractrl_s_speed_up', 'gractrl_s_speed_down']) if (e.hasBuff(key)) b.removeBuff(e, key);
      a.steerSlowUntil = b.time + S.slowStart.duration;
      b.log?.(`Planetary Debris steered to (${row}, ${col})`);
      return null;
    },
  });
  // --- Modes (0 Default, 1 StarP1, 2 StarP2, 3 AfterBoom) ---
  const counting = a => a.mode === 0 || a.mode === 3;
  const bosses = b => b.enemies.filter(o => live(o) && o.mem.cstlrsApi);
  // The board's marker (the Debris has a mesh body the board cannot draw, fallback-actor.js): a Star Ring is named and
  // gold, its ring filling with the DEF/RES count; after its blast it is dimmed.
  const marker = (e, a) => {
    e.mem.markerState = ring(a) ? { label: 'Star Ring', tone: 0xffd27a, charge: Math.min(1, a.cnt / S.maxStack) }
      : a.mode === 3 ? { tone: 0x6f6658, charge: null } : null;
  };
  const decay = (b, e, a) => {
    marker(e, a);
    // AttributeModifierWithCertainBuffCount (_useOneAsMinCnt false), _maxCnt read from max_stack_cnt.
    const n = a.cnt >= S.minStacks ? Math.min(a.cnt, S.maxStack) : 0;
    b.addBuff(e, { key: REDUCE, persist: true, visible: true, refresh: 'replace',
      mods: { taunt: 1, defFlat: S.def * n / S.maxStack, resFlat: S.res * n / S.maxStack, ...(a.mode === 2 ? { hpPct: S.maxHp } : {}) } });
  };
  const leaveRing = (b, e) => {
    b.removeBuff(e, REDUCE);
    setAura(b, e, [], S.aspd);
    for (const k of bosses(b)) k.mem.cstlrsApi.ringEnd(e);
  };
  const switchMode = (b, e, a, mode) => {
    if (ring(a)) leaveRing(b, e);
    a.mode = mode; a.cnt = 0;
    marker(e, a);
    if (counting(a)) {
      // HitCounter (HP never drops) and, in Default only, the available mark.
      b.addBuff(e, { key: HIT, persist: true, mods: { damageHpFloorRatio: 1 } });
      a.available = mode === 0; a.hit = 0; a.counterAt = b.time;
    } else {
      b.removeBuff(e, HIT);
      a.available = false;
      decay(b, e, a);
      // enemy_ristar_boss_buff_trigger: one boss buff on each Kristen (BossSelecter).
      for (const k of bosses(b)) k.mem.cstlrsApi.ringStart(e, S.dr);
    }
  };
  const heal = (b, e, a) => {
    // enemy_ristar_mode_heal: HealViaMaxHpRatio 1 and the def_reduce count ends.
    a.cnt = 0;
    if (ring(a)) decay(b, e, a);
    e.hp = e.s.maxHp;
  };
  const boom = (b, e) => {
    // RistarBoom: _preDelay 2, not slowed; every operator on the field (no range, no target limit).
    const amount = e.s.atk * S.boom;
    b.fx?.('telegraph', { x: e.x, y: e.y, r: 1, dur: S.boomDelay, kind: 'ristarBoom' });
    b.after(S.boomDelay, () => {
      b.fx?.('explode', { x: e.x, y: e.y, r: 1.5, kind: 'ristarBoom' });
      for (const u of b.allies()) if (live(u) && u.kind !== 'device')
        b.dealDamage(e, u, { amount, type: 'arts', isAttack: false, tags: ['ristarBoom'] });
    });
  };
  const lethal = (b, e, a) => {
    const from = a.mode;
    switchMode(b, e, a, from === 2 ? 3 : 0);
    b.addBuff(e, { key: MODE_HEAL, duration: S.revertInvincible, refresh: 'replace', flags: { invulnerable: true } });
    heal(b, e, a);
    if (from === 2) {
      b.addBuff(e, { key: WARN, duration: S.boomWait, refresh: 'replace', visible: true, flags: { invulnerable: true, noMove: true } });
      a.unmovableUntil = b.time + S.boomWait;
      boom(b, e);
    }
  };
  const triggerBoom = (b, e, a, mode) => {
    if (!live(e)) return;
    a.capture = null;
    if (!ring(a)) return;
    boom(b, e);
    switchMode(b, e, a, mode);
    b.addBuff(e, { key: MODE_HEAL, duration: S.boomWait, refresh: 'replace', visible: true, flags: { invulnerable: true, noMove: true } });
    a.unmovableUntil = b.time + S.boomWait;
    heal(b, e, a);
  };
  const closeAttack = (b, e, a) => {
    if (!live(e) || !ring(a)) return;
    const amount = e.s.atk * S.close[a.mode - 1];
    for (const u of square(b, e)) b.dealDamage(e, u, { amount, type: 'arts', isAttack: false, tags: ['ristarClose'] });
  };
  /** [env]block_gractrl's trigger at checkpoint 1: the 0.4 s delay, a fresh slow start, the glow ends, the block ends. */
  const arrive = (b, e, a) => {
    const S = b.stageGravity.steering;
    a.steer = null;
    a.steerProtectUntil = b.time + S.program.protect;
    a.steerSlowUntil = b.time + S.program.slowStart.duration;
    e.mem.gravitySpeedImmune = false;
    S.target = null;
  };
  return {
    spawn(b, e, a) {
      const g = b.stageGravity;
      install(b);
      Object.assign(a, { p, hit: 0, dir: null, parked: null, counterAt: b.time, antiUntil: -Infinity, slowUntil: -Infinity, slowAt: b.time,
        steer: null, steerProtectUntil: -Infinity, steerSlowUntil: -Infinity, mode: 0, available: true, capture: null, cnt: 0,
        unmovableUntil: -Infinity,
        last: { x: e.x, y: e.y }, cool: new Map([['enemy', new Map()], ['ally', new Map()]]), heldAt: -Infinity, cbSlowAt: -Infinity, cbSlow: 0 });
      e.mem.ristar = true; e.mem.ristarState = a; e.mem.plusHitRange = true;
      e.mem.ristarApi = {
        // gractrl_block: the gravity fall waits while a Crossroads aura covers it. A hold lasts through the next step
        // too, as the controller may tick before the Crossroads within a step.
        hold: () => { a.heldAt = b.time; },
        // RistarSpeedDown, refreshed every step while it covers the Debris.
        speedDown: value => { a.cbSlowAt = b.time; a.cbSlow = value; },
        // enemy_cbsisy_move_ristar: record the direction; with a rail that way, RistarMove (no start buff).
        auraPush: dir => { if (!live(e) || !dir) return; a.dir = dir; move(b, e, a, dir); },
      };
      e.profile.noAttack = true;
      b.addBuff(e, { key: IMMUNE, persist: true, flags: { unblockable: true, noDisplace: true }, mods: { taunt: -1 } });
      switchMode(b, e, a, 0);
      a.lethal = () => lethal(b, e, a);
      Object.assign(e.mem.ristarApi, {
        mode: () => a.mode,
        /** enemy_ristar_available_mark: Default mode, not yet taken by a capture. */
        available: () => live(e) && a.mode === 0 && a.available,
        ring: () => live(e) && ring(a),
        /** enemy_cstlrs_star_1 (mode 1) / enemy_cstlrs_capture_all (mode 2, with star_invincible): from now and every
         * 0.2 s, once it is not moving by itself. Its start takes the available mark. */
        capture: (mode, invincible = 0) => { a.available = false; a.capture = { mode, invincible, at: b.time }; },
        /** enemy_cstlrs_trigger_all_boom: pending captures end; a Ring blasts and switches to `mode`. */
        triggerBoom: mode => triggerBoom(b, e, a, mode),
        /** RistarAttackTrigger -> CloseAttack / CloseAttack2. */
        closeAttack: () => closeAttack(b, e, a),
      });
      // [env]block_gractrl shares the fall's gractrl_block overrideKey: steering holds the fall.
      a.fall = () => { if (live(e) && counting(a) && !a.steer && b.time + 1e-9 >= a.antiUntil && b.time >= a.unmovableUntil
        && b.time - a.heldAt > b.dt + 1e-9) move(b, e, a, g.dir); };
      g?.fall.add(a.fall);
      if (g?.steering && !g.steering.ristar) g.steering.ristar = steering(b, e, a, g);
    },
    tick(b, e, a) {
      if (!live(e)) return;
      const motion = { x: e.x - a.last.x, y: e.y - a.last.y };
      a.last = { x: e.x, y: e.y };
      const moving = e.moving && Math.hypot(motion.x, motion.y) > 1e-9;
      if (moving) {
        unpark(b, a);
        const d = Math.hypot(motion.x, motion.y);
        collide(b, e, a, { x: motion.x / d, y: motion.y / d });
      } else if (!e.moving) park(b, e, a);
      // A pending capture: from its start and every 0.2 s, once it no longer moves by itself.
      while (a.capture && b.time + 1e-9 >= a.capture.at) {
        a.capture.at += S.captureInterval;
        if (moving || e.moving) continue;
        const { mode, invincible } = a.capture;
        a.capture = null;
        switchMode(b, e, a, mode);
        if (invincible > 0) b.addBuff(e, { key: STAR_INVINCIBLE, duration: invincible, refresh: 'replace', visible: true, flags: { invulnerable: true } });
        // capture_all's enemy_ristar_mode_2: a full heal at the new max HP, the count cleared.
        if (mode === 2) heal(b, e, a);
      }
      if (ring(a)) setAura(b, e, square(b, e), S.aspd);
      if (a.mode === 3 || b._ristarDeathAt != null) deathAura(b, S.move);
      // The hit counter.
      while (counting(a) && b.time + 1e-9 >= a.counterAt) {
        a.counterAt += p.counterInterval;
        if (a.hit >= p.maxHit && a.dir && b.time >= a.unmovableUntil && move(b, e, a, a.dir)) {
          a.antiUntil = b.time + p.antiDuration;
          b.addBuff(e, { key: START, duration: p.startDuration, refresh: 'replace', flags: { invulnerable: true }, mods: { movePct: p.startMove } });
        }
      }
      // Crossroads' RistarSpeedDown: present while an aura refreshed it this tick.
      const slowed = b.time - a.cbSlowAt <= b.dt + 1e-9;
      if (slowed && !e.findBuff(CB_SLOW)) b.addBuff(e, { key: CB_SLOW, persist: true, mods: { movePct: a.cbSlow } });
      else if (!slowed && e.findBuff(CB_SLOW)) b.removeBuff(e, CB_SLOW);
      // Steering: every 0.05 s [env]block_gractrl checks whether the Debris reached its route's checkpoint 1 (the wait).
      while (a.steer && b.time + 1e-9 >= a.steer.at) {
        a.steer.at += STEERING_CHECK;
        if ((e.route?.legIdx ?? 0) >= 1) arrive(b, e, a);
      }
      // The steering slow start: no direction condition (the env template adds the buffs directly).
      const steerSlow = a.steerSlowUntil - b.time;
      if (steerSlow > 1e-9) {
        const S = b.stageGravity.steering.program.slowStart;
        b.addBuff(e, { key: SLOW, duration: steerSlow, refresh: 'replace', mods: { movePct: S.value * S.count * steerSlow / S.duration } });
      }
      // The slow start after a turn of gravity, while it moves vertically.
      else if (b.time + 1e-9 >= a.slowAt) {
        a.slowAt = b.time + SLOW_START.interval;
        const left = a.slowUntil - b.time, vertical = moving && Math.abs(motion.y) > Math.abs(motion.x);
        if (left > 1e-9 && vertical)
          b.addBuff(e, { key: SLOW, duration: left, refresh: 'replace', mods: { movePct: SLOW_START.value * SLOW_START.count * left / SLOW_START.duration } });
        else if (e.findBuff(SLOW)) b.removeBuff(e, SLOW);
      }
    },
    taken(c, b, e, a) {
      const amount = c.hpFloor ? c.hpFloor.unflooredAmount : c.amount;
      if (!(amount > 0)) return;
      if (ring(a)) {
        // enemy_ristar_def_reduce: ON_TAKE_DAMAGE, one more count (stack 100).
        a.cnt = Math.min(S.stackCap, a.cnt + 1);
        decay(b, e, a);
        return;
      }
      if (!counting(a)) return;
      const s = c.source;
      if (s?.side === 'enemy' && s.kind === 'enemy') {
        // A projectile records its flight (a Crossroads laser carries it as a tag), else away from the enemy.
        const flight = c.dmg?.tags?.find(t => t.startsWith('ristarDir:'))?.slice(10);
        a.dir = flight || (moveDirection(s, e) ?? a.dir);
        a.hit = 0;
      } else if (s?.dir) a.dir = s.dir;
      if (s?.findBuff?.('enemy_cbsisy_t')) {
        // The Crossroads branch: no hit is added; with a rail that way it is pushed at once with the start buff.
        a.hit = 0;
        if (a.dir && move(b, e, a, a.dir))
          b.addBuff(e, { key: START, duration: p.startDuration, refresh: 'replace', flags: { invulnerable: true }, mods: { movePct: p.startMove } });
        return;
      }
      if (!e.moving) a.hit += 1;
    },
    death(c, b, e, a) {
      if (ring(a)) leaveRing(b, e, a);
      unpark(b, a);
      const S = b.stageGravity?.steering;
      if (S?.ristar?.e === e) { S.ristar = null; S.target = null; }
      b.stageGravity?.fall.delete(a.fall);
    },
  };
}
