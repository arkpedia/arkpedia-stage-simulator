// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { libraryObjects, releaseInfo, releaseLibrary } from '../shared/arkpedia/release-scope.js';
import { createStageLibraryLoader, STAGE_OBJECT_BASE } from '../shared/arkpedia/stage-library.js';
import { createOperatorLibrary } from '../shared/arkpedia/operator-library.js';
import { missionDirectory } from '../public/arkpedia/mission-picker.js';

const data = new URL('../data/', import.meta.url), file = hash => new URL(`arkpedia-stage-library/objects/${hash}.json`, data);
const library = JSON.parse(readFileSync(new URL('arkpedia-library.json', data)));
const story = releaseLibrary(library, 'story-alpha');

test('The story alpha offers every main story stage with its modes, and training, and nothing else', () => {
  assert.equal(story.stages.length, library.stages.filter(s => ['main', 'sub'].includes(s.mode)).length - 1, 'no story stage is blocked');
  assert.ok(!story.stages.some(s => s.id === 'tr-14'), 'held back until holes work');
  const directory = missionDirectory(story.stages, false);
  assert.deepEqual(directory.chapters, [...Array(18).keys()]);
  assert.ok(directory.training.length > 0);
  for (const id of ['0-1', '0-1_challenge_mode', '10-12_adverse_environment', '15-20_six_star', 'tr-15']) assert.ok(story.stages.some(s => s.id === id), id);
  assert.ok(story.stages.every(s => ['main', 'sub'].includes(s.mode)));
  assert.equal(releaseInfo(story).label, 'Story alpha');
  assert.equal(releaseInfo(library), null, 'a full library is not labelled');
  assert.throws(() => releaseLibrary(library, 'events'), /Unknown release/);
});

const operators = readFileSync(new URL('arkpedia-operators.json', data), 'utf8');
test('The shipped objects are enough to load every story stage, Strategic Simulation set, operator, summon and model', async () => {
  const objects = libraryObjects(story.stages, [operators], hash => existsSync(file(hash)), hash => readFileSync(file(hash), 'utf8'));
  assert.ok(objects.size < 17000, 'with ~2,100 other files, stays under a 20,000-file host limit');
  const { operators: records, tokens, models } = JSON.parse(operators);
  for (const hash of [records, tokens, models].flatMap(Object.values)) assert.ok(objects.has(hash), `not shipped: ${hash}`);
  const shipped = async url => {
    const hash = url.slice(STAGE_OBJECT_BASE.length, -5);
    assert.ok(objects.has(hash), `not shipped: ${hash}`);
    return new Response(readFileSync(file(hash)));
  };
  const loader = createStageLibraryLoader(shipped), library = createOperatorLibrary(JSON.parse(operators), shipped);
  await library.ensureOperators(Object.keys(records));
  let loaded = 0;
  for (const entry of story.stages) for (const bundle of [entry.bundle, ...Object.values(entry.strategic?.sets ?? {}).map(s => s.bundle).filter(Boolean)]) {
    assert.ok((await loader.load({ ...entry, bundle })).geometry); loaded++;
  }
  assert.ok(loaded > story.stages.length);
  assert.throws(() => libraryObjects([{ bundle: '0'.repeat(64) }], [], () => false), /Missing stage library object/);
});
