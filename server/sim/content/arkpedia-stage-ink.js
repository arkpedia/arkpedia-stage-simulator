// SPDX-License-Identifier: GPL-3.0-or-later
// The ink event's printing (env_037_act49side_print_manager). Reviewed in shared/arkpedia/stage-ink.js.
// The system gains 1 SP a second; full, the stamps drop on every character tile: each unit standing on one takes True
// damage, and 0.3 s later each tile's character takes effect, unless a unit of the players' side or a 拔山 stands on
// that tile or on a character tile joined to it. A Trigger tile with a unit on it fills the SP at once.
import { inkTiles, PRINT_BLOCKERS } from '../../../shared/arkpedia/stage-ink.js';
import { ridgeDefinition } from '../../../shared/arkpedia/device-runtime.js';
import { attachRangedPlatform } from './arkpedia-platforms.js';
import { stageEnemyKey } from '../../../shared/arkpedia/stage-rules.js';

const key = (row, col) => `${row},${col}`;
const live = u => !!u && u.alive && u.deployed !== false && !u.hidden;
const tileOf = u => key(Math.round(u.y), Math.round(u.x));
const NAMES = { Empty: 'no character', Fortune: 'Wealth', Camp: 'Soldier', Trigger: 'Stamp', Food: 'Food', Highland: 'Highland' };

