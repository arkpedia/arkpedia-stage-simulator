#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Pins the shot effects of one arkpedia-sd-assets revision in data/arkpedia-shot-art.json. Only their table is pinned
// here: it carries the checksum of every effect, and an effect that of every picture. The names that behaviours of enemies
// may use go into data/arkpedia-enemy-kits.json, for the tests.
//   node tools/arkpedia/shot-art-pin.mjs <arkpedia-sd-assets checkout> [revision]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { kitIndex } from './enemy-art-report.mjs';

const [root, revision = 'HEAD'] = process.argv.slice(2);
if (!root) throw Error('Usage: shot-art-pin.mjs <arkpedia-sd-assets checkout> [revision]');
const git = (...args) => execFileSync('git', ['-C', root, ...args], { maxBuffer: 1 << 26 });
const commit = git('rev-parse', `${revision}^{commit}`).toString().trim();
const path = git('ls-tree', '-r', '--name-only', commit, 'effects/shots/').toString().split('\n').filter(name => name.endsWith('/manifest.json')).sort();
// The newest set of each client. The Global one leads; another has what Global does not have yet.
const sets = new Map(); let leading;
for (const name of path) { const bytes = git('show', `${commit}:${name}`), manifest = JSON.parse(bytes); if (manifest.provider === 'official-global-android') leading = manifest; sets.set(manifest.provider, { path: name.slice(0, -'manifest.json'.length), version: manifest.version,
  manifest: { path: 'manifest.json', bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }, effects: Object.keys(manifest.effects).length }); }
const { effects, ...lead } = sets.get('official-global-android'); sets.delete('official-global-android');
const more = [...sets.values()].map(({ effects: count, ...set }) => (console.log(`${count} more from ${set.version}`), set));
await writeFile(new URL('../../data/arkpedia-shot-art.json', import.meta.url), JSON.stringify({
  note: "The client's own shot and impact effects. Written by tools/arkpedia/shot-art-pin.mjs.",
  repository: 'arkpedia/arkpedia-sd-assets', commit, ...lead, ...(more.length ? { more } : {}),
}, null, 1) + '\n');
const kits = await kitIndex(fileURLToPath(new URL('../../', import.meta.url)), leading);
await writeFile(new URL('../../data/arkpedia-enemy-kits.json', import.meta.url), JSON.stringify(kits).replace(/"units":\{/, '"units":{\n').replace(/\},(?="enemy_)/g, '},\n') + '\n');
console.log(`The kits of ${Object.keys(kits.units).length} enemies`);
console.log(`${effects} shot effects at ${commit}`);
