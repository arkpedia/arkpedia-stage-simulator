// SPDX-License-Identifier: GPL-3.0-or-later
// Lone Trail gravity (docs/STAGE-GRAVITY-REVIEW.md): the trap_121_gractrl review and compile, the Gravity Switches,
// the auras, and Planetary Debris (enemy_1334_ristar).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import source from '../data/arkpedia-gravity-source.json' with { type: 'json' };
import records from '../data/arkpedia-enemy-records.json' with { type: 'json' };
import { gravityNativeReviewed, compileGravity, gravityValues } from '../shared/arkpedia/stage-gravity.js';
import { ristarNative, ristarParams, crossroadsRistarReviewed } from '../shared/arkpedia/enemy-ristar-features.js';
import { ristar } from '../server/sim/content/arkpedia-enemy-ristar.js';
import { moveDirection } from '../server/sim/content/arkpedia-stage-gravity.js';
import { loadContentContext, planStage } from '../tools/arkpedia/content-inventory.mjs';
import { readOriginalLevel } from '../tools/arkpedia/original-level.mjs';

const part = (n, key, id) => n.prefabs[key].components.find(c => c.pathId === id).data;

test('the pinned gravity evidence is reviewed; a changed field is refused', () => {
  assert.equal(gravityNativeReviewed(), true);
  const changes = [
    n => { part(n, 'sktok_gractrl', '7689240782018069482')._buffs[0].blackboard[3].value = 3; },
    n => { part(n, 'sktok_gractrl', '4231694893754958826')._targetOptions.targetSide = 2; },
    n => { part(n, 'sktok_gractrl', '4044437094070961130')._buffs[0].triggerInterval = 1; },
    n => { n.skill.levels[0].blackboard.find(b => b.key === 'gractrl_s_ally[equal].attack_speed').value = 30; },
    n => { n.templates.trap_gractrl_shake.eventToActions = {}; },
  ];
  for (const change of changes) { const n = structuredClone(source); change(n); assert.equal(gravityNativeReviewed(n), false); }
  const v = gravityValues(1);
  assert.deepEqual([v.allyAspd.equal, v.allyAspd.opposite, v.moveSpeed.equal, v.moveSpeed.opposite, v.ristar.equal, v.ristar.opposite],
    [25, -25, 1.2, 0.6, 2, 0.9]);
  assert.deepEqual(gravityValues(2).ristar, { equal: 0.9, opposite: 1.5 });
  // cw-s-3-b's controller retunes the operator aura; only numeric keys the skill already has may change.
  const ally = [{ key: 'gractrl_s_ally[equal].attack_speed', value: 60, valueStr: null }, { key: 'gractrl_s_ally[opposite].attack_speed', value: -60, valueStr: null }];
  assert.deepEqual(gravityValues(1, source, ally).allyAspd, { equal: 60, opposite: -60 });
  assert.throws(() => gravityValues(1, source, [{ key: 'gractrl_s_ally[equal].unknown', value: 1 }]), /Unsupported gravity controller blackboard/);
  assert.throws(() => gravityValues(1, source, [ally[0], ally[0]]), /Unsupported gravity controller blackboard/);
});

