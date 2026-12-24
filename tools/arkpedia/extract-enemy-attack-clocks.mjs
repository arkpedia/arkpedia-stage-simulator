#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Retain each enemy prefab's default combat (blocked) and attack (ranged) clocks.
 *
 * Inputs:
 *   - data/arkpedia-enemy-clock-source.json (CN enemy prefab ability fields)
 *   - data/arkpedia-mvp.json (pinned battle Spine models)
 *   - Sibling arkpedia-sd-assets git repo (optional fallback for pinned mvp models whose
 *     inline `animations`/`hits` were omitted; every blob is verified against its pinned
 *     commit + SHA-256 before parsing via tools/assets/skel.mjs).
 *
 * Only abilities that wait for a single OnAttack event without pre-delay in default time mode
 * are emitted automatically; multi-hit clips require explicit review so cosmetic extra events
 * are never turned into unintended extra strikes.
 *
 * Output: data/arkpedia-enemy-attack-clocks.json, keyed by prefab name.
 *   node tools/arkpedia/extract-enemy-attack-clocks.mjs          # write
 *   node tools/arkpedia/extract-enemy-attack-clocks.mjs --check  # verify without writing
 */
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSkel } from '../assets/skel.mjs';
import { writeJSONAtomic } from './write-json.mjs';
import { validateEnemyAttackClock } from '../../shared/arkpedia/enemy-attack-profile.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = resolve(ROOT, 'data/arkpedia-enemy-attack-clocks.json');
const CHECK = process.argv.includes('--check');

function findSdRoot() {
  const env = process.env.ARKPEDIA_SD_ASSETS;
  if (env === 'none') return null;
  if (env && existsSync(resolve(env, '.git'))) return resolve(env);
  for (const rel of ['../arkpedia-sd-assets', '../../../arkpedia-sd-assets']) {
    const cand = resolve(ROOT, rel);
    if (existsSync(resolve(cand, '.git'))) return cand;
  }
  return null;
}

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

const sourceBytes = readFileSync(resolve(ROOT, 'data/arkpedia-enemy-clock-source.json'));
const mvpBytes = readFileSync(resolve(ROOT, 'data/arkpedia-mvp.json'));
const prefabs = JSON.parse(sourceBytes.toString('utf8')).prefabs;
const mvp = JSON.parse(mvpBytes.toString('utf8'));
const sdRoot = findSdRoot();

const models = new Map();
for (const model of Object.values(mvp.sd.models)) {
  if (model.kind === 'enemy' && !models.has(model.id)) models.set(model.id, model);
}

const parsedCache = new Map();
let verifiedSdSkeletons = 0;

function modelMeta(model) {
  if (model.animations && model.hits) return { animations: model.animations, hits: model.hits };
  if (!sdRoot) return null;
  const commit = model.assetsCommit || mvp.sd.assetsCommit;
  const skelPath = model.skeleton?.path;
  if (!commit || !skelPath || !/^[a-f0-9]{40}$/.test(commit)) return null;
  const key = `${commit}:${skelPath}`;
  if (parsedCache.has(key)) return parsedCache.get(key);
  const bytes = execFileSync('git', ['-C', sdRoot, 'show', key], { maxBuffer: 16 * 1024 * 1024 });
  if (model.skeleton.bytes && bytes.length !== model.skeleton.bytes) {
    throw Error(`Pinned skeleton size mismatch for ${model.id}: ${skelPath}`);
  }
  if (model.skeleton.sha256 && sha256(bytes) !== model.skeleton.sha256) {
    throw Error(`Pinned skeleton SHA-256 mismatch for ${model.id}: ${skelPath}`);
  }
  const parsed = parseSkel(bytes);
  const meta = { animations: parsed.durations, hits: parsed.hits };
  parsedCache.set(key, meta);
  verifiedSdSkeletons++;
  return meta;
}

function extractClock(ability, meta) {
  if (!ability || !('_animKey' in ability)) return null;
  if (ability._waitForAttackEvent !== 1 || (ability._preDelay || 0) !== 0 || (ability._timeMode ?? 0) !== 0) {
    return null;
  }
  const clip = ability._animKey || 'Attack';
  const duration = meta.animations?.[clip];
  const hits = meta.hits?.[clip];
  if (!(duration > 0) || !Array.isArray(hits) || hits.length !== 1) return null;
  const hit = hits[0];
  const entry = {
    clip,
    duration,
    hit,
    releases: [hit],
    maxAnimScale: ability._maxAnimScale ?? -1,
  };
  validateEnemyAttackClock(entry);
  return entry;
}

