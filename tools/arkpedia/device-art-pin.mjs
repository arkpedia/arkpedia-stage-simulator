#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Pins the device models of one arkpedia-sd-assets revision in data/arkpedia-device-art.json.
//   node tools/arkpedia/device-art-pin.mjs <arkpedia-sd-assets checkout> [revision]
import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';

const [root, revision = 'HEAD'] = process.argv.slice(2);
if (!root) throw Error('Usage: device-art-pin.mjs <arkpedia-sd-assets checkout> [revision]');
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 26 }).trim();
const commit = git('rev-parse', `${revision}^{commit}`);
const path = git('ls-tree', '-r', '--name-only', commit, 'stages/devices/').split('\n').filter(name => name.endsWith('/manifest.json')).sort().at(-1);
const manifest = JSON.parse(git('show', `${commit}:${path}`));
const devices = Object.fromEntries(Object.entries(manifest.devices).map(([id, { path, bytes, sha256 }]) => [id, { path, bytes, sha256 }]));
await writeFile(new URL('../../data/arkpedia-device-art.json', import.meta.url), JSON.stringify({
  note: "The client's own stage device models. Written by tools/arkpedia/device-art-pin.mjs.",
  repository: 'arkpedia/arkpedia-sd-assets', commit, path: path.slice(0, -'manifest.json'.length), version: manifest.version, devices,
}, null, 1) + '\n');
console.log(`${Object.keys(devices).length} device models at ${commit}`);
