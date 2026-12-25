// SPDX-License-Identifier: GPL-3.0-or-later
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import mvp from '../data/arkpedia-mvp.json' with { type: 'json' };
import enemyClocks from '../data/arkpedia-enemy-attack-clocks.json' with { type: 'json' };
import enemyRecords from '../data/arkpedia-enemy-records.json' with { type: 'json' };
import {
  scaleAttackClock,
  validateEnemyAttackClock,
  validateEnemyAttackProfile,
  setEnemyAttackMode,
} from '../shared/arkpedia/enemy-attack-profile.js';
import { modelEntry } from '../shared/arkpedia/model-entry.js';
import { compileEnemyRuntimePlan } from '../shared/arkpedia/enemy-runtime-compiler.js';
import { StandardBattle } from '../server/sim/arkpedia.js';
import { defaultBuild } from '../shared/arkpedia/loadout.js';
import { attackStand } from '../server/sim/ai.js';
import { createEnemyRuntime } from '../server/sim/content/arkpedia-enemy-runtime.js';
import { ordinaryEnemyAttack } from '../server/sim/content/arkpedia-enemy-attack-clock.js';
import { ordinaryEnemyAttackSequence } from '../server/sim/content/arkpedia-enemy-attack-sequence.js';
import { projectileSingleAttack } from '../server/sim/content/arkpedia-enemy-projectiles.js';
import { installFeatureDispatch, attach } from '../server/sim/content/arkpedia-enemy-ability-runtime.js';
import { makeBattle, chessRec, enemyRec } from './helpers/battleHarness.js';
import { installFakePixi } from './render/fakepixi.js';

let fake, BattleActor;
before(async () => {
  fake = installFakePixi();
  ({ BattleActor } = await import('../public/arkpedia/battle-actor.js'));
});
after(() => fake.restore());

test('scaleAttackClock matches native playback scaling, authored unscaled clocks, preDelay and legacy attackAnim', () => {
  const nativeClock = { clip: 'Attack', duration: 1, releases: [0.4, 0.8], maxAnimScale: 1.1 };
  const exact = scaleAttackClock(nativeClock, 1);
  assert.deepEqual(exact.releases, [0.4, 0.8]);
  assert.equal(exact.duration, 1);
  assert.equal(exact.wind, 0.4);
  assert.equal(exact.rest, 0.6);

  const fast = scaleAttackClock(nativeClock, 0.5);
  assert.deepEqual(fast.releases, [0.2, 0.4]);
  assert.equal(fast.playbackScale, 2);

  const capped = scaleAttackClock(nativeClock, 3);
  assert.ok(Math.abs(capped.releases[0] - 0.44) < 1e-9);
  assert.ok(Math.abs(capped.releases[1] - 0.88) < 1e-9);

  const uncapped = scaleAttackClock({ ...nativeClock, maxAnimScale: -1 }, 2);
  assert.deepEqual(uncapped.releases, [0.8, 1.6]);
  assert.equal(uncapped.playbackScale, 0.5);

  const floored = scaleAttackClock(nativeClock, 0.01);
  assert.ok(Math.abs(floored.releases[0] - 0.04) < 1e-9);

  // Omitting maxAnimScale preserves authored timing regardless of attack interval.
  const authored = scaleAttackClock({ clip: 'Attack', duration: 1, releases: [0.4] }, 3);
  assert.deepEqual(authored.releases, [0.4]);
  assert.equal(authored.scale, 1);

  // preDelay shifts every release and total duration.
  const delayed = scaleAttackClock({ clip: 'Attack', duration: 1, releases: [0.3], maxAnimScale: 1, preDelay: 0.25 }, 1);
  assert.ok(Math.abs(delayed.wind - 0.55) < 1e-9);
  assert.ok(Math.abs(delayed.duration - 1.25) < 1e-9);

  // Legacy Stronghold { dur, hit } compresses when faster, never stretches.
  assert.deepEqual(
    { wind: scaleAttackClock({ dur: 2, hit: 1 }, 1).wind, rest: scaleAttackClock({ dur: 2, hit: 1 }, 1).rest },
    { wind: 0.5, rest: 0.5 },
  );
  assert.deepEqual(
    { wind: scaleAttackClock({ dur: 2, hit: 1 }, 4).wind, rest: scaleAttackClock({ dur: 2, hit: 1 }, 4).rest },
    { wind: 1, rest: 1 },
  );
});

test('validateEnemyAttackProfile rejects malformed, non-monotonic, unknown-field or invented parameters', () => {
  for (const badClock of [
    null,
    { clip: '', duration: 1, releases: [0.5] },
    { clip: 'Attack', duration: 0, releases: [0] },
    { clip: 'Attack', duration: 1, releases: [] },
    { clip: 'Attack', duration: 1, releases: [0.6, 0.4] },
    { clip: 'Attack', duration: 1, releases: [1.2] },
    { clip: 'Attack', duration: 1, releases: [0.5], maxAnimScale: 0 },
    { clip: 'Attack', duration: 1, releases: [0.5], maxAnimScale: -2 },
    { clip: 'Attack', duration: 1, releases: [0.5], maxAnimScale: 1, maxScale: 2 },
    { clip: 'Attack', duration: 1, releases: [0.5], extra: true },
  ]) {
    assert.throws(() => validateEnemyAttackClock(badClock), /Invalid enemy attack animation/);
  }
  for (const badProfile of [
    { unknownField: 1 },
    { dmgType: 'heal' },
    { initialMode: 0 },
    { modes: [], initialMode: 0 },
    { modes: [{ dmgType: 'phys' }], initialMode: 2 },
    { attack: { applyWay: 'ranged', projectile: { speed: 0 } } },
    { attack: { applyWay: 'ranged', projectile: { speed: 10, area: { kind: 'circle', radius: -1 } } } },
    { attack: { applyWay: 'ranged', projectile: { speed: 10, area: { kind: 'tiles', offsets: [{ row: 0, col: 0 }, { row: 0, col: 0 }] } } } },
    { attack: { applyWay: 'ranged', projectile: { speed: 10, element: { type: 'unknown', ratio: 1 } } } },
  ]) {
    assert.throws(() => validateEnemyAttackProfile(badProfile));
  }
});

