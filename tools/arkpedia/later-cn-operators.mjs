// SPDX-License-Identifier: GPL-3.0-or-later
// Adds the operators of a later CN client (shared/arkpedia/later-cn-operators.js) to the playable snapshot, next to the
// ones build-mvp.mjs compiles from the first pinned client. Records come from data/arkpedia-cn-release-<release>.json;
// models and pictures are pinned file by file, so nothing that is already published moves.
//   node tools/arkpedia/later-cn-operators.mjs --assets <arkpedia-sd-assets checkout> --write   pins the art and publishes
//   node tools/arkpedia/later-cn-operators.mjs --check
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { LATER_CN_OPERATORS, LATER_CN_TOKENS } from '../../shared/arkpedia/later-cn-operators.js';
import { compileReviewedOperators, compileOperatorRecord } from './operator-source.mjs';
import { buildOperatorLibrary, publishOperatorLibrary } from './operator-library.mjs';
import { writeJSONAtomic } from './write-json.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url)), ART = `${root}data/arkpedia-later-cn-art.json`, CLOCKS = `${root}data/arkpedia-later-cn-clocks.json`;
const read = async path => JSON.parse(await readFile(path, 'utf8')), sha = bytes => createHash('sha256').update(bytes).digest('hex');
const IMAGES = 'arkpedia/arkpedia-image-assets', SKINS = 'arkpedia/arkpedia-skin-assets', FOLDER = { 4: 'four', 5: 'five', 6: 'six' };

/** The snapshot with the later operators in it. `releases` and `art` are the pinned records. */
export function addLaterOperators(snapshot, { releases, art }) {
  const next = structuredClone(snapshot);
  for (const [name, release] of Object.entries(releases)) {
    const registry = Object.fromEntries(Object.entries(LATER_CN_OPERATORS).filter(([, support]) => support.release === name));
    const { characters, tokens, skills, ranges } = release.tables;
    Object.assign(next.operators, compileReviewedOperators({ registry, cn: { characters, skills, ranges } }));
    for (const id of Object.keys(registry)) next.operatorSourceChannels[id] = 'cn';
    for (const [token, owner] of Object.entries(LATER_CN_TOKENS)) if (registry[owner])
      next.tokens[token] = { ...tokenRecord(tokens[token], token, { skills, ranges }), ...(art.avatars?.[token] ? { avatar: art.avatars[token] } : {}) };
  }
  for (const [key, model] of Object.entries(art.models)) {
    if (next.sd.models[key] && !isDeepStrictEqual(next.sd.models[key], model)) throw Error(`Existing artwork differs: ${key}`);
    next.sd.models[key] = model;
  }
  for (const [repository, files] of Object.entries(art.pictures)) next.interfaceAssets[repository] = { ...next.interfaceAssets[repository], ...files };
  return next;
}
/** A summon's record, in the shape of the ones that are there. */
function tokenRecord(c, id, { skills, ranges }) {
  const shaped = compileOperatorRecord(id, { characters: { [id]: { ...c, rarity: 'TIER_1', phases: [c.phases[0]], skills: [], talents: [] } }, skills, ranges });
  const keep = ['id', 'profession', 'subProfessionId', 'position', 'trait'], grid = key => ranges[key].grids.map(p => [p.row, p.col]);
  // Mary Ann's record says any tile; its description and its prefab's build condition say ground tiles only.
  if (id === 'token_10072_roland_rabbtr') shaped.position = 'MELEE';
  return { ...Object.fromEntries(keep.map(key => [key, shaped[key]])), name: c.appellation.trim() || c.name, talents: c.talents ?? [],
    phases: c.phases.map(p => ({ maxLevel: p.maxLevel, attributesKeyFrames: p.attributesKeyFrames, rangeGrid: grid(p.rangeId) })),
    skills: c.skills.filter(s => s.skillId).map(s => ({ id: s.skillId, unlockCondition: s.unlockCond, levels: skills[s.skillId].levels.map(l => l.rangeId ? { ...l, rangeGrid: grid(l.rangeId) } : l) })) };
}
const wanted = operators => Object.entries(operators).flatMap(([id, op]) => [
  [IMAGES, `${FOLDER[op.rarity]}-star-icons/${op.name} - Base.webp`], [SKINS, `${FOLDER[op.rarity]}-star-skins/${op.name} - Base.webp`],
  ...Object.values(LATER_CN_OPERATORS[id].skillIconFiles).map(file => [IMAGES, `skill-icons/${file}`])]);

