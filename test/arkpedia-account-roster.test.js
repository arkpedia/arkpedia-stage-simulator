// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crc32, deflateRawSync } from 'node:zlib';
import { accountBuild, accountRecord, accountSkillRank, parseAccountRecord, readExport, siteAccount } from '../shared/arkpedia/account-roster.js';
import { catalogueFor } from '../shared/arkpedia/loadout.js';
import { validateLoadout } from '../shared/arkpedia/squad.js';

const { roster } = JSON.parse(readFileSync(new URL('../data/arkpedia-operators.json', import.meta.url)));
const exusiai = roster.char_103_angel;
const build = (value = {}) => ({ elite: 2, level: 71, skillLevel: 7, masteries: { 2: 3 }, potential: 3, trust: 147, defaultSkill: 2, modules: { 0: 2 }, ...value });
const backup = builds => ({ kind: 'arkpedia-backup', version: 1, stores: { arkpediaAccount: { doctor: 'Synthetic Doctor', uid: '000', wallet: { orundum: 1 }, operatorBuilds: builds } } });
const bytes = value => new TextEncoder().encode(JSON.stringify(value));
const code = expected => error => error.code === expected;

function zip(files, method = 8) {
  const parts = [], central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text), data = method ? deflateRawSync(raw) : raw, title = Buffer.from(name), head = Buffer.alloc(30), entry = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(method, 8); head.writeUInt32LE(crc32(raw), 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(title.length, 26);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(method, 10); entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(raw.length, 24); entry.writeUInt16LE(title.length, 28); entry.writeUInt32LE(offset, 42);
    parts.push(head, title, data); central.push(entry, title); offset += head.length + title.length + data.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, directory, end]));
}

test('the export ZIP and plain JSON give the same account', async () => {
  const value = backup({ Exusiai: build() }), text = JSON.stringify(value);
  for (const method of [0, 8]) assert.deepEqual(await readExport(zip({ 'other.json': '{}', 'arkpedia-player-data.json': text }, method)), value);
  assert.deepEqual(await readExport(bytes(value)), value);
});

test('files that are not an export are refused with a reason', async () => {
  await assert.rejects(readExport(zip({ 'other.json': '{}' })), code('not-export'));
  await assert.rejects(readExport(new TextEncoder().encode('hello')), code('not-export'));
  await assert.rejects(readExport(zip({ 'arkpedia-player-data.json': '{}' }).slice(0, 60)), code('damaged'));
  await assert.rejects(readExport(zip({ 'arkpedia-player-data.json': ' '.repeat(5 * 1024 * 1024) })), code('too-large'));
  assert.throws(() => accountRecord({ hello: 1 }, roster), code('not-export'));
  assert.throws(() => accountRecord(backup({}), roster), code('no-operators'));
});

test('only operator ids and levels are kept', () => {
  const record = accountRecord(backup({ Exusiai: build(), Nobody: build() }), roster);
  assert.deepEqual(record, { version: 1, unmatched: ['Nobody'],
    operators: { char_103_angel: { elite: 2, level: 71, rank: 7, masteries: { 2: 3 }, potential: 3, trust: 147, skill: 2 } } });
  assert.deepEqual(parseAccountRecord(JSON.stringify({ ...record, levels: 'max' })), { ...record, levels: 'max' });
  assert.equal(parseAccountRecord('{"version":2}'), null);
  assert.equal(parseAccountRecord(null), null);
});

test('a friend file and the planner list are read, and planned operators are not owned', () => {
  assert.deepEqual(Object.keys(accountRecord({ kind: 'arkpedia-friend', roster: { Exusiai: build() } }, roster).operators), ['char_103_angel']);
  const stores = { arkpediaAccount: { operators: ['Exusiai'] }, plannerRoster: { Exusiai: build(), Fang: build({ elite: 1, level: 5 }) } };
  assert.deepEqual(Object.keys(accountRecord(stores, roster).operators), ['char_103_angel']);
  const storage = { getItem: key => stores[key] ? JSON.stringify(stores[key]) : null };
  assert.deepEqual(Object.keys(siteAccount(storage, roster).operators), ['char_103_angel']);
  assert.equal(siteAccount({ getItem: () => null }, roster), null);
});

test('masteries count per skill, at Elite 2 only', () => {
  const entry = accountRecord(backup({ Exusiai: build() }), roster).operators.char_103_angel;
  assert.deepEqual(exusiai.skills.map(skill => accountSkillRank(exusiai, entry, skill.id)), [7, 7, 10]);
  assert.equal(accountSkillRank(exusiai, entry, exusiai.skills[1].id, 1), 7);
});

test('every operator gets a legal build without a module at any account level', () => {
  const catalogue = catalogueFor({ operators: roster });
  for (const op of Object.values(roster)) for (const entry of [
    { elite: 0, level: 1, rank: 1 }, { elite: 1, level: 80, rank: 7, trust: 0 }, { elite: 2, level: 90, rank: 7, masteries: { 0: 3, 1: 1 }, potential: 6, trust: 200, skill: 7 },
  ]) {
    const made = accountBuild(op, entry);
    assert.ok(!('module' in made) || !made.module, op.id);
    assert.doesNotThrow(() => validateLoadout({ id: op.id, ...made }, catalogue), op.id);
  }
});