test('verified default attack clocks cover Episode 0 basic enemies including Hound, Crossbowman and Heavy Defender', () => {
  assert.ok(Object.keys(enemyClocks.clocks).length >= 700);
  for (const [id, entry] of Object.entries(enemyClocks.clocks)) {
    for (const role of ['combat', 'attack']) {
      if (entry[role]) validateEnemyAttackClock(entry[role]);
    }
    assert.ok(entry.combat || entry.attack, `${id} has at least one clock`);
  }
  assert.equal(enemyClocks.clocks.enemy_1000_gopro.combat.clip, 'Attack');
  assert.ok(enemyClocks.clocks.enemy_1000_gopro.combat.releases[0] > 0);
  // Crossbowman carries distinct verified blocked (Combat) and ranged (Attack) clips.
  assert.equal(enemyClocks.clocks.enemy_1003_ncbow.combat.clip, 'Combat');
  assert.equal(enemyClocks.clocks.enemy_1003_ncbow.attack.clip, 'Attack');
  assert.equal(enemyClocks.clocks.enemy_1006_shield.combat.clip, 'Attack');
});

test('native enemy attacks emit atk at swing start with windup and clip, and release damage at the clip hit frame', () => {
  const b = new StandardBattle(mvp, { operators: [defaultBuild(mvp.operators.char_240_wyvern)] }, { nativeCombat: true });
  b.setViewport('fullscreen-workspace');
  b.addDp('arkpedia', 99);
  const op = b.deployOperator('char_240_wyvern', 2, 7, 'RIGHT');
  Object.assign(op.base, { maxHp: 100000, atk: 0, def: 0 }); op.markDirty(); op.hp = op.s.maxHp;

  const hound = b.spawnEnemy('enemy_1000_gopro', { pos: [2, 7] });
  const expectedWind = attackStand(hound).wind;
  assert.ok(Math.abs(expectedWind - 0.6) < 1e-6, `Hound windup should be 0.6s, got ${expectedWind}`);

  const atkEvents = [];
  const hits = [];
  b.on('damaged', c => { if (c.source === hound) hits.push({ t: b.time, amount: c.hpLoss }); });

  const start = b.time;
  while (hits.length === 0 && b.time < start + 3) {
    b.step();
    for (const ev of b.drainEvents()) {
      if (ev[0] === 'atk' && ev[1] === hound.id) atkEvents.push({ t: b.time, vis: ev[3], visual: ev[4] });
    }
  }
  assert.equal(atkEvents.length, 1, 'exactly one atk event emitted for the swing');
  assert.equal(hits.length, 1, 'damage released once');
  assert.equal(atkEvents[0].visual.animation, 'Attack');
  assert.ok(Math.abs(atkEvents[0].visual.windup - expectedWind) < 1e-6);
  // Swing start precedes damage release by the scaled wind-up duration.
  const actualDelay = hits[0].t - atkEvents[0].t;
  assert.ok(actualDelay >= expectedWind - 1e-6 && actualDelay <= expectedWind + b.dt + 1e-6,
    `hit landed ${actualDelay}s after atk event (expected ${expectedWind}s)`);
  assert.deepEqual(b.errors, []);
});

test('BattleActor synchronizes wind-up playback to enemy atk events including stretched native clips', () => {
  const entry = {
    anims: { idle: 'Idle', move: { loop: 'Move' }, attack: { loop: 'Attack' } },
    animations: { Idle: 1, Move: 1, Attack: 1, Combat: 1 },
    hits: { Attack: [0.5], Combat: [0.4] },
  };
  const skel = { animations: ['Idle', 'Move', 'Attack', 'Combat'].map(name => ({ name })) };
  const actor = new BattleActor(skel, entry);

  // Normal speed wind-up: starts at frame 0 and targets windup 0.5s.
  actor.attack(2, false, { windup: 0.5, animation: 'Attack', projectile: 'none' });
  assert.equal(actor.mode, 'attack');
  assert.equal(actor.current, 'Attack');
  assert.equal(actor.wound, true);
  assert.equal(actor.spine.state.tracks[0].trackTime, 0);

  // Stretched clip (maxAnimScale > 1, so windup 0.8s > natural hit 0.4s): still winds up from frame 0 at ts = 0.5!
  const stretched = new BattleActor(skel, entry);
  stretched.attack(2, false, { windup: 0.8, animation: 'Combat', projectile: 'none' });
  assert.equal(stretched.mode, 'attack');
  assert.equal(stretched.current, 'Combat');
  assert.equal(stretched.wound, true);
  assert.equal(stretched.spine.state.tracks[0].trackTime, 0);
  assert.ok(Math.abs(stretched.spine.state.tracks[0].timeScale - 0.5) < 1e-6);
  assert.ok(Math.abs(stretched.windUntil - 0.8) < 1e-6);

  actor.destroy();
  stretched.destroy();
});

