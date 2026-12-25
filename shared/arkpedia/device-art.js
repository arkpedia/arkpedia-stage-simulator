// SPDX-License-Identifier: GPL-3.0-or-later
// The client's own models of stage devices (tools/arkpedia/export-device-models.py), at one pinned art revision.
import art from '../../data/arkpedia-device-art.json' with { type: 'json' };
import { artBase, fetchArtFile, withLocalArtBase } from './stage-art.js';
import { deviceKey } from './device-shapes.js';

/** Whether the client has a model of this device that the board can show. */
export const hasDeviceArt = id => Object.hasOwn(art.devices, deviceKey(id));
const ATTRIBUTES = [['position', 3], ['normal', 3], ['uv', 2]];
const decode = text => Uint8Array.from(atob(text), c => c.charCodeAt(0)).buffer;
/** Checks a model file and returns it with its geometry as typed arrays. */
export function parseDeviceModel(value, device) {
  if (value?.schemaVersion !== 1 || value.device !== device || !value.meshes?.length) throw Error('Invalid device model');
  return { ...value, meshes: value.meshes.map(mesh => {
    const parsed = { map: mesh.map, emissiveMap: mesh.emissiveMap, index: new Uint16Array(decode(mesh.index)) };
    for (const [name, size] of ATTRIBUTES) {
      parsed[name] = new Float32Array(decode(mesh[name]));
      if (parsed[name].length !== mesh.vertices * size || parsed[name].some(v => !Number.isFinite(v))) throw Error('Invalid device geometry');
    }
    if (!parsed.index.length || parsed.index.length % 3 || parsed.index.some(i => i >= mesh.vertices)) throw Error('Invalid device triangles');
    for (const name of [mesh.map, mesh.emissiveMap]) if (name && !value.textures[name]) throw Error('Missing device texture');
    return parsed;
  }) };
}
/** The parsed model of a device and a function that fetches one of its textures as bytes. */
export async function fetchDeviceModel(id, sd, fetcher) {
  const device = deviceKey(id), base = artBase(withLocalArtBase(art, sd)) + art.path;
  const file = await fetchArtFile(base, art.devices[device], fetcher);
  const model = parseDeviceModel(JSON.parse(new TextDecoder().decode(file)), device);
  return { model, texture: name => fetchArtFile(base, model.textures[name], fetcher) };
}
