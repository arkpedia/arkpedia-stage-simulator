// SPDX-License-Identifier: GPL-3.0-or-later
// What moves on and before the client's own stages (tools/arkpedia/export-stage-effects.py): fires, smoke, rain, dust
// and the settings of a level's haze. Pinned with the scenes in data/arkpedia-scene-art.json.
import pins from '../../data/arkpedia-scene-art.json' with { type: 'json' };
import { artBase, fetchArtFile, withLocalArtBase } from './stage-art.js';
import { parseClientEffect } from './client-effect.js';
import { sceneLevel } from './stage-scenes.js';
const parse = bytes => JSON.parse(new TextDecoder().decode(bytes));
const base = sd => artBase(withLocalArtBase(pins, sd)) + pins.effects.path;
const tables = new Map();
/** What a stage's level shows: { map: [[effect, right, up, high]], screen: effect, haze }, with the `table` of all effects. */
export async function fetchStageEffects(stage, sd, fetcher = fetch) {
  const level = sceneLevel(stage);
  if (!level || !pins.effects) return null;
  const at = base(sd);
  if (!tables.has(at)) tables.set(at, fetchArtFile(at, pins.effects.manifest, fetcher).then(parse));
  const table = await tables.get(at).catch(error => { tables.delete(at); throw error; });
  if (table.schemaVersion !== 1 || !table.effects || !table.levels) throw Error('Invalid stage effect table');
  return table.levels[level] ? { ...table.levels[level], table } : null;
}
/** One checked effect and a function that fetches one of its pictures as bytes, as fetchShotEffect gives them. */
export async function fetchStageEffect(table, name, sd, fetcher) {
  const at = base(sd), spec = parseClientEffect(parse(await fetchArtFile(at, table.effects[name], fetcher)));
  return { spec, texture: key => fetchArtFile(at, spec.textures[key], fetcher) };
}
/** An effect of a map whose scene is drawn in `pieces` (relocateScene): every part moves with the piece it stands on. */
export function moveEffect(spec, pieces) {
  if (!pieces) return spec;
  return { ...spec, nodes: spec.nodes.map(node => {
    const { by: [x, y] } = pieces.findLast(piece => node.matrix[3] >= piece.from[0]) ?? pieces[0], shift = (m, at) => m.map((v, i) => i === at + 3 ? v + x : i === at + 7 ? v + y : v);
    return x || y ? { ...node, matrix: shift(node.matrix, 0), ...(node.move ? { move: node.move.map(step => shift(step, 1)) } : {}) } : node;
  }) };
}
/** An effect drawn with `strength` (0 to 1) of its own cover and glow. */
export function thinEffect(spec, strength) {
  const thin = m => ({ ...m, tint: (m.tint ?? [1, 1, 1, 1]).map((v, i) => i === 3 || m.ready ? v * strength : v) });
  return { ...spec, nodes: spec.nodes.map(node => {
    const kind = ['particles', 'solid', 'trail'].find(k => node[k]), part = node[kind];
    return { ...node, [kind]: { ...part, material: thin(part.material), ...(part.trail ? { trail: { ...part.trail, material: thin(part.trail.material) } } : {}) } };
  }) };
}
/**
 * Places a point before the client's camera (right, up, ahead) on a screen: its battle camera sees 40 degrees from top to
 * bottom of a 16:9 picture. A screen of another form shows the middle of that picture, never its sides.
 */
export function screenProjection(width, height) {
  const f = Math.max(height, width * 9 / 16) / 2 / Math.tan(20 * Math.PI / 180);
  return (x, y, z) => { const s = f / Math.max(.05, z); return { x: width / 2 + x * s, y: height / 2 - y * s, s: z > .05 ? s : 0 }; };
}