test('stunning an enemy during wind-up cancels the pending release and deals zero damage', () => {
  const b = new StandardBattle(mvp, { operators: [defaultBuild(mvp.operators.char_240_wyvern)] }, { nativeCombat: true });
  b.setViewport('fullscreen-workspace');
  b.addDp('arkpedia', 99);
  const op = b.deployOperator('char_240_wyvern', 2, 7, 'RIGHT');
  Object.assign(op.base, { maxHp: 100000, atk: 0, def: 0 }); op.markDirty(); op.hp = op.s.maxHp;

  const hound = b.spawnEnemy('enemy_1000_gopro', { pos: [2, 7] });
  const hits = [];
  b.on('damaged', c => { if (c.source === hound) hits.push(b.time); });

  // Advance 0.2s into the 0.6s wind-up, then stun for 0.2s (recovery before 0.6s must not revive the cancelled swing).
  for (let i = 0; i < 6; i++) b.step();
  assert.ok(hound.mem._pendingAttack, 'swing is in wind-up');
  b.applyStatus(hound, 'stun', { duration: 0.2, source: op });
  b.step();
  assert.equal(hound.mem._pendingAttack, null, 'stun immediately clears pending swing');

  // Step past the original 0.6s mark (to 0.9s); cooldown is 1.4s so still zero hits.
  for (let i = 0; i < 24; i++) b.step();
  assert.equal(hits.length, 0, 'cancelled swing never delivers damage');
  assert.deepEqual(b.errors, []);
});

test('Crossbowman automatically switches between ranged Attack clip and blocked Combat clip in native combat', () => {
  const b = new StandardBattle(mvp, { operators: [defaultBuild(mvp.operators.char_240_wyvern)] }, { nativeCombat: true });
  b.setViewport('fullscreen-workspace');
  b.addDp('arkpedia', 99);
  const op = b.deployOperator('char_240_wyvern', 2, 7, 'RIGHT');
  Object.assign(op.base, { maxHp: 1e6, atk: 0, def: 0, blockCnt: 3 }); op.markDirty(); op.hp = op.s.maxHp;

  const bowDef = {
    ...enemyRec({ key: 'enemy_1003_ncbow', hp: 5000, atk: 200, range: 2.5, bat: 2.0, speed: 0 }),
    applyWay: 'RANGED',
  };

  // Unblocked at distance 2: uses ranged Attack clip (hit 0.533s).
  const ranged = b.spawnEnemy('enemy_1003_ncbow', { pos: [2, 9], def: bowDef });
  assert.ok(Math.abs(attackStand(ranged).wind - 0.533) < 1e-6);
  b.step();
  const clips = b.drainEvents().filter(ev => ev[0] === 'atk' && ev[1] === ranged.id).map(ev => ev[4].animation);
  assert.deepEqual(clips, ['Attack']);

  // Blocked on the operator's tile: uses melee Combat clip (hit 0.5s).
  const blocked = b.spawnEnemy('enemy_1003_ncbow', { pos: [2, 7], def: bowDef });
  b._checkBlock(blocked);
  assert.equal(blocked.blockedBy, op);
  assert.ok(Math.abs(attackStand(blocked).wind - 0.5) < 1e-6);
  b.step();
  const blockedClips = b.drainEvents().filter(ev => ev[0] === 'atk' && ev[1] === blocked.id).map(ev => ev[4].animation);
  assert.deepEqual(blockedClips, ['Combat']);
  assert.deepEqual(b.errors, []);
});

test('data-only multi-hit ordinary enemy delivers all releases, respects slowDownRate and cancels remaining hits on stun', () => {
  const g = chessRec({ id: 'mh_guard', stats: { maxHp: 1e6, atk: 0, def: 0, blockCnt: 5 }, skill: null });
  const multiEnemy = {
    ...enemyRec({ key: 'enemy_data_multihit', hp: 5000, atk: 100, bat: 2.0, speed: 0 }),
    attackProfile: {
      combat: {
        clock: { clip: 'Attack', duration: 1.0, releases: [0.3, 0.7], maxAnimScale: 1 },
        dmgType: 'phys',
        damageScale: 0.8,
      },
    },
  };
  const h = makeBattle({
    content: 'none', autoFinish: false,
    defs: { enemies: { enemy_data_multihit: multiEnemy }, chess: { [g.chessId]: g } },
    units: [{ chessId: g.chessId, row: 10, col: 6 }],
    kits: { [g.chessId]: () => ({ trait: { noAttack: true } }) },
  });
  h.b.start();
  const e = h.b.spawnEnemy('enemy_data_multihit', { pos: [10, 6] });
  const hits = [];
  h.b.on('damaged', c => { if (c.source === e) hits.push({ t: h.b.time, loss: c.hpLoss, attackId: c.dmg.attackId }); });

  h.run(1.2);
  assert.equal(hits.length, 2, 'both hits land in one swing');
  assert.equal(hits[0].loss, 80);
  assert.equal(hits[1].loss, 80);
  assert.equal(hits[0].attackId, hits[1].attackId, 'both hits share one attackId');
  assert.ok(Math.abs(hits[1].t - hits[0].t - 0.4) <= h.b.dt + 1e-6, 'spacing matches 0.7 - 0.3 = 0.4s');
  assert.equal(Object.isFrozen(e.def), true, 'e.def remains frozen and unmutated');

  // Wait until the next swing starts, let the first hit land, then stun before the second hit.
  h.runUntil(() => hits.length === 3, 2);
  h.b.applyStatus(e, 'stun', { duration: 0.3 });
  h.run(0.6);
  assert.equal(hits.length, 3, 'stun between releases cancels the second hit');

  // Verify slowDownMul slows down release timing (0.5x -> releases at 0.6s and 1.4s).
  h.b.addBuff(e, { key: 'slow', persist: true, mods: { slowDownMul: 0.5 } });
  const beforeSlow = hits.length;
  h.runUntil(() => hits.length === beforeSlow + 2, 4);
  const slowSpacing = hits[beforeSlow + 1].t - hits[beforeSlow].t;
  assert.ok(Math.abs(slowSpacing - 0.8) <= h.b.dt * 2, `expected ~0.8s under 0.5x slowdown, got ${slowSpacing}`);
  assert.deepEqual(h.b.errors, []);
});

