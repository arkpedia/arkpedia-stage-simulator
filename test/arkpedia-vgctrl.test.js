// SPDX-License-Identifier: GPL-3.0-or-later
// Blood Debt (docs/STAGE-VGCTRL-REVIEW.md): the trap_092_vgctrl review, compile and Vengeance, and the Siracusan Civilian.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import source from '../data/arkpedia-vgctrl-source.json' with { type: 'json' };
import records from '../data/arkpedia-enemy-records.json' with { type: 'json' };
import { vgctrlNativeReviewed, vgctrlController, VGCTRL_AURA } from '../shared/arkpedia/stage-vgctrl.js';
import { siracusanCivilianNative } from '../shared/arkpedia/enemy-siracusan-civilian-features.js';
import { siracusanCivilian } from '../server/sim/content/arkpedia-enemy-siracusan-civilian.js';
import { loadContentContext, planStage } from '../tools/arkpedia/content-inventory.mjs';

const comps = (n, key) => n.prefabs[key].components;
const find = (n, key, id) => comps(n, key).find(c => c.pathId === id).data;

test('the pinned Blood Debt evidence is reviewed; a changed field is refused', () => {
  assert.equal(vgctrlNativeReviewed(), true);
  const changes = [
    n => { find(n, 'sktok_vgctrl', '1618363930041700240')._allowSpRecoveryWhenAffecting = 1; },
    n => { find(n, 'sktok_vgctrl', '-4448057259020595312')._targetOptions.targetCategory = 3; },
    n => { find(n, 'sktok_vgctrl', '3592453554024206224')._passiveBuffs[0].blackboard[0].valueStr = 'other'; },
    n => { find(n, 'trap_092_vgctrl', '-3900587137324927039')._filterTag = ['other']; },
    n => { n.skill.levels[0].spData.increment = 1; },
    n => { n.templates.vgctrl_call_bro.eventToActions.ON_BUFF_START[0]._isLoop = false; },
    n => { n.templates.speople_t.eventToActions.ON_OWNER_KILLED[0]._buff.buffKey = 'other'; },
  ];
  for (const change of changes) { const n = structuredClone(source); change(n); assert.equal(vgctrlNativeReviewed(n), false); }
  assert.deepEqual(vgctrlController({ alias: 'v', skillIndex: 0, mainSkillLvl: 2, position: { row: 0, col: 0 } }),
    { alias: 'v', row: 0, col: 0, skillLevel: 2, initSp: 300, spCost: 500, increment: 3, duration: 35, atk: 0.2, def: 0.15, maxHp: 0 });
  assert.throws(() => vgctrlController({ skillIndex: 0, mainSkillLvl: 1, position: { row: 0, col: 0 }, overrideSkillBlackboard: [{ key: 'atk', value: 1 }] }));
});

test('the Siracusan Civilian is reviewed: neutral, blockable, no NeutralTag', () => {
  const r = records.enemies.enemy_3004_speople.levels['0'];
  assert.equal(siracusanCivilianNative(r), true);
  const tagged = structuredClone(source);
  tagged.prefabs.enemy_3004_speople.components.push({ object: 'NeutralTag', pathId: '1', data: {} });
  assert.equal(siracusanCivilianNative(r, tagged), false);
  const hostile = structuredClone(source);
  find(hostile, 'enemy_3004_speople', '3277453641926378562')._sideTypeIndex = 1;
  assert.equal(siracusanCivilianNative(r, hostile), false);
  assert.throws(() => siracusanCivilian.validate({ tick: 1, death: 40, interval: 1 }));
});

test('IS-8 compiles both phases of its looping reinforcement branch; CG-6 one controller', async () => {
  const context = await loadContentContext();
  const is8 = await planStage(context, 'is-8', { waves: true });
  assert.deepEqual(is8.blockers, []);
  assert.deepEqual(is8.stage.vgctrl.controllers.map(c => [c.row, c.col, c.initSp]), [[0, 0, 0]]);
  assert.equal(is8.stage.vgctrl.branch, 'vgctrl_bro');
  assert.equal(is8.stage.waveProgram.branches.vgctrl_bro.sequencePhases.length, 2);
  const tr = await planStage(context, 'is-tr-1', { waves: true });
  assert.equal(tr.stage.vgctrl.controllers[0].initSp, 300);
});

