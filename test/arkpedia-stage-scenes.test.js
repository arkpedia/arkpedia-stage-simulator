// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import { placeScene, sceneFits } from '../shared/arkpedia/stage-art.js';
import { fetchScene, sceneLevel, sceneMesh, sceneSurroundings } from '../shared/arkpedia/stage-scenes.js';
const json = async path => JSON.parse(await readFile(new URL(`../data/${path}`, import.meta.url), 'utf8'));
const object = hash => json(`arkpedia-stage-library/objects/${hash}.json`);
const pins = await json('arkpedia-scene-art.json');
const geometry = { slug: '5-10', rows: 1, cols: 2, tileGrid: [[0, 1]], tileLegend: [{ key: 'tile_road' }, { key: 'tile_wall' }] };
const scene = { schemaVersion: 1, rows: 1, cols: 2, tileKeys: ['tile_wall', 'tile_road'], tiles: [[1, 0]], heights: [[0, .4]] };

test('a scene is taken only where every tile is the tile of the gameplay map', () => {
  assert.equal(sceneFits(scene, geometry), true);
  assert.equal(sceneFits({ ...scene, tiles: [[0, 1]] }, geometry), false, 'same size, other tiles');
  assert.equal(sceneFits({ ...scene, tileKeys: ['tile_wall', 'tile_floor'] }, geometry), true, 'bare ground looks like a road');
  assert.equal(sceneFits({ ...scene, heights: [[0]] }, geometry), false, 'a tile without a height');
  assert.equal(sceneFits({ ...scene, cols: 3 }, geometry), false);
});
test('a scene of two arenas side by side is drawn in two pieces, the second above the first', () => {
  const tiles = Array.from({ length: 8 }, (_, r) => Array.from({ length: 30 }, (_, c) => c < 12 || c >= 17 ? 1 + (r * r + c) % 2 : 0)), tileKeys = ['tile_forbidden', 'tile_road', 'tile_wall'];
  const wide = { schemaVersion: 1, rows: 8, cols: 30, tileKeys, tiles, heights: tiles.map(row => row.map(t => t === 2 ? .4 : 0)) };
  const tileGrid = Array.from({ length: 19 }, (_, r) => Array.from({ length: 13 }, (_, c) => r < 8 && c < 12 ? tiles[r][c] : r >= 11 ? tiles[r - 11][c + 17] : 0));
  const map = { rows: 19, cols: 13, tileGrid, tileLegend: tileKeys.map(key => ({ key })) }, placed = placeScene(wide, map);
  assert.equal(sceneFits(wide, map), false);
  assert.equal(placed.heights[11][0], wide.heights[0][17]);
  assert.deepEqual(placed.pieces.map(p => p.by), [[0, 0], [-17, 11]]);
  assert.equal(placed.pieces[0].to[1], placed.pieces[1].from[1] + 11, 'the pieces meet where they are cut');
  assert.equal(placeScene(wide, { ...map, tileGrid: tileGrid.toReversed() }), null);
  assert.equal(placeScene(scene, geometry), scene, 'any other scene stays as it is');
});
test('a mesh is read back axis by axis', () => {
  const buffer = new ArrayBuffer(48), half = new Uint16Array(buffer, 0, 9);
  half.set([0, 65535, 0, 0, 0, 65535, 0, 0, 0]); new Uint8Array(buffer, 18, 9).set([255, 0, 0, 0, 255, 0, 0, 0, 255]); new Uint16Array(buffer, 28, 3).set([0, 1, 2]);
  const mesh = { vertices: 3, position: [0, 2, 1, 2, .5, 4, 2, 1e-6], normal: [18, 1, -1, -1, -1, 2, 2, 2], index: [28, 3, 2] };
  const read = sceneMesh(mesh, buffer);
  assert.deepEqual([...read.position], [1, 2, .5, 5, 2, .5, 1, 4, .5]);
  assert.deepEqual([...read.normal], [1, -1, -1, -1, 1, -1, -1, -1, 1]);
  assert.equal(read.colour, null, 'a mesh without corner colours');
  assert.throws(() => sceneMesh({ ...mesh, vertices: 2 }, buffer), /index/);
});
test('the surroundings are read size by size, six faces each', () => {
  const buffer = Uint8Array.from({ length: 2 + (4 + 1) * 18 }, (_, i) => i).buffer, sizes = sceneSurroundings({ at: 2, side: 2 }, buffer);
  assert.deepEqual(sizes.map(faces => [faces.length, faces[0].width]), [[6, 2], [6, 1]]);
  assert.deepEqual([...sizes[0][1].data.subarray(0, 8)], [14, 15, 16, 255, 17, 18, 19, 255]);
  assert.deepEqual([...sizes[1][5].data], [89, 90, 91, 255]);
});
test('a scene arrives through its checksums, and another map is refused', async () => {
  const files = new Map(), entry = (path, data) => (files.set(path, data), { path, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') });
  const blob = Buffer.from('meshes'), whole = { ...scene, geometry: { ...entry('a.bin', gzipSync(blob)), unpacked: blob.length } };
  const manifest = Buffer.from(JSON.stringify({ scenes: { [pins.stages['5-10']]: entry('a.json', Buffer.from(JSON.stringify(whole))) } }));
  const fetcher = async url => { const name = String(url).split('/').at(-1), data = name === 'manifest.json' ? manifest : files.get(name); return new Response(data, { status: data ? 200 : 404 }); };
  await assert.rejects(fetchScene({ geometry }, null, fetcher), /checksum/, 'the manifest itself is pinned');
  assert.equal(await fetchScene({ geometry: { ...geometry, slug: 'no-such-stage' } }, null, fetcher), null, 'a stage without a scene keeps the plain board');
});
test('every pinned stage is a playable one', async () => {
  const library = await json('arkpedia-library.json'), slugs = new Set();
  for (const stage of library.stages) if (stage.availability === 'available' && pins.stages[stage.id]) slugs.add((await object((await object(stage.bundle)).geometry)).slug);
  assert.deepEqual(Object.keys(pins.stages).filter(slug => !slugs.has(slug)), []);
  assert.equal(sceneLevel({ geometry }), 'level_main_05-10');
});
