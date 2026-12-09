// SPDX-License-Identifier: GPL-3.0-or-later
// Nethersea Brand (溟痕): CreepTile modes and the trap_061_creep controllers (shared/arkpedia/stage-nethersea.js,
// docs/STAGE-NETHERSEA-REVIEW.md).
//  - A Brand tile (tile_creep / tile_creepf) is dormant (mode 0) or Brand (mode 1); only mode 1 carries buff_creep[tile].
//  - Each controller's sktok_creep (AUTO, SP +1/s from 0, spCost 12 or 24) picks one uniformly random tile_creep tile
//    (tile_creepf only when the map has none) and triggers it. A Brand tile with no allied character or obstacle on it,
//    past its protection time, switches every dormant Brand tile among its four orthogonal neighbours to Brand. Each
//    converted tile is protected for its own `cooldown` (10 s by default); a level seed is protected from time 0.
//  - Talent 1: an allied ground character on Brand takes `damage` Arts (no source, no SP) and `element_damage` Nervous
//    Impairment every second, the first one second after the Brand reached it. Talent 2: a ground enemy on Brand
//    deals × `ep_damage_scale` elemental injury.
//  - Several controllers add their buffs under one override group: only the oldest is enabled, so the first
//    controller's values apply (decoded; the equal aura phase that makes the first one the oldest is inferred).
const at = (r, c) => `${r},${c}`;
const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export class StageNethersea {
  constructor(b, program) {
    if (program?.kind !== 'nethersea-brand') throw Error('Unsupported Nethersea Brand program');
    this.b = b;
    this.tiles = new Map();
    for (const t of program.tiles) this.tiles.set(at(t.row, t.col), {
      row: t.row, col: t.col, tileKey: t.key, mode: t.mode, protect: t.cooldown, blockVolume: t.blockVolume,
      start: t.mode === 1 ? 0 : Infinity,
    });
    this.controllers = program.controllers.map(c => ({ ...c, sp: 0 }));
    this.lead = this.controllers[0] ?? null;
    this.contacts = new Map();
    this.casts = 0; this.spreads = 0;
    b.on('tick', () => this.tick());
    if (this.lead && this.lead.epScale !== 1) b.on('elementHit', ctx => {
      if (ctx.source?.side === 'enemy' && !ctx.source.isFlying && this.onBrand(ctx.source)) ctx.dmg.mul *= this.lead.epScale;
    });
  }
  tile(r, c) { return this.tiles.get(at(r, c)); }
  isBrand(r, c) { return this.tile(r, c)?.mode === 1; }
  /** buff_creep[tile]: a ground unit standing on a Brand tile. */
  onBrand(u) { return !!u && u.alive && !u.isFlying && this.isBrand(Math.round(u.y), Math.round(u.x)); }
  /** Excrescent Carapace platforms (and other cleaners) switch a tile back to dormant. */
  clearTile(r, c) { const t = this.tile(r, c); if (t?.mode === 1) { t.mode = 0; t.start = Infinity; } }
  /** _stopCreepCharacterOption: an allied character or obstacle; with block_volume only one blocking that many. */
  stopped(t) {
    const u = this.b.unitAt(t.row, t.col);
    if (!u?.alive || u.side === 'enemy' || u.kind === 'device' && !u.obstacle) return false;
    return !(t.blockVolume > 0) || (u.s.blockCnt ?? 0) >= t.blockVolume;
  }
  protectedNow(t) { return this.b.time - t.start <= t.protect + 1e-9; }
  trigger(t) {
    if (t.mode !== 1 || this.stopped(t) || this.protectedNow(t)) return 0;
    const now = this.b.time, spread = NEIGHBOURS.map(([dr, dc]) => this.tile(t.row + dr, t.col + dc)).filter(n => n?.mode === 0);
    for (const n of spread) { n.mode = 1; n.start = now; }
    if (spread.length) this.spreads++;
    return spread.length;
  }
  pick() {
    const all = [...this.tiles.values()], creep = all.filter(t => t.tileKey === 'tile_creep');
    const pool = creep.length ? creep : all;
    return pool.length ? pool[this.b.rng.int(pool.length)] : null;
  }
  tick() {
    const b = this.b;
    for (const c of this.controllers) {
      c.sp += b.dt;
      if (c.sp + 1e-9 < c.spCost) continue;
      c.sp -= c.spCost; this.casts++;
      const t = this.pick();
      if (t) this.trigger(t);
    }
    if (!this.lead) return;
    const { damage, elementDamage } = this.lead, present = new Set();
    for (const u of b.allyUnits) {
      if (!u.alive || !u.deployed || u.kind === 'device' || !this.onBrand(u)) continue;
      present.add(u);
      let c = this.contacts.get(u);
      if (!c || c.life !== u.deploySeq) { c = { life: u.deploySeq, next: b.time + 1 }; this.contacts.set(u, c); }
      while (u.alive && b.time + 1e-9 >= c.next) {
        c.next += 1;
        if (damage > 0) b.dealDamage(null, u, { amount: damage, type: 'arts', sourceless: true, noSp: true, canDodge: false,
          tags: ['dot', 'nethersea-brand'] });
        if (elementDamage > 0 && u.alive) b.dealDamage(null, u, { type: 'element', element: 'neural', amount: elementDamage,
          sourceless: true, tags: ['nethersea-brand'] });
      }
    }
    for (const u of [...this.contacts.keys()]) if (!present.has(u)) this.contacts.delete(u);
  }
}
