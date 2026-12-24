// SPDX-License-Identifier: GPL-3.0-or-later
// Enemies show the poses and effects that the client's own table gives their phases, casts and buffs. A name that the
// table does not know would show nothing, without an error, so these tests look for them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createStageLibraryLoader } from '../shared/arkpedia/stage-library.js';
import { defaultBuild } from '../shared/arkpedia/loadout.js';
import { buffShow, castOf, comesIn, deathOf, kitEffects, kitOf, kitShot, phaseOf, poseOf, risesOf, shownEffects, strikesOf } from '../shared/arkpedia/enemy-kits.js';
import { StandardBattle } from '../server/sim/arkpedia.js';
import { beginCast, effectStops, endCast, paceCast, riseAs, shotStrikes } from '../server/sim/content/arkpedia-enemy-presentation.js';
import { artWork, kitNames, setChanges, unknownNames } from '../tools/arkpedia/enemy-art-report.mjs';

const root = new URL('../', import.meta.url), json = async file => JSON.parse(await readFile(new URL(file, root)));
const table = { kits: { units: { enemy_1: {
  poses: { s1: { Idle: 'C1_Idle', Move: 'C1_Move' }, s2: { Idle: 'C2_Idle' } }, wears: { s2: ['glow'] }, birth: 'born', death: 0, reborn: ['rise'], shots: { Ring: 'ring' }, buffs: ['held', 'once'],
  casts: { Slash: { clip: 'Slash', rate: { clip: 2 }, start: [{ n: 'swing' }], hit: ['cut'], main: ['mark'] }, Drain: { begin: 'In', loop: 'On', end: 'Out', rate: { begin: .5 }, wears: ['drain'] } },
} }, buffs: { held: { show: 'aura' }, once: { start: ['flash'], end: ['gone'] } } }, projectiles: { ring: { fly: 'mote', hit: ['spark'], spent: ['dim'] } } };
const lengths = { Slash: 1, In: 1, On: 1, Out: .5 }, length = clip => lengths[clip] ?? 0, kit = kitOf(table, 'enemy_1');
const enemy = (mem, buffs = []) => ({ side: 'enemy', defId: 'enemy_1', mem, buffs: buffs.map(key => ({ key })) });

