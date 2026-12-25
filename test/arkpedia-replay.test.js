// SPDX-License-Identifier: GPL-3.0-or-later
// A recorded run plays again exactly, can be left at any point, and the page sends every command through it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { BattleRun, execute, parseRun } from '../server/sim/arkpedia-replay.js';
import { StandardBattle } from '../server/sim/arkpedia.js';
import { regularSummonCards, summonPlacementError } from '../server/sim/content/arkpedia-summon-deck.js';
import { summonUnitId } from '../shared/arkpedia/summons.js';
import { prepareRegularEnemyRuntime } from '../server/sim/content/arkpedia-enemy-runtime.js';
import { prepareRegularOperatorRuntime } from '../server/sim/content/arkpedia-operator-runtime.js';
import { prepareRegularDeviceRuntime } from '../server/sim/content/arkpedia-device-runtime.js';
import { createOperatorLibrary } from '../shared/arkpedia/operator-library.js';
import { createStageLibraryLoader } from '../shared/arkpedia/stage-library.js';
import { defaultBuild } from '../shared/arkpedia/loadout.js';

const root = new URL('../', import.meta.url), read = async path => JSON.parse(await readFile(new URL(path, root)));
const fetchLocal = async url => new Response(await readFile(new URL(String(url).replace(/^\//, ''), root)));
const [library, index] = [await read('data/arkpedia-library.json'), await read('data/arkpedia-operators.json')];

/** A builder of battles on one stage, as the page prepares them. */
async function stageBattles(id, squad, prepare = () => {}) {
  const operators = createOperatorLibrary(index, fetchLocal), { data } = operators;
  data.stage = await createStageLibraryLoader(fetchLocal).load(library.stages.find(entry => entry.id === id));
  await operators.ensureOperators(squad);
  const selection = { operators: squad.map(op => ({ ...defaultBuild(data.operators[op]) })), support: null };
  const ids = await operators.prepareBattle(selection), enemies = await prepareRegularEnemyRuntime(data.stage.enemies);
  data.enemies = enemies.records;
  const [operatorRuntime, deviceRuntime] = [await prepareRegularOperatorRuntime(ids), await prepareRegularDeviceRuntime(data.stage)];
  return seed => {
    const battle = new StandardBattle(data, selection, { nativeCombat: true, seed, operatorRuntime, enemyRuntime: enemies.runtime, deviceRuntime });
    battle.setViewport('fullscreen-workspace');
    battle.life = 1e6; battle.flags.dpPerSec = 4; // The squad may play badly for as long as the test needs.
    prepare(battle);
    return battle;
  };
}
/** Everything a player could tell two battles apart by. */
const state = b => JSON.stringify([b.tickCount, b.dp ?? b.players[0].dp, b.life, b.killed, b.finished, b.reason, b.rng.state ?? b.rng.s ?? null,
  b.units.map(u => [u.id, u.defId, u.alive, u.x, u.y, u.hp, u.skill?.sp, u.skill?.active, u.buffs.map(x => x.key)])]);
// The systems whose devices the page can activate (the flow generators and carts only stand in event stages).
const DEVICE_SYSTEMS = ['manualStageDevices', 'stageBombLoaders', 'stageRevenant', 'stageWeakeningNodes', 'stageMainline16', 'stageMainline17', 'stageSwordBearer', 'stageFlowGenerators', 'stageCarts'];
const DIRS = ['LEFT', 'RIGHT', 'UP', 'DOWN'];
/** Plays a stage by trying whatever is possible at uneven moments, half of it while the clock runs. */
function improvise(run, ticks, checkpoints) {
  const { battle } = run, g = { rows: battle.grid.rows, cols: battle.grid.cols };
  let n = 7;
  const pick = max => { n = n + 0x6D2B79F5 | 0; let t = Math.imul(n ^ n >>> 15, 1 | n); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) % max; };
  const attempt = (command, during) => {
    if (!during) { try { run.give(command); } catch { /* Refused: a player sees the reason and nothing is recorded. */ } return; }
    battle.queuePlayerOperation(() => { try { run.give(command); } catch { /* As above. */ } });
  };
  while (run.tick < ticks && !battle.finished) {
    if (pick(10) === 0) {
      const during = pick(2) === 1, bench = Object.keys(battle.bench), id = bench[pick(bench.length)], unit = battle.bench[id].unit;
      const at = { row: pick(g.rows), col: pick(g.cols), dir: DIRS[pick(4)] }, summons = regularSummonCards(battle);
      if (!unit?.alive) for (let i = 0; i < 40 && battle.placementError(id, at.row, at.col); i++) { at.row = pick(g.rows); at.col = pick(g.cols); }
      attempt(!unit?.alive ? { do: 'deploy', id, ...at } : pick(25) === 0 ? { do: 'retreat', id } : { do: 'skill', id }, during);
      const placed = battle.units.find(u => u.alive && u.mem.regularSummonCard);
      if (placed && pick(8) === 0) attempt({ do: 'retreatSummon', id: summonUnitId(placed) }, during);
      if (summons.length) {
        const card = summons[pick(summons.length)];
        for (let i = 0; !card.unit && i < 40 && summonPlacementError(battle, card.key, at.row, at.col); i++) { at.row = pick(g.rows); at.col = pick(g.cols); }
        attempt(!card.unit ? { do: 'summon', id: card.key, ...at } : { do: 'skill', id: summonUnitId(card.unit) }, during);
        if (card.unit && card.deck?.copyFrom) {
          const donor = card.deck.donorIds()[0];
          attempt({ do: 'copyOpen', id: summonUnitId(card.unit) }, during);
          attempt(donor && pick(3) ? { do: 'copy', id: summonUnitId(card.unit), donor, dir: at.dir } : { do: 'copyCancel', id: summonUnitId(card.unit) }, during);
        }
      }
      for (const system of DEVICE_SYSTEMS) for (const [key, device] of battle[system]?.entries ?? [])
        if (pick(4) === 0) attempt({ do: 'device', id: key, kind: device.spec.kind }, during);
      for (const [unitId] of battle.mvpStageTokens) if (pick(3) === 0) {
        const tiles = [];
        for (let row = 0; row < g.rows; row++) for (let col = 0; col < g.cols; col++) if (!battle.tokenPlacementError(unitId, row, col)) tiles.push([row, col]);
        if (tiles.length) { const [row, col] = tiles[pick(tiles.length)]; attempt({ do: 'supply', id: unitId, row, col, dir: at.dir }, during); }
      }
      const supplied = battle.units.find(u => u.alive && u.mem.stageSupplyId);
      if (supplied && pick(6) === 0) attempt({ do: 'retreatSupply', id: supplied.mem.stageSupplyId }, during);
      if (unit?.alive) attempt({ do: 'secondary', id }, during);
    }
    if (run.tick % 150 === 0) checkpoints.set(run.tick, state(battle));
    run.step();
  }
}

const SQUAD = ['char_123_fang', 'char_136_hsguma', 'char_103_angel', 'char_010_chen', 'char_147_shining', 'char_112_siege', 'char_249_mlyss', 'char_4087_ines', 'char_4193_lemuen'];
const ADAPTERS = ['char_4202_haruka', 'char_394_hadiya', 'char_110_deepcl', 'char_4123_ela', 'char_250_phatom', 'char_1034_jesca2'];
const given = new Set();
// Main-story stages that between them have every device and supply a player can use there.
const RUNS = [['5-10', SQUAD], ['7-10', SQUAD], ['1-7', ADAPTERS], ['10-7', SQUAD], ['16-10', SQUAD], ['3-6', ADAPTERS], ['13-10', ADAPTERS], ['14-18', SQUAD], ['15-14', SQUAD],
  ['15-2', ADAPTERS], ['h17-4', SQUAD], ['1-6', ADAPTERS], ['5-6', ADAPTERS], ['7-18', SQUAD], ['9-10', ADAPTERS], ['11-11', SQUAD], ['14-3', ADAPTERS]];
for (const [stage, squad] of RUNS) test(`a run of ${stage} plays again tick for tick`, async () => {
  const make = await stageBattles(stage, squad, battle => {
    // The cores of 14-18 open late in its last fight.
    if (battle.stageRevenant) { battle.stageRevenant.beams.on = true; for (const core of battle.stageRevenant.cores) { core.second = true; core.sp = core.spec.spCost; } }
    // Theresis's skill on 15-2 charges by the hits taken.
    if (battle.stageSwordBearer) battle.on('tick', () => { for (const { unit } of battle.stageSwordBearer.entries.values()) if (unit.mem.swordBearer) unit.mem.swordBearer.sp = 99; });
  }), first = new BattleRun(make, { seed: 1234 }), checkpoints = new Map();
  improvise(first, stage === '15-2' ? 6000 : 3000, checkpoints);
  const saved = JSON.parse(JSON.stringify(first.record()));
  if (process.env.REPLAY_VERBOSE === '2') console.log(stage, first.battle.reason, JSON.stringify(saved.log), Object.keys(first.battle.bench));
  if (process.env.REPLAY_VERBOSE) console.log(stage, saved.end, Object.entries(Object.groupBy(saved.log, ([, , c]) => c.do)).map(([k, v]) => k + ':' + v.length).join(' '));
  assert.ok(saved.log.length > 12, `${saved.log.length} commands`);
  assert.ok(new Set(saved.log.map(([, during]) => during)).size === 2, 'commands both during and between ticks');
  for (const [, , command] of saved.log) given.add(command.do === 'device' ? command.kind : command.do === 'supply' ? 'supply ' + command.id : command.do);
  const again = new BattleRun(make, { seed: saved.seed, follow: saved });
  while (!again.atEnd) {
    // Before a step, every command given since the last one is in.
    if (checkpoints.has(again.tick)) assert.equal(state(again.battle), checkpoints.get(again.tick), `tick ${again.tick}`);
    again.step();
  }
  assert.equal(again.broken, null);
  assert.equal(state(again.battle), state(first.battle));
  assert.deepEqual(again.record(), first.record());
});

test('those runs gave every kind of command', () => {
  if (process.env.REPLAY_VERBOSE) console.log([...given].join(', '));
  const wanted = ['deploy', 'summon', 'retreat', 'retreatSummon', 'retreatSupply', 'skill', 'secondary', 'blast', 'reveal', 'loader', 'core-amplifier', 'weakening-node', 'hidden-tunnel', 'firewall', 'sword-bearer'];
  assert.deepEqual(wanted.filter(kind => !given.has(kind)), []);
  assert.ok([...given].filter(kind => kind.startsWith('supply ')).length >= 6, 'every kind of supply');
});

test('leaving a replay keeps what has happened, drops the rest, and the new run plays again too', async () => {
  const make = await stageBattles('5-10', SQUAD), first = new BattleRun(make, { seed: 5 });
  improvise(first, 1500, new Map());
  const saved = first.record(), middle = saved.log[Math.floor(saved.log.length / 2)][0], run = new BattleRun(make, { seed: saved.seed, follow: saved });
  while (run.tick < middle) run.step();
  const kept = run.log.length, free = Object.keys(run.battle.bench).find(id => run.battle.bench[id].unit?.alive);
  assert.ok(kept > 0 && kept < saved.log.length);
  assert.throws(() => run.give({ do: 'retreat', id: 'nobody' })); // A refused command leaves the replay going.
  assert.equal(run.following, true);
  run.give({ do: 'retreat', id: free });
  assert.equal(run.following, false);
  for (let i = 0; i < 300; i++) run.step();
  assert.equal(run.log.length, kept + 1);
  const second = new BattleRun(make, { seed: saved.seed, follow: run.record() });
  while (!second.atEnd) second.step();
  assert.equal(state(second.battle), state(run.battle));
});

test('a run can be looked back at, and going past its end continues it', async () => {
  const make = await stageBattles('5-10', SQUAD), run = new BattleRun(make, { seed: 5 });
  improvise(run, 900, new Map());
  const before = run.record(), follow = run.review();
  assert.deepEqual([follow, run.atEnd, run.tick], [before, true, 900]);
  const back = new BattleRun(make, { seed: run.seed, follow });
  while (back.tick < 400) back.step();
  assert.ok(back.following && !back.atEnd);
  while (!back.atEnd) back.step();
  assert.equal(state(back.battle), state(run.battle));
  back.step(); run.step();
  assert.deepEqual([back.following, run.following], [false, false]);
  assert.equal(state(back.battle), state(run.battle));
});

test("Muelsyse's copies are part of a run", async () => {
  const make = await stageBattles('5-10', ['char_249_mlyss', 'char_208_melan', 'char_103_angel']);
  const play = donor => {
    const run = new BattleRun(make, { seed: 3 }), { battle } = run, id = 'char_249_mlyss';
    const place = (command, error) => {
      for (let row = 0; row < 9; row++) for (let col = 0; col < 13; col++) for (const dir of ['RIGHT']) if (!error(row, col)) return run.give({ ...command, row, col, dir });
      throw Error('No tile for ' + command.id);
    };
    while (battle.placementError(id, 0, 0) === 'Not enough DP.' || battle.dp < 60) run.step();
    place({ do: 'deploy', id }, (row, col) => battle.placementError(id, row, col));
    const card = regularSummonCards(battle).find(summon => summon.deck?.copyFrom);
    place({ do: 'summon', id: card.key }, (row, col) => summonPlacementError(battle, card.key, row, col));
    const shape = summonUnitId(regularSummonCards(battle).find(summon => summon.deck?.copyFrom).unit ?? battle.allyUnits.find(unit => unit.kind === 'token'));
    for (let i = 0; i < 6000; i++) { try { if (run.give({ do: 'copyOpen', id: shape })) break; } catch { /* Not ready. */ } run.step(); }
    assert.equal(run.give(donor ? { do: 'copy', id: shape, donor, dir: 'UP' } : { do: 'copyCancel', id: shape }), true);
    for (let i = 0; i < 200; i++) run.step();
    return run;
  };
  for (const donor of ['char_208_melan', null]) {
    const run = play(donor), again = new BattleRun(make, { seed: 3, follow: JSON.parse(JSON.stringify(run.record())) });
    while (!again.atEnd) again.step();
    assert.equal(again.broken, null);
    assert.equal(state(again.battle), state(run.battle));
  }
});

test('only a whole recorded run is read back from storage', () => {
  const run = { seed: 4, log: [[0, 0, { do: 'skill', id: 'a' }], [9, 1, { do: 'retreat', id: 'a' }]], end: 20 };
  assert.deepEqual(parseRun(run), run);
  for (const bad of [null, {}, { ...run, seed: 'x' }, { ...run, end: 5 }, { ...run, log: [[0, 0, { do: 'toString' }]] }, { ...run, log: [[0, 2, { do: 'skill' }]] }, { ...run, log: [null] }])
    assert.equal(parseRun(bad), null);
});

test('a recorded command the battle no longer accepts hands the battle to the player', async () => {
  const make = await stageBattles('5-10', SQUAD), run = new BattleRun(make, { seed: 1, follow: { log: [[30, 0, { do: 'retreat', id: SQUAD[0] }], [60, 1, { do: 'skill', id: SQUAD[0] }]], end: 90 } });
  while (run.following && !run.atEnd) run.step();
  assert.deepEqual([run.tick, run.broken.tick, run.broken.reason, run.log], [30, 30, 'Operator is not deployed.', []]);
  assert.throws(() => execute(run.battle, { do: 'constructor' }), /Unknown command/);
});

test('cw-p-1 steering commands record, reject refused steers, and replay tick for tick', async () => {
  const make = await stageBattles('cw-p-1', ['char_123_fang']);
  const first = new BattleRun(make, { seed: 9 }), { battle } = first;
  while (battle.time < 3) first.step();
  assert.throws(() => first.give({ do: 'steer', row: 1, col: 1 }), /rail/);
  assert.equal(first.log.length, 0, 'a refused steer is not recorded');
  assert.equal(first.give({ do: 'steer', row: 4, col: 8 }), true);
  for (let i = 0; i < 6; i++) first.step();
  assert.throws(() => first.give({ do: 'steer', row: 5, col: 3 }), /still moving/);
  while (battle.time < 8) first.step();
  assert.equal(first.give({ do: 'steer', row: 5, col: 3 }), true);
  while (battle.time < 20) first.step();
  const saved = JSON.parse(JSON.stringify(first.record()));
  assert.deepEqual(saved.log.map(([, , cmd]) => cmd), [
    { do: 'steer', row: 4, col: 8 },
    { do: 'steer', row: 5, col: 3 },
  ]);
  const again = new BattleRun(make, { seed: saved.seed, follow: saved });
  while (!again.atEnd) again.step();
  assert.equal(again.broken, null);
  assert.equal(state(again.battle), state(first.battle));
  assert.deepEqual(again.record(), first.record());
});

test('replay-bar formats every replay command including steer and seeks across steer actions', async () => {
  const { TEXT, createReplayBar } = await import('../public/arkpedia/replay-bar.js');
  const replaySource = await readFile(new URL('server/sim/arkpedia-replay.js', root), 'utf8');
  const commandsBlock = replaySource.match(/const COMMANDS = \{([\s\S]*?)\n\};/)?.[1] ?? '';
  const commandKeys = [...commandsBlock.matchAll(/^\s{2}([a-zA-Z]+):/gm)].map(m => m[1]).sort();
  assert.deepEqual(Object.keys(TEXT.actions).sort(), commandKeys, 'every COMMANDS entry has a replay-bar formatter');
  assert.equal(typeof TEXT.actions.steer(), 'string');

  // Minimal DOM harness for createReplayBar UI updates and seek buttons.
  const makeEl = tag => {
    const el = {
      tag, className: '', hidden: false, disabled: false, title: '', textContent: '', value: '', max: '',
      dataset: {}, attrs: {}, children: [],
      style: { props: {}, setProperty(k, v) { this.props[k] = v; } },
      classList: { set: new Set(), toggle(k, on) { on ? this.set.add(k) : this.set.delete(k); } },
      setAttribute(k, v) { this.attrs[k] = v; },
      append(...nodes) { this.children.push(...nodes); },
      set innerHTML(v) { this._html = v; this.children = []; },
      get innerHTML() { return this._html ?? ''; },
      querySelector(sel) { return this._parts?.[sel] ?? null; },
    };
    return el;
  };
  const prevDocument = globalThis.document;
  globalThis.document = {
    createElement(tag) {
      const el = makeEl(tag);
      if (tag === 'div') {
        const parts = {
          '.replay-marks': makeEl('div'), 'input': makeEl('input'), '.replay-time': makeEl('output'),
          '.replay-previous': makeEl('button'), '.replay-next': makeEl('button'),
          '.replay-play': makeEl('button'), '.replay-close': makeEl('button'),
        };
        el._parts = parts;
      }
      return el;
    },
  };
  try {
    const seeks = [];
    const bar = createReplayBar({ names: () => null, dt: 1 / 30, seek: t => seeks.push(t), play() {}, close() {} });
    const follow = { seed: 9, end: 600, log: [[90, 0, { do: 'steer', row: 4, col: 8 }], [240, 1, { do: 'steer', row: 5, col: 3 }]] };
    bar.show(follow);
    assert.deepEqual(bar.element._parts['.replay-marks'].children.map(m => m.dataset.do), ['steer', 'steer']);
    bar.update(0);
    assert.match(bar.element._parts['.replay-next'].title, /Steer Planetary Debris/);
    bar.element._parts['.replay-next'].onclick();
    assert.deepEqual(seeks, [90]);
    bar.update(150);
    assert.match(bar.element._parts['.replay-previous'].title, /Steer Planetary Debris/);
    assert.match(bar.element._parts['.replay-next'].title, /Steer Planetary Debris/);
    bar.element._parts['.replay-previous'].onclick();
    assert.deepEqual(seeks, [90, 89]);
    bar.update(600);
    assert.equal(bar.element._parts['.replay-next'].disabled, true);
  } finally {
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }
});

test('the page gives a battle no command except through the run', async () => {
  const app = await readFile(new URL('public/arkpedia/app.js', root), 'utf8');
  const direct = app.match(/\b(?:battle|current)\.(?:deploy(?:Operator|Token)|retreat\w*|activate\w*|secondaryAction\w*|(?:stage|manual)\w+\.(?:activate|retreat|steer)|step)\(|\b(?:deploy|retreat)RegularSummon\(|FlowingShapeCopyInteraction\.open\(\w+\)/g) ?? [];
  assert.deepEqual(direct, []);
});
