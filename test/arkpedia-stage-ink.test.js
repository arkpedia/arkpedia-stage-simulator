// SPDX-License-Identifier: GPL-3.0-or-later
// The ink event's printing (shared/arkpedia/stage-ink.js; runtime server/sim/content/arkpedia-stage-ink.js) and its
// first enemies (shared/arkpedia/enemy-ink-features.js; runtime server/sim/content/arkpedia-enemy-ink.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import mvp from '../data/arkpedia-mvp.json' with { type: 'json' };
import { INK_SYSTEM, INK_CHARACTERS, INK_FRIEND, INK_COOK, INK_RIDGE, compileInkRule, inkNativeReviewed, inkSupported, inkSummons, inkTiles } from '../shared/arkpedia/stage-ink.js';
import { ridgeChecks, ridgeDefinition as ridgeSource } from '../shared/arkpedia/stage-ink-ridge.js';
import { ridgeDefinition } from '../shared/arkpedia/device-runtime.js';
import { createStageLibraryLoader } from '../shared/arkpedia/stage-library.js';
import { defaultBuild } from '../shared/arkpedia/loadout.js';
import { StandardBattle } from '../server/sim/arkpedia.js';

const read = async path => JSON.parse(await readFile(new URL(path, import.meta.url)));
const manifest = await read('../data/arkpedia-library.json'), environments = await read('../data/arkpedia-environment-native-source.json');
const loader = createStageLibraryLoader(async url => new Response(await readFile(new URL(`..${url}`, import.meta.url))));
const clone = v => JSON.parse(JSON.stringify(v));
const OPS = ['char_123_fang', 'char_208_melan', 'char_122_beagle', 'char_124_kroos'];
const GIVER = 'enemy_10164_tjgxb', ARCHER = 'enemy_10165_tjggb', WARDEN = 'enemy_10166_tjgdlb', WRITER = 'enemy_10167_tjgsfj';
const until = (b, pred, limit) => { while (!b.finished && b.time < limit && !pred()) b.step(); return pred(); };
const wait = (b, s) => { const t = b.time + s; until(b, () => b.time >= t, t + 1); };
const near = (a, b, text, eps = .06) => assert.ok(Math.abs(a - b) < eps, `${text ?? ''} ${a} vs ${b}`);
const entryOf = id => manifest.stages.find(s => s.id === id);
let placing = false;
/** An ink stage with everything its waves send removed as it appears. What the test or the printing places stays. */
const field = async id => {
  const stage = await loader.load(entryOf(id));
  const b = new StandardBattle({ ...mvp, stage, enemies: { ...mvp.enemies, ...stage.enemies } }, { operators: OPS.map(k => defaultBuild(mvp.operators[k])) }, { seed: 1 });
  b.life = 999; b.autoFinish = false; b.setViewport?.('fullscreen-workspace');
  b.on('enemySpawn', ({ enemy }) => { if (!placing && !enemy.mem.inkSummon && !/^stage-ink:/.test(enemy.tag ?? '')) { enemy.profile.holdsBattle = false; b.after(0, () => enemy.alive && !enemy.mem.inkSummon && b._remove(enemy, 'withdraw', null, true)); } });
  b.step();
  return { b, ink: b.stageInk, stage };
};
const deploy = (b, key, [row, col], dir = 'RIGHT') => { const u = b._deployOperator(key, row, col, dir, { fromSkill: true }); u.profile.noAttack = true; return u; };
const enemy = (b, key, [row, col], attacks = false) => {
  placing = true;
  const e = b.spawnEnemy(key, { pos: [row, col], countInTotal: false, route: { start: [row, col], steps: [{ t: 'wait', s: 1e9 }], end: [row, col] } });
  placing = false; e.profile.holdsBattle = false; if (!attacks) e.profile.noAttack = true;
  return e;
};
const summoned = b => [...b.enemies, ...b.neutralUnits].filter(e => e.mem.inkSummon);
/** Steps to the moment the stamps drop for the n-th time. */
const toStamp = (b, n = 1) => until(b, () => b.stageInk.prints >= n, 200);
const dp = b => b.getPlayer('arkpedia').dp;

