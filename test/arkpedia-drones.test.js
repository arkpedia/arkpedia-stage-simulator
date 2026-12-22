// SPDX-License-Identifier: GPL-3.0-or-later
// Where the drones are and when they strike, as the drawing reads it from the fight.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import mvp from '../data/arkpedia-mvp.json' with { type: 'json' };
import library from '../data/arkpedia-operators.json' with { type: 'json' };
import { StandardBattle } from '../server/sim/arkpedia.js';
import { defaultBuild } from '../shared/arkpedia/loadout.js';
import { BANGS, DRONES, droneEffects, droneRow, dronesOf } from '../shared/arkpedia/drones.js';
import { BEGINS, CARRIED } from '../shared/arkpedia/later-cn-effects.js';
import { again, joinTables } from '../shared/arkpedia/shot-art.js';
import { visibleHeight } from '../public/arkpedia/battle-actor.js';

const record = id => mvp.operators[id] ?? JSON.parse(readFileSync(new URL(`../data/arkpedia-stage-library/objects/${library.operators[id]}.json`, import.meta.url)));
function make(id, skill) {
  const src = structuredClone(mvp), op = src.operators[id] = structuredClone(record(id)); src.stage.geometry.waves[0].spawns = [];
  const b = new StandardBattle(src, { operators: [{ ...defaultBuild(op), skillId: op.skills[skill - 1].id }] }); b.autoFinish = false; b.setViewport('fullscreen-workspace');
  b.grid.tiles = b.grid.tiles.map(t => ({ ...t, height: 'HIGH', build: 'ALL', pass: 'ALL' })); b.getPlayer('arkpedia').dp = 99;
  const u = b.deployOperator(id, 3, 4, 'RIGHT'), strikes = []; assert.ok(u); b.on('droneStrike', s => strikes.push(s));
  return { b, u, strikes, seen: () => dronesOf(u, b), foe(c = 6, r = 3) {
    const e = b.spawnEnemy('enemy_1007_slime', { pos: [r, c] }); Object.assign(e.base, { maxHp: 1e7, res: 0, def: 0, atk: 1 }); e.markDirty(); void e.s; e.hp = 1e7;
    b.addBuff(e, { key: 'test:pin', flags: { noMove: true, disarm: true } }); b._buildEnemyIndex(); return e;
  }, run(s) { for (const end = b.time + s; b.time < end - 1e-9;) b.step(); assert.deepEqual(b.errors, []); },
  cast() { u.skill.setSpTotal(u.skill.spCost); if (!u.skill.active) b.activateOperator(id); b.step(); assert.ok(u.skill.active, `${id} is not casting`); } };
}
const CASTERS = [['char_328_cammou', 2, 's2', 1], ['char_4013_kjera', 2, 's2', 2], ['char_4040_rockr', 2, 's2', 1], ['char_4236_tmslot', 2, 's2', 2],
  ['char_377_gdglow', 2, 's2', 2], ['char_377_gdglow', 3, 's3', 3], ['char_1038_whitw2', 1, 's1', 2], ['char_1038_whitw2', 2, 's2', 4]];
