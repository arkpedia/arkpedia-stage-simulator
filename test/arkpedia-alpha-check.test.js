// SPDX-License-Identifier: GPL-3.0-or-later
// What the check before the story alpha (24 December 2026) found, over every stage and operator it can reach.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { drawRoutes } from '../public/arkpedia/routes.js';
import { missionDirectory } from '../public/arkpedia/mission-picker.js';
import { releaseLibrary } from '../shared/arkpedia/release-scope.js';
import { createStageLibraryLoader } from '../shared/arkpedia/stage-library.js';
import { createOperatorLibrary } from '../shared/arkpedia/operator-library.js';
import { enemyModelKey } from '../shared/arkpedia/facing.js';
import { modelEntry } from '../shared/arkpedia/model-entry.js';
import { resolveStage } from '../shared/arkpedia/stages.js';
import { battleHud } from '../shared/arkpedia/battle-hud.js';
import { accountRecord, accountText, openAccount } from '../shared/arkpedia/account-roster.js';
import { defaultBuild } from '../shared/arkpedia/loadout.js';
import { StandardBattle } from '../server/sim/arkpedia.js';
import { make as aphrissa, advance } from './helpers/aphrissa-relay-fixture.js';

const DATA = new URL('../data/', import.meta.url), json = file => JSON.parse(readFileSync(new URL(file, DATA)));
const object = async url => new Response(readFileSync(new URL('arkpedia-stage-library/objects/' + url.split('/').at(-1), DATA)));
const story = releaseLibrary(json('arkpedia-library.json'), 'story-alpha'), index = json('arkpedia-operators.json');
const loader = createStageLibraryLoader(object);

test('on every stage of the alpha the ways can be drawn and every enemy finds its body', async () => {
  const library = createOperatorLibrary(index, object), lent = new Set();
  let drawn = 0;
  for (const entry of story.stages) {
    const stage = await loader.load(entry), calls = [];
    const g = new Proxy({}, { get: (_, name) => (...args) => { calls.push(name); assert.ok(args.every(Number.isFinite), `${entry.id} ${String(name)}`); return g; } });
    drawRoutes(g, stage.pathing.paths, (col, row) => ({ x: col, y: row }));
    if (Object.values(stage.pathing.paths).some(path => path.points?.length)) { drawn++; assert.ok(calls.includes('moveTo'), entry.id); }
    const holds = Object.values(stage.pathing.paths).flatMap(path => path.holds ?? []).length, dots = Object.values(stage.pathing.paths).some(path => path.nodes);
    if (!dots) assert.equal(calls.filter(name => name === 'drawCircle').length, holds, `${entry.id}: a ring for every wait`);
    library.data.stage = stage; library.data.enemies = stage.enemies ?? {}; library.data.sd.models = {};
    await library.ensureModels([]);
    for (const [id, record] of Object.entries(library.data.enemies)) {
      const key = enemyModelKey(id, record), model = library.data.sd.models[key];
      if (!model) continue; // Without a published body: a marker.
      if (model.assetAlias) lent.add(entry.id);
      assert.ok(modelEntry(library.data.sd, key).skel, `${entry.id} ${key}`);
    }
  }
  assert.ok(drawn > 600);
  for (const id of ['6-17', '11-19', '14-20', 'jt8-1']) assert.ok(lent.has(id), `${id} borrows a body`);
});

test('a way breaks off where the walk goes on from another place, and repeated ways are drawn once', () => {
  const calls = [], g = new Proxy({}, { get: (_, name) => (...args) => { calls.push([name, ...args]); return g; } });
  const way = { points: [[0, 0], [1, 0], [5, 5], [6, 5]], breaks: [2] };
  drawRoutes(g, { a: way, b: way, c: { points: [] }, d: {} }, (x, y) => ({ x, y }));
  assert.deepEqual(calls.filter(c => /To$/.test(c[0])).slice(0, 4), [['moveTo', 0, 0], ['lineTo', 1, 0], ['moveTo', 5, 5], ['lineTo', 6, 5]]);
  assert.equal(calls.filter(c => c[0] === 'lineStyle').length, 2);
});

test('every stage of the alpha is on a list, and a typed code finds its stage first', () => {
  const directory = missionDirectory(story.stages, false), groups = ['training', ...directory.chapters.map(String)];
  const listed = new Set(groups.flatMap(group => directory.list(group, '')).flatMap(stage => directory.modes(stage)).map(mode => mode.stage.id));
  assert.deepEqual(story.stages.filter(stage => !listed.has(stage.id)).map(stage => stage.id), []);
  for (const { code } of story.stages) assert.equal(directory.list('0', code)[0].code, code);
  assert.equal(directory.group(story.stages.find(s => s.id === 'h10-1_adverse_environment')), '10');
});