test('the printing system is reviewed from its pinned source, and a level\'s rune compiles to its clock', async () => {
  assert.equal(inkNativeReviewed(), true);
  assert.deepEqual(INK_CHARACTERS, ['Empty', 'Fortune', 'Camp', 'Trigger', 'Food', 'Highland']);
  const { stage } = await field('ta-1');
  assert.deepEqual(stage.rules.inkPrint, { initialSp: 35, sp: 40, enemyDamage: 3000, allyDamage: 1000, campEnemy: GIVER, campCount: 2, campInterval: .3,
    fortuneEnemy: INK_FRIEND, fortuneCount: 1, foodEnemy: INK_COOK, foodCount: 1, delay: .3, stampInitialSp: 5, stampSp: 10, triggerCharge: 999 });
  const bb = (o = {}) => [{ key: 'key', value: 0, valueStr: INK_SYSTEM }, { key: 'ui_plugin_name', value: 0, valueStr: 'act49side_battle_ui_plugin' }, { key: 'print_initial_sp', value: 35 }, { key: 'print_sp', value: 40 },
    { key: 'print_dmg_to_enemy', value: 3000 }, { key: 'print_dmg_to_ally', value: 1000 }, { key: 'camp_tile_summon_enemy_id', value: 0, valueStr: GIVER }, { key: 'char_yin_initial_sp', value: 5 }, { key: 'char_yin_sp', value: 10 }]
    .map(x => ({ valueStr: null, ...x, ...(o[x.key] ?? {}) }));
  assert.deepEqual(compileInkRule({ blackboard: bb() }), stage.rules.inkPrint);
  // Anything else in the rune is not this review's.
  assert.throws(() => compileInkRule({ blackboard: [...bb(), { key: 'extra', value: 1, valueStr: null }] }), /Unsupported ink printing rule/);
  assert.throws(() => compileInkRule({ blackboard: bb({ camp_tile_summon_enemy_id: { valueStr: 'enemy_1007_slime' } }) }), /Unsupported ink printing rule/);
  assert.throws(() => compileInkRule({ blackboard: bb({ print_sp: { value: 0 } }) }), /Unsupported ink printing rule/);
  assert.throws(() => compileInkRule({ blackboard: bb({ print_initial_sp: { value: 40 } }) }), /Unsupported ink printing rule/);
  // A changed source closes it.
  const changed = clone(environments); changed.envSystems[INK_SYSTEM][1].data._printFuncDelay = .5;
  assert.equal(inkNativeReviewed(changed), false);
  const charge = clone(environments); charge.envSystems[INK_SYSTEM][1].data._charYinChargeValue = 10;
  assert.equal(inkNativeReviewed(charge), false);
});

