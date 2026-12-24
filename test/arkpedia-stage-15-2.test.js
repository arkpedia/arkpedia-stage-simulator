// SPDX-License-Identifier: GPL-3.0-or-later
// 15-2: Theresis and the Shadows of the Lord (shared/arkpedia/stage-sword-bearer.js,
// server/sim/content/arkpedia-stage-sword-bearer.js) against Ascalon (shared/arkpedia/enemy-ascalon-features.js,
// server/sim/content/arkpedia-enemy-ascalon.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import mvp from '../data/arkpedia-mvp.json' with { type: 'json' };
import native from '../data/arkpedia-sword-bearer-native-source.json' with { type: 'json' };
import theresisClips from '../data/arkpedia-theresis-device-animations.json' with { type: 'json' };
import shadowClips from '../data/arkpedia-lord-shadow-animations.json' with { type: 'json' };
import { swordBearerNativeReviewed, compileSwordBearerRule } from '../shared/arkpedia/stage-sword-bearer.js';
import { createStageLibraryLoader } from '../shared/arkpedia/stage-library.js';
import { StandardBattle } from '../server/sim/arkpedia.js';
import { defaultBuild } from '../shared/arkpedia/loadout.js';

const manifest = JSON.parse(await readFile(new URL('../data/arkpedia-library.json', import.meta.url)));
const loader = createStageLibraryLoader(async url => new Response(await readFile(new URL(`..${url}`, import.meta.url))));
const load = id => { const entry = manifest.stages.find(s => s.id === id); assert.equal(entry?.availability, 'available', id); return loader.load(entry); };
const clone = v => JSON.parse(JSON.stringify(v));
const until = (b, pred, limit) => { while (!b.finished && b.time < limit && !pred()) b.step(); return pred(); };
const battle = async () => {
  const stage = await load('15-2');
  return new StandardBattle({ ...mvp, stage, enemies: { ...mvp.enemies, ...stage.enemies } }, { operators: [{ ...defaultBuild(mvp.operators.char_151_myrtle) }] }, { seed: 1 });
};
const ascalonOf = b => b.enemies.find(e => e.mem.ascalon);

test('Theresis and the Shadows of the Lord are reviewed; changes are refused', () => {
  assert.equal(swordBearerNativeReviewed(), true);
  const t = clone(theresisClips);
  t.enemies.trap_228_mptxs.events.C1_Skill_1_End[0].time += .1;
  assert.equal(swordBearerNativeReviewed(native, [t, shadowClips]), false, 'a later skill slash');
  const n = clone(native);
  n.devices.trap_228_mptxs.talents[0].candidates[0].blackboard[0].value += 1;
  assert.equal(swordBearerNativeReviewed(n), false, 'a slower attack');
  assert.throws(() => compileSwordBearerRule({ key: 'char_talent_blackb_assign', blackboard: [] }));
});

test('15-2 compiles Theresis, four Shadows on the summon_trap branch, their talent rule and the level\'s x0.5 movement', async () => {
  const stage = await load('15-2');
  assert.deepEqual(stage.rules.swordBearer, { duration: 8.5, liveDuration: 10 });
  assert.equal(stage.waveProgram.movement?.multiplier, 0.5);
  const flat = stage.devices;
  const theresis = flat.filter(d => d.key === 'trap_228_mptxs'), shadows = flat.filter(d => d.key === 'trap_761_skzthx');
  assert.equal(theresis.length, 1);
  assert.equal(theresis[0].scheduledActivation, true);
  assert.equal(shadows.length, 4);
  assert.ok(shadows.every(d => d.hidden && d.branchActivated && ['RIGHT', 'LEFT'].includes(d.direction)));
});

test('Ascalon\'s 13 hits charge Theresis; the skill slash breaks the shield, the Shadows clear their rows, and the stage is won', async () => {
  const b = await battle(); b.life = 999;
  assert.ok(until(b, () => b.stageSwordBearer.theresis, 30), 'Theresis appears');
  const t = b.stageSwordBearer.theresis, m = t.mem.swordBearer, [entry] = b.stageSwordBearer.entries.values();
  assert.equal(b.stageSwordBearer.error(entry.id), 'The skill is charging.');
  assert.ok(until(b, () => m.sp >= 13, 150), 'charged by Ascalon');
  assert.equal(m.hits, 13);
  assert.equal(t.mem.shieldStruck, 13, 'each of them shows on her shield');
  assert.equal(t.hp, t.s.maxHp, 'nothing harms her');
  const a = ascalonOf(b);
  assert.equal(a.hp, a.s.maxHp, 'the shield cancels everything');
  // Wait for a full row of Colossi in front of her, as a player would.
  until(b, () => b.enemies.filter(e => e.alive && !e.isFlying && Math.abs(e.y - t.y) < .5 && e.x > t.x && e.x < 5).length >= 2, 150);
  const cast = b.time;
  b.stageSwordBearer.activate(entry.id);
  b.step();
  assert.equal(b.stageSwordBearer.shadows.size, 4, 'the branch brings out the Shadows');
  assert.equal(b.stageSwordBearer.error(entry.id), 'The skill is active.');
  until(b, () => !a.mem.ascalon.shield, cast + 10);
  assert.equal(a.mem.ascalon.shield, false);
  assert.ok(b.time - cast > 7.7 && b.time - cast < 8.6, `shield breaks as the slash reaches her (${b.time - cast})`);
  b.step(); b.step();
  assert.ok(Math.abs(a.hp - a.s.maxHp * (1 - .7 - .11)) < 1, 'shield -70%, then the hit drains 11%');
  until(b, () => !b.stageSwordBearer.shadows.size, cast + 11);
  assert.equal(b.stageSwordBearer.shadows.size, 0, 'the Shadows withdraw');
  until(b, () => b.finished, 300);
  const r = b.result();
  assert.equal(r.reason, 'cleared');
  assert.equal(r.perPlayer.arkpedia.leaked.filter(e => e.counted).length, 0);
  assert.deepEqual(b.errors, []);
});