test('data-only dual-mode enemy switches between ranged AoE Arts projectile and melee Physical strike without mutating e.def', () => {
  const g1 = chessRec({ id: 'dm_g1', stats: { maxHp: 1e6, atk: 0, def: 0, res: 0, blockCnt: 3 }, skill: null });
  const g2 = chessRec({ id: 'dm_g2', stats: { maxHp: 1e6, atk: 0, def: 0, res: 0, blockCnt: 3 }, skill: null });
  const dualEnemy = {
    ...enemyRec({ key: 'enemy_data_dual', hp: 5000, atk: 100, range: 3.0, bat: 2.0, speed: 0 }),
    applyWay: 'RANGED',
    attackProfile: {
      combat: {
        clock: { clip: 'Combat', duration: 1.0, releases: [0.4], maxAnimScale: 1 },
        applyWay: 'melee',
        dmgType: 'phys',
        damageScale: 1.5,
      },
      attack: {
        clock: { clip: 'Attack', duration: 1.2, releases: [0.5], maxAnimScale: 1 },
        applyWay: 'ranged',
        dmgType: 'arts',
        damageScale: 0.5,
        noAir: true,
        projectile: {
          speed: 6,
          lifetime: 5,
          visual: 'lob',
          minDistance: 0,
          area: { kind: 'circle', radius: 1.2 },
          element: { type: 'burn', ratio: 0.5 },
        },
      },
    },
  };
  const h = makeBattle({
    content: 'none', autoFinish: false,
    defs: { enemies: { enemy_data_dual: dualEnemy }, chess: { [g1.chessId]: g1, [g2.chessId]: g2 } },
    units: [
      { chessId: g1.chessId, row: 10, col: 6 },
      { chessId: g2.chessId, row: 10, col: 7 },
    ],
    kits: {
      [g1.chessId]: () => ({ trait: { noAttack: true } }),
      [g2.chessId]: () => ({ trait: { noAttack: true } }),
    },
  });
  h.b.start();

  // Unblocked at (10, 9): fires slow Arts circle splash projectile hitting both g2 (at 7) and g1 (at 6, dist 1.0 <= 1.2) + burn buildup!
  const ranged = h.b.spawnEnemy('enemy_data_dual', { pos: [10, 9] });
  const rangedHits = [];
  h.b.on('damaged', c => { if (c.source === ranged) rangedHits.push({ target: c.target.defId, type: c.dmg.type, loss: c.hpLoss }); });
  h.run(1.5);
  const artsHits = rangedHits.filter(x => x.type === 'arts');
  assert.equal(artsHits.length, 2, 'ranged circle projectile splashes both nearby allies');
  assert.ok(artsHits.every(x => x.loss === 50), 'ranged damageScale 0.5 applies');
  assert.ok(h.b.allyUnits.every(u => u.elem.burn > 0), 'projectile element payload applies burn gauge');
  assert.equal(Object.isFrozen(ranged.def), true);

  // Blocked on g1's tile: switches to Combat melee Physical hit at 1.5x ATK on blocker only, no splash!
  const blocked = h.b.spawnEnemy('enemy_data_dual', { pos: [10, 6] });
  h.b._checkBlock(blocked);
  assert.equal(blocked.blockedBy?.defId, 'dm_g1');
  const meleeHits = [];
  h.b.on('damaged', c => { if (c.source === blocked) meleeHits.push({ target: c.target.defId, type: c.dmg.type, loss: c.hpLoss }); });
  h.run(0.7);
  assert.equal(meleeHits.length, 1);
  assert.deepEqual(meleeHits[0], { target: 'dm_g1', type: 'phys', loss: 150 });
  assert.equal(Object.isFrozen(blocked.def), true);
  assert.deepEqual(h.b.errors, []);
});