test('only levels whose characters, enemies and cards are all built are opened', async () => {
  const tile = (valueStr, o = {}) => ({ tileKey: 'tile_character', heightType: 'LOWLAND', buildableType: 'MELEE', passableMask: 'ALL', effects: [], blackboard: [{ key: 'zi_tile_type', value: 0, valueStr }], ...o });
  const level = (o = {}) => ({ mapData: { tiles: [tile('Fortune'), tile('Camp'), tile('Empty')] }, predefines: { tokenCards: [{ initialCnt: 0 }], tokenInsts: [] }, enemyDbRefs: [{ id: GIVER }, { id: 'enemy_1007_slime' }], branches: {}, ...o });
  assert.equal(inkSupported(level()), true);
  assert.equal(inkSupported(level({ mapData: { tiles: [tile('Trigger')] }, enemyDbRefs: [{ id: WRITER }] })), true);
  assert.equal(inkSupported(level({ mapData: { tiles: [tile('Highland'), tile('Food')] } })), true);
  // A character that is not built (Anchor), a card in the hand, a placed device, a branch,
  // another enemy of the event, a rewritten record.
  for (const c of ['Anchor', 'Carp', 'Friend']) assert.equal(inkSupported(level({ mapData: { tiles: [tile(c)] } })), false, c);
  assert.equal(inkSupported(level({ mapData: { tiles: [] } })), false);
  assert.equal(inkSupported(level({ mapData: { tiles: [tile('Fortune', { buildableType: 'NONE' })] } })), false);
  assert.equal(inkSupported(level({ predefines: { tokenCards: [{ initialCnt: 1 }], tokenInsts: [] } })), false);
  assert.equal(inkSupported(level({ predefines: { tokenCards: [], tokenInsts: [{}] } })), false);
  assert.equal(inkSupported(level({ branches: { a: {} } })), false);
  assert.equal(inkSupported(level({ enemyDbRefs: [{ id: 'enemy_10169_tjgtsz' }] })), false);
  assert.equal(inkSupported(level({ enemyDbRefs: [{ id: GIVER, overwrittenData: { attributes: { m_defined: true } } }] })), false);
  // The library: these are open, every other level of the event waits for what it needs.
  const open = manifest.stages.filter(s => /^ta-/.test(s.id) && s.availability === 'available').map(s => s.id).sort();
  assert.deepEqual(open, ['ta-1', 'ta-2', 'ta-3', 'ta-ex-1', 'ta-ex-1_challenge_mode']);
  // What the stage's characters summon is in the stage, though no wave sends it.
  const { stage } = await field('ta-1');
  assert.deepEqual(inkSummons(stage.rules.inkPrint, stage.geometry), [INK_FRIEND]);
  assert.ok(stage.enemies[INK_FRIEND]);
  // A writer can make a Soldier tile where the level wrote none: the soldier's record comes with it.
  assert.deepEqual(inkSummons(stage.rules.inkPrint, stage.geometry, [WRITER]), [INK_FRIEND, GIVER]);
  assert.deepEqual(inkTiles(stage.geometry).map(t => [t.row, t.col, t.character]), [[4, 1, 'Fortune'], [5, 2, 'Fortune'], [5, 3, 'Fortune']]);
});

test('the stamps drop when the clock is full: True damage to whoever stands on a character tile', async () => {
  // TA-1: 35 of 40 SP at the start, so the first stamps drop at 5 s and then every 40 s.
  const { b, ink } = await field('ta-1');
  assert.equal(ink.tileName(5, 2), 'Wealth'); assert.equal(ink.character(2, 2), null);
  const on = enemy(b, ARCHER, [5, 2]), off = enemy(b, ARCHER, [2, 4]), op = deploy(b, 'char_123_fang', [5, 3]);
  const hits = []; b.on('damaged', c => hits.push({ target: c.target, amount: c.amount, type: c.type, time: b.time }));
  assert.equal(ink.onTile(on), true); assert.equal(ink.onTile(off), false); assert.equal(ink.onTile(op), true);
  toStamp(b); near(b.time, 5, 'first stamp');
  assert.deepEqual(hits.map(h => [h.target === on ? 'enemy' : h.target === op ? 'operator' : 'other', h.amount, h.type]).sort(), [['enemy', 3000, 'true'], ['operator', 1000, 'true']]);
  // A friendly walker is a neutral unit: it takes the enemies' 3,000, which is all its HP.
  wait(b, .35); const [carrier] = summoned(b).filter(e => e.alive && Math.round(e.y) === 4);
  assert.equal(carrier.s.maxHp, 3000); carrier.profile.noMove = true; b.addBuff(carrier, { key: 'test:hold', persist: true, flags: { noMove: true } });
  toStamp(b, 2); near(b.time, 45, 'second stamp');
  assert.equal(carrier.alive, false); assert.notEqual(carrier.removeReason, 'leak');
});

test('Wealth: a friendly carrier appears 0.3 s after the stamp, walks to the objective and gives DP there', async () => {
  const { b } = await field('ta-1');
  toStamp(b); const at = b.time;
  assert.equal(summoned(b).length, 0, 'not before the delay');
  until(b, () => summoned(b).length > 0, at + 1); near(b.time, at + .3, 'the delay');
  const list = summoned(b);
  assert.deepEqual(list.map(e => [e.defId, e.side, Math.round(e.y), Math.round(e.x)]).sort(), [[INK_FRIEND, 'neutral', 4, 1], [INK_FRIEND, 'neutral', 5, 2], [INK_FRIEND, 'neutral', 5, 3]]);
  assert.ok(list.every(e => e.profile.neutralExit && e.profile.noAttack && !b.enemies.includes(e)));
  const total = b.total, life = b.life;
  until(b, () => list.every(e => !e.alive), 60);
  assert.ok(list.every(e => e.removeReason === 'leak'));
  assert.equal(b.life, life); assert.equal(b.total, total);
  assert.deepEqual(b.errors, []);
});

