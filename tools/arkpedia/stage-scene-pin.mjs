#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Pins the client scenes of one arkpedia-sd-assets revision in data/arkpedia-scene-art.json, and says which stage uses which.
// A scene is taken only where every tile of it is the tile of the gameplay map.
//   node tools/arkpedia/stage-scene-pin.mjs <arkpedia-sd-assets checkout> <stage_table.json> [revision]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { placeScene } from '../../shared/arkpedia/stage-art.js';
const [root, tableFile, revision = 'HEAD'] = process.argv.slice(2);
if (!root || !tableFile) throw Error('Usage: stage-scene-pin.mjs <arkpedia-sd-assets checkout> <stage_table.json> [revision]');
const at = path => new URL(`../../data/${path}`, import.meta.url), json = async path => JSON.parse(await readFile(path, 'utf8'));
const object = hash => json(at(`arkpedia-stage-library/objects/${hash}.json`));
const git = (...args) => execFileSync('git', ['-C', root, ...args], { maxBuffer: 1 << 28 });
const commit = git('rev-parse', `${revision}^{commit}`).toString().trim();
/** The newest set of a folder: its path, its manifest and how that is checked. */
const newest = folder => {
  const file = git('ls-tree', '-r', '--name-only', commit, folder).toString().split('\n').filter(name => name.endsWith('/manifest.json')).sort().at(-1), bytes = git('show', `${commit}:${file}`);
  return { manifest: JSON.parse(bytes), path: file.slice(0, -'manifest.json'.length), check: { path: 'manifest.json', bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') } };
};
const { manifest, path, check } = newest('stages/scenes/'), effects = newest('effects/stages/');
if (effects.manifest.version !== manifest.version) throw Error('The effects are of another client version than the scenes');
const levels = new Map(Object.values((await json(tableFile)).stages).filter(row => row.levelId && ['MAIN', 'SUB'].includes(row.stageType))
  .map(row => [`${row.code}|${row.levelId.toLowerCase().split('/').at(-1)}`, row]).map(([key]) => key.split('|')).map(([code, level]) => [level, code]));
const byCode = new Map();
for (const [level, code] of levels) byCode.set(code, [...(byCode.get(code) ?? []), level]);
const stages = {}, without = [], other = [], seen = new Set();
for (const stage of (await json(at('arkpedia-library.json'))).stages) {
  if (stage.availability !== 'available' || !['main', 'sub'].includes(stage.mode)) continue;
  const geometry = await object((await object(stage.bundle)).geometry);
  if (seen.has(geometry.slug)) continue;
  seen.add(geometry.slug);
  const known = (byCode.get(stage.code) ?? []).filter(level => manifest.scenes[level]);
  const fit = known.find(level => placeScene(JSON.parse(git('show', `${commit}:${path}${manifest.scenes[level].path}`)), geometry));
  if (fit) stages[geometry.slug] = fit; else (known.length ? other : without).push(geometry.slug);
}
await writeFile(at('arkpedia-scene-art.json'), JSON.stringify({
  note: "The client's own stage scenes and the effects on them. Written by tools/arkpedia/stage-scene-pin.mjs.", repository: 'arkpedia/arkpedia-sd-assets', commit, path, version: manifest.version,
  manifest: check, effects: { path: effects.path, manifest: effects.check }, stages }, null, 1) + '\n');
console.log(`${Object.keys(stages).length} stages at ${commit}; ${without.length} without a scene; other tiles: ${other.join(', ') || 'none'}`);
