#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Brings the models, poses and effects of enemies (and every other battle effect) to the newest game client. Two halves,
// because arkpedia-sd-assets is reviewed and merged in between:
//
//   npm run content:art -- --assets <arkpedia-sd-assets worktree> [--fetch]
//     Finds what the client has that is not published: models of enemies of available stages, and the effect set. Without
//     --fetch it says how much there is to download and stops if that is anything. Writes into the worktree and checks it.
//   npm run content:art -- --assets <arkpedia-sd-assets checkout> --pin <commit>
//     Once that is merged: points the simulator at the commit, and rebuilds and checks what depends on it.
//
// Both end with a report of what still needs a person. Commit, push and merge stay with whoever runs it.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { artWork, setChanges } from './enemy-art-report.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url)), at = (...parts) => path.join(root, ...parts);
const { values: options } = parseArgs({ options: { assets: { type: 'string' }, cache: { type: 'string', default: at('.cache/arkpedia') }, version: { type: 'string' }, fetch: { type: 'boolean' }, pin: { type: 'string' } } });
if (!options.assets) throw Error('Usage: update-enemy-art.mjs --assets <arkpedia-sd-assets worktree> [--fetch] | --pin <commit>');
const assets = path.resolve(options.assets), json = async file => JSON.parse(await readFile(file, 'utf8'));
const run = (command, args, { cwd = root, quiet } = {}) => execFileSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', quiet ? 'pipe' : 'inherit', 'inherit'] });
const python = (script, args, quiet) => run('uv', ['run', '--with', 'UnityPy', '--with', 'lz4', '--with', 'numpy', '--with', 'pillow', 'python', at('tools/arkpedia', script), ...args], { quiet });
const node = (script, args = [], more) => run(process.execPath, [script, ...args], more);
const git = (...args) => run('git', ['-C', assets, ...args], { quiet: true }).trim();

async function publish() {
  if (!git('branch', '--show-current') || git('branch', '--show-current') === 'main') throw Error('Use a worktree of arkpedia-sd-assets on a branch of its own');
  if (git('status', '--porcelain')) throw Error('The arkpedia-sd-assets worktree has uncommitted changes');
  const client = JSON.parse(python('client-files.py', ['--cache', options.cache, ...(options.version ? ['--version', options.version] : []), ...(options.fetch ? ['--fetch'] : [])], true).trim().split('\n').at(-1));
  if (client.missing) { console.log(`\n${client.missing} files of client ${client.version} are not here (${(client.bytes / 1e6).toFixed(0)} MB from the official server, and two tables of 37 MB each). Run it again with --fetch to download them.`); return; }

  // Models first: they come from the pinned Chinese client, which has every body before Global (extract-native-enemy-models.py).
  let models = [];
  const { unpublished } = await artWork(root), work = await mkdtemp(path.join(tmpdir(), 'enemy-art-'));
  try {
    if (unpublished.length) {
      const ids = path.join(work, 'ids.json'), folder = path.join(work, 'models'); await writeFile(ids, JSON.stringify(unpublished));
      try { python('extract-native-enemy-models.py', ['--ids', ids, '--out', folder]); } catch { console.log('Some models could not be read; the reasons are above.'); }
      const { batches = [], pending = unpublished } = await json(path.join(folder, 'extraction.json')).catch(() => ({}));
      for (const { metadata, bundle } of batches) node(path.join(assets, 'scripts/import-original-models.mjs'), ['--metadata', metadata, '--bundle', at('.cache/arkpedia/cn-native-source/bundles', bundle), '--extracted-root', folder], { cwd: assets });
      models = batches.flatMap(batch => batch.ids);
      console.log(`Models: ${models.join(', ') || 'none'} added${pending.length ? `; not readable: ${pending.join(', ')}` : ''}`);
    }
    const out = path.join(work, 'effects'); await mkdir(out);
    python('export-shot-effects.py', ['--bundles', client.folder, '--manifest', path.join(client.folder, 'hot_update_list.json'), '--index', client.index, '--templates', client.templates, '--out', out]);
    const shots = path.join(assets, 'effects/shots'), next = await json(path.join(out, 'manifest.json'));
    const sets = await Promise.all((await readdir(shots)).map(async folder => ({ folder, manifest: await json(path.join(shots, folder, 'manifest.json')) })));
    const old = sets.filter(set => set.manifest.provider === next.provider), before = old.sort((a, b) => a.folder.localeCompare(b.folder)).at(-1)?.manifest;
    // An older revision keeps the older set, and players' pages read by revision, so only the newest is kept here.
    for (const { folder } of old) await rm(path.join(shots, folder), { recursive: true });
    await cp(out, path.join(shots, next.version), { recursive: true });
    run('npm', ['run', '-s', 'validate'], { cwd: assets }); run('npm', ['test', '-s'], { cwd: assets, quiet: true });
    console.log(setChanges(before, next).join('\n'));
    console.log(`\nReady in ${assets}. Look at the changed effects, commit, and open its pull request; when that is merged run this again with --pin <commit>.`);
    return models;
  } finally { await rm(work, { recursive: true }); }
}