test('a carrier\'s DP is exactly its talent\'s, once', async () => {
  const { b } = await field('ta-1');
  b.flags.dpRegenMult = 0; toStamp(b); wait(b, .35);
  const [e] = summoned(b); for (const x of summoned(b)) if (x !== e) b._remove(x, 'withdraw', null, true);
  const p = b.getPlayer('arkpedia'); let last = p.dp, gain = 0;
  while (e.alive && b.time < 60) { b.step(); if (p.dp - last > 3) gain += p.dp - last; last = p.dp; }
  near(gain, 7, 'DP on exit', .2);
  // One that dies on the way gives nothing.
  toStamp(b, 2); wait(b, .35);
  const again = summoned(b).filter(x => x.alive); assert.equal(again.length, 3);
  const d0 = p.dp; for (const x of again) b.kill(x, null);
  wait(b, 1); assert.ok(p.dp - d0 < 3);
});

test('an operator or a 拔山 on a character tile stops the print of its whole patch, and only that patch', async () => {
  // TA-1's patches: (5,2)+(5,3), and (4,1) alone.
  const { b, ink } = await field('ta-1');
  deploy(b, 'char_123_fang', [5, 3]);
  assert.deepEqual([...ink.blocked()].sort(), ['5,2', '5,3']);
  toStamp(b); wait(b, .35);
  assert.deepEqual(summoned(b).map(e => [Math.round(e.y), Math.round(e.x)]), [[4, 1]]);
  // TA-2: (1,2) Empty, (1,3) Soldier, (1,4) Empty are one patch; (3,3)+(4,3) and (3,5)+(4,5) are two more.
  const two = await field('ta-2');
  const warden = enemy(two.b, WARDEN, [1, 4]);
  assert.deepEqual([...two.ink.blocked()].sort(), ['1,2', '1,3', '1,4']);
  const hp = warden.hp;
  toStamp(two.b); near(two.b.time, 10, 'TA-2 starts at 30 of 40');
  // 拔山 takes the stamp scaled by its talent.
  const scale = two.stage.enemies[WARDEN].talents.bb['1.damage_scale'];
  near(hp - warden.hp, 3000 * scale, 'scaled stamp', 1);
  wait(two.b, .7);
  assert.deepEqual(summoned(two.b).map(e => [e.mem.inkSummon, Math.round(e.y)]).sort(), [['Fortune', 3], ['Fortune', 3]]);
  // An ordinary enemy stops nothing.
  const three = await field('ta-2');
  enemy(three.b, ARCHER, [1, 4]);
  assert.deepEqual([...three.ink.blocked()], []);
});

test('Soldier: two 操戈 appear 0.3 s apart and walk to the objective as enemies', async () => {
  const { b } = await field('ta-2');
  toStamp(b); const at = b.time;
  until(b, () => summoned(b).some(e => e.mem.inkSummon === 'Camp'), at + 1); near(b.time, at + .3, 'first soldier');
  assert.equal(summoned(b).filter(e => e.mem.inkSummon === 'Camp').length, 1);
  until(b, () => summoned(b).filter(e => e.mem.inkSummon === 'Camp').length === 2, at + 2); near(b.time, at + .6, 'second soldier');
  const soldiers = summoned(b).filter(e => e.mem.inkSummon === 'Camp');
  assert.ok(soldiers.every(e => e.defId === GIVER && e.side === 'enemy' && Math.round(e.y) === 1 && b.enemies.includes(e)));
  const total = b.total, life = b.life;
  until(b, () => soldiers.every(e => !e.alive), 80);
  assert.ok(soldiers.every(e => e.removeReason === 'leak'));
  assert.equal(b.total, total, 'not counted among the level\'s enemies');
  assert.equal(b.life, life - 2, 'but each costs a Life Point');
});

