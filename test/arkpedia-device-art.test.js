// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import art from '../data/arkpedia-device-art.json' with { type: 'json' };
import { assetUrl } from '../shared/arkpedia/asset-delivery.js';
import { fetchDeviceModel, hasDeviceArt, parseDeviceModel } from '../shared/arkpedia/device-art.js';
import { deviceShape } from '../shared/arkpedia/device-shapes.js';
import { tileDeviceMarker } from '../shared/arkpedia/stage-device-markers.js';

const pack = values => Buffer.from(values.buffer).toString('base64');
const model = (change = {}) => ({ schemaVersion: 1, device: 'trap_007_ballis', textures: { TX: { path: 'tx.webp', bytes: 1, sha256: 'a'.repeat(64) } }, meshes: [{
  map: 'TX', emissiveMap: null, vertices: 3, position: pack(new Float32Array(9)), normal: pack(new Float32Array(9)), uv: pack(new Float32Array(6)),
  index: pack(new Uint16Array([0, 1, 2])), ...change }] });

test('every device with an original model also has a drawn shape to fall back on', () => {
  assert.ok(Object.keys(art.devices).length >= 18);
  for (const id of Object.keys(art.devices)) { assert.ok(deviceShape(id), id); assert.ok(hasDeviceArt(`device:${id}#2`)); }
  assert.equal(hasDeviceArt('trap_011_ore'), false);
  assert.equal(hasDeviceArt('constructor'), false);
});
test('a model file is read as geometry, and refused when it does not add up', () => {
  const [mesh] = parseDeviceModel(model(), 'trap_007_ballis').meshes;
  assert.deepEqual([...mesh.index], [0, 1, 2]); assert.equal(mesh.position.length, 9);
  assert.throws(() => parseDeviceModel(model(), 'trap_010_frosts'), /Invalid device model/);
  assert.throws(() => parseDeviceModel(model({ vertices: 4 }), 'trap_007_ballis'), /geometry/);
  assert.throws(() => parseDeviceModel(model({ index: pack(new Uint16Array([0, 1, 3])) }), 'trap_007_ballis'), /triangles/);
  assert.throws(() => parseDeviceModel(model({ map: 'other' }), 'trap_007_ballis'), /texture/);
});
test('the file comes from the pinned revision and has to match its checksum', async () => {
  const asked = [], fetcher = async url => { asked.push(String(url)); return new Response(JSON.stringify(model())); };
  await assert.rejects(fetchDeviceModel('trap_007_ballis', null, fetcher), /checksum/);
  assert.equal(asked[0], assetUrl(art.repository, art.commit, `${art.path}trap_007_ballis.json`));
  const base = `/arkpedia-assets/${art.commit}/`;
  await assert.rejects(fetchDeviceModel('trap_007_ballis', { localModelBases: { [art.commit]: base } }, fetcher), /checksum/);
  assert.equal(asked[1], `${base}${art.path}trap_007_ballis.json`);
});
test('a tile-bound device faces the way its stage points it', () => {
  const device = { key: 'trap_125_bonore', kind: 'device', name: 'Bloodcalling Altar', alias: 'trap_125_bonore#1', row: 5, col: 9, hidden: false, description: null,
    instance: { level: 1, skillLevel: 1, branchId: 'bonore_dfello1', direction: 'LEFT' } };
  assert.equal(tileDeviceMarker(device)?.dir, 'LEFT');
  assert.equal(tileDeviceMarker({ ...device, instance: { ...device.instance, direction: 'DOWN' } })?.dir, 'DOWN');
});
