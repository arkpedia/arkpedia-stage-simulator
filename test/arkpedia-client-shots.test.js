// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import art from '../data/arkpedia-shot-art.json' with { type: 'json' };
import content from '../data/arkpedia-mvp.json' with { type: 'json' };
import { StandardBattle } from '../server/sim/arkpedia.js';
import { defaultBuild } from '../shared/arkpedia/loadout.js';
import { ClientEffect, dataAt, along, birth, loops, parseClientEffect, spans, valueAt } from '../shared/arkpedia/client-effect.js';
import { carriedEffects, conditionEffect, healEffect, hitEffect } from '../shared/arkpedia/later-cn-effects.js';
import { revealHidden } from '../public/arkpedia/battle-actor.js';
import { actEffects, actOf, chosenSkill, fetchShotTable, joinTables, knownTo, projectileOf, skillActOf, skillSlot, strikingSkill, wornEffects } from '../shared/arkpedia/shot-art.js';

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
test('a stretched particle trails behind its flight, reaches ahead where its length is negative, and its pivot moves it back', () => {
  const ends = change => {
    const effect = play(spec({ ...particles({ mode: 'stretch', stretch: [2, 0], velocity: 1e-6, world: 0, bursts: [{ at: 0, count: 1, cycles: 1, every: .01, chance: 1 }], ...change }), matrix: [0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0] }));
    effect.update(1 / 30, { x: 5, y: 0, h: 0 });
    const { corners } = drawn(effect), side = u => Math.round(corners.filter(c => c.u === u).reduce((sum, c) => sum + c.x / 2, 0));
    return [side(0), side(1)];
  };
  assert.deepEqual(ends({}), [500, 300]); assert.deepEqual(ends({ stretch: [-2, 0] }), [500, 700]);
  assert.deepEqual(ends({ pivot: [0, .5, 0] }), [600, 400]); assert.deepEqual(ends({ stretch: [-2, 0], pivot: [0, -.5, 0] }), [400, 600]);
});
test('an effect the client starts late waits, and is over if it is stopped before', () => {
  const late = () => play({ ...spec(particles()), wait: .1 }), effect = late(), frame = { x: 0, y: 0, h: 0 };
  for (let i = 0; i < 3; i++) effect.update(1 / 30, frame);
  assert.equal(drawn(effect).triangles, 0); assert.equal(effect.done, false);
  for (let i = 0; i < 3; i++) effect.update(1 / 30, frame);
  assert.equal(drawn(effect).triangles, 6);
  const stopped = late(); stopped.update(1 / 30, frame); stopped.stop(); assert.equal(stopped.done, true);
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
  // Facing left swaps left and right; what lies up the board stays there.
  assert.deepEqual(tip({ mirror: true }), [-100, 1000]);
  const effect = play(spec({ solid: { mesh: 'M', material } })); effect.update(1 / 30, { x: 0, y: 0, h: 0, mirror: true }); assert.equal(Math.round(drawn(effect).corners[2].y), 900);
});
test('a beam goes from one end to the other, or between its own points, and one without ends is not drawn', () => {
  const line = { width: { c: [[0, .2], [1, .2]] }, color: [[0, 1, 1, 1, 1], [1, 1, 1, 1, 1]], tile: 0, material }, span = corners => [Math.min(...corners.map(c => c.x)), Math.max(...corners.map(c => c.x))].map(Math.round);
  const beam = play(spec({ line })), frame = { x: 1, y: 2, h: 0 };
  beam.update(1 / 30, frame); assert.equal(drawn(beam).triangles, 0);
  beam.update(1 / 30, { ...frame, ends: [[1, 2, 0], [4, 2, 0]] });
  assert.equal(drawn(beam).triangles, 2); assert.deepEqual(span(drawn(beam).corners), [100, 400]); assert.equal(Math.max(...drawn(beam).corners.map(c => c.u)), 1);
  const tiled = play(spec({ line: { ...line, tile: 1 } })); tiled.update(1 / 30, { ...frame, ends: [[1, 2, 0], [4, 2, 0]] });
  assert.equal(Math.max(...drawn(tiled).corners.map(c => c.u)), 3, 'its picture repeats on every tile');
  const own = play(spec({ line: { ...line, points: [[0, 0, 0], [2, 0, 0]] } })); own.update(1 / 30, frame);
  assert.deepEqual(span(drawn(own).corners), [100, 300]);
  beam.stop(); assert.equal(drawn(beam).triangles, 0);
  assert.deepEqual([spans(spec({ line })), spans(spec({ line: { ...line, points: [[0, 0, 0], [1, 0, 0]] } })), spans(spec(particles()))], [true, false, false]);
});
test('a beam with a clip of its own fades to its end although its shot has landed', () => {
  const line = { width: { c: [[0, .2], [1, .2]] }, color: [[0, 1, 1, 1, 1], [1, 1, 1, 1, 1]], tile: 0, material }, frame = { x: 1, y: 2, h: 0, ends: [[1, 2, 0], [4, 2, 0]] };
  const landed = clip => { const effect = play({ ...spec({ line, ...(clip ? { clip } : {}) }), life: 0 }); effect.held = true; effect.update(1 / 30, frame); effect.stop(); effect.update(1 / 30, frame); return effect; };
  const fading = landed([.3, 0]); assert.equal(drawn(fading).triangles, 2); assert.equal(fading.done, false);
  for (let i = 0; i < 10; i++) fading.update(1 / 30, frame);
  assert.equal(drawn(fading).triangles, 0); assert.equal(fading.done, true);
  assert.equal(drawn(landed()).triangles, 0); assert.equal(drawn(landed([.3, 1])).triangles, 0, 'one that repeats ends with the shot');
});
test('an effect that a number sizes is gone at once when it is stopped', () => {
  const held = more => { const effect = play({ ...spec(particles({ loop: 1, bursts: [], rate: 20 })), ...more }); for (let i = 0; i < 10; i++) effect.update(1 / 30, { x: 0, y: 0, h: 0 }); effect.stop(); return effect.done; };
  assert.deepEqual([held({}), held({ cut: 1 })], [false, true]);
});
test('a prewarmed loop is full from its first moment, and another one fills up', () => {
  const first = prewarm => { const effect = play(spec(particles({ loop: 1, prewarm, bursts: [], rate: 10, delay: .5 }))); effect.update(1 / 30, { x: 0, y: 0, h: 0 }); return drawn(effect).triangles; };
  assert.equal(first(0), 0); assert.ok(first(1) >= 6);
  assert.deepEqual([loops(spec(particles({ loop: 1 }))), loops(spec(particles()))], [1, 0].map(Boolean));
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
  assert.ok(knownTo(table, 'enemy_1508_faust_2')); assert.ok(knownTo({ acts: { char_3: {} } }, 'char_3')); assert.ok(!knownTo(table, 'char_9')); assert.ok(!knownTo(table, undefined));
  assert.equal(projectileOf(table, 'char_9', null), null); assert.equal(projectileOf(table, undefined, null), null);
  assert.equal(skillSlot('skchr_amiya2_2'), 's2'); assert.equal(skillSlot('skcom_atk_up[3]'), null); assert.equal(skillSlot(undefined), null);
  assert.equal(strikingSkill({ side: 'enemy', profile: { attackVisual: 'Skill_1' } }, true), 's1'); assert.equal(strikingSkill({ side: 'enemy', profile: {} }, false), null);
});
test('a skill id ends with its place, and a deployed operator is known by it', () => {
  for (const op of Object.values(content.operators)) for (const [i, skill] of op.skills.entries()) if (!skill.id.startsWith('skcom_')) assert.equal(skillSlot(skill.id), `s${i + 1}`, skill.id);
  const build = { ...defaultBuild(content.operators.char_103_angel), skillId: 'skchr_angel_2' }, battle = new StandardBattle(content, { operators: [build] });
  battle.setViewport('fullscreen-workspace'); battle.addDp('arkpedia', 99);
  const tiles = Array.from({ length: battle.grid.rows * battle.grid.cols }, (_, i) => [Math.floor(i / battle.grid.cols), i % battle.grid.cols]), spot = tiles.find(at => !battle.placementError(build.id, ...at));
  const unit = battle.deployOperator(build.id, ...spot, 'RIGHT');
  assert.equal(chosenSkill(unit), 's2'); assert.equal(strikingSkill(unit, true), 's2'); assert.equal(strikingSkill(unit, false), null);
});
test('a strike plays what its skill changes and keeps the rest of the usual one', () => {
  const usual = { cast: [{ n: 'a' }], hit: ['h'] }, table = { acts: { char_1: { attack: usual, s2: { hit: ['h2'] } }, enemy_1_x: { attack: usual, skill: { cast: [{ n: ['up', 'side', 'down', 'side'], late: 1 }] } } }, skills: { skcom_atk_up: { buff: ['glow'] } } };
  assert.deepEqual(actOf(table, 'char_1', null), usual); assert.deepEqual(actOf(table, 'char_1', 's2'), { ...usual, hit: ['h2'] }); assert.deepEqual(actOf(table, 'char_1', 's3'), usual);
  assert.equal(actOf(table, 'enemy_1_x_2', 's1').cast[0].late, 1); assert.equal(actOf(table, 'char_9', null), null); assert.equal(actOf({}, 'char_1', null), null);
  assert.deepEqual(skillActOf(table, 'skcom_atk_up[3]'), { buff: ['glow'] }); assert.equal(skillActOf(table, undefined), null);
  assert.deepEqual(actEffects(table, 'enemy_1_x', 'skill').sort(), ['a', 'down', 'h', 'side', 'up']); assert.deepEqual(actEffects(table, 'char_1', 's2', 'skcom_atk_up[3]').sort(), ['a', 'glow', 'h', 'h2']);
});
test('the table comes from the pinned revision and has to match its checksum', async () => {
  const asked = [], fetcher = async url => { asked.push(String(url)); return new Response('{}'); };
  await assert.rejects(fetchShotTable(null, fetcher), /checksum/);
  assert.match(asked[0], new RegExp(`${art.commit}/${art.path}manifest\\.json$`));
});
test('effects of a client that is ahead join the table, and the Global one wins where both have a unit', () => {
  const global = { units: { char_1: { attack: 'g' } }, projectiles: { g: { fly: 'a' } }, acts: {}, skills: {}, effects: { a: { set: 0 } } };
  const later = { units: { char_1: { attack: 'l' }, char_2: { attack: 'l' } }, projectiles: { l: { fly: 'b' } }, acts: { char_2: { attack: { cast: [] } } }, skills: {}, effects: { a: { set: 1 }, b: { set: 1 } } };
  const joined = joinTables([global, later], { units: { char_2: { s1: 'g' } }, skills: { skchr_x_1: { buff: ['a'] } } });
  assert.equal(joined.units.char_1.attack, 'g'); assert.deepEqual(joined.units.char_2, { attack: 'l', s1: 'g' }); assert.equal(joined.effects.a.set, 0); assert.equal(joined.effects.b.set, 1);
  assert.deepEqual(skillActOf(joined, 'skchr_x_1'), { buff: ['a'] });
});
test('a unit shows what it always shows, and what belongs to the skill in use', () => {
  const table = { wears: { char_1: { all: ['halo'], attack: ['calm'], s2: ['blade', 'halo'] }, enemy_1: { all: ['smoke'] } } };
  assert.deepEqual(wornEffects(table, 'char_1', 'attack'), ['halo', 'calm']); assert.deepEqual(wornEffects(table, 'char_1', 's3'), ['halo']); assert.deepEqual(wornEffects(table, 'enemy_1', 'attack'), ['smoke']);
  assert.deepEqual(wornEffects(table, 'char_1'), ['halo', 'calm', 'blade']); assert.deepEqual(wornEffects(table, 'char_9', 's1'), []); assert.deepEqual(wornEffects({}, 'char_1', 's1'), []);
});
test('what a unit carries, was hit with or healed by names its effect', () => {
  const by = { defId: 'char_4241_renatu' }, unit = { buffs: [{ key: 'alga:atk' }, { key: 'hbound:3', tags: ['hbound:heavy'] }, { key: 'bind', status: 'bind', source: by }] };
  assert.deepEqual(carriedEffects(unit), ['alga_buff', 'hbound_skill2_buff_01']); assert.deepEqual(carriedEffects({}), []);
  assert.equal(conditionEffect(unit, 'bind', 'common'), 'renatu_skill_02_debuff'); assert.equal(conditionEffect({ buffs: [{ key: 'bind', status: 'bind', source: { defId: 'x' } }] }, 'bind', 'common'), 'common');
  assert.equal(hitEffect(['dot', 'hbound:s2']), 'hbound_skill2_hit_01'); assert.equal(hitEffect(undefined), null); assert.equal(healEffect(['incantation', 'renatu:heal']), 'renatu_heal_01');
  assert.deepEqual(carriedEffects({ buffs: [{ key: 'oxi:arcane', tags: ['oxi:arcane-full'] }] }), ['oxi_buff_02', 'oxi_buff_03']); assert.equal(hitEffect(['dot', 'dminon:kingdom']), 'dminon_talent_hit_01'); assert.equal(healEffect(['tocka:heal']), 'tocka_heal_01_hit_01');
});
test('a body that all its clips hide is shown, and one that a single clip hides is not', () => {
  const color = (slotIndex, alpha) => ({ slotIndex, frames: [0, 1, 1, 1, alpha] }), clip = (name, ...alphas) => ({ name, timelines: [...alphas.map((a, i) => color(i, a)), { slotIndex: 0, frames: [0], attachmentNames: ['x'] }] });
  const after = (...animations) => { const data = { slots: [{}, {}], animations }; revealHidden(data); return animations.map(a => a.timelines[0].frames[4]); };
  const [still, idle, attack] = after(clip('Default', 1, 1), clip('Idle', 0, 0), clip('Attack', 0, 0)); assert.equal(still, 1); assert.ok(idle > .5 && attack > .5);
  assert.deepEqual(after(clip('Idle', 1, 1), clip('Hide', 0, 0)), [1, 0]); assert.deepEqual(after(clip('Idle', 0, 1), clip('Attack', 0, 0)), [0, 0]); revealHidden(null);
});
test('a clip moves, shows and repaints a part, and the effect lasts as long as the clip', () => {
  const solid = { solid: { mesh: 'M', material }, move: [[0, ...IDENTITY], [1, 1, 0, 0, 2, 0, 1, 0, 0, 0, 0, 1, 0]], turns: [1, 0], shown: [[0, 0], [.25, 1]], shows: [1, 0], paint: { tint: [[0, 1, 1, 1, 0], [1, 1, 1, 1, 1]] }, clip: [1, 0] };
  const effect = play({ ...spec(solid), span: 1 }), frame = { x: 3, y: 0, h: 0 }, paints = [];
  const left = () => { let x = Infinity; effect.draw(project, (m, order, part) => { paints.push(part.paint.tint[3]); return { vertex: px => { x = Math.min(x, px); return 0; }, triangle() {} }; }); return x; };
  effect.update(.1, frame); assert.equal(left(), Infinity); assert.equal(effect.done, false);
  effect.update(.4, frame); assert.ok(Math.abs(left() - 400) < 1); assert.ok(Math.abs(paints.at(-1) - .5) < 1e-6);
  effect.update(.6, frame); assert.equal(effect.done, true);
});
test('a particle hands its numbers to the mask, the ripple and the picture', () => {
  assert.deepEqual(dataAt({ amount: { c: [[0, 0], [1, 1]] }, main: [.5, 0] }, .25, [0, 0, 0, 0]), [.5, 0, 0, 0, 0, 0, .25, 0]);
  assert.throws(() => parseClientEffect(spec(particles({ material: { map: 'TX', cut: { map: 'missing' } } }))), /texture/);
});