test('ordinaryEnemyAttack runtime factory works via ENEMY_RUNTIME_INDEX with multi-mode switching and zero custom JS', async () => {
  const runtime = createEnemyRuntime();
  const plan = {
    schemaVersion: 1,
    properties: {},
    entries: [{
      id: 'native:ordinaryAttack',
      ability: {
        kind: 'ordinaryEnemyAttack',
        params: {
          initialMode: 0,
          modes: [
            {
              clock: { clip: 'Attack', duration: 1.0, releases: [0.3], maxAnimScale: 1 },
              applyWay: 'ranged',
              dmgType: 'phys',
              globalRange: false,
              interruptOnDetach: true,
              projectile: { speed: 12, lifetime: 5 },
            },
            {
              clock: { clip: 'Attack_2', duration: 1.2, releases: [0.4], maxAnimScale: 1 },
              applyWay: 'ranged',
              dmgType: 'arts',
              damageScale: 2,
              globalRange: true,
              projectile: { speed: 12, lifetime: 5 },
            },
          ],
        },
      },
    }],
  };
  const rec = {
    ...enemyRec({ key: 'enemy_runtime_modes', hp: 5000, atk: 100, range: 2.0, bat: 1.5, speed: 0 }),
    applyWay: 'RANGED',
    runtimeFeatures: plan,
  };
  await runtime.prepare({ enemy_runtime_modes: rec });
  runtime.assertPrepared({ enemy_runtime_modes: rec });

  const g = chessRec({ id: 'rm_guard', stats: { maxHp: 1e6, atk: 0, def: 0, res: 0, blockCnt: 3 }, skill: null });
  const h = makeBattle({
    content: 'none', autoFinish: false,
    defs: { enemies: { enemy_runtime_modes: rec }, chess: { [g.chessId]: g } },
    units: [{ chessId: g.chessId, row: 10, col: 2 }],
    kits: { [g.chessId]: () => ({ trait: { noAttack: true } }) },
    setup: b => {
      installFeatureDispatch(b);
      b.on('enemySpawn', ({ enemy }) => runtime.apply(b, enemy));
    },
  });
  h.b.start();

  // Distance 6 > range 2: mode 0 (local range) cannot reach.
  const e = h.b.spawnEnemy('enemy_runtime_modes', { pos: [10, 8] });
  const hits = [];
  h.b.on('damaged', c => { if (c.source === e) hits.push({ type: c.dmg.type, loss: c.hpLoss }); });
  h.run(1.0);
  assert.equal(hits.length, 0, 'mode 0 respects local range');

  // Switch cleanly to mode 1 (globalRange Arts 2x): now strikes from across the map!
  setEnemyAttackMode(e, 1);
  h.run(1.2);
  assert.equal(hits.length, 1);
  assert.deepEqual(hits[0], { type: 'arts', loss: 200 });
  assert.equal(Object.isFrozen(e.def), true);

  // Also verify attach() with ordinaryEnemyAttack works directly in harness tests.
  const e2 = h.b.spawnEnemy('enemy_runtime_modes', { pos: [10, 8] });
  attach(h.b, e2, [ordinaryEnemyAttack({
    attack: { clock: { clip: 'Attack', duration: 1, releases: [0.2], maxAnimScale: 1 }, applyWay: 'ranged', attackMoves: true, projectile: { speed: 12, lifetime: 5 } },
  })]);
  assert.deepEqual(attackStand(e2), { wind: 0, rest: 0 }, 'attackMoves mode does not stand still');
  assert.deepEqual(h.b.errors, []);
});

test('BattleActor honors playbackScale for SD-fallback models without inline hits, slowdown, string visuals, and back-to-back swings', () => {
  // Real mvp modelEntry for Hound and Originium Slug β have no inline `hits`: playbackScale keeps real hit frames exact.
  for (const [id, iv] of [['enemy_1000_gopro', 1.4], ['enemy_1021_bslime', 2.5]]) {
    const me = modelEntry(mvp.sd, `enemy/${id}/default/default`);
    assert.equal(me.hits, undefined, `${id} exercises SD-fallback entry without inline hits`);
    const c = enemyClocks.clocks[id].combat;
    const skel = {
      animations: [{ name: 'Idle', duration: 1 }, { name: c.clip, duration: c.duration }],
      findAnimation(name) { return this.animations.find(a => a.name === name); },
    };
    const actor = new BattleActor(skel, me);
    actor.attack(iv, false, { windup: c.hit, animation: c.clip, playbackScale: 1, projectile: 'none' });
    const track = actor.spine.state.tracks[0];
    assert.equal(track.trackTime, 0, `${id} starts at frame 0`);
    assert.equal(track.timeScale, 1, `${id} plays at exact native playbackScale`);
    assert.ok(Math.abs((c.hit - track.trackTime) / track.timeScale - c.hit) < 1e-6, `${id} real hit lands on windup`);

    // Mid-swing slowDownRate change rescales active track and remaining deadline cleanly.
    actor.update(0.1);
    actor.setAttackSpeedScale(0.5);
    assert.ok(Math.abs(actor.spine.state.tracks[0].timeScale - 0.5) < 1e-6);
    assert.ok(Math.abs(actor.windUntil - (0.1 + (c.hit - 0.1) * 2)) < 1e-6);
    actor.destroy();
  }

  // Same-tick multi-target deduplicates, while a new swing at exact clock === attackUntil starts cleanly.
  const entry = { anims: { idle: 'Idle', attack: { loop: 'Attack' } }, animations: { Idle: 1, Attack: 1, Attack_2: 1 }, hits: { Attack: [0.5] } };
  const skel = { animations: ['Idle', 'Attack', 'Attack_2'].map(name => ({ name, duration: 1 })) };
  const actor = new BattleActor(skel, entry);
  actor.attack(1, false, { windup: 0.5, animation: 'Attack', playbackScale: 1, projectile: 'none' });
  const firstTrack = actor.spine.state.tracks[0];
  actor.attack(1, false, { windup: 0.5, animation: 'Attack', playbackScale: 1, projectile: 'none' });
  assert.equal(actor.spine.state.tracks[0], firstTrack, 'same-tick multi-target shares one swing');
  actor.update(1.0);
  assert.equal(actor.clock, actor.attackUntil);
  actor.attack(1, false, { windup: 0.5, animation: 'Attack', playbackScale: 1, projectile: 'none' });
  assert.notEqual(actor.spine.state.tracks[0], firstTrack, 'back-to-back swing at clock === attackUntil is not dropped');
  actor.destroy();

  // Bare string visual on untimed/deferred atk events still selects the clip.
  const strActor = new BattleActor(skel, entry);
  strActor.attack(1.5, false, 'Attack_2');
  assert.equal(strActor.current, 'Attack_2');
  strActor.destroy();
});

