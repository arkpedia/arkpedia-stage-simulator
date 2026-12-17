#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Where R2 holds the simulator's pinned art (data/arkpedia-media-delivery.json; read by shared/arkpedia/asset-delivery.js).
// Reads each pinned revision's readiness receipt from https://assets.arkpedia.net/__ready/<name>/<commit>; a revision
// without one stays on GitHub. Rerun after arkpedia-data's Content release has copied new pins:
//   node tools/arkpedia/media-delivery.mjs --write
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mediaGroup } from '../../shared/arkpedia/asset-delivery.js';
import { files } from './asset-pins.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
export const MEDIA_FILE = join(ROOT, 'data/arkpedia-media-delivery.json');
export const R2_TEMPLATE = 'https://assets.arkpedia.net/{repository}/{commit}/{path}';
const COMMIT = /^[a-f0-9]{40}$/, SHA256 = /^[a-f0-9]{64}$/;
// Small maps are kept whole, so any path resolves; larger ones (sd-assets) only for the folders the data names.
const FULL_OVERRIDES = 300;
const PATH = /^(?:[^/\s:?#]+\/)+[^/\s:?#]+\.(?:skel|atlas|png|webp|jpe?g|gif|avif|svg|json|bin|gz|mp3|ogg|wav)$/i;
const directory = path => path.slice(0, Math.max(0, path.lastIndexOf('/')));
const sha256 = text => createHash('sha256').update(text).digest('hex');

// Version 2 (image and skin art only) also names single files stored at another revision than their
// folder: native.files is revision -> folder -> file names (arkpedia-app lib/assets/mediaDelivery.mjs).
const FILE_REPOSITORY = /^arkpedia-(?:image|skin)-assets$/;
const NAME = /^[^/\\\u0000-\u001f\u007f]+$/;
const object = value => value && typeof value === 'object' && !Array.isArray(value);
function validFiles(name, files) {
  if (!FILE_REPOSITORY.test(name) || !object(files)) return false;
  const seen = new Set();
  return Object.entries(files).every(([rev, folders]) => COMMIT.test(rev) && object(folders)
    && Object.entries(folders).every(([group, names]) => mediaGroup(name, `${group ? `${group}/` : ''}x.webp`) === group && Array.isArray(names) && names.length
      && names.every(file => typeof file === 'string' && NAME.test(file) && file !== '.' && file !== '..' && !seen.has(`${group}/${file}`) && seen.add(`${group}/${file}`))));
}

export function validReceipt(receipt, name, commit) {
  if (receipt?.version !== 1 || receipt.repository !== name || receipt.revision !== commit || !receipt.shards
    || !Object.keys(receipt.shards).every(key => SHA256.test(key))) throw Error(`Invalid readiness receipt: ${name}/${commit}`);
  const native = receipt.native;
  if (native !== undefined && (![1, 2].includes(native?.version) || !COMMIT.test(native.baseRevision) || !object(native.overrides)
    || !Object.values(native.overrides).every(rev => COMMIT.test(rev))
    || (native.version === 2 ? !validFiles(name, native.files) : native.files !== undefined))) throw Error(`Invalid media map: ${name}/${commit}`);
  return receipt;
}

/** ready: [{ repository: 'owner/name', commit, receipt }]; paths: repository-relative file paths the data names. */
export function buildMediaDelivery(ready, paths) {
  const revisions = {}, partial = [];
  for (const { repository, commit, receipt } of ready) {
    const native = receipt.native, overrides = native?.overrides ?? {};
    if (!native) revisions[`${repository}@${commit}`] = { full: true, base: commit, overrides: {} };
    else if (Object.keys(overrides).length <= FULL_OVERRIDES) revisions[`${repository}@${commit}`] = { full: true, base: native.baseRevision, overrides, ...(native.files ? { files: native.files } : {}) };
    else partial.push({ repository, commit, receipt });
  }
  const stored = new Map(); // repository -> group -> Map(commit -> stored revision)
  const folders = [...new Set(paths)].map(path => ({ path, shard: sha256(directory(path)) }));
  for (const { repository, commit, receipt } of partial) {
    const name = repository.split('/')[1], groups = stored.get(repository) ?? new Map();
    stored.set(repository, groups);
    revisions[`${repository}@${commit}`] = {};
    for (const { path, shard } of folders) {
      if (!receipt.shards[shard]) continue;
      const group = mediaGroup(name, path), at = groups.get(group) ?? new Map();
      groups.set(group, at);
      at.set(commit, Object.hasOwn(receipt.native.overrides, group) ? receipt.native.overrides[group] : receipt.native.baseRevision);
      // A single file stored elsewhere than its folder is named for this revision only.
      const file = path.slice(path.lastIndexOf('/') + 1);
      const stored = Object.entries(receipt.native.files ?? {}).find(([, folders]) => folders[group]?.includes(file))?.[0];
      if (stored) (((revisions[`${repository}@${commit}`].files ??= {})[stored] ??= {})[group] ??= []).push(file);
    }
  }
  const shared = {};
  for (const [repository, groups] of [...stored].sort(([a], [b]) => a.localeCompare(b))) {
    for (const [group, at] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
      const places = new Set(at.values());
      // Revisions that agree share one entry; a folder whose revisions disagree is named per revision.
      if (places.size === 1) (shared[repository] ??= {})[group] = [...places][0];
      else for (const [commit, revision] of at) (revisions[`${repository}@${commit}`].groups ??= {})[group] = revision;
    }
  }
  for (const entry of Object.values(revisions)) if (!entry.full && entry.files) for (const folders of Object.values(entry.files)) for (const names of Object.values(folders)) names.sort();
  const sorted = Object.fromEntries(Object.entries(revisions).sort(([a], [b]) => a.localeCompare(b)));
  return {
    schemaVersion: 1,
    note: 'Where R2 holds the simulator\'s pinned art. Generated by tools/arkpedia/media-delivery.mjs from R2 readiness receipts; pins without one load from GitHub.',
    template: R2_TEMPLATE, groups: shared, revisions: sorted,
  };
}

async function referencedPaths(root = ROOT) {
  const paths = new Set();
  const walk = value => {
    if (typeof value === 'string') { if (PATH.test(value)) paths.add(value); }
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  for await (const path of files(join(root, 'data'), name => name.endsWith('.json'))) walk(JSON.parse(await readFile(path, 'utf8')));
  return [...paths];
}

async function receiptFor(repository, commit) {
  const name = repository.split('/')[1];
  const response = await fetch(`https://assets.arkpedia.net/__ready/${name}/${commit}`, { signal: AbortSignal.timeout(30_000) });
  if (response.status === 404) return null;
  if (!response.ok) throw Error(`Readiness ${name}/${commit}: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > 2_000_000) throw Error(`Oversized readiness receipt: ${name}/${commit}`);
  return validReceipt(JSON.parse(bytes), name, commit);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { pins } = JSON.parse(await readFile(join(ROOT, 'data/arkpedia-asset-pins.json'), 'utf8'));
  const ready = [];
  for (let i = 0; i < pins.length; i += 8) {
    const batch = await Promise.all(pins.slice(i, i + 8).map(async pin => ({ ...pin, receipt: await receiptFor(pin.repository, pin.commit) })));
    ready.push(...batch.filter(pin => pin.receipt));
  }
  const document = buildMediaDelivery(ready, ready.some(pin => pin.receipt.native) ? await referencedPaths() : []);
  const text = JSON.stringify(document, null, 1) + '\n';
  console.log(`${ready.length} of ${pins.length} pinned revisions are on R2; ${Buffer.byteLength(text)} bytes`);
  if (process.argv.includes('--write')) { await writeFile(MEDIA_FILE, text); console.log(`Wrote ${relative(ROOT, MEDIA_FILE)}`); }
}