for (const [id, skill, slot, count] of CASTERS) test(`${id} S${skill}: ${count} drones wait beside it, go to their targets and strike there`, () => {
  const f = make(id, skill); f.run(1); f.cast();
  assert.equal(f.seen().slot, slot); assert.equal(f.seen().drones.length, count);
  assert.ok(f.seen().drones.every(d => d.at === 'home'), 'without an enemy every drone is home');
  const e = f.foe(5); f.run(4);
  assert.ok(f.seen().drones.some(d => d.at === 'target' && d.target === e)); assert.ok(f.strikes.length);
  for (const s of f.strikes) { assert.equal(s.owner, f.u); assert.equal(s.target, e); assert.ok(Number.isInteger(s.slot) && s.slot >= 0 && s.slot < count, `slot ${s.slot}`); }
});
test('outside a skill only wolves have places: at rest beside Lappland, away while one leaps', () => {
  const f = make('char_1038_whitw2', 1); f.run(1); assert.equal(f.seen().slot, 'attack'); assert.ok(f.seen().drones.length && f.seen().drones.every(d => d.at === 'home'));
  const e = f.foe(5); let away = 0; for (let i = 0; i < 240; i++) { f.b.step(); away += f.seen().drones.some(d => d.target === e); } assert.ok(away);
  const g = make('char_377_gdglow', 3); g.run(1); assert.deepEqual(g.seen(), { slot: 'attack', drones: [] });
});
test('the third skill of Lappland sends wolves across the board, and each stays at whom it caught', () => {
  const f = make('char_1038_whitw2', 3), e = f.foe(7); let latched = 0; f.b.on('lapplandS3Attach', ({ target }) => { latched += target === e; }); f.run(.5); f.cast(); f.run(.3);
  const way = f.seen().drones.filter(d => d.at === 'way'), before = way.map(d => d.x + d.y); assert.ok(way.length && way.every(d => Number.isFinite(d.x + d.y + d.angle)));
  f.run(.3); assert.notDeepEqual(f.seen().drones.filter(d => d.at === 'way').map(d => d.x + d.y), before);
  for (let i = 0; i < 900 && !f.seen().drones.some(d => d.at === 'target'); i++) f.b.step();
  assert.ok(latched); assert.ok(e.buffs.some(b => CARRIED[b.key] === 'whitw2_skill_03_mark_02')); f.run(2); assert.ok(f.strikes.some(s => s.target === e && s.slot >= 0));
  const area = []; f.b.on('damaged', c => { if (c.dmg?.tags?.includes('lappland:s3-area')) area.push(c.dmg.applyWay); }); f.run(2); assert.ok(area.length && area.every(way => way === 'none'));
});
test('the overload of Rockrock is told apart', () => {
  const f = make('char_4040_rockr', 2); f.foe(5); f.run(1); f.cast(); let over = false; for (let i = 0; i < 1800 && !over; i++) { f.b.step(); over = !!f.seen().drones[0]?.over; } assert.ok(over);
});
test('the drones of a table are those of the skill, else the usual ones, and Timeslot has its own', () => {
  const none = { units: {}, projectiles: {}, acts: {}, skills: {}, effects: {} };
  const table = joinTables([{ ...none, drones: { char_1: { attack: [{ key: 'k', idle: 'i', hit: ['h'] }], s2: [{ key: 'k2', roam: 'r', hit: ['h', 'h2'] }] } }, wears: { char_1: { s2: ['w'] } } }, none], { drones: DRONES });
  assert.equal(droneRow(table, 'char_1', 's2')[0].roam, 'r'); assert.equal(droneRow(table, 'char_1', 's3')[0].idle, 'i'); assert.deepEqual(droneRow(table, 'char_2', 's1'), []); assert.deepEqual(droneRow(null, 'char_1', 's1'), []);
  assert.deepEqual(droneEffects(table, 'char_1').filter(Boolean).sort(), ['h', 'h2', 'i', 'r', 'w']); assert.equal(droneRow(table, 'char_4236_tmslot', 's2').length, 2);
  assert.equal(new Set(BANGS.char_377_gdglow.map(b => b[0])).size, 4); assert.equal(BEGINS.whitw2_skill_03_buff_01, 'whitw2_skill_03_buff_start');
});
test('a body is as tall as what it shows: parts parked out of sight do not count', () => {
  const part = (top, { alpha = 1, blend = 0 } = {}) => ({ color: { a: alpha }, data: { blendMode: blend }, bone: {}, getAttachment: () => ({ color: { a: 1 }, computeWorldVertices: (_, out) => out.splice(0, 8, 0, 0, 1, 0, 1, -top, 0, -top) }) });
  assert.equal(visibleHeight({ drawOrder: [part(300), part(420), part(667, { alpha: 0 }), part(900, { blend: 1 })] }), 420); assert.equal(visibleHeight(null), 0);
});
test('a download that fails is tried again, but not forever', async () => {
  let calls = 0; assert.equal(await again(async () => { if (++calls < 3) throw Error('no'); return 'yes'; }, 1), 'yes'); assert.equal(calls, 3);
  calls = 0; await assert.rejects(again(async () => { calls++; throw Error('no'); }, 1), /no/); assert.equal(calls, 3);
});