test('mode-aware radius, dual-mode blocker-only targeting without noAir, initial globalRange, and mode overrides work cleanly', () => {
  const g1 = chessRec({ id: 'ma_g1', stats: { maxHp: 1e6, atk: 0, def: 0, blockCnt: 3 }, skill: null });
  const g2 = chessRec({ id: 'ma_g2', stats: { maxHp: 1e6, atk: 0, def: 0, blockCnt: 3 }, skill: null });

  // 1) RANGED dual-mode enemy WITHOUT noAir/groundOnly and maxTargets: 2 must hit ONLY its blocker while blocked.
  const dualNoFilter = {
    ...enemyRec({ key: 'e_dual_nofilter', hp: 5000, atk: 100, range: 3, bat: 2, speed: 0 }),
    applyWay: 'RANGED',
    attackProfile: {
      combat: { clock: { clip: 'Combat', duration: 1, releases: [0.2], maxAnimScale: 1 }, applyWay: 'melee', dmgType: 'phys', maxTargets: 2 },
      attack: { clock: { clip: 'Attack', duration: 1, releases: [0.2], maxAnimScale: 1 }, applyWay: 'ranged', dmgType: 'arts', projectile: { speed: 12 } },
    },
  };
  // 2) MELEE-base enemy with ranged attack mode must attack unblocked targets within rangeRadius.
  const meleeBaseRanged = {
    ...enemyRec({ key: 'e_melee_ranged', hp: 5000, atk: 100, range: 3, bat: 1, speed: 0 }),
    applyWay: 'MELEE',
    attackProfile: {
      attack: { clock: { clip: 'Attack', duration: 1, releases: [0.2], maxAnimScale: 1 }, applyWay: 'ranged', projectile: { speed: 15 } },
    },
  };
  // 3) initialMode: 0 with globalRange: true works immediately at spawn and resets when switching to a mode omitting globalRange.
  const initGlobal = {
    ...enemyRec({ key: 'e_init_global', hp: 5000, atk: 100, range: 1, bat: 1, speed: 0 }),
    applyWay: 'RANGED',
    attackProfile: {
      attackMoves: true,
      strikeInReach: true,
      initialMode: 0,
      modes: [
        { clock: { clip: 'Attack', duration: 1, releases: [0.2], maxAnimScale: 1 }, applyWay: 'ranged', globalRange: true, attackMoves: false, strikeInReach: false, projectile: { speed: 20 } },
        { clock: { clip: 'Attack', duration: 1, releases: [0.2], maxAnimScale: 1 }, applyWay: 'ranged', projectile: { speed: 20 } },
      ],
    },
  };

  const h = makeBattle({
    content: 'none', autoFinish: false,
    defs: {
      enemies: { e_dual_nofilter: dualNoFilter, e_melee_ranged: meleeBaseRanged, e_init_global: initGlobal },
      chess: { [g1.chessId]: g1, [g2.chessId]: g2 },
    },
    units: [
      { chessId: g1.chessId, row: 10, col: 6 },
      { chessId: g2.chessId, row: 10, col: 8 },
    ],
    kits: { [g1.chessId]: () => ({ trait: { noAttack: true } }), [g2.chessId]: () => ({ trait: { noAttack: true } }) },
  });
  h.b.start();

  const eDual = h.b.spawnEnemy('e_dual_nofilter', { pos: [10, 6] });
  h.b._checkBlock(eDual);
  assert.equal(eDual.blockedBy?.defId, 'ma_g1');
  const dualHits = [];
  h.b.on('damaged', c => { if (c.source === eDual) dualHits.push(c.target.defId); });

  const eMeleeRanged = h.b.spawnEnemy('e_melee_ranged', { pos: [10, 10] });
  const mrHits = [];
  h.b.on('damaged', c => { if (c.source === eMeleeRanged) mrHits.push(c.target.defId); });

  const eGlob = h.b.spawnEnemy('e_init_global', { pos: [10, 14] });
  assert.equal(eGlob.profile.globalRange, true, 'initial mode globalRange applied on spawn');
  assert.ok(attackStand(eGlob).wind > 0, 'mode attackMoves: false overrides profile default true');
  const globHits = [];
  h.b.on('damaged', c => { if (c.source === eGlob) globHits.push(c.target.defId); });

  h.run(1.0);
  assert.deepEqual(dualHits, ['ma_g1'], 'blocked dual-mode melee hits only its blocker, never remote allies');
  assert.ok(mrHits.length >= 1, 'MELEE-base enemy with ranged attackProfile attacks at range');
  assert.ok(globHits.length >= 1, 'initialMode globalRange: true hits across the map at spawn');

  setEnemyAttackMode(eGlob, 1);
  assert.equal(eGlob.profile.globalRange, false, 'switching to a mode without globalRange resets it');
  assert.deepEqual(attackStand(eGlob), { wind: 0, rest: 0 }, 'mode 1 inherits profile attackMoves: true');
  const beforeSwitch = globHits.length;
  h.run(1.5);
  assert.equal(globHits.length, beforeSwitch, 'mode 1 no longer reaches across the map');
  assert.deepEqual(h.b.errors, []);
});

