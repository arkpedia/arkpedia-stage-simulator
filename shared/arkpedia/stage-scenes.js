// SPDX-License-Identifier: GPL-3.0-or-later
// The client's own scene of a stage: its meshes, pictures and baked light (tools/arkpedia/export-stage-scenes.py).
import pins from '../../data/arkpedia-scene-art.json' with { type: 'json' };
import { artBase, fetchArtFile, sceneFits, withLocalArtBase } from './stage-art.js';
const parse = bytes => JSON.parse(new TextDecoder().decode(bytes));
const manifests = new Map();
/** The level whose scene a stage uses, or null. */
export const sceneLevel = stage => pins.stages[stage?.geometry?.slug] ?? null;
export async function fetchScene(stage, sd, fetcher = fetch) {
  const level = sceneLevel(stage);
  if (!level) return null;
  const base = artBase(withLocalArtBase(pins, sd)) + pins.path;
  if (!manifests.has(base)) manifests.set(base, fetchArtFile(base, pins.manifest, fetcher).then(parse));
  const manifest = await manifests.get(base).catch(error => { manifests.delete(base); throw error; });
  const scene = parse(await fetchArtFile(base, manifest.scenes[level], fetcher));
  if (!sceneFits(scene, stage.geometry)) throw Error('Stage scene does not match the gameplay map');
  const file = entry => fetchArtFile(base, entry, fetcher);
  const packed = await file(scene.geometry);
  const buffer = await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  if (buffer.byteLength !== scene.geometry.unpacked) throw Error('Stage scene geometry is incomplete');
  return { scene, buffer, file };
}
/** One mesh's arrays. Every axis is sixteen bits between its least and its greatest value, one axis after the other. */
export function sceneMesh(mesh, buffer) {
  const attribute = (name, size) => {
    const [offset, ...range] = mesh[name], n = mesh.vertices, from = new Uint16Array(buffer, offset, n * size), to = new Float32Array(n * size);
    for (let axis = 0; axis < size; axis++) {
      const low = range[axis], step = range[size + axis] / 65535;
      for (let i = 0; i < n; i++) to[i * size + axis] = low + from[axis * n + i] * step;
    }
    return to;
  };
  const [offset, count, bytes] = mesh.index, index = new (bytes === 4 ? Uint32Array : Uint16Array)(buffer, offset, count);
  if (count % 3 || index.some(i => i >= mesh.vertices)) throw Error('Invalid stage scene index');
  return { position: attribute('position', 3), uv: attribute('uv', 2), uv1: attribute('uv1', 2), index };
}
