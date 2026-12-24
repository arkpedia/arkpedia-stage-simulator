// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { ClientEffect, MAX_PARTICLES } from '../shared/arkpedia/client-effect.js';
import { fetchStageEffect, fetchStageEffects, moveEffect, screenProjection, thinEffect } from '../shared/arkpedia/stage-effects.js';
import { PLAIN_TILES } from '../shared/arkpedia/stage-tile-view.js';
const pins = JSON.parse(await readFile(new URL('../data/arkpedia-scene-art.json', import.meta.url), 'utf8'));
const square = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
const at = (x, y) => square.map((v, i) => i === 3 ? x : i === 7 ? y : v);

test('the effects are pinned with the scenes', () => {
  assert.match(pins.effects.path, /^effects\/stages\/[\w-]+\/$/);
  assert.equal(pins.effects.path.split('/').at(-2), pins.version, 'both are of one client version');
  assert.match(pins.effects.manifest.sha256, /^[0-9a-f]{64}$/);
  assert.ok(pins.effects.manifest.bytes > 0);
});
test('a stage without a client scene asks for no effects, and a changed table is refused', async () => {
  let asked = 0;
  const fetcher = async () => { asked++; return new Response('{}'); };
  assert.equal(await fetchStageEffects({ geometry: { slug: 'no-such-stage' } }, null, fetcher), null);
  assert.equal(asked, 0);
  await assert.rejects(fetchStageEffects({ geometry: { slug: Object.keys(pins.stages)[0] } }, null, fetcher));
  assert.equal(asked > 0, true);
});
test('an effect file is checked against the table that names it', async () => {
  const table = { effects: { rain: { path: 'rain.json', bytes: 2, sha256: createHash('sha256').update('[]').digest('hex') } } };
  await assert.rejects(fetchStageEffect(table, 'rain', null, async () => new Response('{}')));
});
test('on a map drawn in two pieces every part moves with the piece it stands on', () => {
  const pieces = [{ from: [-20, -20], to: [14.5, 40], by: [0, 0] }, { from: [14.5, -20], to: [50, 40], by: [-17, 11] }];
  const spec = { nodes: [{ matrix: at(3, 4) }, { matrix: at(20, 4), move: [[0, ...at(20, 4)], [1, ...at(21, 5)]] }] };
  const { nodes } = moveEffect(spec, pieces);
  assert.equal(nodes[0], spec.nodes[0]);
  assert.deepEqual(nodes[1].matrix, at(3, 15));
  assert.deepEqual(nodes[1].move, [[0, ...at(3, 15)], [1, ...at(4, 16)]]);
  assert.equal(moveEffect(spec, undefined), spec);
});
test('a thinner effect covers and glows less, and keeps its colours', () => {
  const material = { map: 'a', tint: [1, .5, 0, .8] }, spec = { nodes: [{ matrix: square, order: 0, particles: { max: 3, material, trail: { material } } }, { matrix: square, solid: { mesh: 'm', material: { map: 'a', ready: 1 } } }] };
  const [first, second] = thinEffect(spec, .5).nodes;
  assert.deepEqual(first.particles.material.tint, [1, .5, 0, .4]);
  assert.deepEqual(first.particles.trail.material.tint, [1, .5, 0, .4]);
  assert.equal(first.particles.max, 3);
  assert.deepEqual(second.solid.material.tint, [.5, .5, .5, .5], 'a picture that is dimmed already gives less light too');
  assert.deepEqual(material.tint, [1, .5, 0, .8]);
});
test('what hangs before the camera fills screens of every form', () => {
  for (const [w, h] of [[1600, 900], [2340, 1080], [1024, 768]]) {
    const project = screenProjection(w, h), top = Math.tan(20 * Math.PI / 180), corner = project(-top * 16 / 9 * 3, top * 3, 3), middle = project(0, 0, 3);
    assert.deepEqual([middle.x, middle.y], [w / 2, h / 2]);
    assert.ok(corner.x <= 1e-6 && corner.y <= 1e-6, `${w}x${h}`);
  }
  assert.equal(screenProjection(1600, 900)(0, 0, -1).s, 0, 'nothing is behind the camera');
});
test('a stage effect may have more particles than a battle effect', () => {
  const spec = { nodes: [{ matrix: square, order: 0, particles: { length: 1, loop: 1, delay: 0, speed: 1, world: 0, life: 10, velocity: 0, color: [1, 1, 1, 1], max: 1000, size: [1], turn: [0, 0, 0], gravity: 0, material: { map: 'a' }, mode: 'view', align: 0, rate: 400, perTile: 0, bursts: [] } }], textures: {}, meshes: {} };
  const count = most => { const effect = new ClientEffect(spec, { most }); effect.held = true; for (let i = 0; i < 10; i++) effect.update(.1, { x: 0, y: 0, h: 0 }); return effect.nodes[0].list.length; };
  assert.equal(count(undefined), MAX_PARTICLES);
  assert.equal(count(160), 160);
});
test('toxic rock that nothing can enter is not marked as a danger', () => { assert.ok(PLAIN_TILES.has('tile_toxichill')); });
