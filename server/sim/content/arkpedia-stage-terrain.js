// SPDX-License-Identifier: GPL-3.0-or-later
import { touchInfection } from './terrain-infection.js';

/** Explicit level terrain, independent of the full-mode device installation. */
export function installStageTerrain(battle, tiles = []) {
  if (!tiles.length) return;
  const byTile = new Map(tiles.map(tile => [`${tile.row},${tile.col}`, tile]));
  const contact = unit => {
    if (!unit?.alive || !unit.deployed || unit.hidden || unit.kind === 'device' || unit.isFlying) return;
    const row = unit.side === 'enemy' ? Math.round(unit.y) : unit.tileR;
    const col = unit.side === 'enemy' ? Math.round(unit.x) : unit.tileC;
    const tile = byTile.get(`${row},${col}`);
    if (tile?.kind === 'infection') touchInfection(battle, { infection: tile }, unit);
  };
  battle.on('deploy', ({ unit }) => contact(unit), { priority: 90 });
  battle.on('enemySpawn', ({ enemy }) => contact(enemy), { priority: 90 });
  battle.on('tick', () => {
    for (const unit of battle.allyUnits) contact(unit);
    for (const enemy of battle.enemies) contact(enemy);
  });
}

/** The rune's level parameters already travel with the geometry in existing bundles. */
export function installAntiAirRunes(battle, geometry) {
  const runeTypes = new Map();
  for (const [type, tile] of (geometry?.tileLegend ?? []).entries()) {
    if (tile.key !== 'tile_gazebo') continue;
    const { atk_scale: scale, attack_speed: aspd } = tile.blackboard ?? {};
    if (!Number.isFinite(scale) || scale <= 0 || !Number.isFinite(aspd))
      throw Error('Invalid Anti-Air Rune parameters');
    runeTypes.set(type, { scale, aspd });
  }
  if (!runeTypes.size) return;

  const key = 'terrain:anti-air-rune';
  const runeUnder = unit => unit.side === 'ally' && unit.alive && unit.deployed && !unit.hidden
    && unit.kind !== 'device' && runeTypes.get(geometry.tileGrid[unit.tileR]?.[unit.tileC]);
  const refresh = unit => {
    const rune = runeUnder(unit);
    const buff = unit.findBuff(key);
    if (rune && buff?.mods?.aspd === rune.aspd) return;
    if (buff) battle.removeBuff(unit, buff);
    if (rune) battle.addBuff(unit, { key, mods: { aspd: rune.aspd } });
  };
  battle.on('deploy', ({ unit }) => refresh(unit), { priority: 90 });
  battle.on('tick', () => {
    for (const unit of battle.allyUnits) refresh(unit);
  });
  battle.on('sourceAtkScale', ctx => {
    if (ctx.target.side !== 'enemy' || !ctx.target.isFlying) return;
    const rune = runeUnder(ctx.source);
    if (rune) ctx.scale *= rune.scale;
  });
}