async function battle(id, operators = []) {
  const { StandardBattle } = await import('../server/sim/arkpedia.js');
  const { createStageLibraryLoader } = await import('../shared/arkpedia/stage-library.js');
  const { defaultBuild } = await import('../shared/arkpedia/loadout.js');
  const mvp = JSON.parse(await readFile(new URL('../data/arkpedia-mvp.json', import.meta.url)));
  const manifest = JSON.parse(await readFile(new URL('../data/arkpedia-library.json', import.meta.url)));
  const loader = createStageLibraryLoader(async url => new Response(await readFile(new URL(`..${url}`, import.meta.url))));
  const stage = await loader.load(manifest.stages.find(s => s.id === id));
  const b = new StandardBattle({ ...mvp, stage, enemies: { ...mvp.enemies, ...stage.enemies } },
    { operators: [{ ...defaultBuild(mvp.operators.char_151_myrtle) }, ...operators] }, { seed: 1 });
  b.life = 1e9;
  return b;
}
const until = (b, t) => { while (b.time + 1e-9 < t && !b.finished) b.step(); };

test('CG-6: Blood Debt fills at 3 a second; Vengeance buffs every enemy for 35 s and calls the branch', async () => {
  const b = await battle('cg-6'), v = b.stageVgctrl;
  until(b, 10);
  assert.equal(v.sp, 30);
  assert.equal(v.unit.s.blockCnt, 0, 'the hidden controller blocks nobody');
  const branch = [];
  b.on('enemySpawn', ({ enemy }) => { if (enemy.mem.stageBranch) branch.push([b.time, enemy.defId]); });
  until(b, 166.6);
  assert.equal(v.casts, 0);
  until(b, 166.8);
  assert.equal(v.casts, 1);
  assert.equal(v.sp, 0);
  const buffed = b.enemies.filter(e => e.alive && e.findBuff(VGCTRL_AURA));
  assert.ok(buffed.length > 0);
  for (const e of buffed) assert.equal(Math.round(e.s.atk), Math.round(e.base.atk * 1.2));
  assert.equal(b.neutralUnits.some(u => u.findBuff?.(VGCTRL_AURA)), false, 'neutral units are no target');
  // Gains are dropped while Vengeance lasts; losses still apply.
  const { addDeviceSp, removeDeviceSp } = await import('../server/sim/content/arkpedia-device-sp.js');
  assert.equal(addDeviceSp(b, v.unit, 40), 0);
  until(b, 175);
  assert.equal(v.sp, 0);
  assert.deepEqual(branch.map(([, key]) => key), ['enemy_1283_sgkill']);
  assert.ok(Math.abs(branch[0][0] - (500 / 3 + 3)) < 0.1, 'the branch spawn follows its 3 s preDelay');
  assert.ok(branch[0][1] && b.enemies.find(e => e.defId === 'enemy_1283_sgkill' && e.mem.stageBranch)?.findBuff(VGCTRL_AURA),
    'a unit appearing during Vengeance gets the buff');
  until(b, 201.6);
  assert.ok(v.status.active);
  until(b, 201.8);
  assert.equal(v.status.active, false);
  assert.equal(b.enemies.some(e => e.findBuff?.(VGCTRL_AURA)), false);
  until(b, 211.8);
  assert.equal(v.sp, 30);
  v.sp = 10; assert.equal(removeDeviceSp(b, v.unit, 25), 10); assert.equal(v.sp, 0);
  assert.deepEqual(b.errors, []);
});

