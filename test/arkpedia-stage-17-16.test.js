// SPDX-License-Identifier: GPL-3.0-or-later
// 17-16: the scripted Ursus War Sorcerer `enemy_10210_muwiz_2` (Leave: gone, defeated, once its first cooldown is ready),
// the chapter 17 rule that admits waves revealing hidden operator cards, and the four reviewed modules its cards wear
// (shared/arkpedia/predefined-modules.js): Buildr SOL-X, Rockrock SOL-Y, Ptilopsis RIN-X, Mulberry WDM-X.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import mvp from '../data/arkpedia-mvp.json' with { type: 'json' };
import moduleSource from '../data/arkpedia-predefined-module-source.json' with { type: 'json' };
import { nativeComponents } from '../shared/arkpedia/enemy-support.js';
import { WAR_SORCERER, WAR_SORCERER_LEAVING, warSorcererNative, warSorcererParams } from '../shared/arkpedia/enemy-leak-features.js';
import { mainline17Supported } from '../shared/arkpedia/stage-mainline17.js';
import { BUILDR, ROCKROCK, PTILOPSIS, MULBERRY, BUILDR_MODULE, ROCKROCK_MODULE, PTILOPSIS_MODULE, MULBERRY_MODULE, buildrModuleReviewed,
  rockrockModuleReviewed, ptilopsisModuleReviewed, mulberryModuleReviewed, predefinedModuleDefinition } from '../shared/arkpedia/predefined-modules.js';
import { withPredefinedModule } from '../shared/arkpedia/predefined-module-record.js';
import { createStageLibraryLoader } from '../shared/arkpedia/stage-library.js';
import { defaultBuild } from '../shared/arkpedia/loadout.js';
import { tileKeyOf } from '../server/sim/targeting.js';
import { StandardBattle } from '../server/sim/arkpedia.js';

const read = async path => JSON.parse(await readFile(new URL(path, import.meta.url)));
const manifest = await read('../data/arkpedia-library.json'), evidence = await read('../data/arkpedia-enemy-native-abilities.json');
const records = (await read('../data/arkpedia-enemy-records.json')).enemies, support = await read('../data/arkpedia-enemy-support.json');
const loader = createStageLibraryLoader(async url => new Response(await readFile(new URL(`..${url}`, import.meta.url))));
const clone = v => JSON.parse(JSON.stringify(v));
const record = key => records[key].levels[0], nat = key => nativeComponents(evidence, key);
const stage = await loader.load(manifest.stages.find(s => s.id === '17-16'));
const battle = () => {
  const b = new StandardBattle({ ...mvp, stage, enemies: { ...mvp.enemies, ...stage.enemies } }, { operators: [defaultBuild(mvp.operators.char_123_fang)] }, { seed: 1 });
  b.life = 99; b.autoFinish = false;
  return b;
};
/** A 17-16 battle whose waves send nothing that stays, with the ground tiles an operator can stand on. */
const field = () => {
  const b = battle();
  let placing = false;
  b.on('enemySpawn', ({ enemy }) => { if (!placing) { enemy.profile.holdsBattle = false; b.after(0, () => enemy.alive && b._remove(enemy, 'withdraw', null, true)); } });
  b.step();
  const ground = [];
  for (let r = 0; r < b.grid.rows; r++) for (let c = 0; c < b.grid.cols; c++)
    if (b.grid.inRect(r, c) && b.grid.groundPassable(r, c) && b.grid.canStand(r, c) && !b._occ[r * b.grid.cols + c]) ground.push([r, c]);
  const hold = (key, pos) => { placing = true; try { return b.spawnEnemy(key, { pos, countInTotal: false, route: { start: pos, steps: [{ t: 'wait', s: 1e9 }] } }); } finally { placing = false; } };
  return { b, ground, hold };
};
const card = (b, id) => b.activateStagePredefined(`${id}#1`);

