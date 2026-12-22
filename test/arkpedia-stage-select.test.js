// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { missionDirectory } from '../public/arkpedia/mission-picker.js';
import { rosterMatches, searchScore, searchText, sortRoster } from '../shared/arkpedia/squad-setup.js';

const read = path => JSON.parse(readFileSync(new URL('../' + path, import.meta.url)));
const data = read('data/arkpedia-episodes.json'), { roster } = read('data/arkpedia-operators.json');
const op = (name, more = {}) => ({ id: name, name, rarity: 5, profession: 'SNIPER', position: 'RANGED', ...more });

test('every operator branch has a name, a class and an icon', () => {
  for (const o of Object.values(roster)) {
    const branch = data.branches[o.subProfessionId];
    assert.ok(branch?.name && branch.icon, o.id);
    assert.equal(branch.profession, o.profession, o.id);
  }
});

test('every episode of the library has a tile in an act', () => {
  const known = new Set(data.episodes.map(e => e.number));
  for (const chapter of missionDirectory(read('data/arkpedia-library.json').stages, false).chapters) assert.ok(known.has(Number(chapter)), `episode ${chapter}`);
  assert.deepEqual(data.episodes.map(e => e.number), data.episodes.map((_, i) => i));
  for (const e of data.episodes) assert.ok(data.acts.some(a => a.index === e.act) && e.art, e.name);
});

test('typing ignores accents and punctuation, and names come before classes', () => {
  assert.equal(searchText("Wiš'adel"), searchText('wisadel'));
  assert.ok(searchScore(op("Wiš'adel"), 'wisad', 'Sniper'));
  assert.ok(searchScore(op("Ch'en"), 'chen', 'Guard'));
  assert.ok(searchScore(op('Exusiai'), 'exu', '') > searchScore(op('Kroos the Exu'), 'exu', ''));
  assert.ok(searchScore(op('Sniper Fan'), 'sniper', 'Sniper') > searchScore(op('Kroos'), 'sniper', 'Sniper'));
  assert.ok(!searchScore(op('Kroos'), 'zzz', 'Sniper'));
});

test('a rarity can be typed with a class', () => {
  const labels = { className: 'Sniper Marksman' };
  assert.ok(rosterMatches(op('Exusiai', { rarity: roster.char_103_angel.rarity }), { text: '6* sniper', ...labels }));
  assert.ok(!rosterMatches(op('Kroos', { rarity: roster.char_124_kroos.rarity }), { text: '6★ sniper', ...labels }));
});

test('branch and position filters combine', () => {
  const o = roster.char_103_angel, on = filter => rosterMatches(o, { text: '', professions: [], rarities: [], className: 'Sniper', branches: [], positions: [], ...filter });
  assert.ok(on({ branches: [o.subProfessionId], positions: ['RANGED'] }));
  assert.ok(!on({ positions: ['MELEE'] }));
  assert.ok(!on({ branches: ['pioneer'] }));
});

test('the list sorts by level and by name', () => {
  const ops = [op('B'), op('A'), op('C')], build = o => ({ B: { elite: 1, level: 80 }, A: { elite: 0, level: 50 }, C: { elite: 2, level: 1 } })[o.id];
  assert.deepEqual(sortRoster(ops, { sort: 'level', build }).map(o => o.id), ['C', 'B', 'A']);
  assert.deepEqual(sortRoster(ops, { sort: 'name', build }).map(o => o.id), ['A', 'B', 'C']);
});