test('a link may write the code as the page shows it; the stage itself comes before its harder modes', () => {
  for (const [typed, id] of [['TR-1', 'tr-1'], ['H7-1', 'h7-1'], ['JT8-1', 'jt8-1'], ['0-1', '0-1'], ['H10-1', 'h10-1_adverse_environment']]) assert.equal(resolveStage(story, typed).id, id);
  assert.throws(() => resolveStage(story, 'nowhere'));
});

test('the DP rate is a short number', () => {
  const at = rate => battleHud({ flags: { dpMax: 99, dpPerSec: rate }, dp: 5, time: 0, allyUnits: [], unitLimit: 8, life: 3, total: 1, killed: 0, leakedCount: 0 }, false).recoveryText;
  assert.equal(at(1), '+1 DP/s'); assert.equal(at(1 / .33), '+3.03 DP/s'); assert.equal(at(2 / 3), '+0.67 DP/s'); assert.equal(at(1e-5), 'No recovery');
});

test('a removed account stays away, and the site\'s own is read as it is now', () => {
  const store = {}, storage = { getItem: key => store[key] ?? null };
  const site = level => { store.arkpediaAccount = JSON.stringify({ operatorBuilds: { Exusiai: { elite: 2, level, skillLevel: 7 } } }); };
  const open = () => openAccount(storage, 'kept', index.roster), level = () => open().operators.char_103_angel.level;
  assert.equal(open(), null); site(40); assert.equal(level(), 40); assert.equal(open().levels, 'account');
  store.kept = accountText({ ...open(), levels: 'max' }); site(80);
  assert.equal(level(), 80); assert.equal(open().levels, 'max'); assert.doesNotMatch(store.kept, /char_/);
  store.kept = accountText(null); assert.equal(open(), null);
  const imported = { ...accountRecord({ kind: 'arkpedia-friend', roster: { Fang: { elite: 1, level: 5, skillLevel: 4 } } }, index.roster), levels: 'account' };
  store.kept = accountText(imported); assert.deepEqual(Object.keys(open().operators), ['char_123_fang']);
  store.kept = '{damaged'; assert.equal(level(), 80);
});

test('beside a promoted Zima every other Vanguard is deployed at one DP less, and Muelsyse enters', async () => {
  const library = createOperatorLibrary(index, object), entry = story.stages.find(s => s.id === '1-7'), ZIMA = 'char_115_headbr';
  const vanguards = Object.values(index.roster).filter(o => o.profession === 'PIONEER' && o.id !== ZIMA && !o.supportOnly).map(o => o.id);
  library.data.stage = await loader.load(entry); library.data.enemies = library.data.stage.enemies;
  for (const id of [...vanguards, 'char_249_mlyss']) {
    const costs = [];
    for (const ids of [[id], [id, ZIMA]]) {
      const selection = { operators: ids.map(i => defaultBuild(index.roster[i])), support: null };
      await library.prepareBattle(selection);
      const b = new StandardBattle(structuredClone({ ...library.data, sd: { models: {} } }), selection);
      b.setViewport('fullscreen-workspace'); costs.push(b.cost(id));
      const { rows, cols } = library.data.stage.geometry, units = b.units.length;
      let unit = null;
      for (let r = 0; r < rows && !unit; r++) for (let c = 0; c < cols && !unit; c++) { b.addDp('arkpedia', 99); if (!b.placementError(id, r, c)) unit = b.deployOperator(id, r, c, 'RIGHT'); }
      assert.ok(unit?.alive, `${id} with ${ids.length} in the squad`); assert.ok(b.units.length > units);
      assert.deepEqual(b.errors, [], id);
    }
    assert.equal(costs[0] - costs[1], vanguards.includes(id) ? 1 : 0, id);
  }
});

test('Aphrissa goes on hitting two enemies that stand on one tile', () => {
  const f = aphrissa({ ordinary: true }), hit = new Set();
  f.b.on('damaged', event => { if (event.source === f.u) hit.add(event.target.id); });
  const enemies = [1, 2].map(() => {
    const e = f.b.spawnEnemy('enemy_1007_slime', { pos: [5, 6] });
    Object.assign(e.base, { maxHp: 1e5, def: 0, moveSpeed: 0 }); e.markDirty(); void e.s; e.hp = 1e5;
    f.b.addBuff(e, { key: 'fixture:pin', flags: { noMove: true, disarm: true } }); return e;
  });
  f.b._buildEnemyIndex(); advance(f.b, 6);
  assert.deepEqual(f.b.errors, []); assert.deepEqual([...hit].sort(), enemies.map(e => e.id).sort());
});
