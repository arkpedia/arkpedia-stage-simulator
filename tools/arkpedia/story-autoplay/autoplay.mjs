// SPDX-License-Identifier: GPL-3.0-or-later
// Headless story auto-player: plans a squad from an account export and plays a stage with legal actions only
// (deploy on DP and cooldown, retreat, manual skill activation). It never edits battle state except the
// recon run, which lifts the life cap to observe every enemy's path. Used to find mechanics defects:
// thrown errors, `battle.errors`, stalls and stages that cannot be cleared with a strong roster.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { loadOperatorData } from '../../../shared/arkpedia/operator-library.js';
import { applyStage, loadStageCatalogue } from '../../../shared/arkpedia/stages.js';
import { recordFor } from '../../../shared/arkpedia/loadout.js';
import { excludedStageOperators, stageSquadLimit, stageUsesFixedSquad } from '../../../shared/arkpedia/stage-roster.js';
import { StandardBattle } from '../../../server/sim/arkpedia.js';
import { prepareRegularOperatorRuntime } from '../../../server/sim/content/arkpedia-operator-runtime.js';
import { prepareRegularEnemyRuntime } from '../../../server/sim/content/arkpedia-enemy-runtime.js';
import { prepareRegularDeviceRuntime } from '../../../server/sim/content/arkpedia-device-runtime.js';
import { absoluteRangeKeys } from '../../../server/sim/targeting.js';
import { COLS } from '../../../server/sim/constants.js';
import { accountBuilds, readAccount } from './account.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const localAsset = async url => new Response(await readFile(root + url.replace(/^\//, '')));
const DIRS = ['RIGHT', 'UP', 'LEFT', 'DOWN'];
const DELTA = { RIGHT: [0, 1], LEFT: [0, -1], UP: [1, 0], DOWN: [-1, 0] }; // rows are bottom-first
const key = (r, c) => r * COLS + c;

export async function createSession(accountPath) {
  const [library, catalogue] = await Promise.all([loadOperatorData(localAsset), loadStageCatalogue(localAsset)]);
  const { builds, unmatched } = accountBuilds(readAccount(accountPath), library.data.operators);
  await library.ensureOperators(Object.keys(builds));
  const session = { library, catalogue, builds, unmatched };
  session.moduleRefused = await dropRefusedModules(session);
  return session;
}

/**
 * Reviewed kits that pin their source inputs refuse a record a module changed (they throw at deploy). Deploy each
 * moduled build once on 0-1 and field the ones refused without their module; returns their ids.
 */
async function dropRefusedModules(session) {
  const refused = [];
  for (const [id, entry] of Object.entries(session.builds)) {
    if (!entry.options.some(o => o.module)) continue;
    try {
      const { make } = await prepareStage(session, '0-1', [entry.options[0]]);
      const b = make(1); b.addDp('arkpedia', 99);
      let unit = null;
      for (let r = b.rect.r0; r <= b.rect.r1 && !unit; r++) for (let c = b.rect.c0; c <= b.rect.c1 && !unit; c++)
        if (!b.placementError(id, r, c)) unit = b.deployOperator(id, r, c, 'RIGHT');
      for (let i = 0; i < 30; i++) b.step();
    } catch {
      refused.push(id);
      entry.options = entry.options.map(({ module, ...o }) => o);
    }
  }
  return refused;
}

/** Prepare one stage for a squad; returns a battle factory. applyStage mutates the shared library data. */
export async function prepareStage(session, stageId, operators, { strategic = [] } = {}) {
  const { library, catalogue } = session;
  // `strategic`: a Strategic Simulation stage's chosen optional conditions (strategic-simulation.js keys).
  const { entry } = await applyStage(library.data, catalogue, stageId, localAsset, { strategic });
  const data = library.data;
  const fixed = stageUsesFixedSquad(data.stage);
  const selection = { operators: fixed ? [] : operators };
  const ids = await library.prepareBattle(selection);
  const [operatorRuntime, enemies, deviceRuntime] = await Promise.all([
    prepareRegularOperatorRuntime(ids), prepareRegularEnemyRuntime(data.enemies), prepareRegularDeviceRuntime(data.stage)]);
  const battleData = { ...data, enemies: enemies.records };
  const make = (seed = 1) => {
    const battle = new StandardBattle(structuredClone(battleData), selection, { seed, nativeCombat: process.env.AUTOPLAY_LEGACY !== '1', playerModules: true, operatorRuntime, enemyRuntime: enemies.runtime, deviceRuntime });
    battle.setViewport('fullscreen-workspace');
    return battle;
  };
  return { entry, data: battleData, fixed, selection, make };
}

/** Stage facts without a squad (fixed-squad stages still need theirs). */
export async function stageInfo(session, stageId, { strategic = [] } = {}) {
  const { library, catalogue } = session;
  await applyStage(library.data, catalogue, stageId, localAsset, { strategic });
  const stage = library.data.stage;
  return { stage, fixed: stageUsesFixedSquad(stage), limit: stageSquadLimit(stage),
    excluded: excludedStageOperators(stage, library.data.operators), unitLimit: stage.battle.unit_limit };
}

