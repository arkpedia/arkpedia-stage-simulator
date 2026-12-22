// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import art from '../data/arkpedia-shot-art.json' with { type: 'json' };
import { ClientEffect, along, birth, parseClientEffect, valueAt } from '../shared/arkpedia/client-effect.js';
import { chosenSkill, fetchShotTable, projectileOf, skillSlot, strikingSkill } from '../shared/arkpedia/shot-art.js';

const pack = values => Buffer.from(values.buffer).toString('base64'), IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], material = { map: 'TX' };
const spec = (...nodes) => ({ schemaVersion: 1, life: .5, textures: { TX: { path: 'tx.webp', bytes: 1, sha256: 'a'.repeat(64) } },
  meshes: { M: { position: pack(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])), uv: pack(new Float32Array(6)), index: pack(new Uint16Array([0, 1, 2])), color: pack(new Uint8Array(12).fill(255)) } },
  nodes: nodes.map(node => ({ matrix: IDENTITY, order: 0, ...node })) });
const particles = change => ({ particles: { length: 1, loop: 0, delay: 0, speed: 1, world: 0, life: .5, velocity: 2, color: [1, 1, 1, 1], max: 10, size: [1], turn: [0, 0, 0], gravity: 0,
  bursts: [{ at: 0, count: 3, cycles: 1, every: .01, chance: 1 }], material, mode: 'view', align: 0, ...change } });
const project = (x, y, h) => ({ x: x * 100, y: 1000 - y * 100 - h * 50, s: 100 });
/** What an effect draws now: its corners and its number of triangles. */
function drawn(effect) {
  const corners = []; let triangles = 0;
  effect.draw(project, () => ({ vertex: (x, y, u, v, color) => corners.push({ x, y, u, v, color }) - 1, triangle: () => { triangles++; } }));
  assert.ok(corners.every(c => [c.x, c.y, c.u, c.v, ...c.color].every(Number.isFinite)));
  return { corners, triangles };
}
const play = (value, options) => new ClientEffect(parseClientEffect(value), { random: () => .5, ...options });