test('Planetary Debris is reviewed for its records; a changed prefab is refused', () => {
  const levels = records.enemies.enemy_1334_ristar.levels;
  for (const r of Object.values(levels)) assert.equal(ristarNative(r), true);
  const p = ristarParams(levels[0]);
  assert.deepEqual([p.enemy.damage, p.enemy.scale, p.enemy.force, p.ally.damage, p.ally.scale, p.maxHit, p.antiDuration], [3000, 2.1, 1, 3000, 1, 20, 0]);
  // Levels 1 and 2 are read over level 0. CW-P's level 2 (wiki: 40 % of 3000 on operators, 320 % on enemies).
  const lv2 = ristarParams(levels[2]);
  assert.deepEqual([lv2.enemy.damage, lv2.enemy.scale, lv2.enemy.force, lv2.enemy.stun, lv2.ally.damage, lv2.ally.scale, lv2.maxHit, lv2.antiDuration],
    [3000, 3.2, 3, 2, 3000, .4, 10, 2.5]);
  const { star: s1, ...lv1 } = ristarParams(levels[1]), { star: s0, ...lv0 } = p;
  assert.deepEqual(lv1, lv0, 'level 1 retunes only the Star Rings');
  assert.notDeepEqual(s1, s0);
  // A sparse level listing keys outside its reviewed set, or a changed level-0 value, is refused.
  assert.equal(ristarNative({ ...levels[1], talents: { ...levels[1].talents, bb: { ...levels[1].talents.bb, 'HitEnemy.force': 9 } } }), false);
  assert.equal(ristarNative({ ...levels[0], talents: { ...levels[0].talents, bb: { ...levels[0].talents.bb, 'HitEnemy.enemy_damage': 2000 } } }), false);
  assert.throws(() => ristar({ ...p, radius: 1 }));
  const changes = [
    n => { part(n, 'enemy_1334_ristar', '-6290370817222591800').m_Radius = 1; },
    n => { part(n, 'enemy_1334_ristar', '-2655322194998740280')._cooldown = 1; },
    n => { part(n, 'enemy_1334_ristar', '30244696607537864')._buffs[0].blackboard[1].value = 2; },
    n => { n.templates.enemy_ristar_knockback.eventToActions.ON_BUFF_START[0]._conditionNode.$type = 'Torappu.Battle.Action.Nodes+AlwaysNext, Assembly-CSharp'; },
    // Star Rings: RistarBoom's pre-delay, CloseAura's range, the boss buff's block volume.
    n => { part(n, 'enemy_1334_ristar', '4740349649431935688')._preDelay = 3; },
    n => { part(n, 'enemy_1334_ristar', '4076396330455644872')._rangeId = 'x-5'; },
    n => { n.templates.enemy_ristar_boss_buff.eventToActions.ON_BUFF_START[0]._additionVolume = 2; },
  ];
  for (const change of changes) { const n = structuredClone(source); change(n); assert.equal(ristarNative(levels[0], n), false); }
  assert.equal(ristarNative(levels[0], null), false, 'explicit null evidence returns false');
  assert.equal(crossroadsRistarReviewed(null), false, 'explicit null crossroads evidence returns false');
});

test('CW-EX-4 compiles its controller, both Switches and the rails; CW-8 compiles; unknown levels are refused', async () => {
  const context = await loadContentContext();
  const ex4 = await planStage(context, 'cw-ex-4', { waves: true });
  assert.deepEqual(ex4.blockers, []);
  const g = ex4.stage.gravity;
  assert.equal(g.direction, 'DOWN');
  assert.deepEqual(g.buttons.map(b => [b.row, b.col, b.dir, b.blockCnt]), [[6, 3, 'UP', 1], [1, 3, 'DOWN', 1]]);
  assert.equal(g.roads.length, 6);
  assert.equal((await planStage(context, 'cw-tr-2', { waves: true })).stage.gravity.direction, 'UP');
  const cw8 = await planStage(context, 'cw-8', { waves: true });
  assert.deepEqual(cw8.blockers, [], 'Crossroads pushing the Debris is reviewed');
  assert.equal(cw8.stage.gravity.roads.length, 18);
  // compileGravity forwards injected evidence `n` to crossroadsRistarReviewed(n) rather than reading the cached table.
  const cw8Rules = JSON.parse(await readFile(new URL('../data/stage-rules/cw-8.json', import.meta.url)));
  const cw8Receipt = JSON.parse(await readFile(new URL(`../data/stage-rules/${cw8Rules.level.path}`, import.meta.url)));
  const { level: cw8Level } = await readOriginalLevel(context.root, cw8Receipt);
  const badCrossroads = structuredClone(source);
  badCrossroads.templates.enemy_cbsisy_move_ristar.eventToActions = {};
  assert.throws(() => compileGravity(cw8Level, badCrossroads), /Crossroads pushing Planetary Debris is not reviewed/);
  const rules = JSON.parse(await readFile(new URL('../data/stage-rules/cw-ex-4.json', import.meta.url)));
  const receipt = JSON.parse(await readFile(new URL(`../data/stage-rules/${rules.level.path}`, import.meta.url)));
  const { level } = await readOriginalLevel(context.root, receipt);
  const lv1 = structuredClone(level); lv1.enemyDbRefs.find(r => r.id === 'enemy_1334_ristar').level = 1;
  assert.doesNotThrow(() => compileGravity(lv1), 'levels 1 and 2 are read over level 0');
  const lv3 = structuredClone(level); lv3.enemyDbRefs.find(r => r.id === 'enemy_1334_ristar').level = 3;
  assert.throws(() => compileGravity(lv3), /Unsupported Planetary Debris level/);
  const three = structuredClone(level); three.predefines.tokenInsts.push(structuredClone(three.predefines.tokenInsts.find(p => p.inst.characterKey === 'trap_121_gractrl')));
  assert.throws(() => compileGravity(three), /Several/);
});