const clocks = {};
const skipped = {};

for (const path of Object.keys(prefabs).sort()) {
  const prefab = prefabs[path];
  const name = prefab.rootName;
  if (!/^enemy_\d+_[a-z0-9_]+$/.test(name)) continue;
  const model = models.get(name) ?? models.get(name.replace(/_\d+$/, ''));
  if (!model) { skipped[name] = 'no pinned model'; continue; }
  const meta = modelMeta(model);
  if (!meta) { skipped[name] = 'missing model metadata'; continue; }
  const components = Object.fromEntries(prefab.clockComponents.map(c => [c.pathId, c.fields]));
  const holders = prefab.clockComponents.filter(c => '_attack' in c.fields && '_combat' in c.fields);
  const holder = holders.find(c => c.objectName === 'Default') ?? (holders.length === 1 ? holders[0] : null);
  if (!holder) { skipped[name] = 'no single default mode'; continue; }
  const entry = {};
  for (const role of ['combat', 'attack']) {
    const ref = holder.fields[`_${role}`];
    if (!ref || ref.m_FileID !== 0 || !ref.m_PathID || ref.m_PathID === '0') continue;
    const found = extractClock(components[ref.m_PathID], meta);
    if (found) entry[role] = found;
  }
  if (Object.keys(entry).length) clocks[name] = entry;
  else skipped[name] = 'no event-released ability with one hit';
}

const skippedCounts = {};
for (const reason of Object.values(skipped)) skippedCounts[reason] = (skippedCounts[reason] ?? 0) + 1;

const result = {
  schemaVersion: 2,
  rule: 'releases[i] * clamp(attackInterval / clipDuration, 0.1, maxAnimScale >= 0 ? maxAnimScale : Infinity); combat when blocked, attack otherwise',
  nativeSource: {
    method: 'Torappu.Battle.Abilities.AbstractAnimatedAbility.UpdatePlaybackSpeed',
    address: '0x180c1e8f0',
  },
  prefabs: { path: 'data/arkpedia-enemy-clock-source.json', sha256: sha256(sourceBytes) },
  models: {
    path: 'data/arkpedia-mvp.json',
    sha256: sha256(mvpBytes),
    verifiedSdSkeletons,
  },
  clocks: Object.fromEntries(Object.keys(clocks).sort().map(k => [k, clocks[k]])),
  skipped: Object.fromEntries(Object.keys(skippedCounts).sort().map(k => [k, skippedCounts[k]])),
};

const text = JSON.stringify(result, null, 1) + '\n';
if (CHECK) {
  if (!sdRoot) {
    // Without sibling SD assets, still verify input pins, inline-metadata parity, and clock schemas.
    const committed = JSON.parse(readFileSync(OUT, 'utf8'));
    if (committed.schemaVersion !== 2) throw Error(`Unexpected enemy attack clocks schemaVersion: ${committed.schemaVersion}`);
    if (committed.prefabs?.sha256 !== result.prefabs.sha256) throw Error('enemy attack clocks prefab source sha256 differs');
    if (committed.models?.sha256 !== result.models.sha256) throw Error('enemy attack clocks model manifest sha256 differs');
    for (const [name, entry] of Object.entries(clocks)) {
      if (JSON.stringify(committed.clocks?.[name]) !== JSON.stringify(entry)) {
        throw Error(`enemy attack clock differs for inline model ${name}`);
      }
    }
    for (const entry of Object.values(committed.clocks ?? {})) {
      for (const role of ['combat', 'attack']) if (entry[role]) validateEnemyAttackClock(entry[role]);
    }
    console.log(`Validated ${Object.keys(committed.clocks ?? {}).length} committed enemy attack clocks (${Object.keys(clocks).length} inline parity checked; no local arkpedia-sd-assets checkout)`);
  } else {
    if (readFileSync(OUT, 'utf8') !== text) throw Error('enemy attack clocks differ');
    console.log(`Verified ${Object.keys(clocks).length} enemy attack clocks (${verifiedSdSkeletons} verified SD skeletons)`);
  }
} else {
  if (!sdRoot) throw Error('Generating data/arkpedia-enemy-attack-clocks.json requires sibling arkpedia-sd-assets');
  await writeJSONAtomic(OUT, result, { space: 1 });
  console.log(`Wrote ${Object.keys(clocks).length} clocks (${verifiedSdSkeletons} verified SD skeletons), ${Object.keys(skipped).length} skipped`);
}