test('curves and colours are read along time, between two limits, or at random', () => {
  assert.equal(along([[0, 1], [.5, 3], [1, 3]], .25), 2); assert.equal(along([[0, 1], [1, 3]], 9), 3);
  assert.deepEqual(along([[0, 0, 1], [1, 1, 0]], .5), [.5, .5]);
  assert.equal(valueAt(4, .3, .1), 4); assert.equal(valueAt({ r: [2, 4] }, .9, .5), 3);
  assert.equal(valueAt({ c: [[0, 0], [1, 2]], d: [[0, 0], [1, 0]] }, 1, .5), 1);
  assert.deepEqual(valueAt({ r: [[0, 0, 0, 0], [1, 1, 1, 1]] }, 0, .25), [.25, .25, .25, .25]);
});
test('every shape bears particles at finite places and in a direction', () => {
  for (let type = 0; type <= 17; type++) for (const random of [0, .37, .999]) {
    const { at, way } = birth({ type, radius: .5, thick: 1, angle: 25, arc: 360, length: 1, position: [1, 0, 0], turn: [0, 90, 0], scale: [1, 1, 1], random: 0, sphere: 0 }, () => random);
    assert.ok([...at, ...way].every(Number.isFinite), `shape ${type}`); assert.ok(Math.hypot(...way) <= 1.001);
  }
});
test('a burst appears, fades and ends by itself', () => {
  const effect = play(spec(particles())), frame = { x: 3, y: 2, h: 0 };
  effect.update(1 / 30, frame); assert.equal(drawn(effect).triangles, 6); assert.equal(effect.done, false);
  for (let i = 0; i < 40; i++) effect.update(1 / 30, frame);
  assert.equal(drawn(effect).triangles, 0); assert.equal(effect.done, true);
});
test('a pause leaves an effect as it is', () => {
  const effect = play(spec(particles(), { trail: { time: .3, width: { c: [[0, .2], [1, .2]] }, color: [[0, 1, 1, 1, 1], [1, 1, 1, 1, 0]], tile: 0, material } })), frame = { x: 3, y: 2, h: 0, angle: 1 };
  for (const x of [3, 3.2, 3.4]) effect.update(1 / 30, { ...frame, x });
  const before = drawn(effect); effect.update(0, { ...frame, x: 3.4 }); assert.deepEqual(drawn(effect), before);
});
test('a trail lies behind the shot, and runs out once the shot has landed', () => {
  const effect = play(spec({ trail: { time: .2, width: { c: [[0, .2], [1, .2]] }, color: [[0, 1, 1, 1, 1], [1, 1, 1, 1, 0]], tile: 0, material } }));
  for (let i = 0; i <= 10; i++) effect.update(1 / 30, { x: i * .3, y: 2, h: 0 });
  const { corners } = drawn(effect), xs = corners.map(c => c.x);
  assert.ok(Math.max(...xs) <= 301 && Math.min(...xs) < 200 && Math.min(...xs) > 50);
  assert.equal(corners[0].color[3], 1); assert.equal(corners.at(-1).color[3], 0);
  effect.stop(); for (let i = 0; i < 12; i++) effect.update(1 / 30, { x: 3, y: 2, h: 0 });
  assert.equal(drawn(effect).triangles, 0); assert.equal(effect.done, true);
});
test('a mesh points the way the shot flies, and down when it falls', () => {
  const tip = frame => { const effect = play(spec({ solid: { mesh: 'M', material } })); effect.update(1 / 30, { x: 0, y: 0, h: 0, ...frame }); const { x, y } = drawn(effect).corners[1]; return [Math.round(x), Math.round(y)]; };
  assert.deepEqual(tip({ angle: 0 }), [100, 1000]); assert.deepEqual(tip({ angle: Math.PI / 2 }), [0, 900]);
  assert.deepEqual(tip({ pitch: -Math.PI / 2 }), [0, 1050]);
});
test('particles born along a fast flight are spread over it', () => {
  const effect = play(spec(particles({ world: 1, loop: 1, velocity: 0, bursts: [], perTile: 4, mode: 'view' })));
  effect.update(1 / 30, { x: 0, y: 0, h: 0 }); effect.update(1 / 30, { x: 2, y: 0, h: 0 });
  const centres = effect.nodes[0].list.map(q => q.at[0]);
  assert.equal(centres.length, 8); assert.equal(new Set(centres).size, 8); assert.ok(centres.every(x => x > 0 && x <= 2));
});
test('an effect that does not add up is refused', () => {
  assert.throws(() => parseClientEffect({ ...spec(particles()), schemaVersion: 2 }), /Invalid client effect/);
  assert.throws(() => parseClientEffect(spec(particles({ mesh: 'other' }))), /mesh/);
  assert.throws(() => parseClientEffect(spec(particles({ material: { map: 'other' } }))), /texture/);
  assert.throws(() => parseClientEffect(spec({ ...particles(), matrix: [1] })), /node/);
});
test('a shot is that of the skill in use, else the usual one', () => {
  const table = { units: { char_1: { attack: 'a', s2: 'b' }, enemy_1508_faust: { attack: 'a', s1: 'b' }, enemy_2: { attack: 'a', skill: 'b' } }, projectiles: { a: { fly: 'A' }, b: { fly: 'B' } } };
  assert.equal(projectileOf(table, 'char_1', null).fly, 'A'); assert.equal(projectileOf(table, 'char_1', 's2').fly, 'B'); assert.equal(projectileOf(table, 'char_1', 's3').fly, 'A');
  assert.equal(projectileOf(table, 'enemy_1508_faust_2', 'skill').fly, 'B'); assert.equal(projectileOf(table, 'enemy_2', 's1').fly, 'B');
  assert.equal(projectileOf(table, 'char_9', null), null); assert.equal(projectileOf(table, undefined, null), null);
  const raw = { skills: [{ id: 'x_1' }, { id: 'x_2' }] };
  assert.equal(skillSlot(raw, 'x_2'), 's2'); assert.equal(skillSlot(raw, 'y'), null); assert.equal(chosenSkill({ def: { raw }, skill: { def: { id: 'x_1' } } }), 's1');
  assert.equal(strikingSkill({ side: 'enemy', profile: { attackVisual: 'Skill_1' } }, true), 's1'); assert.equal(strikingSkill({ side: 'enemy', profile: {} }, false), null);
});
test('the table comes from the pinned revision and has to match its checksum', async () => {
  const asked = [], fetcher = async url => { asked.push(String(url)); return new Response('{}'); };
  await assert.rejects(fetchShotTable(null, fetcher), /checksum/);
  assert.match(asked[0], new RegExp(`${art.commit}/${art.path}manifest\\.json$`));
});