test('a phase gives the pose at rest, and a later form without a kit has that of the first', () => {
  assert.equal(poseOf(kit, enemy({}), 0, length), null);
  assert.deepEqual(poseOf(kit, enemy({ enemyPhase: 's1' }), 0, length), { idle: 'C1_Idle', move: 'C1_Move', clip: 'C1_Idle', loop: true, speed: 1 });
  assert.equal(kitOf(table, 'enemy_1_2'), kit);
  assert.deepEqual(kitOf(table, 'enemy_9'), {});
  assert.deepEqual(kitOf(null, 'enemy_1'), {});
});
test('a cast plays its clip once at its own rate, and is over in time', () => {
  const unit = enemy({ enemyPhase: 's1', enemyCast: { name: 'Slash', at: 10, for: 1.5, hit: .5, speed: .5 } });
  const pose = poseOf(kit, unit, 10, length);
  assert.deepEqual([pose.clip, pose.loop, pose.speed, pose.idle], ['Slash', false, 1, 'C1_Idle']);
  assert.equal(castOf(kit, unit, 11.4).row, kit.casts.Slash);
  assert.equal(poseOf(kit, unit, 11.6, length).clip, 'C1_Idle');
  assert.equal(poseOf(kit, enemy({ enemyCast: { name: 'Unknown', at: 10, for: 1 } }), 10, length), null);
});
test('a channel begins, loops and ends with its last clip', () => {
  const unit = enemy({ enemyCast: { name: 'Drain', at: 0, for: 6, speed: 1 } }), clips = [0, 1.9, 2.1, 5.4, 5.6].map(time => poseOf(kit, unit, time, length).clip);
  assert.deepEqual(clips, ['In', 'In', 'On', 'On', 'Out']);
  assert.notEqual(poseOf(kit, unit, 1, length).playId, poseOf(kit, unit, 5.6, length).playId);
});
test('an enemy shows the effects of its phase, its cast and its buffs, and all of them are asked for beforehand', () => {
  const unit = enemy({ enemyPhase: 's2', enemyCast: { name: 'Drain', at: 0, for: 6 } }, ['held:12', 'other']);
  assert.deepEqual([...shownEffects(table, unit, 1)], ['glow', 'drain', 'aura']);
  assert.deepEqual([...shownEffects(table, unit, 7)], ['glow', 'aura']);
  assert.deepEqual([...shownEffects(table, { side: 'ally', defId: 'char_1', buffs: [{ key: 'held', source: { side: 'enemy' } }] }, 0)], ['aura'], 'an enemy gave it');
  assert.deepEqual([...shownEffects(table, { side: 'ally', defId: 'char_1', buffs: [{ key: 'held' }] }, 0)], [], 'its own');
  assert.deepEqual([...shownEffects(table, { side: 'enemy', defId: 'enemy_1', buffs: [{ key: 'held', source: { side: 'ally' } }] }, 0)], [], 'an operator gave it');
  assert.equal(buffShow(table, 'nothing'), null);
  assert.equal(kitShot(table, unit, 'Ring').fly, 'mote');
  assert.deepEqual(kitEffects(table, 'enemy_1').sort(), ['aura', 'born', 'cut', 'dim', 'drain', 'flash', 'glow', 'gone', 'mark', 'mote', 'rise', 'spark', 'swing']);
  assert.deepEqual(kitEffects(table, 'enemy_9'), []);
});
test('a phase is the one that is named, else the one whose clips are played, else the first', () => {
  const two = { first: 'A', poses: { A: { Idle: 'A_Idle', Attack: 'A_Attack' }, B: { Idle: 'B_Idle', Move: 'B_Move' } } };
  assert.equal(phaseOf(two, enemy({})), 'A');
  assert.equal(phaseOf({}, enemy({})), 'Default');
  assert.equal(phaseOf(two, enemy({ regularFormVisual: { idle: 'B_Idle', move: 'B_Move', clip: 'B_Idle', loop: true } })), 'B');
  assert.equal(phaseOf(two, enemy({ regularFormVisual: { clip: 'Skill', loop: false } })), 'A');
  assert.equal(phaseOf(two, enemy({ enemyPhase: 'A', regularFormVisual: { idle: 'B_Idle' } })), 'A');
});
test('attacks, a fall and a rise look as their phase says, or as every phase does', () => {
  const kit = { first: 'A', strikes: { A: { hit: ['a'] }, '*': { hit: ['any'] } }, death: 'fall', deaths: { B: 'burst' }, reborn: ['rise'], rebornIn: { B: ['glow'] }, wears: { '*': ['always'], B: ['b'] } };
  const both = { kits: { units: { enemy_1: kit }, buffs: {} } }, a = enemy({}), b = enemy({ enemyPhase: 'B' });
  assert.deepEqual([strikesOf(kit, a), strikesOf(kit, b)], [{ hit: ['a'] }, { hit: ['any'] }]);
  assert.deepEqual([deathOf(kit, a), deathOf(kit, b), deathOf({ death: 0 }, a)], ['fall', 'burst', 0]);
  assert.deepEqual([risesOf(kit, a), risesOf(kit, b), risesOf({}, a)], [['rise'], ['glow'], []]);
  assert.deepEqual([[...shownEffects(both, a, 0)], [...shownEffects(both, b, 0)]], [['always'], ['always', 'b']]);
  assert.deepEqual([...shownEffects(both, enemy({ enemyPhase: 'B', enemyCast: { name: 'Up', at: 0, for: 2, rises: true } }), 1)], ['always', 'b'], 'a cast without a row holds nothing back');
  assert.deepEqual(kitEffects(both, 'enemy_1').sort(), ['a', 'always', 'any', 'b', 'burst', 'fall', 'glow', 'rise']);
  assert.deepEqual([comesIn({}), comesIn({ entrance: 'Start' }), comesIn(kitOf(both, 'enemy_9'))], [false, true, true]);
});
test('a buff may look different on some enemies, whoever holds it', () => {
  const own = { kits: { units: { enemy_1: { shows: { rage: 'red' } }, enemy_2: { shows: { rage: 0 } } }, buffs: { rage: { show: 'plain', start: ['roar'] } } } };
  const from = id => ({ side: 'enemy', defId: id }), held = source => [...shownEffects(own, { side: 'ally', defId: 'char_1', buffs: [{ key: 'rage', source }] }, 0)];
  assert.deepEqual([held(from('enemy_1')), held(from('enemy_2')), held(from('enemy_3'))], [['red'], [], ['plain']]);
  assert.deepEqual(buffShow(own, 'rage', from('enemy_1')), { show: 'red', start: ['roar'] });
});
test('a channel may say itself when it is over, and an ability without a clip leaves the pose as it is', () => {
  const unit = enemy({ enemyCast: { name: 'Drain', at: 0, for: 6, ends: 3, speed: 1 } });
  assert.deepEqual([2.9, 3.1].map(time => poseOf(kit, unit, time, length).clip), ['On', 'Out']);
  assert.equal(poseOf({ casts: { Call: { start: [{ n: 'swing' }] } }, poses: { s1: { Idle: 'C1_Idle' } } }, enemy({ enemyPhase: 's1', enemyCast: { name: 'Call', at: 0, for: 2 } }), 1, length).clip, 'C1_Idle');
});
test('a name that the client does not know is reported', () => {
  const names = { enemy_1: kitNames(kit, table.projectiles) };
  assert.deepEqual(unknownNames(names, 'enemy_1', enemy({ enemyPhase: 's2', enemyCast: { name: 'Slash' }, enemyShots: [{ shot: 'Ring' }], enemyMoments: [{ name: 'Reborn' }, { name: 'once' }] })), []);
  assert.deepEqual(unknownNames(names, 'enemy_1', enemy({ enemyPhase: 's9', enemyCast: { name: 'Slam' }, enemyShots: [{ shot: 'Rung' }], enemyMoments: [{ name: 'twice' }] })),
    ['enemy_1: phase "s9"', 'enemy_1: cast "Slam"', 'enemy_1: shot "Rung"', 'enemy_1: buff "twice"']);
  assert.match(setChanges({ version: 'a', effects: { x: 1, y: 1 } }, { version: 'b', effects: { x: 2, z: 1 } }).join('\n'), /1 new, 1 changed, 1 gone \(y\)/);
});
// Every behaviour that names a phase, a cast, a moment or a projectile is listed here with a stage that shows it.
const SHOWN = { 'arkpedia-enemy-ascalon.js': ['15-2', 90], 'arkpedia-enemy-sorrow.js': ['14-22', 40, 21, 'enemy_3007_lrssia'], 'arkpedia-enemy-broken-blade.js': ['16-9', 45], 'arkpedia-enemy-leak.js': ['17-16', 140] };
test('every behaviour that names a pose or an effect is in the list of this test', async () => {
  const folder = new URL('server/sim/content/', root), found = [];
  for (const file of await readdir(folder)) if (file.endsWith('.js') && file !== 'arkpedia-enemy-presentation.js' && file !== 'arkpedia-enemy-timed-casts.js'
    && /arkpedia-enemy-(presentation|timed-casts)\.js/.test(await readFile(new URL(file, folder), 'utf8'))) found.push(file);
  const naming = []; for (const file of found) if (/enemy-presentation\.js|ability: '[A-Za-z]/.test(await readFile(new URL(file, folder), 'utf8'))) naming.push(file);
  assert.deepEqual(naming.sort(), Object.keys(SHOWN).sort());
});
for (const [file, [id, until, kill, boss]] of Object.entries(SHOWN)) test(`${file}: what it names in ${id} is what the client calls it`, async () => {
  const [{ stages }, mvp, { units }] = [await json('data/arkpedia-library.json'), await json('data/arkpedia-mvp.json'), await json('data/arkpedia-enemy-kits.json')];
  const stage = await createStageLibraryLoader(async url => new Response(await readFile(new URL(String(url).replace(/^\//, ''), root)))).load(stages.find(entry => entry.id === id));
  const battle = new StandardBattle({ ...mvp, stage, enemies: { ...mvp.enemies, ...stage.enemies } }, { operators: [defaultBuild(mvp.operators.char_123_fang)] }), wrong = new Set(), named = new Set();
  battle.life = 9999;
  let killed = false;
  while (battle.time < until && !battle.finished) {
    battle.step();
    if (kill && !killed && battle.time > kill) { killed = true; const target = battle.enemies.find(e => e.defId === boss); battle.dealDamage(null, target, { amount: 1e9, type: 'true', isAttack: false }); }
    for (const e of battle.enemies) if (e.mem?.enemyPhase || e.mem?.enemyCast || e.mem?.enemyMoments || e.mem?.enemyShots) { named.add(e.defId); for (const line of unknownNames(units, e.defId, e)) wrong.add(line); }
  }
  assert.ok(named.size, 'the stage shows the behaviour');
  assert.deepEqual([...wrong], []); assert.deepEqual(battle.errors, []);
});
test('every pose of an enemy is a clip of its model, and what is missing is listed', async () => {
  const { problems, notes } = await artWork(fileURLToPath(root));
  // The client's own tables name these, and its skeletons do not have them. No behaviour plays them.
  assert.deepEqual(notes.map(line => line.split(':')[0]).sort(), ['enemy_1323_wdbshd', 'enemy_1515_bsnake', 'enemy_1572_folchr']);
  assert.deepEqual(problems.filter(line => !line.startsWith('enemy_3004_speople ')), []);
});
test('what a behaviour says of a cast, a rise and a strike is kept for the picture', () => {
  const e = { id: 7, mem: {} }, b = { time: 10 };
  beginCast(b, e, 'Slash', 4, 2, { id: 9 });
  assert.deepEqual(e.mem.enemyCast, { name: 'Slash', at: 10, for: 4, hit: 2, target: 9, speed: 1 });
  // After a second at full speed it is slowed to half: three seconds are left, one of them until it strikes.
  b.time = 11; paceCast(b, e, .5, 3, 1);
  assert.deepEqual([e.mem.enemyCast.speed, e.mem.enemyCast.for, e.mem.enemyCast.hit], [.5, 7, 3]);
  b.time = 13; paceCast(b, e, 1, 2);
  assert.deepEqual([e.mem.enemyCast.speed, e.mem.enemyCast.for, e.mem.enemyCast.hit], [1, 5, 3], 'the strike is past');
  endCast(e); paceCast(b, e, 1, 2); assert.equal(e.mem.enemyCast, null);
  riseAs(b, e, 's2', 'RebornP2', 5);
  assert.deepEqual([e.mem.enemyPhase, e.mem.enemyCast.rises, e.mem.enemyMoments.at(-1).name], ['s2', true, 'Reborn']);
  shotStrikes(b, e, { id: 3, shot: 'Ring' }, 1, 2); effectStops(e, 'once');
  assert.deepEqual(e.mem.enemyMoments.at(-1), { id: 3, shot: 'Ring', x: 1, y: 2, at: 13, nth: 2 }); assert.deepEqual(e.mem.enemyStops, ['once']);
});