test('pending swings preserve cadence for long unscaled clips, clear atkStandUntil on epoch/disarm cancel, preserve close-range element and tags, and keep sequence preDelay', () => {
  const g = chessRec({ id: 'lc_g', stats: { maxHp: 1e6, atk: 0, def: 0, res: 0, blockCnt: 0 }, skill: null });
  const unscaled = {
    ...enemyRec({ key: 'e_unscaled', hp: 5000, atk: 100, bat: 1.0, speed: 0 }),
    attackProfile: { combat: { clock: { clip: 'Attack', duration: 2.0, releases: [0.3] } } },
  };
  const cancelStand = {
    ...enemyRec({ key: 'e_cancel_stand', hp: 5000, atk: 100, range: 3, bat: 2.0, speed: 1 }),
    applyWay: 'RANGED',
    attackProfile: { attack: { clock: { clip: 'Attack', duration: 2.0, releases: [1.0], maxAnimScale: 1 }, applyWay: 'ranged', projectile: { speed: 10 } } },
  };
  const closeElem = {
    ...enemyRec({ key: 'e_close_elem', hp: 5000, atk: 100, range: 3, bat: 2.0, speed: 0 }),
    applyWay: 'RANGED',
    attackProfile: { attack: { clock: { clip: 'Attack', duration: 1, releases: [0.2], maxAnimScale: 1 }, applyWay: 'ranged', projectile: { speed: 10, minDistance: 0, element: { type: 'burn', ratio: 0.5 } } } },
  };
  const directElem = {
    ...enemyRec({ key: 'e_direct_elem', hp: 5000, atk: 100, range: 3, bat: 2.0, speed: 0 }),
    applyWay: 'RANGED',
    attackProfile: { attack: { clock: { clip: 'Attack', duration: 1, releases: [0.2], maxAnimScale: 1 }, applyWay: 'ranged', projectile: { speed: 10, minDistance: 1.0, element: { type: 'burn', ratio: 0.5 } } } },
  };
  const plainShot = { ...enemyRec({ key: 'e_plain_shot', hp: 5000, atk: 100, range: 3, bat: 2.0, speed: 0 }), applyWay: 'RANGED' };
  const seqPreDelay = enemyRec({ key: 'e_seq_predelay', hp: 5000, atk: 100, bat: 2.0, speed: 0 });
  const gBlock = chessRec({ id: 'lc_gb', stats: { maxHp: 1e6, atk: 0, def: 0, res: 0, blockCnt: 5 }, skill: null });

  const h = makeBattle({
    content: 'none', autoFinish: false,
    defs: {
      enemies: { e_unscaled: unscaled, e_cancel_stand: cancelStand, e_close_elem: closeElem, e_direct_elem: directElem, e_plain_shot: plainShot, e_seq_predelay: seqPreDelay },
      chess: { [g.chessId]: g, [gBlock.chessId]: gBlock },
    },
    units: [
      { chessId: g.chessId, row: 10, col: 6 },
      { chessId: gBlock.chessId, row: 10, col: 5 },
    ],
    kits: { [g.chessId]: () => ({ trait: { noAttack: true } }), [gBlock.chessId]: () => ({ trait: { noAttack: true } }) },
    setup: installFeatureDispatch,
  });
  h.b.start();

  // 1) Authored unscaled clip (duration 2.0 > bat 1.0) still fires at 1.0s cadence once releases complete.
  const eUn = h.b.spawnEnemy('e_unscaled', { pos: [10, 5] });
  const unTimes = [];
  h.b.on('damaged', c => { if (c.source === eUn) unTimes.push(h.b.time); });

  // 2) Epoch-only cancellation clears atkStandUntil.
  const eCan = h.b.spawnEnemy('e_cancel_stand', { pos: [10, 8] });

  // 3) Distance 0 with minDistance: 0 and direct fallback (dist <= minDistance) both deliver element buildup.
  const eClose = h.b.spawnEnemy('e_close_elem', { pos: [10, 6] });
  const eDirect = h.b.spawnEnemy('e_direct_elem', { pos: [10, 6.5] });
  const elemHits = new Set();
  h.b.on('damaged', c => {
    if ((c.source === eClose || c.source === eDirect) && c.dmg.type === 'element') elemHits.add(c.source);
  });

  // 4) Plain projectileSingleAttack retains tags: ['enemyProjectile'].
  const ePlain = h.b.spawnEnemy('e_plain_shot', { pos: [10, 8] });
  attach(h.b, ePlain, [projectileSingleAttack({ speed: 10, lifetime: 5, type: 'phys' })]);
  const plainTags = [];
  h.b.on('damaged', c => { if (c.source === ePlain) plainTags.push([...(c.dmg.tags ?? [])]); });

  // 5) ordinaryEnemyAttackSequence respects preDelay when scale === 1.
  const eSeq = h.b.spawnEnemy('e_seq_predelay', { pos: [10, 5] });
  const seqHitTimes = [];
  attach(h.b, eSeq, [ordinaryEnemyAttackSequence(
    () => ({ clip: 'Attack', duration: 1.0, releases: [0.3], preDelay: 0.4 }),
    (b, e, u) => { seqHitTimes.push(b.time); b.dealDamage(e, u, { amount: e.s.atk, type: 'phys', isAttack: true }); },
  )]);

  h.step(); // tick 1 starts swings
  assert.ok(eCan.mem._pendingAttack && eCan.atkStandUntil > h.b.time);
  eCan.attackControlEpoch++;
  h.step();
  assert.equal(eCan.mem._pendingAttack, null);
  assert.equal(eCan.atkStandUntil, -Infinity, 'epoch cancellation clears atkStandUntil');

  h.run(2.6);
  assert.ok(unTimes.length >= 3, `expected >= 3 hits in 2.6s at bat=1.0, got ${unTimes.length}`);
  assert.ok(Math.abs(unTimes[1] - unTimes[0] - 1.0) <= h.b.dt * 2, `hit spacing ${unTimes[1] - unTimes[0]} matches bat 1.0`);
  assert.ok(elemHits.has(eClose), 'minDistance: 0 at distance 0 launches projectile with element');
  assert.ok(elemHits.has(eDirect), 'hitDirect fallback preserves projectile element');
  assert.ok(plainTags.length >= 1 && plainTags[0].includes('enemyProjectile'), 'projectileSingleAttack retains enemyProjectile tag');
  assert.ok(seqHitTimes.length >= 1 && seqHitTimes[0] >= 0.7 - 1e-6, `sequence preDelay 0.4 + 0.3 = 0.7s, got ${seqHitTimes[0]}`);
  assert.deepEqual(h.b.errors, []);
});