export async function pinArt({ assets, releases, held = { models: {} } }) {
  const git = (...args) => execFileSync('git', ['-C', assets, ...args], { maxBuffer: 1 << 28 }), commit = git('rev-parse', 'HEAD').toString().trim();
  const manifest = JSON.parse(git('show', `${commit}:manifest.json`)), ids = [...Object.keys(LATER_CN_OPERATORS), ...Object.keys(LATER_CN_TOKENS)];
  const models = {}, pictures = {}, avatars = {};
  for (const id of ids) for (const facing of ['front', 'back']) {
    const key = `operator/${id}/default/${facing}`, model = manifest.models[key]; if (!model) throw Error(`Missing model: ${key}`);
    for (const file of [model.skeleton, model.atlas, ...model.textures]) if (sha(git('show', `${commit}:${file.path}`)) !== file.sha256) throw Error(`Model file differs: ${file.path}`);
    // A model that has not changed keeps the commit it is pinned to.
    const pin = held.models[key], same = pin && ['skeleton', 'atlas', 'textures'].every(part => isDeepStrictEqual(pin[part], model[part]));
    models[key] = same ? pin : { ...model, assetsCommit: commit };
    if (id.startsWith('token_') && facing === 'front') {
      if (!model.avatar || sha(git('show', `${commit}:${model.avatar.path}`)) !== model.avatar.sha256) throw Error(`Missing summon portrait: ${id}`);
      avatars[id] = `https://raw.githubusercontent.com/arkpedia/arkpedia-sd-assets/${commit}/${model.avatar.path}`;
    }
  }
  const compiled = addLaterOperators({ operators: {}, tokens: {}, operatorSourceChannels: {}, sd: { models: {} }, interfaceAssets: {} }, { releases, art: { models: {}, pictures: {} } }).operators;
  const heads = Object.fromEntries([IMAGES, SKINS].map(r => [r, execFileSync('gh', ['api', `repos/${r}/commits/main`, '--jq', '.sha'], { encoding: 'utf8' }).trim()]));
  await Promise.all(wanted(compiled).map(async ([repository, path]) => {
    const response = await fetch(`https://raw.githubusercontent.com/${repository}/${heads[repository]}/${path.split('/').map(encodeURIComponent).join('/')}`);
    if (!response.ok) throw Error(`Missing picture: ${path}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    (pictures[repository] ??= {})[path] = { commit: heads[repository], bytes: bytes.length, sha256: sha(bytes) };
  }));
  for (const [repository, files] of Object.entries(pictures)) pictures[repository] = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a < b ? -1 : 1));
  return { schemaVersion: 1, note: 'Models and pictures of the operators in shared/arkpedia/later-cn-operators.js. Written by tools/arkpedia/later-cn-operators.mjs.', models, avatars, pictures };
}
/** Clip lengths and hit times of the original skeletons, for the kits (server/sim/content/arkpedia-later-cn.js). */
export async function laterClocks() {
  const clocks = {};
  for (const id of Object.keys(LATER_CN_OPERATORS)) {
    const { models } = await read(`${root}data/arkpedia-native-operators/${id}.json`);
    clocks[id] = Object.fromEntries(['Front', 'Back'].map(face => [face, { hits: models[id][face].hits, durations: models[id][face].durations }]));
  }
  return { schemaVersion: 1, note: 'Written by tools/arkpedia/later-cn-operators.mjs from data/arkpedia-native-operators.', clocks };
}
export async function laterSources() {
  const releases = {}; for (const { release } of Object.values(LATER_CN_OPERATORS)) releases[release] ??= await read(`${root}data/arkpedia-cn-release-${release}.json`);
  return { releases, art: await read(ART).catch(error => { if (error.code === 'ENOENT') return { models: {}, pictures: {} }; throw error; }) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { values } = parseArgs({ options: { assets: { type: 'string' }, write: { type: 'boolean' }, check: { type: 'boolean' } } });
  const sources = await laterSources(), path = `${root}data/arkpedia-mvp.json`, snapshot = await read(path);
  if (values.assets) sources.art = await pinArt({ assets: values.assets, releases: sources.releases, held: sources.art });
  const next = addLaterOperators(snapshot, sources);
  if (values.check) { if (!isDeepStrictEqual(next, snapshot) || !isDeepStrictEqual(await laterClocks(), await read(CLOCKS))) throw Error('Later CN operators are stale; run tools/arkpedia/later-cn-operators.mjs --write'); }
  if (values.write) {
    await writeJSONAtomic(CLOCKS, await laterClocks());
    if (values.assets) await writeJSONAtomic(ART, sources.art);
    await writeJSONAtomic(path, next); await publishOperatorLibrary(buildOperatorLibrary(next), root);
  }
  console.log(JSON.stringify({ operators: Object.keys(next.operators).length, later: Object.keys(LATER_CN_OPERATORS).length, written: !!values.write }));
}