export class StageInk {
  constructor(b, devices, geometry, stage = null) {
    this.battle = b; this.rule = stage?.rules?.inkPrint ?? null; this.tiles = new Map(); this.prints = 0; this.summoned = 0; this.pending = []; this.line = []; this.lineWait = 0; this.ridges = new Map();
    if (!this.rule) return;
    // [PRTS] the tiles' order: bottom row first (the last row here: row 0 is the top of the field), then leftmost column.
    for (const t of inkTiles(stage.geometry).sort((m, n) => n.row - m.row || m.col - n.col)) this.tiles.set(key(t.row, t.col), { ...t });
    if (!this.tiles.size) throw Error('The ink printing needs character tiles');
    this.rules = stage.rules; this.sp = this.rule.initialSp; this.trigger = this.rule.stampInitialSp; this.exits = (stage.geometry.objectiveTiles ?? []).map(t => [t.row, t.col]);
    if (!this.exits.length) throw Error('The ink printing needs an objective');
    b.on('tick', ({ dt }) => this.tick(dt));
  }
  /** A character tile counts while no Ridge stands on it: a Ridge's tile is not stamped, printed or joined. */
  valid(k) { return this.tiles.has(k) && !this.ridges.get(k)?.alive; }
  /** True for a unit standing on a character tile (act49side_on_char_tile). */
  onTile(u) { return !!this.rule && live(u) && this.valid(tileOf(u)); }
  character(row, col) { return this.valid(key(row, col)) ? this.tiles.get(key(row, col)).character : null; }
  /** A writer's character: only an empty tile takes one. */
  write(row, col, character) {
    const t = this.tiles.get(key(row, col));
    if (!t || t.character !== 'Empty' || !['Camp'].includes(character)) return false;
    t.character = character;
    return true;
  }
  /** True while a unit that is no device stands on a Trigger tile. */
  triggered() {
    const b = this.battle;
    return [...b.allyUnits, ...b.enemies, ...(b.neutralUnits ?? [])].some(u => live(u) && u.kind !== 'device' && this.character(Math.round(u.y), Math.round(u.x)) === 'Trigger');
  }
  /** The tiles whose characters cannot be printed now: every patch (joined up, down, left, right) that holds a unit of
   * the players' side or one of the system's blockers. */
  blocked() {
    const b = this.battle, seeds = new Set(), out = new Set();
    for (const u of b.allyUnits) if (live(u) && u.kind !== 'device' && this.valid(tileOf(u))) seeds.add(tileOf(u));
    for (const u of b.enemies) if (live(u) && PRINT_BLOCKERS.includes(u.defId) && this.valid(tileOf(u))) seeds.add(tileOf(u));
    const todo = [...seeds];
    while (todo.length) {
      const k = todo.pop(); if (out.has(k)) continue;
      out.add(k);
      const [r, c] = k.split(',').map(Number);
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (this.valid(key(r + dr, c + dc)) && !out.has(key(r + dr, c + dc))) todo.push(key(r + dr, c + dc));
    }
    return out;
  }
  /** The stamps drop: True damage to every unit on a character tile. */
  stamp() {
    const b = this.battle, r = this.rule;
    this.prints += 1;
    for (const [k, t] of this.tiles) if (this.valid(k)) b.fx?.('pulse', { x: t.col, y: t.row, kind: 'inkStamp' });
    // [PRTS] 1,000 to the players' units, 3,000 to neutral and enemy units (a friendly walker is a neutral unit).
    for (const u of [...b.enemies, ...(b.neutralUnits ?? [])]) if (live(u) && u.kind !== 'device' && this.valid(tileOf(u)))
      b.dealDamage(null, u, { amount: r.enemyDamage * (u.mem.inkStampScale ?? 1), type: 'true', canDodge: false, applyWay: 'none', sourceless: true, tags: ['stage:inkStamp'] });
    for (const u of [...b.allyUnits]) if (live(u) && u.kind !== 'device' && this.valid(tileOf(u)))
      b.dealDamage(null, u, { amount: r.allyDamage, type: 'true', canDodge: false, applyWay: 'none', sourceless: true, tags: ['stage:inkStamp'] });
    this.pending.push({ left: r.delay });
  }
  /** Each tile's character takes effect, where nothing stops it. Tiles go bottom row first, then leftmost column. */
  print() {
    const r = this.rule, stopped = this.blocked();
    for (const [k, t] of this.tiles) {
      if (stopped.has(k) || !this.valid(k)) continue;
      if (t.character === 'Food') for (let i = 0; i < r.foodCount; i++) this.summon(t, r.foodEnemy);
      else if (t.character === 'Highland') this.ridge(t);
      else if (t.character === 'Fortune') for (let i = 0; i < r.fortuneCount; i++) this.summon(t, r.fortuneEnemy);
      // [PRTS] every Soldier tile of the field summons one after another: one line, 0.3 s between each soldier.
      else if (t.character === 'Camp') for (let i = 0; i < r.campCount; i++) this.line.push({ tile: t, enemy: r.campEnemy });
    }
  }
  /** Highland: a Ridge on the tile, whoever walks there (a device can be put down under an enemy). [inference] */
  ridge(tile) {
    const b = this.battle, d = ridgeDefinition({ level: 1, skillLevel: 1 }), k = key(tile.row, tile.col);
    const u = b.spawnDevice(d.unitId, tile.row, tile.col, { name: d.name, hp: d.hp, def: d.def, res: d.res, blockCnt: d.block, blockRadiusSquare: d.blockRadiusSquare, obstacle: true });
    if (!u) return null;
    u.def = { ...u.def, profession: 'TRAP', immune: new Set(d.immune) }; u.base.tauntLevel = d.taunt; u.deploymentSlotCost = 0; u.markDirty();
    // Enemies' ranged attacks do not pick it; whoever it blocks still hits it. No healing.
    b.addBuff(u, { key: 'trap_tjggt[mark]', persist: true, flags: { targetFree: true, noHeal: true } });
    attachRangedPlatform(b, u, { onLost: guest => { b.removeBuff(guest, `ridge:highland:${u.id}`); b.kill(guest); } });
    b.on('deploy', ({ unit: guest }) => { if (guest.mem.regularHostedBy === u) b.addBuff(guest, { key: `ridge:highland:${u.id}`, flags: { noBlock: true } }); }, { owner: u });
    this.ridges.set(k, u);
    return u;
  }
  /** What a character summons appears on its tile and walks to the nearest objective. [inference] */
  summon(tile, enemy) {
    const b = this.battle, end = [...this.exits].sort((m, n) => Math.hypot(m[0] - tile.row, m[1] - tile.col) - Math.hypot(n[0] - tile.row, n[1] - tile.col))[0];
    const e = b.spawnEnemy(stageEnemyKey(this.rules, enemy), { pos: [tile.row, tile.col], countInTotal: false, tag: `stage-ink:${++this.summoned}`, ownerPlayerId: 'arkpedia',
      route: { start: [tile.row, tile.col], steps: [{ t: 'move', p: end }], end } });
    if (e) e.mem.inkSummon = tile.summonedAs ?? tile.character;
    return e;
  }
  tick(dt) {
    const b = this.battle, r = this.rule;
    if (b.finished) return;
    for (const p of [...this.pending]) { p.left -= dt; if (p.left <= 1e-9) { this.pending.splice(this.pending.indexOf(p), 1); this.print(); } }
    this.lineWait = Math.max(0, this.lineWait - dt);
    if (this.line.length && this.lineWait <= 1e-9) { const next = this.line.shift(); this.summon({ ...next.tile, summonedAs: 'Camp' }, next.enemy); this.lineWait = r.campInterval; }
    // The Trigger's own clock, one for the field: full, it waits for a unit, then fills the print's SP.
    this.trigger = Math.min(r.stampSp, this.trigger + dt);
    if (this.trigger + 1e-9 >= r.stampSp && this.triggered()) { this.trigger = 0; this.sp += r.triggerCharge; }
    this.sp += dt;
    if (this.sp + 1e-9 >= r.sp) { this.sp = 0; this.stamp(); }
  }
  /** For the HUD: how long until the stamps drop. */
  get status() { return this.rule ? `Stamp in ${Math.max(0, this.rule.sp - this.sp).toFixed(0)} s` : null; }
  tileName(row, col) { const c = this.character(row, col); return c ? NAMES[c] ?? c : null; }
}