async function pin() {
  const commit = git('rev-parse', `${options.pin}^{commit}`), { models } = JSON.parse(run('git', ['-C', assets, 'show', `${commit}:manifest.json`], { quiet: true })), have = new Set(Object.values(models).map(model => model.id));
  const { unpublished } = await artWork(root), ready = unpublished.filter(id => have.has(id));
  if (ready.length) {
    const file = path.join(await mkdtemp(path.join(tmpdir(), 'enemy-art-')), 'ids.json'); await writeFile(file, JSON.stringify(ready));
    node(at('tools/arkpedia/enemy-artwork.mjs'), ['--commit', commit, '--ids', file, '--asset-root', assets, '--write']);
    const gaps = at('data/arkpedia-enemy-artwork-gaps.json'), list = await json(gaps);
    for (const id of ready) delete list.enemies[id];
    await writeFile(gaps, JSON.stringify(list, null, 2) + '\n');
  }
  node(at('tools/arkpedia/shot-art-pin.mjs'), [assets, commit]);
  node(at('tools/arkpedia/asset-pins.mjs'), ['--write']);
  run('python3', [at('tools/arkpedia/extract-enemy-attack-clocks.py')]); // When a strike lands is read from the models.
  run('npm', ['run', '-s', 'content:enemy-native-runtime']);
  run('npm', ['run', '-s', 'content:devices']); node(at('tools/arkpedia/enemy-support.mjs'));
  const contentSource = process.env.ARKPEDIA_CONTENT_SOURCE ? path.resolve(process.env.ARKPEDIA_CONTENT_SOURCE) : at('../arkpedia-data/source/data');
  if (existsSync(contentSource)) run('npm', ['run', '-s', 'content:inventory', '--', '--write']);
  run(process.execPath, ['--test', 'test/arkpedia-enemy-kits.test.js', 'test/arkpedia-enemy-artwork-coverage.test.js', 'test/arkpedia-battle-visuals.test.js', 'test/arkpedia-enemy-native-runtime.test.js', 'test/arkpedia-enemy-support.test.js', 'test/arkpedia-remaining-doc.test.js']);
}

const added = await (options.pin ? pin() : publish()) ?? [];
const { problems, notes, silent } = await artWork(root, added), quiet = Object.entries(silent);
if (quiet.length) notes.push(`${quiet.length} enemies hold buffs whose effect nothing shows yet, ${quiet.reduce((n, [, { buffs }]) => n + buffs.length, 0)} in all: ${quiet.map(([id, { buffs }]) => `${id} (${buffs.join(', ')})`).join('; ')}`);
console.log(['', problems.length ? 'Needs a person:' : 'Nothing is missing.', ...problems.map(line => `- ${line}`), ...(notes.length ? ['For your information:', ...notes.map(line => `- ${line}`)] : [])].join('\n'));
