#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// What the stage selection and the operator filters show besides the stage library: episode and act names, episode art,
// a preview image per story and training stage, and the class branches' names (data/arkpedia-episodes.json).
//
// Usage: node tools/arkpedia/stage-select-data.mjs --images <arkpedia-image-assets> --data <arkpedia-data> [--check]
//   Both checkouts are read with git at the commits below, whatever they have checked out.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { missionDirectory } from '../../public/arkpedia/mission-picker.js';

const args = Object.fromEntries(process.argv.slice(2).flatMap((a, i, all) => a.startsWith('--')
  ? [[a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]] : []));
if (!args.images || !args.data) throw Error('--images and --data are required');
const ROOT = new URL('../../', import.meta.url), OUT = new URL('data/arkpedia-episodes.json', ROOT);
const json = file => JSON.parse(readFileSync(new URL(file, ROOT)));
// The image revision everything here is shown from; data/arkpedia-asset-pins.json lists it, so R2 gets it.
const IMAGES = '05c383e169995cf6d6be0dc36b4218d2953794a9';
const git = (repo, ...rest) => execFileSync('git', ['-C', repo, '-c', 'core.quotePath=false', ...rest], { encoding: 'utf8', maxBuffer: 1 << 28 });
const previous = (() => { try { return JSON.parse(readFileSync(OUT)); } catch { return null; } })();
const dataCommit = args.check ? previous.source.commit : git(args.data, 'rev-parse', 'origin/main').trim();

const images = new Set(git(args.images, 'ls-tree', '-r', '--name-only', IMAGES, 'stages-images/', 'content-art/', 'event-poster/', 'act-marks/', 'branch-icons/').trim().split('\n'));
const { stages } = json('data/arkpedia-library.json'), directory = missionDirectory(stages, false);
const shown = [...directory.story, ...directory.training];
/** Files of the data commit by path; one git process reads them all. */
function dataFiles(paths) {
  const bytes = execFileSync('git', ['-C', args.data, 'cat-file', '--batch'], { input: paths.map(p => `${dataCommit}:${p}\n`).join(''), maxBuffer: 1 << 30 });
  const files = []; let at = 0;
  for (const path of paths) {
    const end = bytes.indexOf(10, at), [, type, size] = bytes.toString('utf8', at, end).split(' ');
    if (type !== 'blob') throw Error(`Not in arkpedia-data ${dataCommit}: ${path}`);
    files.push(JSON.parse(bytes.toString('utf8', end + 1, end + 1 + Number(size))));
    at = end + 2 + Number(size);
  }
  return files;
}
const records = dataFiles(shown.map(s => `source/data/stages/${s.id}.json`));

const previews = {}, episodes = new Map(), acts = new Map(), missing = [];
for (const [i, stage] of shown.entries()) {
  const record = records[i];
  const own = record.preview?.split('/').pop().replace(/\.png$/, '.webp');
  const file = [own, `${stage.id}.webp`, `${stage.code}.webp`].find(name => name && images.has(`stages-images/${name}`));
  if (file) previews[stage.id] = file; else missing.push(stage.id);
  const group = directory.group(stage);
  if (group === 'training' || episodes.has(Number(group))) continue;
  const { content, act } = record, number = Number(group);
  const art = [`content-art/${content.id}.webp`, `event-poster/${content.name}.webp`, `event-poster/[Celebration] ${content.name}.webp`].find(path => images.has(path));
  episodes.set(number, { number, name: content.name, act: act.index, art: art ?? null });
  if (!acts.has(act.index)) acts.set(act.index, { index: act.index, name: act.name, mark: `act-marks/${['initium', 'i', 'ii', 'iii'][act.index]}.webp` });
}
for (const act of acts.values()) if (!images.has(act.mark)) throw Error(`No act mark: ${act.mark}`);

// Arkpedia's operator records name the branches as its branch icons do, CN-only ones included.
const branchOf = new Map(dataFiles(git(args.data, 'ls-tree', '-r', '--name-only', dataCommit, ...[1, 2, 3, 4, 5, 6].map(n => `source/data/operators-${n}star/`))
  .trim().split('\n').filter(p => p.endsWith('.json'))).map(op => [op.name, op.branch]));
// Branches of a newer CN client that Arkpedia's records do not name yet; a name in the records comes first.
const NEW_BRANCHES = { dispatcher: 'Dispatcher', mechanizedrifleman: 'Mechanized Rifleman' };
const votes = {}, branches = {}, roster = Object.values(json('data/arkpedia-operators.json').roster);
for (const op of roster) { const name = branchOf.get(op.name); if (name) { const v = votes[op.subProfessionId] ??= {}; v[name] = (v[name] ?? 0) + 1; } }
for (const op of roster) {
  const names = Object.entries(votes[op.subProfessionId] ?? {}).sort((a, b) => b[1] - a[1]);
  if (!names.length && NEW_BRANCHES[op.subProfessionId]) names.push([NEW_BRANCHES[op.subProfessionId]]);
  if (!names.length) throw Error(`No branch name: ${op.subProfessionId}`);
  if (names.length > 1) console.warn(`${op.subProfessionId}: ${JSON.stringify(names)}`);
  const name = names[0][0];
  branches[op.subProfessionId] ??= { name, profession: op.profession, ...(images.has(`branch-icons/${name}.webp`) ? { icon: `branch-icons/${name}.webp` } : {}) };
}
const sorted = object => Object.fromEntries(Object.entries(object).sort(([a], [b]) => a < b ? -1 : 1));
const text = JSON.stringify({
  schemaVersion: 1,
  note: 'Generated by tools/arkpedia/stage-select-data.mjs.',
  source: { repository: 'arkpedia/arkpedia-data', commit: dataCommit },
  images: { repository: 'arkpedia/arkpedia-image-assets', commit: IMAGES },
  acts: [...acts.values()].sort((a, b) => a.index - b.index),
  episodes: [...episodes.values()].sort((a, b) => a.number - b.number),
  previews, branches: sorted(branches),
}, null, 1) + '\n';
if (args.check) { if (text !== readFileSync(OUT, 'utf8')) { console.error('data/arkpedia-episodes.json is stale'); process.exit(1); } }
else writeFileSync(OUT, text);
const noIcon = Object.entries(branches).filter(([, b]) => !b.icon).map(([id, b]) => `${id} (${b.name})`);
console.log(`${episodes.size} episodes, ${Object.keys(previews).length}/${shown.length} previews${missing.length ? `, none for ${missing.join(' ')}` : ''}; ${Object.keys(branches).length} branches${noIcon.length ? `, no icon for ${noIcon.join(', ')}` : ''}`);