test('17-16 is open: its War Sorcerers are reviewed, its cards wear their reviewed modules, Veen stands from the start', () => {
  assert.equal(manifest.stages.find(s => s.id === '17-16').availability, 'available');
  assert.deepEqual([support.enemies[WAR_SORCERER_LEAVING].policy, support.enemies[WAR_SORCERER_LEAVING].reasons], ['stats-attacks-and-features', []]);
  const p = stage.waveProgram.predefined;
  assert.equal(p.squadMode, 'fixed');
  assert.deepEqual(p.entries.map(e => [e.key, e.kind, e.hidden, e.build.skillId, e.module?.id ?? null]), [
    ['char_488_buildr#1', 'card', true, 'skchr_buildr_2', BUILDR_MODULE], ['char_4023_rfalcn#1', 'card', true, 'skchr_rfalcn_2', ROCKROCK_MODULE],
    ['char_128_plosis#1', 'card', true, 'skchr_plosis_2', PTILOPSIS_MODULE], ['char_473_mberry#1', 'card', true, 'skchr_mberry_2', MULBERRY_MODULE],
    ['char_4226_veen#1', 'actor', false, 'skchr_veen_3', null]]);
  const b = battle(); b.step();
  assert.equal(b.bench.char_4226_veen.unit?.deployed, true);
});

test('the 17-16 War Sorcerer is the plain one plus Leave: a changed Leave is refused', () => {
  const r = record(WAR_SORCERER_LEAVING), n = nat(WAR_SORCERER_LEAVING);
  assert.equal(warSorcererNative(r, n), true);
  const plain = warSorcererParams(record(WAR_SORCERER)), params = warSorcererParams(r);
  assert.deepEqual(params, { leave: { at: 120, clip: 1 }, ...plain });
  const edit = fn => { const x = clone(r); fn(x); return x; }, leave = x => x.skills.find(s => s.prefabKey === 'Leave');
  for (const [name, fn] of Object.entries({ 'no Leave': x => { x.skills = x.skills.filter(s => s.prefabKey !== 'Leave'); },
    'priority 0': x => { leave(x).priority = 0; }, 'no first cooldown': x => { leave(x).initCooldown = 0; }, 'a value': x => { leave(x).bb.duration = 1; } }))
    assert.equal(warSorcererNative(edit(fn), n), false, name);
  // Its wrapper fires once and ignores Silence; another wrapper is refused.
  const wrap = n.Leave.find(x => '_maxTriggerTime' in x);
  for (const [name, change] of Object.entries({ 'fires again': { _maxTriggerTime: -1 }, 'silenced': { _ignoreSilence: 0 } }))
    assert.equal(warSorcererNative(r, { ...n, Leave: n.Leave.map(x => x === wrap ? { ...x, ...change } : x) }), false, name);
});

test('Leave: 120 s after it appears the War Sorcerer is gone as a defeated enemy, with its Leave clip; a Stun holds it', () => {
  for (const stun of [false, true]) {
    const { b, ground, hold } = field(), e = hold(WAR_SORCERER_LEAVING, ground[0]), t0 = b.time, life = b.life;
    let at = null;
    b.on('warSorcererLeft', ({ enemy }) => { if (enemy === e) at = b.time - t0; });
    while (e.alive && b.time - t0 < 118) b.step();
    if (stun) b.addBuff(e, { key: 'test:stun', duration: 5, flags: { stun: true } });
    while (e.alive && b.time - t0 < 130) b.step();
    assert.ok(Math.abs(at - (stun ? 123 : 120)) < .1, `${stun} ${at}`);
    assert.deepEqual([e.alive, e.removeReason, b.life], [false, 'killed', life]);
    assert.deepEqual(e.mem.regularDeathVisual, { clip: 'Leave', die: 'Leave', duration: 1 });
  }
  // The plain War Sorcerer stays.
  const { b, ground, hold } = field(), e = hold(WAR_SORCERER, ground[0]), t0 = b.time;
  while (b.time - t0 < 125) b.step();
  assert.equal(e.alive, true);
});