test('every Soldier tile of the field summons in one line: tile by tile, 0.3 s between each soldier', async () => {
  const { b, ink } = await field('ta-2');
  // A second Soldier tile left of the level's own: (1,2) comes before (1,3).
  assert.equal(ink.write(1, 2, 'Camp'), true); assert.equal(ink.write(1, 2, 'Camp'), false, 'only an empty tile takes a character');
  assert.equal(ink.write(3, 3, 'Camp'), false); assert.equal(ink.write(0, 0, 'Camp'), false);
  const seen = []; b.on('enemySpawn', ({ enemy }) => { if (/^stage-ink:/.test(enemy.tag ?? '') && enemy.defId === GIVER) seen.push([Math.round(enemy.x), b.time]); });
  toStamp(b); const at = b.time; wait(b, 2);
  assert.deepEqual(seen.map(x => x[0]), [2, 2, 3, 3]);
  seen.forEach(([, t], i) => near(t, at + .3 + i * .3, `soldier ${i + 1}`));
});

test('Soldier tiles on several rows summon bottom row first', async () => {
  // TA-EX-1: the level's Soldier tile is (3,1); (1,1) and (5,1) are empty tiles of the same column. Row 5 is the bottom.
  const { b, ink } = await field('ta-ex-1');
  assert.equal(ink.write(1, 1, 'Camp'), true); assert.equal(ink.write(5, 1, 'Camp'), true);
  assert.deepEqual([...ink.tiles.keys()].slice(0, 3), ['5,1', '5,3', '5,8']);
  const seen = []; b.on('enemySpawn', ({ enemy }) => { if (/^stage-ink:/.test(enemy.tag ?? '') && enemy.defId === GIVER + '_2') seen.push([Math.round(enemy.y), b.time]); });
  toStamp(b); const at = b.time; wait(b, 2.5);
  assert.deepEqual(seen.map(x => x[0]), [5, 5, 3, 3, 1, 1]);
  seen.forEach(([, t], i) => near(t, at + .3 + i * .3, `soldier ${i + 1}`));
});

test('Stamp (the Trigger character): a unit on it sets the stamps off at once, on its own clock of 5 of 10', async () => {
  // TA-3: the print starts at 25 of 40 (15 s); the Trigger tile is (6,4).
  const quiet = await field('ta-3');
  assert.equal(quiet.ink.tileName(6, 4), 'Stamp');
  toStamp(quiet.b); near(quiet.b.time, 15, 'nobody on the tile');
  const { b, ink } = await field('ta-3');
  const e = enemy(b, ARCHER, [6, 4]); e.profile.cannotDie = true;
  const keep = b.on('damaged', c => { if (c.target === e) e.hp = e.s.maxHp; });
  assert.equal(ink.triggered(), true);
  toStamp(b); near(b.time, 5, 'the Trigger is ready at 5 s');
  // Its clock starts again: 10 s later the unit, still there, sets the next one off; the print's own 40 s never run out.
  toStamp(b, 2); near(b.time, 15, 'second'); toStamp(b, 3); near(b.time, 25, 'third');
  // With nobody on it the Trigger stays full and the print's clock runs: 40 s after the last stamp.
  b.off(keep); b._remove(e, 'withdraw', null, true);
  toStamp(b, 4); near(b.time, 65, 'the print\'s own clock');
  // It was waiting, full: an operator stepping on sets it off at once. A device does not.
  const op = deploy(b, 'char_123_fang', [6, 4]); wait(b, .1);
  assert.equal(ink.prints, 5);
  assert.deepEqual(b.errors, []);
});

test('挟潮 stops on the first empty character tile and writes the Soldier character there, once', async () => {
  const { b, ink } = await field('ta-3');
  // (2,2) is empty. The check runs each second; the cast is the 1.167 s clip and writes at its event (0.667 s).
  const w = enemy(b, WRITER, [2, 2]);
  assert.equal(ink.character(2, 2), 'Empty');
  until(b, () => ink.character(2, 2) === 'Camp', 5);
  near(b.time, 1 + .6667, 'check at 1 s, written at the event', .08);
  assert.equal(ink.tileName(2, 2), 'Soldier');
  // Written: it never writes again, wherever it stands.
  wait(b, 1.5); w.x = 3; w.y = 2; wait(b, 4);
  assert.equal(ink.character(2, 3), 'Empty');
  // One standing on a tile that already has a character writes nothing and keeps its chance.
  const other = enemy(b, WRITER, [6, 6]); wait(b, 4);
  assert.equal(ink.character(6, 6), 'Fortune');
  other.x = 4; other.y = 2; until(b, () => ink.character(2, 4) === 'Camp', b.time + 4);
  assert.equal(ink.character(2, 4), 'Camp');
  // The new Soldier tiles are printed like any other.
  const seen = []; b.on('enemySpawn', ({ enemy: x }) => { if (/^stage-ink:/.test(x.tag ?? '') && x.defId === GIVER) seen.push(Math.round(x.x)); });
  b._remove(w, 'withdraw', null, true); b._remove(other, 'withdraw', null, true);
  const n = ink.prints; toStamp(b, n + 1); wait(b, 2);
  assert.deepEqual(seen, [2, 2, 4, 4]);
  assert.deepEqual(b.errors, []);
});