async function battle(id) {
  const { StandardBattle } = await import('../server/sim/arkpedia.js');
  const { defaultBuild } = await import('../shared/arkpedia/loadout.js');
  const context = await loadContentContext();
  const { stage } = await planStage(context, id, { waves: true });
  const mvp = JSON.parse(await readFile(new URL('../data/arkpedia-mvp.json', import.meta.url)));
  const b = new StandardBattle({ ...mvp, stage, enemies: { ...mvp.enemies, ...stage.enemies } },
    { operators: [{ ...defaultBuild(mvp.operators.char_151_myrtle) }] }, { seed: 1 });
  b.life = 1e9;
  return b;
}
const until = (b, t) => { while (b.time + 1e-9 < t && !b.finished) b.step(); };
const debris = b => b.enemies.filter(e => e.mem.ristar).sort((x, y) => x.x - y.x);
const at = e => [Math.round(e.y * 100) / 100, Math.round(e.x * 100) / 100];

test('CW-EX-4: the Debris falls along its rails, parks, and climbs when gravity turns', async () => {
  const b = await battle('cw-ex-4'), g = b.stageGravity;
  until(b, 1);
  const [left, right] = debris(b);
  assert.deepEqual([at(left), at(right)], [[3, 2], [2, 6]], 'falls to the bottom of each rail');
  assert.ok(left.s.moveSpeed > 10, 'walking with gravity: 4.5 x mass_ristar 2 x 1.2');
  assert.equal(left.hp, left.s.maxHp);
  assert.ok(b.noDeployTiles.has('3,2') && b.noDeployTiles.has('2,6'), 'a parked Debris refuses deployment');
  g.setDirection('UP');
  until(b, 1.5);
  assert.ok(right.findBuff('enemy_ristar_gractrl_speed'), 'the slow start after a turn');
  until(b, 4);
  assert.deepEqual([at(left), at(right)], [[4, 2], [5, 6]], 'climbs to the top of each rail');
  assert.equal(b.noDeployTiles.has('2,6'), false);
  assert.deepEqual(b.errors, []);
});

test('CW-EX-4: twenty hits from an operator push the Debris the way it faces', async () => {
  const b = await battle('cw-ex-4'), g = b.stageGravity;
  until(b, 1);
  g.setDirection('UP');
  until(b, 4);
  const right = debris(b)[1];
  b.setViewport('fullscreen-workspace'); b.getPlayer('arkpedia').dp = 99;
  const u = b.deployOperator('char_151_myrtle', 6, 6, 'DOWN');
  assert.ok(u);
  const moves = [];
  b.on('enemyMoved', ({ enemy, to }) => { if (enemy === right) moves.push([b.time, to.y]); });
  let hits = 0;
  b.on('damaged', c => { if (c.target === right) hits++; });
  until(b, 60);
  assert.ok(hits >= 20);
  assert.ok(moves.some(([, y]) => y < 4.5), 'pushed down along the rail by the operator facing down');
  assert.equal(right.hp, right.s.maxHp);
  assert.deepEqual(b.errors, []);
});

test('a Gravity Switch: Block 1 presses it, the first held one locks it, release keeps gravity', async () => {
  const b = await battle('cw-ex-4'), g = b.stageGravity;
  b.setViewport('fullscreen-workspace'); b.getPlayer('arkpedia').dp = 99;
  until(b, 0.5);
  const u = b.deployOperator('char_151_myrtle', 6, 3, 'RIGHT');
  until(b, 0.8);
  assert.equal(g.dir, 'UP');
  assert.equal(g.status.locked, 'UP');
  assert.equal(u.findBuff('gractrl_s_atk_speed_up'), null, 'facing sideways: no attack speed change');
  b.retreat(u);
  until(b, 1.2);
  assert.equal(g.dir, 'UP', 'releasing never turns gravity back');
  assert.equal(g.status.locked, null);
  assert.equal(moveDirection({ x: 0, y: 0 }, { x: .2, y: -1 }), 'DOWN');
});