/** Run with no deployments and unlimited life; record where and when enemies walk or fly. */
export function recon(battle, { maxTime = 900 } = {}) {
  battle.life = 1e9;
  const traffic = new Map(), first = new Map(), seen = new Map();
  const tracks = new Map();
  const sample = 0.25; let next = 0;
  const leaked = new Map();
  battle.on('enemyLeak', ({ enemy }) => leaked.set(enemy.id, battle.time));
  // Hazard: seconds each tile spends inside a pollution field (Twigs That Crave, Witherer death zones, Originium
  // pollution), weighted by damage. An operator
  // there takes pure damage every second, so the planner avoids those tiles.
  const hazard = new Map(), { r0, r1, c0, c1 } = battle.rect;
  const bombPaths = new Map();
  while (!battle.finished && battle.time < maxTime) {
    battle.step();
    if (battle.time < next) continue;
    next += sample;
    for (const zone of battle._corruptionZones ?? []) {
      if (battle.time >= zone.until) continue;
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        const inside = zone.contains ? zone.contains({ x: c, y: r }) : Math.hypot(c - zone.x, r - zone.y) <= zone.r + 1e-9;
        if (inside) hazard.set(key(r, c), (hazard.get(key(r, c)) ?? 0) + sample);
      }
    }
    // Originium pollution (toxic tiles, Chimera and storm auras) can be far stronger, such as chapter 14's 200 true
    // damage a second: weigh each source by its damage per second against the Twigs' 50.
    for (const src of battle._originiumPollution?.values() ?? []) {
      if (src.owner && !(src.owner.alive && src.owner.deployed && !src.owner.hidden)) continue;
      const weight = sample * Math.max(0.5, (src.damage ?? 50) / (src.interval || 1) / 50);
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        const probe = { x: c, y: r, side: 'ally', kind: 'operator', alive: true, deployed: true, isFlying: false, s: { flags: {} }, def: {} };
        let inside = false; try { inside = src.contains(probe); } catch { inside = false; }
        if (inside) hazard.set(key(r, c), (hazard.get(key(r, c)) ?? 0) + weight);
      }
    }
    // Explosives Loading Points (chapter 13): send every bomb when ready and keep its carrier hit, as a guarding
    // operator would, so the bomb runs its whole route; its tiles are where a guard must reach the carrier.
    const loaders = battle.stageBombLoaders;
    if (loaders?.entries?.size) {
      for (const [id, d] of loaders.entries) {
        try { if (!loaders.error(id)) loaders.activate(id); } catch { /* not ready */ }
        const bomb = d.bomb; if (!bomb?.alive) continue;
        const ab = bomb.mem?.ab?.list?.find(x => typeof x.carrierHit === 'function');
        if (ab) ab.carrierHit(battle, bomb, ab);
        const path = bombPaths.get(id) ?? new Set(); bombPaths.set(id, path);
        path.add(key(Math.round(bomb.y), Math.round(bomb.x)));
      }
    }
    for (const e of battle.enemies) {
      if (!e.alive || e.hidden) continue;
      if (e.mem?.bombMain) continue; // a bomb's carrier is no lane
      const r = Math.round(e.y), c = Math.round(e.x), k = key(r, c), fly = e.motion === 'FLY';
      const t = traffic.get(k) ?? { ground: 0, air: 0, hp: 0, enemies: new Set(), airEnemies: new Set() };
      if (fly) { t.air += sample; t.airEnemies.add(e.id); } else { t.ground += sample; t.enemies.add(e.id); }
      t.hp += sample * (e.base?.maxHp ?? e.stats?.maxHp ?? 1000) / 1000;
      traffic.set(k, t);
      if (!first.has(k)) first.set(k, battle.time);
      if (!tracks.has(e.id)) tracks.set(e.id, { fly, hp: e.base?.maxHp ?? 0, tiles: [], home: [e.homeR, e.homeC] });
      const tr = tracks.get(e.id); if (tr.tiles.at(-1)?.[0] !== k) tr.tiles.push([k, battle.time]);
      seen.set(e.id, battle.time);
    }
  }
  // Only tracks that reach a protection point define lanes and arrival times; stationary or self-removing enemies
  // keep their traffic (ranged coverage) but not a goal arrival.
  for (const [id, tr] of tracks) { tr.leaked = leaked.has(id); if (tr.leaked) tr.tiles.push([tr.tiles.at(-1)[0], leaked.get(id)]); }
  for (const [id, tr] of tracks) if (!tr.leaked) tracks.delete(id);
  // Remaining time to the end of each track approximates distance to the protection point.
  const remaining = new Map();
  for (const tr of tracks.values()) {
    const end = tr.tiles.at(-1)?.[1] ?? 0;
    for (const [k, t] of tr.tiles) remaining.set(k, Math.min(remaining.get(k) ?? Infinity, end - t));
  }
  return { traffic, first, tracks, remaining, hazard, bombPaths, duration: battle.time, total: tracks.size };
}

const ROLE = { PIONEER: 'vanguard', TANK: 'blocker', WARRIOR: 'blocker', SNIPER: 'ranged', CASTER: 'ranged', MEDIC: 'medic', SUPPORT: 'support', SPECIAL: 'special' };
export function power(op, build) {
  return op.rarity * 12 + build.elite * 10 + build.level / 9 + (build.skillRank ?? 0) * 0.8 + build.potential * 0.3;
}

const DP_SKILL = /charge_cost|_bearer|myrtle|elysm|sleach|texas_1|scave|bpipe|vigna|wyvern|zebra/;
/** Choose one skill option: vanguards keep a DP skill; otherwise highest rank, later skills on ties. */
export function chooseOption(entry, rng = null, op = null) {
  let opts = [...entry.options].sort((a, b) => (b.skillRank ?? 0) - (a.skillRank ?? 0) || (b.skillIndex ?? 0) - (a.skillIndex ?? 0));
  if (op?.profession === 'PIONEER') {
    const dp = opts.filter(o => DP_SKILL.test(o.skillId ?? '') || (op.subProfessionId === 'bearer' && o.skillIndex === 0));
    if (dp.length) opts = [...dp, ...opts.filter(o => !dp.includes(o))];
    return opts[0];
  }
  if (rng && opts.length > 1 && rng() < 0.25) return opts[1 + Math.floor(rng() * (opts.length - 1))];
  return opts[0];
}