test('操戈 gives a layer of its ATK, DEF and RES to another enemy near it and dies; three layers at most, never to a 操戈', async () => {
  const { b, stage } = await field('ta-2');
  const bb = stage.enemies[GIVER].talents.bb, g = stage.enemies[GIVER].stats;
  const other = enemy(b, GIVER, [5, 6]), near1 = enemy(b, GIVER, [5, 6]);
  wait(b, 1); assert.ok(other.alive && near1.alive, 'two 操戈 give each other nothing');
  b._remove(other, 'withdraw', null, true); b._remove(near1, 'withdraw', null, true);
  const taker = enemy(b, ARCHER, [5, 3]), base = { atk: taker.s.atk, def: taker.s.def, res: taker.s.res };
  const far = enemy(b, GIVER, [5, 3 + Math.ceil(bb['1.range_radius']) + 2]);
  wait(b, 1); assert.ok(far.alive, 'out of its radius');
  b._remove(far, 'withdraw', null, true);
  for (let i = 1; i <= 4; i++) {
    const giver = enemy(b, GIVER, [5, 3]); wait(b, .2);
    const layers = Math.min(i, bb['1.max_stack_cnt']);
    assert.equal(giver.alive, i > bb['1.max_stack_cnt'], `giver ${i}`);
    near(taker.s.atk, base.atk + layers * g.atk * bb['1.atk_scale'], `ATK after ${i}`, .01);
    near(taker.s.def, base.def + layers * g.def * bb['1.def_scale'], `DEF after ${i}`, .01);
    near(taker.s.res, base.res + layers * g.res * bb['1.magic_resistance_scale'], `RES after ${i}`, .01);
    if (giver.alive) b._remove(giver, 'withdraw', null, true);
  }
  assert.equal(bb['1.max_stack_cnt'], 3);
  assert.deepEqual(b.errors, []);
});

test('挽弓 hits three times an attack and picks the unit on a character tile first', async () => {
  const { b } = await field('ta-2');
  // Both in its 1.9 range: one on the Empty tile (1,4), one on plain road (1,6); the archer between them on (1,5).
  const onTile = deploy(b, 'char_123_fang', [1, 4]), plain = deploy(b, 'char_208_melan', [1, 6]);
  const hits = [];
  b.on('damaged', c => { if (c.dmg?.tags?.includes('inkArcher')) hits.push({ t: b.time, target: c.target }); });
  const archer = enemy(b, ARCHER, [1, 5], true);
  until(b, () => hits.length >= 6, 20);
  assert.ok(hits.length >= 6, `hits ${hits.length}`);
  assert.ok(hits.every(h => h.target === onTile), 'the unit on the character tile');
  // Three to an attack, at the clip's three events.
  const first = hits.slice(0, 3), second = hits.slice(3, 6);
  near(first[1].t - first[0].t, .7667 - .7333, 'second shot', .04); near(first[2].t - first[0].t, .8 - .7333, 'third shot', .04);
  assert.ok(second[0].t - first[0].t > 1, 'the next attack is an attack interval later');
  assert.ok(archer.alive && plain.alive);
  // With nobody on a character tile it attacks the other.
  b._remove(onTile, 'withdraw', null, true); hits.length = 0;
  until(b, () => hits.length >= 3, 40);
  assert.ok(hits.length >= 3 && hits.every(h => h.target === plain));
});