test('the Crossroads Ristar parts are reviewed; a changed range or buff is refused', () => {
  assert.equal(crossroadsRistarReviewed(), true);
  const part = (n, id) => n.prefabs.enemy_1331_cbsisy.components.find(c => c.pathId === id).data;
  const changes = [
    n => { part(n, '3398208476155604141').m_Size.y = 3; },
    n => { part(n, '7463974560466070701').m_Offset.y = 2; },
    n => { part(n, '-7555044745922220883')._buffs[0].attributes.attributeModifiers[0].value = -.5; },
    n => { part(n, '-2779664539215401811')._buffs[0].overrideKey = ''; },
    n => { part(n, '-4192610357552681811')._maxNum = 2; },
    n => { n.templates.enemy_cbsisy_move_ristar.eventToActions.ON_BUFF_TRIGGER[0]._isAura = false; },
    n => { n.prefabs.enemy_1334_ristar.components.find(c => c.pathId === '4039834965606251208').data.m_Radius = .6; },
  ];
  for (const change of changes) { const n = structuredClone(source); change(n); assert.equal(crossroadsRistarReviewed(n), false); }
});

test('CW-8: a Crossroads pushes the Debris away along its rail, holds its fall and slows it', async () => {
  const b = await battle('cw-8');
  until(b, 1);
  const [one, , three] = debris(b).sort((x, y) => x.id - y.id);
  assert.deepEqual([at(one), at(three)], [[5, 3], [2, 1]]);
  // Left of the Debris at the end of row 5: pushed right to the far end of the rail (the aura, no start buff).
  const left = b.spawnEnemy('enemy_1331_cbsisy', { pos: [5, 2], routeIndex: 0 });
  until(b, 1.1);
  assert.ok(one.moving && one.route.legs[0].c === 9);
  until(b, 4);
  assert.deepEqual(at(one), [5, 9]);
  // Directly above the Debris at the foot of column 1: no rail below, so no push; the gravity fall waits, -70 % speed.
  const above = b.spawnEnemy('enemy_1331_cbsisy', { pos: [3, 1], routeIndex: 0 });
  until(b, 4.2);
  assert.ok(three.findBuff('enemy_cbsisy_ristar_speed_down'));
  b.stageGravity.setDirection('UP');
  until(b, 6);
  assert.deepEqual(at(three), [2, 1], 'held while the Crossroads covers it');
  b.kill(above); b.kill(left);
  until(b, 8);
  assert.deepEqual(at(three), [5, 1], 'released: it climbs column 1');
  assert.equal(three.findBuff('enemy_cbsisy_ristar_speed_down'), null);
  assert.deepEqual(b.errors, []);
});

test('a Crossroads hit pushes at once with the start buff and never counts', async () => {
  const b = await battle('cw-8');
  until(b, 1);
  const two = debris(b).sort((x, y) => x.id - y.id)[1], a = two.mem.ristarState;
  // A Crossroads far away (no aura) whose laser reaches the Debris along row 2 from the left.
  const cb = b.spawnEnemy('enemy_1331_cbsisy', { pos: [2, 2], routeIndex: 0 });
  // Keep the aura out of it: only the damage branch is under test here.
  two.mem.ristarApi.auraPush = () => {};
  a.hit = 5;
  b.dealDamage(cb, two, { amount: 100, type: 'arts', tags: ['ristarDir:RIGHT'] });
  assert.equal(a.hit, 0);
  assert.ok(two.findBuff('enemy_ristar_start'));
  assert.equal(two.route.legs[0].c, 9);
  assert.equal(two.hp, two.s.maxHp);
});