test('chapter 17: waves may reveal hidden operator cards and hidden pre-placed operators once; Army enemies only where no Leak Source can appear', () => {
  const level = (actions, extra = {}) => ({ predefines: { characterCards: [{ hidden: true, alias: 'x#1', inst: { characterKey: 'char_x' } }],
    characterInsts: [{ hidden: true, alias: 'y#1', inst: { characterKey: 'char_y' } }], ...extra },
    waves: [{ fragments: [{ actions: [{ actionType: 'SPAWN', key: 'enemy_10120_uaghst' }, ...actions] }] }], enemyDbRefs: [], mapData: { tiles: [{ tileKey: 'tile_road' }] } });
  const reveal = { actionType: 'ACTIVATE_PREDEFINED', key: 'x#1', count: 1 };
  assert.equal(mainline17Supported(level([reveal])), true);
  assert.equal(mainline17Supported(level([])), true);
  assert.equal(mainline17Supported(level([{ ...reveal, key: 'y#1' }])), true, 'a hidden pre-placed operator switched on (TR-28)');
  assert.equal(mainline17Supported(level([{ ...reveal, key: 'z#1' }])), false, 'nothing hidden by that name');
  assert.equal(mainline17Supported(level([reveal, reveal])), false, 'the same card twice');
  assert.equal(mainline17Supported(level([{ ...reveal, count: 2 }])), false);
  assert.equal(mainline17Supported(level([reveal], { tokenInsts: [{ inst: { characterKey: 'trap_329_rift' } }] })), false, 'Army enemies beside a Leak Marker');
  assert.equal(mainline17Supported(level([reveal, { actionType: 'SPAWN', key: 'enemy_10211_murad' }])), false, 'Army enemies beside a Leak Source');
  assert.equal(manifest.stages.find(s => s.id === 'tr-28').availability, 'available');
});

test('the four 17-16 modules are reviewed; a changed number, part or template is refused', () => {
  const reviews = { [BUILDR_MODULE]: buildrModuleReviewed, [ROCKROCK_MODULE]: rockrockModuleReviewed, [PTILOPSIS_MODULE]: ptilopsisModuleReviewed, [MULBERRY_MODULE]: mulberryModuleReviewed };
  for (const [id, reviewed] of Object.entries(reviews)) {
    assert.equal(reviewed(), true, id);
    const e = clone(moduleSource); e.modules[id].battle.phases[2].attributeBlackboard[0].value += 1;
    assert.equal(reviewed(e), false, `${id} attributes`);
    const f = clone(moduleSource); f.modules[id].battle.phases[2].parts.pop();
    assert.equal(reviewed(f), false, `${id} parts`);
  }
  const t = clone(moduleSource); t.templates['buildr_trait[e_002]'].eventToActions.ON_OWNER_BLOCKEE_CHANGED[0]._failNodes = [];
  assert.equal(buildrModuleReviewed(t), false);
  const g = clone(moduleSource); g.prefabs.rfalcn_equip_1_3_p2.components.find(c => '_oneOfTags' in c.data).data._oneOfTags = [];
  assert.equal(rockrockModuleReviewed(g), false, 'a talent part valid everywhere');
  const r = clone(moduleSource); r.ranges['y-3'].grids.pop();
  assert.equal(ptilopsisModuleReviewed(r), false);
  const m = clone(moduleSource); m.templates.mberry_e_002_t_10.eventToActions.ON_ABILITY_START[0]._skillIndex = 1;
  assert.equal(mulberryModuleReviewed(m), false, 'a hidden talent acting on her second skill');
  // Mulberry's is accepted only with her second skill; every one needs Elite 2 level 50.
  const build = (id, skillId, level = 80) => ({ id, elite: 2, level, potential: 1, skillId });
  assert.throws(() => predefinedModuleDefinition({ id: MULBERRY_MODULE, stage: 3 }, build(MULBERRY, 'skchr_mberry_1')));
  assert.throws(() => predefinedModuleDefinition({ id: BUILDR_MODULE, stage: 3 }, build(BUILDR, 'skchr_buildr_2', 49)));
  assert.throws(() => predefinedModuleDefinition({ id: BUILDR_MODULE, stage: 2 }, build(BUILDR, 'skchr_buildr_2')));
  // Potential 5 takes the higher talent row.
  assert.equal(predefinedModuleDefinition({ id: BUILDR_MODULE, stage: 3 }, { ...build(BUILDR, 'skchr_buildr_2'), potential: 5 }).talent.bb.max_hp, .23);
  // A definition with two trait effects, or with none, is refused by the record.
  const def = predefinedModuleDefinition({ id: ROCKROCK_MODULE, stage: 3 }, build(ROCKROCK, 'skchr_rfalcn_2'));
  const rec = { charId: ROCKROCK, talents: [], stats: { maxHp: 1, atk: 1, def: 1 } };
  assert.equal(withPredefinedModule(rec, def).module.firstDeployCost, -4);
  assert.throws(() => withPredefinedModule(rec, { ...def, spAuraAll: .3 }));
  assert.throws(() => withPredefinedModule(rec, { ...def, firstDeployCost: undefined }));
});