test('IS-2: each Siracusan Civilian lowers Blood Debt a point a second and raises it by 40 when killed', async () => {
  const b = await battle('is-2'), v = b.stageVgctrl;
  until(b, 0.5);
  const civilians = b.neutralUnits.filter(u => u.alive && u.defId === 'enemy_3004_speople');
  assert.equal(civilians.length, 3);
  for (const c of civilians) { assert.equal(c.side, 'neutral'); assert.equal(c.counted, false); assert.equal(c.s.flags.unblockable, undefined); }
  until(b, 20);
  assert.equal(v.sp, 3, 'three civilians cancel the 3 a second');
  b.kill(civilians[0]);
  assert.equal(v.sp, 43);
  until(b, 30);
  assert.equal(v.sp, 53, 'two civilians: +1 a second');
  assert.deepEqual(b.errors, []);
});

test('Il Siracusano Challenge rules: Blood Debt gifts, Father Agenir DEF loss and the raid group', async () => {
  const context = await loadContentContext();
  const plan = async id => (await planStage(context, id, { waves: true })).stage;
  const cg6 = await plan('cg-6_challenge_mode');
  assert.equal(cg6.enemies.enemy_1282_sgelder.talents.bb['AuraVG.sp'], 120, 'CG-6 Challenge: every Capo gift +80');
  const iss2 = await plan('is-s-2_challenge_mode');
  assert.equal(iss2.enemies.enemy_1282_sgelder_2.talents.bb['AuraVG.sp'], 80, 'IS-S-2 Challenge: Capo gift x2');
  assert.equal(iss2.enemies.enemy_1284_sgprst.talents.bb['Passive.attack@def'], -600, 'IS-S-2: DEF loss per paid hit x2');
  assert.deepEqual((await plan('is-ex-1')).rules.hiddenGroups, { raid: true });
  assert.deepEqual((await plan('is-ex-1_challenge_mode')).rules.hiddenGroups, { raid: false });
  assert.deepEqual((await plan('is-s-4')).rules.hiddenGroups, { raid: false });
  assert.deepEqual((await plan('is-s-4_challenge_mode')).rules.hiddenGroups, { raid: true }, 'the class mask on a level rule filters nothing');
  // 11-20 keeps its inert Twigs payload: no unreachable-branch binding takes precedence.
  const s1120 = await plan('11-20');
  assert.ok(!s1120.geometry.enemyConfigurations?.some(c => c.enemy_id === 'enemy_1266_nhapos'));
});

test('a hidden group switched on and off in one variant stays off', async () => {
  const { compileStageRules } = await import('../shared/arkpedia/stage-rules.js');
  const source = { id: 'x_challenge', variant: { kind: 'challenge_mode', of_stage_id: 'x' } };
  const rune = (key, difficultyMask) => ({ key, difficultyMask, professionMask: 1023, buildableMask: 'ALL', blackboard: [{ key: 'key', value: 0, valueStr: 'raid' }] });
  const receipt = runes => ({ schemaVersion: 1, stageId: 'x_challenge', parentStageId: 'x', source: { commit: 'a'.repeat(40), sha256: 'b'.repeat(64) }, runes });
  assert.deepEqual(compileStageRules(source, receipt([rune('level_hidden_group_enable', 'NORMAL'), rune('level_hidden_group_disable', 'FOUR_STAR')])).hiddenGroups, { raid: false });
  // Scheduler.Init adds the enabled groups, then takes out the disabled ones: the disable wins in either order.
  assert.deepEqual(compileStageRules(source, receipt([rune('level_hidden_group_enable', 'ALL'), rune('level_hidden_group_disable', 'FOUR_STAR')])).hiddenGroups, { raid: false });
  assert.deepEqual(compileStageRules(source, receipt([rune('level_hidden_group_disable', 'FOUR_STAR'), rune('level_hidden_group_enable', 'ALL')])).hiddenGroups, { raid: false });
  assert.throws(() => compileStageRules({ id: 'x' }, { ...receipt([rune('level_hidden_group_disable', 'NORMAL')]), stageId: 'x', parentStageId: undefined }), /level_hidden_group_disable/);
});
