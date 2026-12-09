// SPDX-License-Identifier: GPL-3.0-or-later
// Nethersea Brand (docs/STAGE-NETHERSEA-REVIEW.md): native review, level compile, spread, stopping, damage and the
// enemy elemental bonus.
import test from 'node:test';
import assert from 'node:assert/strict';
import source from '../data/arkpedia-nethersea-source.json' with { type: 'json' };
import { netherseaNativeReviewed, brandController } from '../shared/arkpedia/stage-nethersea.js';
import { StageNethersea } from '../server/sim/content/arkpedia-stage-nethersea.js';
import { makeBattle, chessRec, enemyRec } from './helpers/battleHarness.js';
import { loadContentContext, planStage } from '../tools/arkpedia/content-inventory.mjs';

test('the pinned Brand evidence is reviewed; a changed field is refused', () => {
  assert.equal(netherseaNativeReviewed(), true);
  const changed = structuredClone(source);
  changed.tiles.tile_creep.components.find(c => c.className.endsWith('CreepTile')).data._creepProtectTime = 5;
  assert.equal(netherseaNativeReviewed(changed), false);
  const flow = structuredClone(source);
  flow.prefabs.trap_061_creep.components.find(c => c.data._config).data._config[2]._targetTalentKey = '1';
  assert.equal(netherseaNativeReviewed(flow), false);
  // Each controller reads its own skill level (UnitDataFlowConfig copies it into the talents).
  assert.deepEqual(brandController({ alias: 'a', skillIndex: 0, mainSkillLvl: 2, overrideSkillBlackboard: null }),
    { alias: 'a', skillLevel: 2, spCost: 12, damage: 24, elementDamage: 0, epScale: 2 });
  assert.equal(brandController({ alias: 'b', skillIndex: 0, mainSkillLvl: 3 }).spCost, 24);
  assert.throws(() => brandController({ skillIndex: 0, mainSkillLvl: 1, overrideSkillBlackboard: [{ key: 'damage', value: 1 }] }));
});

test('SN-EX-1 compiles its Brand tiles and its one visible controller', async () => {
  const context = await loadContentContext();
  const row = await planStage(context, 'sn-ex-1', { waves: true });
  assert.deepEqual(row.blockers, []);
  const p = row.stage.nethersea;
  assert.equal(p.tiles.length, 23);
  assert.deepEqual(p.tiles.filter(t => t.mode === 1).map(t => t.key), ['tile_creepf']);
  assert.deepEqual(p.controllers.map(c => c.alias), ['trap_061_creep#1']);
  for (const t of p.tiles) assert.equal(row.stage.geometry.tileLegend[row.stage.geometry.tileGrid[t.row][t.col]].key, t.key);
});

const OP = chessRec({ id: 'brand_target', stats: { atk: 0, maxHp: 100000, def: 0, res: 0, blockCnt: 1 }, skill: null });
function fixture({ units = [], tiles, controllers = [{ alias: 'c', spCost: 12, damage: 120, elementDamage: 20, epScale: 2 }] } = {}) {
  const h = makeBattle({ content: 'none', autoFinish: false, timeLimit: 120, defs: { chess: { [OP.chessId]: OP } },
    units: units.map(([row, col]) => ({ chessId: OP.chessId, row, col })), kits: { [OP.chessId]: () => ({ trait: { noAttack: true } }) } });
  h.b.start();
  const n = new StageNethersea(h.b, { kind: 'nethersea-brand', controllers, tiles: tiles ?? [
    { row: 10, col: 5, key: 'tile_creep', mode: 1, cooldown: 10, blockVolume: 0 },
    ...[[9, 5], [11, 5], [10, 4], [10, 6]].map(([row, col]) => ({ row, col, key: 'tile_creepf', mode: 0, cooldown: 10, blockVolume: 0 })),
    { row: 12, col: 5, key: 'tile_creepf', mode: 0, cooldown: 10, blockVolume: 0 },
  ] });
  return { h, n };
}