test('the module numbers reach the records: stats, talents, Mulberry trait, Ptilopsis range', () => {
  const b = battle(), raw = id => b.data.getChess(id).raw, base = id => b.data.getChess(id).raw.module;
  assert.deepEqual([raw(BUILDR).talents[0].bb, raw(PTILOPSIS).talents[0].bb, raw(MULBERRY).talents[0].bb, raw(MULBERRY).trait.bb.ep_heal_ratio],
    [{ interval: 30, max_hp: .2 }, { sp_recovery_per_sec: .35 }, { atk: .15 }, .6]);
  assert.equal(raw(PTILOPSIS).rangeGrid.length, 13);
  assert.ok(raw(PTILOPSIS).rangeGrid.some(([r, c]) => r === 0 && c === 3));
  assert.deepEqual([base(BUILDR).blockingStatPct, base(ROCKROCK).firstDeployCost, base(PTILOPSIS).spAuraAll], [{ atk: .08, def: .08 }, -4, .3]);
  // Rockrock: her first deployment costs 4 less, the next ones as usual.
  const ordinary = raw(ROCKROCK).stats.cost;
  assert.equal(b.cost(ROCKROCK), ordinary - 4);
  b.bench[ROCKROCK].deployments = 1;
  assert.equal(b.cost(ROCKROCK), Math.floor(ordinary * 1.5));
});

test('Buildr: ATK and DEF +8% while she blocks; Ptilopsis: 0.35 SP/s within her range, 0.3 outside', () => {
  const { b, ground, hold } = field();
  for (const id of [BUILDR, PTILOPSIS]) card(b, id);
  const [r, c] = ground[0];
  const buildr = b._deployOperator(BUILDR, r, c, 'RIGHT', { fromSkill: true });
  b.step();
  const atk = buildr.s.atk, def = buildr.s.def;
  const e = hold('enemy_1007_slime', [r, c]); e.profile.noAttack = true;
  for (let i = 0; i < 10 && e.blockedBy !== buildr; i++) b.step();
  assert.equal(e.blockedBy, buildr);
  b.step();
  assert.ok(Math.abs(buildr.s.atk / atk - 1.08) < 1e-6 && Math.abs(buildr.s.def / def - 1.08) < 1e-6, `${buildr.s.atk / atk} ${buildr.s.def / def}`);
  b._remove(e, 'withdraw', null, true); b.step();
  assert.ok(Math.abs(buildr.s.atk - atk) < 1e-6);
  // Ptilopsis on a ranged tile; Buildr inside her range or not.
  const ranged = [];
  for (let rr = 0; rr < b.grid.rows; rr++) for (let cc = 0; cc < b.grid.cols; cc++)
    if (b.grid.inRect(rr, cc) && b.grid.tile(rr, cc).build === 'RANGED' && !b._occ[rr * b.grid.cols + cc]) ranged.push([rr, cc]);
  const ptilopsis = b._deployOperator(PTILOPSIS, ranged[0][0], ranged[0][1], 'RIGHT', { fromSkill: true });
  b.step(); b.step();
  const inRange = ptilopsis.rangeKeySet.has(tileKeyOf(buildr));
  assert.equal(buildr.findBuff('source:spRecover')?.mods.spRecoveryFlat, inRange ? .35 : .3);
  assert.equal(ptilopsis.findBuff('source:spRecover')?.mods.spRecoveryFlat, .35, 'she is within her own range');
  assert.deepEqual(b.errors ?? [], []);
});