test('migrated real enemies (Burn Slugs, Mortar Gunners, Matterllurgists, Abandoned) compile cleanly without mutating e.def', () => {
  for (const id of ['enemy_1305_mhslim', 'enemy_1305_mhslim_2', 'enemy_1024_mortar', 'enemy_1024_mortar_2', 'enemy_1090_mdsnpr', 'enemy_1090_mdsnpr_2']) {
    const plan = compileEnemyRuntimePlan(enemyRecords.enemies[id].levels[0]);
    assert.ok(plan.entries.some(e => e.ability?.kind === 'ordinaryEnemyAttack'), `${id} uses ordinaryEnemyAttack`);
  }
  // Abandoned keeps frozen e.def and switches Combat/Attack clips via attackProfile without per-tick cloning.
  const abRec = structuredClone(enemyRecords.enemies.enemy_1440_dselec.levels[0]);
  const g = chessRec({ id: 'ab_guard', stats: { maxHp: 1e6, atk: 0, def: 0, res: 0, blockCnt: 2 }, skill: null });
  const h = makeBattle({
    content: 'none', autoFinish: false,
    defs: { enemies: { enemy_1440_dselec: abRec }, chess: { [g.chessId]: g } },
    units: [{ chessId: g.chessId, row: 10, col: 6 }],
    kits: { [g.chessId]: () => ({ trait: { noAttack: true } }) },
    setup: installFeatureDispatch,
  });
  h.b.start();
  const ab = h.b.spawnEnemy('enemy_1440_dselec', { pos: [10, 7] });
  const defRef = ab.def;
  assert.equal(Object.isFrozen(defRef), true);
  h.run(0.2);
  assert.equal(ab.def, defRef, 'e.def is never cloned during ticks');
  assert.deepEqual(h.b.errors, []);

  const sha = path => createHash('sha256').update(readFileSync(new URL(path, import.meta.url))).digest('hex');
  assert.equal(enemyClocks.schemaVersion, 2);
  assert.equal(enemyClocks.prefabs.sha256, sha('../data/arkpedia-enemy-clock-source.json'));
  assert.equal(enemyClocks.models.sha256, sha('../data/arkpedia-mvp.json'));
});

test('ranged enemies with e.profile.noProjectile wind up and strike directly without spawning a projectile', () => {
  const g = chessRec({ id: 'np_guard', stats: { maxHp: 1e6, atk: 0, def: 0, blockCnt: 3 }, skill: null });
  const rec = {
    ...enemyRec({ key: 'enemy_no_proj', hp: 5000, atk: 120, range: 3.0, bat: 2.0, speed: 0 }),
    applyWay: 'RANGED',
    attackProfile: {
      attack: {
        clock: { clip: 'Attack', duration: 1.0, releases: [0.4], maxAnimScale: 1 },
        applyWay: 'ranged',
        dmgType: 'phys',
      },
    },
  };
  const h = makeBattle({
    content: 'none', autoFinish: false,
    defs: { enemies: { enemy_no_proj: rec }, chess: { [g.chessId]: g } },
    units: [{ chessId: g.chessId, row: 10, col: 6 }],
    kits: { [g.chessId]: () => ({ trait: { noAttack: true } }) },
  });
  h.b.start();
  const e = h.b.spawnEnemy('enemy_no_proj', { pos: [10, 8] });
  e.profile.noProjectile = true;

  const atkEvents = [];
  const hits = [];
  let maxProjectiles = 0;
  h.b.on('damaged', c => { if (c.source === e) hits.push({ t: h.b.time, loss: c.hpLoss }); });

  for (let i = 0; i < 30; i++) {
    const t = h.b.time;
    h.b.step();
    maxProjectiles = Math.max(maxProjectiles, h.b.projectiles.list.length);
    for (const ev of h.b.drainEvents()) {
      if (ev[0] === 'atk' && ev[1] === e.id) atkEvents.push({ t, vis: ev[3], visual: ev[4] });
    }
  }
  assert.equal(atkEvents.length, 1);
  assert.equal(atkEvents[0].vis, 'none');
  assert.equal(atkEvents[0].visual.projectile, 'none');
  assert.equal(maxProjectiles, 0, 'noProjectile enemy never spawns a projectile');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].loss, 120);
  const delay = hits[0].t - atkEvents[0].t;
  assert.ok(delay >= 0.4 - 1e-6 && delay <= 0.4 + h.b.dt + 1e-6, `hit landed after windup (${delay}s)`);
  assert.deepEqual(h.b.errors, []);
});