test('a Brand tile spreads to its dormant orthogonal neighbours once its protection is over', () => {
  const { h, n } = fixture();
  h.run(11.9);
  assert.equal([...n.tiles.values()].filter(t => t.mode === 1).length, 1);
  h.run(0.3); // the first cast at 12 s: the seed's 10 s protection is over
  assert.deepEqual([...n.tiles.values()].filter(t => t.mode === 1).map(t => `${t.row},${t.col}`).sort(),
    ['10,4', '10,5', '10,6', '11,5', '9,5']);
  assert.equal(n.isBrand(12, 5), false, 'only the four orthogonal neighbours');
  // tile_creepf tiles are never picked while a tile_creep exists, so (11,5) never spreads on to (12,5).
  h.run(60);
  assert.equal(n.isBrand(12, 5), false);
});

test('an allied character on the Brand tile stops it from spreading', () => {
  const { h, n } = fixture({ units: [[10, 5]] });
  h.run(40);
  assert.equal([...n.tiles.values()].filter(t => t.mode === 1).length, 1);
  assert.ok(n.casts >= 3);
});

test('a protected seed does not spread: a cast inside its cooldown is wasted', () => {
  const { h, n } = fixture({ tiles: [
    { row: 10, col: 5, key: 'tile_creep', mode: 1, cooldown: 25, blockVolume: 0 },
    { row: 10, col: 6, key: 'tile_creepf', mode: 0, cooldown: 10, blockVolume: 0 },
  ] });
  h.run(24.5); // casts at 12 and 24
  assert.equal(n.isBrand(10, 6), false);
  h.run(12); // cast at 36
  assert.equal(n.isBrand(10, 6), true);
});

test('allies on Brand take the first controller\'s Arts damage and Nervous Impairment every second', () => {
  const { h, n } = fixture({ units: [[10, 5]], controllers: [
    { alias: 'c1', spCost: 12, damage: 120, elementDamage: 20, epScale: 2 },
    { alias: 'c2', spCost: 12, damage: 24, elementDamage: 0, epScale: 2 }] });
  const op = h.b.allyUnits.find(u => u.def?.id === OP.chessId || u.chessId === OP.chessId) ?? h.b.allyUnits[0];
  const hits = [];
  h.b.on('damaged', c => { if (c.target === op && c.dmg?.tags?.includes('nethersea-brand')) hits.push([h.b.time, c.type, Math.round(c.amount)]); });
  h.run(0.95);
  assert.equal(hits.length, 0, 'the first tick comes one second after the Brand reached the unit');
  h.run(1.1); // ticks at 1 s and 2 s
  assert.deepEqual(hits.map(x => x.slice(1)), [['arts', 120], ['element', 20], ['arts', 120], ['element', 20]]);
  assert.equal(n.lead.alias, 'c1');
});

test('a ground enemy on Brand deals double elemental injury; off Brand it does not', () => {
  const E = enemyRec({ key: 'brand_enemy', speed: 0 });
  const h = makeBattle({ content: 'none', autoFinish: false, timeLimit: 60, defs: { chess: { [OP.chessId]: OP }, enemies: { brand_enemy: E } },
    units: [{ chessId: OP.chessId, row: 10, col: 7 }], kits: { [OP.chessId]: () => ({ trait: { noAttack: true } }) } });
  h.b.start();
  new StageNethersea(h.b, { kind: 'nethersea-brand', controllers: [{ alias: 'c', spCost: 12, damage: 0, elementDamage: 0, epScale: 2 }],
    tiles: [{ row: 10, col: 5, key: 'tile_creep', mode: 1, cooldown: 10, blockVolume: 0 }] });
  const op = h.b.allyUnits[0];
  const on = h.b.spawnEnemy('brand_enemy', { pos: [10, 5] }), off = h.b.spawnEnemy('brand_enemy', { pos: [10, 3] });
  const before = op.elem.neural;
  h.b.dealDamage(on, op, { type: 'element', element: 'neural', amount: 50 });
  assert.equal(op.elem.neural - before, 100);
  h.b.dealDamage(off, op, { type: 'element', element: 'neural', amount: 50 });
  assert.equal(op.elem.neural - before, 150);
});