export function mulberry(seed) {
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

/** Squad of up to `limit` from the account, balanced by role. */
/** `economy`: score each candidate down by its DP cost (2.5 per point) and take an extra vanguard, for stages whose
 * early lanes arrive before the strongest (and dearest) operators can be paid for. */
export function chooseSquad(session, info, { rng = null, quota = null, banned = new Set(), airShare = 0, economy = false } = {}) {
  const ops = session.library.data.operators;
  const costOf = c => { try { return recordFor(c.build, session.library.data, { playerModules: true }).stats.cost; } catch { return 99; } };
  const dpCap = info.stage?.battle.max_dp ?? 99;
  const want = quota ?? (airShare > 0.3 ? { vanguard: economy ? 3 : 2, sniper: 4, blocker: economy ? 2 : 3, caster: 1, medic: 2 }
    : { vanguard: economy ? 3 : 2, blocker: economy ? 3 : 4, sniper: 2, caster: 2, medic: 2, support: 0, special: 0 });
  const pools = {};
  for (const entry of Object.values(session.builds)) {
    const op = ops[entry.id];
    if (!op || op.summaryOnly || info.excluded.has(entry.id) || banned.has(entry.id)) continue;
    let role = ROLE[op.profession] ?? 'special';
    if (role === 'ranged') role = op.profession === 'SNIPER' ? 'sniper' : 'caster';
    const build = chooseOption(entry, rng, op);
    const dpBonus = op.profession === 'PIONEER' ? ({ bearer: 20, charger: 6, pioneer: 4 }[op.subProfessionId] ?? 0) : 0;
    const cand = { id: entry.id, op, build, role: role === 'sniper' || role === 'caster' ? 'ranged' : role };
    // Chapter 12 caps DP at 15 or 20: an operator that costs more can never be placed, and would hold up the whole plan.
    if (dpCap < 99 && costOf(cand) > dpCap) continue;
    cand.score = power(op, build) + dpBonus + (rng ? rng() * 6 : 0) - (economy ? costOf(cand) * 2.5 : 0);
    (pools[role] ??= []).push(cand);
  }
  for (const pool of Object.values(pools)) pool.sort((a, b) => b.score - a.score);
  const squad = [], identities = new Set();
  const take = (role, n) => {
    for (const cand of pools[role] ?? []) {
      if (n <= 0 || squad.length >= info.limit) break;
      const identity = cand.op.formOf ?? cand.id;
      if (identities.has(identity)) continue;
      identities.add(identity); squad.push(cand); n--;
    }
  };
  // Vanguards: at most one flagbearer (DP), the rest Pioneers/Chargers that can hold a lane early.
  if (pools.vanguard) {
    const bearer = pools.vanguard.find(c => c.op.subProfessionId === 'bearer');
    const rest = pools.vanguard.filter(c => c.op.subProfessionId !== 'bearer');
    pools.vanguard = [...(bearer ? [bearer] : []), ...rest.filter(c => c.op.subProfessionId === 'pioneer'), ...rest.filter(c => c.op.subProfessionId !== 'pioneer')];
  }
  // Fliers: guarantee one cheap sniper that can be down before the first drone arrives.
  if (airShare > 0 && pools.sniper) {
    const cheap = [...pools.sniper].filter(c => costOf(c) <= 13).sort((a, b) => b.score - a.score)[0];
    if (cheap) { pools.sniper = [cheap, ...pools.sniper.filter(c => c !== cheap)]; }
  }
  for (const [role, n] of Object.entries(want)) take(role, n);
  return squad;
}

function rangeKeysFor(record, r, c, dir) {
  return absoluteRangeKeys(record.rangeGrid ?? [[0, 0]], r, c, dir, 0);
}

/** Direction for a melee blocker: face along the incoming traffic (toward tiles enemies come from). */
function blockerDir(scan, r, c) {
  let best = 'LEFT', bestScore = -1;
  for (const d of DIRS) {
    const [dr, dc] = DELTA[d]; let s = 0;
    for (let k = 1; k <= 2; k++) {
      const t = scan.recon.traffic.get(key(r + dr * k, c + dc * k)); const rem = scan.recon.remaining.get(key(r + dr * k, c + dc * k));
      const here = scan.recon.remaining.get(key(r, c)) ?? 0;
      if (t && rem != null && rem > here) s += (t.ground + t.air) / k;
    }
    if (s > bestScore) { bestScore = s; best = d; }
  }
  return best;
}

/**
 * Plan placements for a squad on the battle grid.
 * Blockers: greedy cover of ground enemies by tile, preferring tiles with time left before the goal.
 * Ranged: maximise covered traffic in range. Medics: cover the most planned allies.
 */
/** `laneBy`: 'route' groups tracks by spawn tile and protection point reached; 'spawn' by spawn alone (the older
 * grouping, which suits stages where one spawn feeds nearby goals through a shared choke).
 * `legacy`: the planner before DP timing (spawn lanes, no landing-time tile penalty, cheapest-sniper anti-air on its
 * own tile). Neither planner clears every stage the other does, so the runner tries both. */
export function makePlan(battle, recon, squad, data, { rng = null, focus = null, laneBy = 'route', legacy = false } = {}) {
  if (legacy) laneBy = 'spawn';
  const grid = battle.grid, rect = battle.rect, taken = new Set(), plan = [];
  const jitter = () => (rng ? 0.8 + rng() * 0.4 : 1);
  // Tiles inside a pollution field most of the battle score far lower (the legacy planner ignores them).
  const safe = k => legacy ? 1 : 1 - 0.85 * Math.min(1, (recon.hazard?.get(k) ?? 0) / Math.max(60, recon.duration * 0.25));
  const tiles = [];
  for (let r = rect.r0; r <= rect.r1; r++) for (let c = rect.c0; c <= rect.c1; c++) tiles.push([r, c, grid.tile(r, c)]);
  const tileAt = new Map(tiles.map(([r, c, t]) => [key(r, c), [r, c, t]]));
  const deployable = (pos, t) => t.build === 'ALL' || t.build === pos;
  const scan = { recon };
  const recCache = new Map(), record = s => recCache.get(s.id) ?? (recCache.set(s.id, recordFor(s.build, data, { playerModules: true })), recCache.get(s.id));
  // Lanes: ground tracks grouped by spawn tile and goal. Urgency = earliest arrival at the goal.
  const lanes = new Map();
  for (const [id, tr] of recon.tracks) {
    if (tr.fly || !tr.tiles.length) continue;
    // A lane is a route: spawn tile to the protection point it reaches. Grouping by spawn alone merges an early rush
    // to one goal with later traffic to another, and the blocker then covers the later traffic.
    const laneKey = laneBy === 'spawn' ? `${tr.tiles[0][0]}>${tr.home}` : `${tr.tiles[0][0]}>${tr.tiles.at(-1)[0]}`;
    const lane = lanes.get(laneKey) ?? { key: laneKey, ids: new Set(), arrival: Infinity, spawnAt: Infinity, tiles: new Map(), reach: new Map() };
    lane.ids.add(id);
    const end = tr.tiles.at(-1)[1];
    lane.arrival = Math.min(lane.arrival, end); lane.spawnAt = Math.min(lane.spawnAt, tr.tiles[0][1]);
    for (const [k, t] of tr.tiles) {
      const rem = end - t; lane.tiles.set(k, Math.min(lane.tiles.get(k) ?? Infinity, rem));
      lane.reach.set(k, Math.min(lane.reach.get(k) ?? Infinity, t)); // when the lane's first enemy gets here
    }
    lanes.set(laneKey, lane);
  }
  const laneList = [...lanes.values()].sort((a, b) => a.arrival - b.arrival);
  const laneOfId = new Map(); for (const lane of laneList) for (const id of lane.ids) laneOfId.set(id, lane.key);
  const weight = lane => 1 + (focus?.get(lane.key) ?? 0);
  const cost = s => record(s).stats.cost, sturdy = s => record(s).stats.def + record(s).stats.maxHp / 8;
  const block = s => Math.max(1, record(s).stats.blockCnt ?? 1);
  // Flagbearers block one and exist for DP: put them on the quietest melee tile and deploy them first.
  const bearers = squad.filter(s => s.op.position === 'MELEE' && s.op.subProfessionId === 'bearer');
  for (const s of bearers) {
    let best = null;
    for (const [k, [r, c, t]] of tileAt) {
      if (taken.has(k) || !deployable('MELEE', t) || /end|start/.test(t.key)) continue;
      const tr = recon.traffic.get(k), load = tr ? tr.ground : 0, firstAt = recon.first.get(k) ?? Infinity;
      const score = -load * 10 + Math.min(firstAt, 120) / 10;
      if (!best || score > best.score) best = { r, c, k, score };
    }
    if (!best) continue;
    taken.add(best.k);
    plan.push({ ...s, r: best.r, c: best.c, dir: blockerDir(scan, best.r, best.c), first: -1, urgent: true, bearer: true });
  }
  const melee = squad.filter(s => s.op.position === 'MELEE' && !bearers.includes(s));
  // Urgent coverage: cheapest DP per blocked enemy, preferring units that block two or more; sturdier ones reinforce.
  const pool = [...melee].sort((a, b) => (block(a) >= 2 ? 0 : 1) - (block(b) >= 2 ? 0 : 1) || cost(a) / block(a) - cost(b) / block(b));
  const covered = new Set();
  // `ready`: when the operator can be paid for and has landed. A tile the lane's first enemy passes before then
  // only catches the later ones, so it scores far lower.
  const placeOn = (s, lanesFor, { reinforce = false, ready = 0 } = {}) => {
    let best = null;
    for (const [k, [r, c, t]] of tileAt) {
      if (taken.has(k) || !deployable('MELEE', t) || /end|start/.test(t.key)) continue;
      const tr = recon.traffic.get(k); if (!tr || !tr.enemies.size) continue;
      let gain = 0, rem = Infinity, reach = Infinity;
      for (const lane of lanesFor) if (lane.tiles.has(k)) {
        rem = Math.min(rem, lane.tiles.get(k)); reach = Math.min(reach, lane.reach.get(k));
        for (const id of tr.enemies) if (lane.ids.has(id) && (reinforce || !covered.has(id))) gain++;
      }
      if (!gain) continue;
      // Block where enemies still have to walk a little (>=1.5s) but early enough to be reachable in time.
      const margin = (rem < 1.5 ? 0.3 : 1 + Math.min(rem, 12) / 24) * (reach < ready ? 0.1 : 1);
      const score = (gain + tr.enemies.size * 0.25) * margin * safe(k) * jitter();
      if (!best || score > best.score) best = { r, c, k, score, ids: tr.enemies, rem };
    }
    if (!best) return false;
    if (!reinforce) best.ids.forEach(id => covered.add(id));
    taken.add(best.k);
    const urgency = Math.min(...lanesFor.map(l => l.arrival));
    plan.push({ ...s, r: best.r, c: best.c, dir: blockerDir(scan, best.r, best.c), first: urgency, urgent: !reinforce });
    return true;
  };
  // One blocker per uncovered lane, most urgent lane first, chosen within the DP budget: income from the stage's
  // initial DP and rate, minus what earlier urgent deployments (flagbearers first) have spent.
  const cfg = data.stage.battle, rate = cfg.dp_per_second ?? 1;
  // An early first arrival pays for a blocker before the flagbearer.
  const airFirst = Math.min(Infinity, ...[...recon.tracks.values()].filter(t => t.fly && t.tiles.length).map(t => t.tiles.at(-1)[1]));
  const earliest = Math.min(laneList[0]?.arrival ?? Infinity, airFirst), bearerLate = earliest < 25;
  if (bearerLate) for (const p of plan) if (p.bearer) p.first = earliest + 0.5;
  let spent = bearerLate ? 0 : bearers.reduce((n, s) => n + cost(s), 0);
  const dpAt = t => (cfg.initial_dp ?? 10) + rate * Math.max(0, t) - spent;
  for (const lane of laneList) {
    if ([...lane.ids].every(id => covered.has(id))) continue;
    const deadline = lane.arrival - 2;
    const affordable = pool.filter(s => cost(s) <= dpAt(deadline));
    // Within budget, block as many as possible, then sturdiest; otherwise the cheapest per block slot.
    const pick = affordable.sort((a, b) => block(b) - block(a) || sturdy(b) - sturdy(a))[0] ?? pool[0];
    if (!pick) break;
    pool.splice(pool.indexOf(pick), 1);
    const ready = legacy ? 0 : Math.max(0, (cost(pick) + spent - (cfg.initial_dp ?? 10)) / rate) + 1;
    if (placeOn(pick, [lane], { ready })) spent += cost(pick); else pool.unshift(pick);
  }
  // Remaining melee reinforce the heaviest lanes (sturdiest first).
  pool.sort((a, b) => sturdy(b) - sturdy(a));
  const heavy = [...laneList].sort((a, b) => b.ids.size * weight(b) - a.ids.size * weight(a));
  // A lane that leaked before gets reinforced first, once per leak weight.
  if (focus?.size) for (const lane of [...laneList].filter(l => focus.has(l.key)).sort((a, b) => focus.get(b.key) - focus.get(a.key)))
    for (let i = 0; i < Math.min(2, focus.get(lane.key)) && pool.length; i++) placeOn(pool.shift(), [lane], { reinforce: true });
  let li = 0;
  for (const s of pool) { if (!heavy.length) break; placeOn(s, [heavy[li++ % heavy.length]], { reinforce: true }); }
  // Ranged: weight traffic on blocked tiles and air traffic; prefer covering early-arriving lanes.
  const blockWeight = new Map(plan.map(p => [key(p.r, p.c), 3]));
  const ranged = squad.filter(s => s.op.position !== 'MELEE' && s.role !== 'medic');
  // Lanes no blocker answers (no melee tile on the path, or none placed in time): the best affordable ranged
  // operator covering that lane's path deploys before the lane's first arrival.
  const blockedIds = new Set(plan.flatMap(p => [...(recon.traffic.get(key(p.r, p.c))?.enemies ?? [])]));
  for (const lane of laneList) {
    const share = [...lane.ids].filter(id => blockedIds.has(id)).length / lane.ids.size;
    if (share >= 0.5 || !ranged.length) continue;
    const deadline = lane.arrival - 1;
    // DP by the deadline, less what urgent deployments due earlier spend (bearers count when deployed first).
    const due = plan.filter(p => p.urgent && p.first < lane.arrival).reduce((n, p) => n + cost(p), 0);
    const budget = (cfg.initial_dp ?? 10) + rate * deadline - due;
    let best = null;
    for (const s of ranged) {
      if (cost(s) > budget) continue;
      const rec = record(s);
      for (const [r, c, t] of tiles) {
        if (taken.has(key(r, c)) || !deployable('RANGED', t)) continue;
        for (const d of DIRS) {
          let score = 0;
          for (const k of rangeKeysFor(rec, r, c, d)) { const rem = lane.tiles.get(k); if (rem != null) score += 1 + Math.min(rem, 20) / 10; }
          if (!score) continue;
          score = score * (1 + (rec.stats.atk ?? 0) / 1000) * safe(key(r, c)) * jitter();
          if (!best || score > best.score) best = { s, r, c, d, score };
        }
      }
    }
    if (!best) continue;
    taken.add(key(best.r, best.c));
    ranged.splice(ranged.indexOf(best.s), 1);
    for (const id of lane.ids) blockedIds.add(id);
    plan.push({ ...best.s, r: best.r, c: best.c, dir: best.d, first: lane.arrival - 0.5, urgent: true, laneGuard: true });
  }
  // Bomb guards (chapter 13): each Explosives Loading Point's bomb moves only while operators hit its carrier, and
  // destroys the Bloodcalling Altar it reaches (ending its Boneguard rebirths). Up to three ranged operators per bomb
  // route cover as much of it as they can: a bomb at 0 SP cannot start, so its first two tiles count triple, and the
  // last three (next to the Altar) double; they are the first
  // ranged operators deployed after the lane defenders.
  if (!legacy) for (const path of recon.bombPaths?.values() ?? []) {
    const order = [...path], open = new Set(order);
    const weight = new Map(order.map((k, i) => [k, i < 2 ? 3 : i >= order.length - 3 ? 2 : 1]));
    for (let g = 0; g < 3 && open.size && ranged.length && order.length >= 2; g++) {
      let best = null;
      for (const s of ranged) {
        const rec = record(s);
        for (const [r, c, t] of tiles) {
          if (taken.has(key(r, c)) || !deployable('RANGED', t)) continue;
          for (const d of DIRS) {
            const reach = rangeKeysFor(rec, r, c, d).filter(k => open.has(k));
            if (!reach.length) continue;
            const score = reach.reduce((n, k) => n + weight.get(k), 0) * safe(key(r, c)) * jitter();
            if (!best || score > best.score) best = { s, r, c, d, score, reach };
          }
        }
      }
      if (!best || (g > 0 && best.reach.length < 2)) break;
      for (const k of best.reach) open.delete(k);
      taken.add(key(best.r, best.c));
      ranged.splice(ranged.indexOf(best.s), 1);
      plan.push({ ...best.s, r: best.r, c: best.c, dir: best.d, first: Infinity, bombGuard: true });
    }
  }
  for (const s of ranged) {
    const rec = record(s); let best = null;
    for (const [r, c, t] of tiles) {
      if (taken.has(key(r, c)) || !deployable('RANGED', t)) continue;
      for (const d of DIRS) {
        let score = 0;
        for (const k of rangeKeysFor(rec, r, c, d)) {
          const tr = recon.traffic.get(k); if (!tr) continue;
          let lw = 1; if (focus?.size) for (const id of tr.enemies) { const lk = laneOfId.get(id); if (lk && focus.has(lk)) { lw = 1 + focus.get(lk) / 2; break; } }
          score += (tr.ground + tr.air * 2) * (blockWeight.get(k) ?? 1) * lw;
        }
        score *= safe(key(r, c)) * jitter();
        if (!best || score > best.score) best = { r, c, d, score };
      }
    }
    if (!best || best.score <= 0) continue;
    taken.add(key(best.r, best.c));
    plan.push({ ...s, r: best.r, c: best.c, dir: best.d, first: Infinity });
  }
  const medics = squad.filter(s => s.role === 'medic');
  for (const s of medics) {
    const rec = record(s); let best = null;
    const allies = new Set(plan.filter(p => p.op.position === 'MELEE').map(p => key(p.r, p.c)));
    for (const [r, c, t] of tiles) {
      if (taken.has(key(r, c)) || !deployable(s.op.position, t)) continue;
      for (const d of DIRS) {
        const score = rangeKeysFor(rec, r, c, d).filter(k => allies.has(k)).length * safe(key(r, c)) * jitter();
        if (!best || score > best.score) best = { r, c, d, score };
      }
    }
    if (!best || best.score <= 0) continue;
    taken.add(key(best.r, best.c));
    plan.push({ ...s, r: best.r, c: best.c, dir: best.d, first: Infinity });
  }
  // Anti-air: the cheapest sniper covering air traffic answers the earliest flier.
  const airTracks = [...recon.tracks.values()].filter(t => t.fly && t.tiles.length);
  if (airTracks.length) {
    const airArrival = Math.min(...airTracks.map(t => t.tiles.at(-1)[1]));
    const airScore = p => rangeKeysFor(record(p), p.r, p.c, p.dir).reduce((n, k) => n + (recon.traffic.get(k)?.air ?? 0), 0);
    // Answer the first fliers (those due within 10 s of the earliest) greedily: each pick is the operator and spot
    // that deals the most damage to still-unanswered early tracks before they arrive, counting only time after the
    // operator can be paid for (cumulative with earlier picks) and has landed.
    const early = airTracks.filter(t => t.tiles.at(-1)[1] <= airArrival + 10);
    const sniperFirst = (a, b) => (a.op.profession === 'SNIPER' ? 0 : 1) - (b.op.profession === 'SNIPER' ? 0 : 1) || cost(a) - cost(b);
    const need = new Map(early.map(t => [t, t.hp || 1000]));
    let paid = 0, picks = 0;
    while (!legacy && need.size && picks < 3) {
      let spot = null;
      for (const p of plan.filter(p => p.op.position !== 'MELEE' && p.role !== 'medic' && !p.antiAir)) {
        const rec = record(p), ready = Math.max(0, (paid + cost(p) - (cfg.initial_dp ?? 10)) / rate) + 1;
        if (ready > airArrival) continue;
        const dps = (rec.stats.atk ?? 0) / Math.max(0.5, rec.stats.baseAttackTime ?? 1.5);
        const spots = [[p.r, p.c], ...tiles.filter(([r, c, t]) => !taken.has(key(r, c)) && deployable(p.op.position, t))];
        for (const [r, c] of spots) for (const d of DIRS) {
          const inRange = new Set(rangeKeysFor(rec, r, c, d));
          let damage = 0; const hits = [];
          for (const [t, hp] of need) {
            let hit = 0;
            for (let i = 0; i < t.tiles.length - 1; i++)
              if (inRange.has(t.tiles[i][0])) hit += Math.max(0, t.tiles[i + 1][1] - Math.max(ready, t.tiles[i][1]));
            if (hit > 0) { damage += Math.min(hp, hit * dps); hits.push([t, hit * dps]); }
          }
          damage *= safe(key(r, c));
          if (damage && (!spot || damage > spot.damage)) spot = { p, r, c, d, damage, hits };
        }
      }
      if (!spot) break;
      taken.delete(key(spot.p.r, spot.p.c)); taken.add(key(spot.r, spot.c));
      Object.assign(spot.p, { r: spot.r, c: spot.c, dir: spot.d, urgent: true, antiAir: true, first: airArrival - 4 + picks * 0.1 });
      paid += cost(spot.p); picks++;
      for (const [t, dealt] of spot.hits) { const left = need.get(t) - dealt; if (left <= 0) need.delete(t); else need.set(t, left); }
    }
    if (!picks) {
      const aa = plan.filter(p => p.op.position !== 'MELEE' && p.role !== 'medic' && airScore(p) > 0).sort(sniperFirst)[0];
      if (aa) { aa.urgent = true; aa.first = airArrival - 4; }
    }
  }
  // Order: urgent entries (lane blockers, anti-air) by arrival, then ranged DPS, medic, then the rest.
  const urgent = plan.filter(p => p.urgent).sort((a, b) => a.first - b.first);
  const rangedPlan = plan.filter(p => p.op.position !== 'MELEE' && p.role !== 'medic' && !p.urgent).sort((a, b) => Number(!!b.bombGuard) - Number(!!a.bombGuard));
  const medicPlan = plan.filter(p => p.role === 'medic');
  const reinforce = plan.filter(p => p.op.position === 'MELEE' && !p.urgent);
  const ordered = [...urgent];
  const queues = [rangedPlan, medicPlan, reinforce];
  while (queues.some(q => q.length)) {
    for (const q of [rangedPlan, rangedPlan, reinforce, medicPlan]) if (q.length) ordered.push(q.shift());
  }
  ordered.laneOfId = laneOfId;
  return ordered;
}

/**
 * Play a planned battle. Deploy in order once legal; redeploy fallen operators; cast ready manual skills.
 * `reaction` ({ rng, max }): a player acting by hand: each deploy and manual skill waits a random 0–max s after it
 * becomes possible. The result's `log` lists every action (deploy, redeploy, skill, device) with its time.
 */
const DEVICE_SYSTEMS = [['stageBombLoaders'], ['stageRevenant'], ['stageWeakeningNodes'], ['stageMainline16'], ['stageMainline17'], ['stageSwordBearer'], ['stageCarts'], ['manualStageDevices']];
/** Activate every ready manual stage device (the player's device panel: error(id) null, then activate(id)). */
function useDevices(battle, log = null) {
  let used = 0;
  for (const [name] of DEVICE_SYSTEMS) {
    const sys = battle[name]; if (!sys?.entries || typeof sys.error !== 'function') continue;
    for (const [id, entry] of sys.entries) {
      if (entry?.spec?.passive || entry?.supplied) continue;
      try {
        if (!sys.error(id) && sys.activate(id) !== false) { used++; log?.push({ t: +battle.time.toFixed(2), kind: 'device', system: name, id: String(id) }); }
      } catch { /* refused: not ready */ }
    }
  }
  return used;
}

export function play(battle, plan, { maxTime = 1200, onStep = null, devices = true, reaction = null, log: sharedLog = null } = {}) {
  const pending = [...plan], leakedIds = [], log = sharedLog ?? [], waits = new Map(), everDeployed = new Set();
  // With a reaction delay, an action becomes due a random time after it was first possible; the wait restarts if it
  // stops being possible.
  const due = key => {
    if (!reaction) return true;
    if (!waits.has(key)) waits.set(key, battle.time + reaction.rng() * reaction.max);
    return battle.time + 1e-9 >= waits.get(key);
  };
  battle.on('enemyLeak', ({ enemy }) => leakedIds.push(enemy.id));
  // Deaths per planned operator: the local search moves the ones that keep falling.
  const deaths = {}, planned = new Set(plan.map(p => p.id));
  battle.on('death', ({ unit }) => { if (unit?.side !== 'ally') return; const id = [...planned].find(k => battle.bench[k]?.unit === unit); if (id) deaths[id] = (deaths[id] ?? 0) + 1; });
  let deviceUses = 0;
  const deployedAt = new Map();
  let lastKills = -1, lastProgressAt = 0;
  // Anomalies point at mechanics defects rather than a weak plan: life lost with no leak in that tick, and
  // counted enemies that stand unblocked in one place for two minutes.
  const anomalies = [];
  let lifeBefore = battle.life, leaksThisTick = 0, nextSample = 0;
  const still = new Map();
  battle.on('enemyLeak', () => { leaksThisTick++; });
  while (!battle.finished && battle.time < maxTime) {
    // Deploy the next planned operator (keep priority order; skip ones whose tile is blocked permanently).
    for (let i = 0; i < pending.length; i++) {
      const p = pending[i];
      const err = battle.placementError(p.id, p.r, p.c);
      if (!err) {
        if (!due(`deploy:${p.id}`)) break;
        waits.delete(`deploy:${p.id}`);
        if (battle.deployOperator(p.id, p.r, p.c, p.dir)) {
          log.push({ t: +battle.time.toFixed(2), kind: everDeployed.has(p.id) ? 'redeploy' : 'deploy', id: p.id, name: p.op.name,
            r: p.r, c: p.c, dir: p.dir, dp: Math.floor(battle.dp ?? 0) });
          everDeployed.add(p.id); deployedAt.set(p.id, battle.time); pending.splice(i, 1);
        }
        break;
      }
      waits.delete(`deploy:${p.id}`);
      if (/DP|redeploying|limit/i.test(err)) break; // wait in order
    }
    // Requeue fallen operators.
    for (const p of plan) {
      const entry = battle.bench[p.id];
      if (deployedAt.has(p.id) && entry && !entry.unit?.alive && !pending.includes(p)) { deployedAt.delete(p.id); pending.push(p); }
    }
    // Manual skills: activate when ready (never toggle an active skill off).
    // Every bench entry, including stage-predefined allies the player cannot deploy but still commands.
    if (battle.tickCount % 3 === 0) for (const id of Object.keys(battle.bench)) {
      const u = battle.bench[id]?.unit;
      if (!u?.alive || u.skill?.active || !u.skill?.manual || !u.skill.ready) { waits.delete(`skill:${id}`); continue; }
      if (!battle.enemies.some(e => e.alive && !e.hidden) || !due(`skill:${id}`)) continue;
      waits.delete(`skill:${id}`);
      if (battle.activateOperator(id)) log.push({ t: +battle.time.toFixed(2), kind: 'skill', id, name: u.name });
    }
    if (devices && battle.tickCount % 30 === 0) deviceUses += useDevices(battle, log);
    onStep?.(battle);
    leaksThisTick = 0;
    battle.step();
    if (battle.killed !== lastKills) { lastKills = battle.killed; lastProgressAt = battle.time; }
    if (typeof battle.life === 'number' && battle.life < lifeBefore && !leaksThisTick && anomalies.length < 20)
      anomalies.push({ kind: 'lifeWithoutLeak', time: +battle.time.toFixed(2), from: lifeBefore, to: battle.life });
    lifeBefore = battle.life;
    if (battle.time >= nextSample) {
      nextSample += 10;
      for (const e of battle.enemies) {
        if (!e.alive || !e.counted || e.blockedBy) { still.delete(e.id); continue; }
        const at = `${e.x.toFixed(2)},${e.y.toFixed(2)}`, prev = still.get(e.id);
        if (prev?.at === at) prev.n++; else still.set(e.id, { at, n: 0, name: e.name, hidden: !!e.hidden });
      }
    }
  }
  for (const [id, s] of still) if (s.n >= 12 && anomalies.length < 20) anomalies.push({ kind: 'stillEnemy', id, name: s.name, at: s.at, hidden: s.hidden, seconds: s.n * 10 });
  return {
    reason: battle.finished ? battle.reason : 'unfinished', time: +battle.time.toFixed(2), killed: battle.killed, total: battle.total,
    leaked: battle.leakedCount, life: battle.life, errors: battle.errors?.length ?? 0, errorSamples: (battle.errors ?? []).slice(0, 3),
    stalledFor: +(battle.time - lastProgressAt).toFixed(1), deployed: plan.length - pending.length,
    deviceUses, leakedIds, anomalies, log, deaths,
  };
}

/** Progress score: a clear dominates; otherwise kills, survival time and lost life. */
export function fitness(res) {
  if (res.reason === 'cleared') return 1e6 - res.leaked * 1000 + (res.life ?? 0);
  return res.killed * 10 + Math.min(res.time, 900) / 3 - res.leaked * 5;
}

/**
 * Local search over a plan: move one operator to another legal tile/facing, swap deployment order, or change its
 * skill, and keep any change that improves fitness. `evaluate(plan)` plays a fresh battle.
 */
export function improvePlan(battle, recon, plan, data, evaluate, { budget = 40, rng = mulberry(7) } = {}) {
  const grid = battle.grid, rect = battle.rect, tiles = [];
  for (let r = rect.r0; r <= rect.r1; r++) for (let c = rect.c0; c <= rect.c1; c++) tiles.push([r, c, grid.tile(r, c)]);
  const deployable = (pos, t) => t.build === 'ALL' || t.build === pos;
  const useful = new Map();
  for (const pos of ['MELEE', 'RANGED']) useful.set(pos, tiles.filter(([r, c, t]) => deployable(pos, t) && !/end|start/.test(t.key)
    && (pos === 'RANGED' || recon.traffic.has(key(r, c)))));
  let best = plan, bestRes = evaluate(plan), bestFit = fitness(bestRes), tries = 0;
  if (!plan.length) return { plan, res: bestRes, tries };
  // A clear that leaks keeps searching: fewer leaks is a three-star clear and leaves more margin for a player's timing.
  while (tries++ < budget && !(bestRes.reason === 'cleared' && !bestRes.leaked)) {
    const next = best.map(p => ({ ...p })); next.laneOfId = best.laneOfId;
    // Half the time, mutate an operator that died in the best run (weighted by deaths): its tile or order is the
    // likeliest weak point.
    const fallen = next.map((q, at) => [at, bestRes.deaths?.[q.id] ?? 0]).filter(([, n]) => n > 0);
    let i = Math.floor(rng() * next.length);
    if (fallen.length && rng() < 0.5) {
      let pick = rng() * fallen.reduce((s, [, n]) => s + n, 0);
      for (const [at, n] of fallen) { pick -= n; if (pick <= 0) { i = at; break; } }
    }
    const p = next[i], roll = rng();
    if (roll < 0.5) {
      const options = useful.get(p.op.position === 'MELEE' ? 'MELEE' : 'RANGED') ?? [];
      const taken = new Set(next.filter(q => q !== p).map(q => key(q.r, q.c)));
      const free = options.filter(([r, c]) => !taken.has(key(r, c)));
      if (!free.length) continue;
      const [r, c] = free[Math.floor(rng() * free.length)];
      p.r = r; p.c = c; p.dir = DIRS[Math.floor(rng() * 4)];
    } else if (roll < 0.65) {
      p.dir = DIRS[(DIRS.indexOf(p.dir) + 1 + Math.floor(rng() * 3)) % 4];
    } else if (roll < 0.9) {
      const j = Math.max(0, Math.min(next.length - 1, i + (rng() < 0.5 ? -1 : 1) * (1 + Math.floor(rng() * 2))));
      [next[i], next[j]] = [next[j], next[i]];
    } else {
      const entry = p.entry; if (!entry || entry.options.length < 2) continue;
      const opt = entry.options[Math.floor(rng() * entry.options.length)];
      if (opt.skillId === p.build.skillId) continue;
      p.build = opt;
      p.rebuild = true;
    }
    if (next.some(q => q.rebuild)) continue; // skill changes need a re-prepared battle; handled by the caller
    const res = evaluate(next), fit = fitness(res);
    if (fit > bestFit) { best = next; bestRes = res; bestFit = fit; }
  }
  return { plan: best, res: bestRes, tries };
}
