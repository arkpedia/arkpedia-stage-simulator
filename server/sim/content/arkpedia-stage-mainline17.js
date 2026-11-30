// SPDX-License-Identifier: GPL-3.0-or-later
// Chapter 17: where Leak Sources come from. Reviewed in shared/arkpedia/stage-mainline17.js (the system) and
// stage-mainline17-devices.js (the Leak Marker). What a Leak Source does is in arkpedia-enemy-leak.js.
// - A Leak Marker gains 1 SP a second (and more from a Xenofungus charging it). At 55 SP it asks the system for a Leak
//   Source; when one was placed the SP is spent and it starts over, otherwise it stays full and asks again.
// - The system puts the Leak Source on one tile picked at random among the tiles an operator could be deployed on and
//   a walking unit could cross, that hold no deployed unit and no Leak Source.
import { leakMarkerDefinition, stageDeviceSpec } from '../../../shared/arkpedia/device-runtime.js';
import { stageEnemyKey } from '../../../shared/arkpedia/stage-rules.js';
import { LEAK_SOURCE } from '../../../shared/arkpedia/stage-mainline17.js';

const MARKER_TEXT = 'Gains 1 SP a second. At 55 SP a Leak Source appears on a random free ground tile.';
const key = (row, col) => `${row},${col}`;
const live = u => !!u && u.alive && u.deployed !== false && !u.hidden;
export const isLeakSource = u => u?.mem?.leakSource === true;

export class StageMainline17 {
  constructor(b, devices, geometry, stage = null) {
    this.battle = b; this.entries = new Map(); this.markers = []; this.rules = stage?.rules ?? null; this.placed = 0;
    if (stage?.rules?.mainline17 !== true) {
      if (devices.some(d => stageDeviceSpec(d)?.mainline17)) throw Error('Chapter 17 devices require the leak system');
      return;
    }
    b.noDeployTiles ??= new Set();
    for (const d of devices.filter(x => stageDeviceSpec(x)?.mainline17)) {
      if (d.hidden) throw Error(`Hidden chapter 17 device requires an activation controller: ${d.key}`);
      this.placeMarker(d, `stage-device:${d.key}:${d.row}:${d.col}`);
    }
    if (this.markers.length) b.on('tick', ({ dt }) => this.tick(dt));
  }
  placeMarker(d, id) {
    const b = this.battle, spec = leakMarkerDefinition(d.instance);
    const unit = b.spawnDevice(d.key, d.row, d.col, { side: 'enemy', name: d.name, hp: 100, blockCnt: 0 });
    if (!unit) throw Error(`Occupied Leak Marker tile: ${d.row},${d.col}`);
    // Its prefab rewrites the tile to fly-only: no walking unit crosses it and nothing is deployed on it.
    b.setObstacle(d.row, d.col, true); b.noDeployTiles.add(key(d.row, d.col));
    unit.def.profession = 'TRAP'; unit.deploymentSlotCost = 0; unit.mem.stageDeviceId = id; unit.mem.leakMarker = true; unit.profile.holdsBattle = false;
    unit.markDirty();
    // trap_rift_passive_buff: invincible; an obstacle-category trap, so no attack selects it.
    b.addBuff(unit, { key: 'stage:leakMarker', persist: true, flags: { untargetable: true, invulnerable: true, noMove: true, noDisplace: true, disarm: true, noHeal: true } });
    const entry = { id, name: d.name, key: d.key, row: d.row, col: d.col, unit, sp: Math.max(0, spec.initSp), flagT: 0, summoned: 0,
      spec: { ...spec, kind: 'leak-marker', passive: true, description: MARKER_TEXT, range: [[0, 0]] } };
    Object.defineProperty(entry.spec, 'statusLabel', { enumerable: true, get: () => `${Math.floor(entry.sp)} / ${spec.spCost} SP` });
    unit.mem.leakMarkerEntry = entry;
    this.markers.push(entry); this.entries.set(id, entry);
  }
  /** `trap_rift[sp_full]`: the Marker's skill is ready (a Xenofungus passes over it). */
  full(entry) { return entry.sp + 1e-9 >= entry.spec.spCost; }
  /** enemy_mumag_s[modify_sp]: SP from outside; it never goes past the cost. */
  charge(entry, sp) { entry.sp = Math.min(entry.spec.spCost, entry.sp + sp); }

  /** The tiles the system may pick: buildable, crossed on foot, holding no deployed unit and no Leak Source. */
  candidateTiles() {
    const b = this.battle, g = b.grid, taken = new Set();
    for (const u of b.enemies) if (u.alive && isLeakSource(u)) taken.add(key(Math.round(u.y), Math.round(u.x)));
    const out = [];
    for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) {
      // `_occ`: the unit placed on the tile (an operator, a summon or a device of either side).
      if (!g.inRect(r, c) || taken.has(key(r, c)) || live(b._occ[r * g.cols + c])) continue;
      const t = g.tile(r, c);
      if (t.build !== 'NONE' && g.groundPassable(r, c)) out.push([r, c]);
    }
    return out;
  }
  /** SummonEnemyToTilesByMainline17: one Leak Source on one picked tile; null when no tile can be picked. */
  summonLeakSource() {
    const b = this.battle, tiles = this.candidateTiles();
    if (!tiles.length) return null;
    const [row, col] = b.rng.pick(tiles);
    return this.placeLeakSource(row, col);
  }
  /** The same on up to `count` of the given tiles (an enemy's own summon: the tiles around where it fell). */
  summonLeakSources(tiles, count = 1) {
    const b = this.battle, wanted = new Set(tiles.map(([r, c]) => key(r, c))), out = [];
    for (let i = 0; i < count; i++) {
      const free = this.candidateTiles().filter(([r, c]) => wanted.has(key(r, c)));
      if (!free.length) break;
      const e = this.placeLeakSource(...b.rng.pick(free));
      if (!e) break;
      out.push(e);
    }
    return out;
  }
  placeLeakSource(row, col) {
    const b = this.battle;
    const e = b.spawnEnemy(stageEnemyKey(this.rules, LEAK_SOURCE), { pos: [row, col], countInTotal: false, tag: `stage-leak-source:${++this.placed}`,
      ownerPlayerId: 'arkpedia', route: { start: [row, col], steps: [{ t: 'wait', s: 1e9 }] } });
    if (!e) return null;
    // `_unharmful`: it never costs a Life Point and the battle does not wait for it.
    e.profile.holdsBattle = false; e.mem.unharmful = true;
    return e;
  }

  tick(dt) {
    const b = this.battle;
    if (b.finished) return;
    for (const d of this.markers) {
      if (!d.unit.alive) continue;
      d.flagT = Math.max(0, d.flagT - dt);
      d.sp = Math.min(d.spec.spCost, d.sp + d.spec.spPerSecond * dt);
      // trap_rift_t: ready and without the flag, it asks the system; only a placed Leak Source spends the SP.
      if (d.flagT > 0 || !this.full(d)) continue;
      const e = this.summonLeakSource();
      if (!e) continue;
      d.sp = 0; d.flagT = d.spec.flagSeconds; d.summoned += 1;
      b.fx?.('pulse', { x: d.col, y: d.row, id: d.unit.id, kind: 'leakMarker' });
    }
  }
}