test('the Ridge is reviewed from its pinned prefab and table', async () => {
  assert.deepEqual(ridgeChecks(), { body: true, tile: true, marks: true, guest: true, record: true });
  const ridge = { level: 1, skillLevel: 1 };
  assert.deepEqual(ridgeSource(ridge), ridgeDefinition(ridge));
  assert.throws(() => ridgeSource({ level: 30, skillLevel: 1 }), /Unsupported Ridge source/); assert.throws(() => ridgeDefinition({ level: 30, skillLevel: 1 }), /Unsupported device configuration/);
  assert.deepEqual(ridgeDefinition(ridge), { unitId: `device:${INK_RIDGE}`, name: 'Ridge', hp: 4000, def: 200, res: 0, block: 5, taunt: 0, blockRadiusSquare: .5, immune: ['stun', 'frozen', 'levitate', 'sleep'] });
  const native = await read('../data/arkpedia-device-native-source.json'), tables = await read('../data/arkpedia-device-source.json');
  const n = clone(native); n.prefabs[INK_RIDGE].components.find(c => '_tileOptions' in c.data).data._tileOptions.heightType = 0;
  assert.equal(ridgeChecks(n, tables).tile, false);
  const t = clone(tables); t.devices[INK_RIDGE].phases[0].attributesKeyFrames[0].data.blockCnt = 1;
  assert.equal(ridgeChecks(native, t).record, false);
});

test('Highland: the print puts a Ridge on the tile; its tile then is no character tile until the Ridge is gone', async () => {
  // TA-EX-1 (30 of 40: 10 s): Highland tiles on (1,8), (3,8), (5,8), each alone (no character tile beside it).
  const { b, ink } = await field('ta-ex-1');
  assert.equal(ink.tileName(3, 8), 'Highland');
  assert.deepEqual([...ink.blocked()], []);
  // The level's Soldier tile is in the same lane: its 操戈 would break this Ridge. Kept out of this test.
  b.on('enemySpawn', ({ enemy: x }) => { if (x.mem.inkSummon === 'Camp' || /^stage-ink:/.test(x.tag ?? '')) b.after(0, () => x.alive && x.defId !== INK_COOK && x.defId !== INK_FRIEND && b._remove(x, 'withdraw', null, true)); });
  toStamp(b); wait(b, .35);
  const ridge = ink.ridges.get('3,8');
  assert.ok(ridge?.alive); assert.equal(ridge.kind, 'device'); assert.equal(ridge.side, 'ally');
  assert.deepEqual([ridge.s.maxHp, ridge.s.def, ridge.s.blockCnt], [4000, 200, 5]);
  assert.ok(ridge.s.flags.targetFree && ridge.s.flags.noHeal);
  assert.deepEqual([...ink.ridges.keys()].sort(), ['1,8', '3,8', '5,8']);
  // Its tile is out: no character, nothing standing "on a character tile" there, and it joins nothing.
  assert.equal(ink.character(3, 8), null); assert.equal(ink.valid('3,8'), false); assert.equal(ink.valid('3,10'), true);
  // A ranged operator goes on top, on high ground and without blocking; a melee operator does not.
  assert.match(String(b._placementError('char_123_fang', 3, 8, { fromSkill: true })), /ranged tile|occupied/i);
  assert.equal(b._placementError('char_124_kroos', 3, 8, { fromSkill: true }), null);
  const kroos = b._deployOperator('char_124_kroos', 3, 8, 'LEFT', { fromSkill: true });
  assert.equal(kroos.mem.regularHostedBy, ridge); assert.equal(kroos.ground, false); assert.ok(kroos.s.flags.noBlock);
  // The operator on the Ridge stands on no character tile: it stops no print and takes no stamp.
  assert.equal(ink.onTile(kroos), false); assert.deepEqual([...ink.blocked()], []);
  const hp = kroos.hp, ridgeHp = ridge.hp;
  toStamp(b, 2); wait(b, .35);
  assert.equal(kroos.hp, hp); assert.equal(ridge.hp, ridgeHp, 'the stamps do not fall on a Ridge');
  assert.equal(ink.ridges.get('3,8'), ridge, 'no second Ridge');
  // When the Ridge goes, the operator on it dies, and the tile is a Highland tile again.
  b.kill(ridge, null); wait(b, .05);
  assert.equal(kroos.alive, false);
  assert.equal(ink.character(3, 8), 'Highland');
  toStamp(b, 3); wait(b, .35);
  assert.ok(ink.ridges.get('3,8').alive && ink.ridges.get('3,8') !== ridge);
  assert.deepEqual(b.errors, []);
});