test('cw-p steering: its env rune, map tag and single Debris compile; the [env] template is reviewed', async () => {
  const context = await loadContentContext();
  for (const id of ['cw-p-1', 'cw-p-2']) assert.deepEqual((await planStage(context, id)).blockers, [], id);
  const rules = JSON.parse(await readFile(new URL('../data/stage-rules/cw-p-1.json', import.meta.url)));
  const receipt = JSON.parse(await readFile(new URL(`../data/stage-rules/${rules.level.path}`, import.meta.url)));
  const { level } = await readOriginalLevel(context.root, receipt);
  assert.equal(compileGravity(level).steering.env, 'env_006_act25side_extra');
  const untagged = structuredClone(level); untagged.mapData.tags = [];
  assert.throws(() => compileGravity(untagged), /Unsupported Lone Trail steering/);
  const two = structuredClone(level); two.waves[0].fragments[0].actions.find(a => a.key === 'enemy_1334_ristar').count = 2;
  assert.throws(() => compileGravity(two), /one Planetary Debris/);
  const n = structuredClone(source);
  n.templates['[env]block_gractrl'].eventToActions.ON_BUFF_TRIGGER[0]._checkPointIndex = 0;
  assert.equal(gravityNativeReviewed(n), false);
  // Keyboard/screen-reader accessibility: compiled CW-P-1/CW-P-2 forbidden rails are focusable with non-deployable
  // wording and steering guidance while still refusing deployment; non-steering CW-EX-4 rails stay unfocusable.
  const { stageTileView, TILE_TEXT } = await import('../shared/arkpedia/stage-tile-view.js');
  const compiledSteerTiles = {};
  for (const id of ['cw-p-1', 'cw-p-2']) {
    const { stage } = await planStage(context, id, { waves: true });
    const steerTiles = stage.gravity.steering.tiles;
    compiledSteerTiles[id] = steerTiles;
    const forbidden = stage.geometry.tileLegend.filter(t => t.key === 'tile_ristar_road_forbidden');
    assert.ok(forbidden.length > 0, `${id} has forbidden rail tiles`);
    for (const tile of forbidden) {
      const v = stageTileView(tile, { steerTiles });
      assert.deepEqual([v.focusable, v.kind, v.label], [true, 'ground-closed', TILE_TEXT.railClosed], id);
      assert.match(v.feature.description, /steer Planetary Debris/);
    }
  }
  const ex4Stage = (await planStage(context, 'cw-ex-4', { waves: true })).stage;
  assert.equal(ex4Stage.gravity.steering, undefined);
  const closedRail = { key: 'tile_ristar_road_forbidden', height: 'low', deployable: 'none', walkable: true };
  assert.deepEqual([stageTileView(closedRail).focusable, stageTileView(closedRail).kind], [false, 'ground-closed']);
  assert.match(stageTileView(closedRail).feature.description, /enough hits push it/);
  // Deployment on compiled CW-P-1 and CW-P-2 forbidden rail tiles remains refused.
  const p1 = await battle('cw-p-1');
  assert.ok(p1.placementError('char_123_fang', 4, 8), 'CW-P-1 (4, 8) refuses deployment');
  const p2 = await battle('cw-p-2');
  const [p2Row, p2Col] = compiledSteerTiles['cw-p-2'][0];
  assert.ok(p2.placementError('char_123_fang', p2Row, p2Col), `CW-P-2 (${p2Row}, ${p2Col}) refuses deployment`);
});

test('cw-p-1: a tapped rail steers the Debris there; it refuses while moving, then gravity takes over again', async () => {
  const b = await battle('cw-p-1'), g = b.stageGravity;
  until(b, 3);
  const [d] = debris(b);
  assert.deepEqual(at(d), [4, 5], 'falls one tile from its spawn');
  assert.equal(g.status.steering.ready, true);
  assert.match(g.steer(1, 1), /rail/, 'only a rail tile');
  assert.equal(g.steer(4, 8), null);
  assert.deepEqual(g.status.steering.target, [4, 8], 'the target tile glows');
  b.step();
  assert.ok(d.findBuff('enemy_ristar_gractrl_speed'), 'the slow start of the steering');
  assert.equal(d.mem.gravitySpeedImmune, true);
  until(b, 3.2);
  assert.match(g.steer(5, 3), /still moving/);
  until(b, 8);
  assert.deepEqual(at(d), [4, 8], 'arrives and parks');
  assert.equal(g.status.steering.target, null);
  assert.equal(d.mem.gravitySpeedImmune, false);
  assert.ok(b.noDeployTiles.has('4,8'));
  // Steered to the top of the left rail, it falls once it arrives.
  assert.equal(g.steer(5, 3), null);
  until(b, 20);
  assert.deepEqual(at(d), [2, 3], 'gravity pulls it down the rail after it arrives');
  assert.equal(b.noDeployTiles.has('4,8'), false);
  assert.deepEqual(b.errors, []);
});
