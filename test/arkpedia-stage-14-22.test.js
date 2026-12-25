// SPDX-License-Identifier: GPL-3.0-or-later
// 14-22: Theresia and Amiya (shared/arkpedia/enemy-sorrow-features.js, server/sim/content/arkpedia-enemy-sorrow.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import mvp from '../data/arkpedia-mvp.json' with { type: 'json' };
import evidence from '../data/arkpedia-enemy-native-abilities.json' with { type: 'json' };
import records from '../data/arkpedia-enemy-records.json' with { type: 'json' };
import { THERESIA, AMIYA, theresiaNative, amiyaNative } from '../shared/arkpedia/enemy-sorrow-features.js';
import { nativeComponents } from '../shared/arkpedia/enemy-support.js';
import { sorrowTheresia, sorrowAmiya } from '../server/sim/content/arkpedia-enemy-sorrow.js';
import { createStageLibraryLoader } from '../shared/arkpedia/stage-library.js';
import { StandardBattle } from '../server/sim/arkpedia.js';

const manifest = JSON.parse(await readFile(new URL('../data/arkpedia-library.json', import.meta.url)));
const loader = createStageLibraryLoader(async url => new Response(await readFile(new URL(`..${url}`, import.meta.url))));
const load = id => { const entry = manifest.stages.find(s => s.id === id); assert.equal(entry?.availability, 'available', id); return loader.load(entry); };
const clone = v => JSON.parse(JSON.stringify(v));
const until = (b, pred, limit) => { while (!b.finished && b.time < limit && !pred()) b.step(); return pred(); };
const battle = async () => {
  const stage = await load('14-22');
  return new StandardBattle({ ...mvp, stage, enemies: { ...mvp.enemies, ...stage.enemies } }, { operators: [] }, { seed: 1 });
};

test('Theresia and Amiya match the reviewed native kits; changes are refused', () => {
  const t = records.enemies[THERESIA].levels['0'], a = records.enemies[AMIYA].levels['0'];
  assert.equal(theresiaNative(t, nativeComponents(evidence, THERESIA)), true);
  assert.equal(amiyaNative(a, nativeComponents(evidence, AMIYA)), true);
  const t2 = clone(t); t2.talents.bb['AOE.value'] += 1;
  assert.equal(theresiaNative(t2, nativeComponents(evidence, THERESIA)), false, 'a stronger AOE');
  const a2 = clone(a); a2.skills.find(s => s.prefabKey === 'CaptureLrssia').bb.win += 1;
  assert.equal(amiyaNative(a2, nativeComponents(evidence, AMIYA)), false, 'a later win');
  assert.throws(() => sorrowTheresia({}));
  assert.throws(() => sorrowAmiya({}));
});

test('14-22 compiles both kits, the level\'s immunities and its x0.5 movement', async () => {
  const stage = await load('14-22');
  assert.equal(stage.waveProgram.movement?.multiplier, 0.5);
  const b = await battle();
  until(b, () => b.enemies.some(e => e.mem.lrssia) && b.enemies.some(e => e.mem.sorrowAmiya), 2);
  for (const e of b.enemies.filter(u => u.mem.lrssia || u.mem.sorrowAmiya)) {
    assert.deepEqual([...e.def.immune].sort(), ['disarmedcombat', 'frozen', 'levitate', 'silence', 'sleep', 'stun']);
    assert.equal(e.counted, false);
  }
});

test('Theresia enters s1 with her AOE; Amiya, untouched, reaches her, captures her and wins the stage', async () => {
  const b = await battle();
  until(b, () => b.enemies.some(e => e.mem.lrssia), 2);
  const t = b.enemies.find(e => e.mem.lrssia), a = b.enemies.find(e => e.mem.sorrowAmiya), lm = t.mem.lrssia, am = a.mem.sorrowAmiya;
  const wisdel = b.allies().find(u => u.kind === 'op');
  assert.ok(wisdel, 'the level places the player\'s operator');
  assert.ok(until(b, () => lm.mode === 's1', 15));
  assert.ok(Math.abs(b.time - (5 + 1.33 + 5 + .1)) < .1, `s1 at ${b.time}`);
  const hurt = wisdel.s.maxHp - wisdel.hp;
  assert.ok(hurt >= 1000 - 1e-6, 'the AOE strikes every other unit');
  assert.equal(a.hp, a.s.maxHp, 'Amiya takes nothing');
  assert.ok(until(b, () => lm.motes.length > 0, 30), 'the shield rings rise');
  assert.ok(until(b, () => am.captured, 60), 'Amiya reaches her');
  assert.ok(b.enemies.some(e => e.defId === 'enemy_1432_lrccon_2' && e.s.flags.invulnerable), 'the cocoons around them stay');
  assert.ok(Math.hypot(t.x - a.x, t.y - a.y) <= 1.2 + 1e-6);
  const hp = t.hp, start = b.time;
  until(b, () => b.time >= start + 7.5, 70);
  assert.ok(hp - t.hp >= 7000 - 1e-6, 'seven capture ticks of 1000 Pure');
  until(b, () => b.finished, 120);
  assert.ok(b.time - start > 13 + 3 - .1 && b.time - start < 13 + 3 + .2, `won 3 s after the 13 s channel (${b.time - start})`);
  assert.equal(b.result().reason, 'cleared');
  assert.equal(a.hp, a.s.maxHp);
  assert.deepEqual(b.errors, []);
});