test('an operator on a Highland tile stops its print like any other; an enemy standing there does not', async () => {
  const { b, ink } = await field('ta-ex-1');
  // TA-EX-1's Highland tiles stand alone: the operator on (3,8) stops that tile's print and no other.
  const fang = deploy(b, 'char_123_fang', [3, 8]);
  assert.equal(ink.onTile(fang), true);
  assert.deepEqual([...ink.blocked()], ['3,8']);
  const e = enemy(b, ARCHER + '_2', [5, 8]); e.profile.cannotDie = true;
  const keep = b.on('damaged', c => { if (c.target === e) e.hp = e.s.maxHp; });
  toStamp(b); wait(b, .35);
  assert.deepEqual([...ink.ridges.keys()].sort(), ['1,8', '5,8']);
  assert.equal(ink.character(3, 8), 'Highland'); assert.equal(ink.character(5, 8), null); assert.ok(e.alive);
  assert.deepEqual(b.errors, []);
  b.off(keep);
});

test('Food: a friendly 炊事 appears; the first operator within 1.0 of it gains 20 SP and it leaves', async () => {
  const { b, stage } = await field('ta-ex-1');
  assert.deepEqual(inkSummons(stage.rules.inkPrint, stage.geometry).sort(), [INK_FRIEND, INK_COOK, stage.rules.inkPrint.campEnemy].sort());
  const bb = stage.enemies[INK_COOK].talents.bb; assert.deepEqual([bb['2.range_radius'], bb['2.sp']], [1, 20]);
  // Food tiles on (1,3), (3,3), (5,3). An operator two tiles right of (3,3): the cook walks towards the objective... away or past.
  toStamp(b); wait(b, .35);
  const cooks = summoned(b).filter(e => e.defId === INK_COOK);
  assert.deepEqual(cooks.map(e => [e.side, Math.round(e.y), Math.round(e.x)]).sort(), [['neutral', 1, 3], ['neutral', 3, 3], ['neutral', 5, 3]]);
  assert.ok(cooks.every(e => e.profile.noAttack && e.profile.neutralExit));
  const cook = cooks.find(e => Math.round(e.y) === 3);
  b.addBuff(cook, { key: 'test:hold', persist: true, flags: { noMove: true } });
  // Out of reach: nothing. Within 1.0: the SP, and the cook is gone.
  const far = deploy(b, 'char_208_melan', [3, 5]); wait(b, .5);
  assert.ok(cook.alive);
  const given = []; b.on('spGain', c => { if (c.reason === 'external') given.push([c.unit, c.amount]); });
  const fang = deploy(b, 'char_123_fang', [3, 4]), before = fang.skill.sp, cost = fang.skill.spCost;
  assert.ok(before + 20 >= cost && before < cost, 'the gift fills this skill');
  b.step();
  // The skill's own SP: filled to its cost (6 + 20 of 25), one charge, nothing beyond.
  assert.deepEqual([fang.skill.sp, fang.skill.charges], [cost, 1]);
  assert.equal(cook.alive, false); assert.notEqual(cook.removeReason, 'leak');
  assert.deepEqual(given, [[fang, 20]], 'only the one near it, once');
  // The Ridges the same print put down close all three lanes: the other cooks wait behind them like anything that walks.
  const life = b.life, rest = cooks.filter(e => e !== cook);
  wait(b, 8);
  assert.ok(rest.every(e => e.alive && e.x < 7.6), 'waiting at the Ridge');
  // With the Ridges gone they walk off the field: no Life Point.
  for (const r of b.stageInk.ridges.values()) b.kill(r, null);
  until(b, () => rest.every(e => !e.alive), 45);
  assert.ok(rest.every(e => e.removeReason === 'leak')); assert.equal(b.life, life);
  assert.deepEqual(b.errors, []);
});
