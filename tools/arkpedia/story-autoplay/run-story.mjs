#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Usage: node tools/arkpedia/story-autoplay/run-story.mjs --account <backup.json> [--stages 0-1,1-7|--chapters 0-3|--modes daily,campaign]
//        [--attempts 16] [--out .cache/story-autoplay/results.json] [--shard 0/4] [--verbose]
//        [--robust 4] [--reaction 0.5]: replay a clear `robust` times with other battle seeds at the exact timings
//        (`robustSeeds`), and `robust` times with a random 0–reaction s delay before each deploy and skill, a player
//        acting by hand (`robustTiming`): how many of each clear.
// Plays normal-mode main story stages headlessly with squads drawn from the account export.
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createSession, prepareStage, stageInfo, recon, chooseSquad, makePlan, play, mulberry, improvePlan, fitness } from './autoplay.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
  return acc;
}, []));
if (!args.account) throw Error('--account <arkpedia backup json> is required');
const robustRuns = Number(args.robust ?? 4), reactionMax = Number(args.reaction ?? 0.5);
const attempts = Number(args.attempts ?? 16), verbose = !!args.verbose, searchBudget = Number(args.search ?? 60);
// --robust-search n: extra local-search tries (each plays four battles) for a clear that fails on other seeds.
const robustSearch = Number(args["robust-search"] ?? 15);
const out = args.out ?? '.cache/story-autoplay/results.json';
const manifest = JSON.parse(readFileSync(new URL('../../../data/arkpedia-library.json', import.meta.url)));
const isNormalMain = e => e.mode === 'main' && !/_(challenge_mode|adverse_environment|six_star)$/.test(e.id) && !/^tr-/.test(e.id);
// --modes daily,campaign: every stage of those library modes (farming stages, annihilation) instead of the story.
const modes = args.modes ? new Set(String(args.modes).split(',')) : null;
let stages = manifest.stages.filter(e => modes ? modes.has(e.mode) : isNormalMain(e));
if (args.stages) { const want = new Set(String(args.stages).split(',')); stages = manifest.stages.filter(e => want.has(e.id)); }
if (args.chapters) {
  const [lo, hi] = String(args.chapters).split('-').map(Number);
  stages = stages.filter(e => { const m = /^(\d+)-/.exec(e.id); return m && +m[1] >= lo && +m[1] <= (hi ?? lo); });
}
// The plan as replayable data (guide.mjs): deploy order, tiles, facing and each operator's build.
const compactPlan = plan => plan.map(p => ({ id: p.id, r: p.r, c: p.c, dir: p.dir, role: p.role, build: p.build }));
const chapterOf = id => { const m = /^(?:[a-z]+)?(\d+)-(\d+)/.exec(id); return m ? [+m[1], +m[2]] : [99, 0]; };
stages.sort((a, b) => { const [x, y] = chapterOf(a.id), [u, v] = chapterOf(b.id); return x - u || y - v || a.id.localeCompare(b.id); });
// --shard i/n: every n-th stage from i (0-based), to run several processes side by side.
if (args.shard) { const [i, n] = String(args.shard).split('/').map(Number); stages = stages.filter((_, at) => at % n === i); }

const session = await createSession(args.account);
if (session.unmatched.length) console.error('Unmatched account operators:', session.unmatched.join(', '));
const results = existsSync(out) && args.resume ? JSON.parse(readFileSync(out, 'utf8')) : {};

for (const entry of stages) {
  if (args.resume && results[entry.id]?.reason === 'cleared') continue;
  const t0 = Date.now(); let best = null, bestRun = null; const tries = [];
  if (entry.availability !== 'available') { results[entry.id] = { reason: 'blocked', availability: entry.availability }; console.log(entry.id, 'blocked'); continue; }
  try {
    const info = await stageInfo(session, entry.id);
    const focus = new Map(), bestAttempts = [null, null];
    // Annihilation (campaign) maps run 400+ enemies over far more than the story's 20 minutes.
    const campaign = entry.mode === 'campaign', maxTime = campaign ? 3600 : 1200, probeTime = campaign ? 3600 : 900;
    // Recon does not depend on the squad: run it once per stage.
    const first = info.fixed ? [] : chooseSquad(session, info, {});
    const rec = recon((await prepareStage(session, entry.id, first.map(s => s.build))).make(1), { maxTime: probeTime });
    const tracks = [...rec.tracks.values()], airShare = tracks.length ? tracks.filter(t => t.fly).length / tracks.length : 0;
    // Early pressure: two or more spawn-to-goal lanes (or fliers) arriving within 40 s favour cheap squads on odd attempts.
    const earlyLanes = new Set(tracks.filter(t => t.tiles.length && t.tiles.at(-1)[1] < 40).map(t => t.fly ? 'air' : `${t.tiles[0][0]}>${t.home}`));
    const economyFrom = earlyLanes.size >= 2 ? 1 : Infinity;
    for (let a = 0; a < attempts; a++) {
      // The second half of the attempts replays the legacy planner's sequence (same seeds, no economy squads).
      const legacy = a >= attempts / 2, la = legacy ? a - attempts / 2 : a;
      if (a === attempts / 2) { if (best?.reason === 'cleared') break; focus.clear(); }
      const rng = la === 0 ? null : mulberry(1000 + la);
      const economy = !legacy && a >= economyFrom && a % 2 === 1;
      // Attempts 2, 3, 6, 7 group lanes by spawn: neither grouping wins everywhere.
      const laneBy = a % 4 >= 2 ? 'spawn' : 'route';
      const squad = info.fixed ? [] : chooseSquad(session, info, { rng, airShare, economy });
      const prepared = await prepareStage(session, entry.id, squad.map(s => s.build));
      let plan;
      if (info.fixed) {
        // Fixed squads: plan from the supplied bench.
        const probe = prepared.make(1), ops = session.library.data.operators;
        const fixedSquad = Object.entries(probe.bench).filter(([, e]) => !e.noCard).map(([id, e]) => {
          const op = ops[id]; return { id, op, build: e.build, role: { PIONEER: 'vanguard', TANK: 'blocker', WARRIOR: 'blocker', MEDIC: 'medic' }[op.profession] ?? (op.position === 'MELEE' ? 'blocker' : 'ranged') };
        });
        plan = makePlan(probe, rec, fixedSquad, prepared.data, { rng, focus, laneBy, legacy });
      } else plan = makePlan(prepared.make(1), rec, squad, prepared.data, { rng, focus, laneBy, legacy });
      const battle = prepared.make(1);
      const res = play(battle, plan, { devices: a % 3 !== 2, maxTime });
      // Leaked lanes get more coverage next time.
      for (const id of res.leakedIds) { const lane = plan.laneOfId?.get(id); if (lane) focus.set(lane, (focus.get(lane) ?? 0) + 1); }
      delete res.leakedIds;
      res.squad = plan.map(p => `${p.op.name}@${p.r},${p.c}${p.dir[0]}`); res.plan = compactPlan(plan); res.devices = a % 3 !== 2; if (economy) res.economy = true;
      tries.push(res);
      const better = (x, y) => (x.reason === 'cleared') !== (y.reason === 'cleared') ? x.reason === 'cleared'
        : x.leaked !== y.leaked ? x.leaked < y.leaked : x.killed > y.killed;
      if (!best || better(res, best)) { best = res; bestRun = { plan, prepared, devices: a % 3 !== 2 }; }
      if (verbose) console.log(' ', entry.id, a, res.reason, `${res.killed}/${res.total}`, 'leak', res.leaked, 'err', res.errors, res.stalledFor > 60 ? `stalled ${res.stalledFor}s` : '');
      if (res.reason === 'cleared' && (res.leaked === 0 || la >= 4)) break;
      const mode = legacy ? 1 : 0;
      if (!bestAttempts[mode] || fitness(res) > fitness(bestAttempts[mode].res)) bestAttempts[mode] = { res, plan, prepared, devices: a % 3 !== 2 };
    }
    // Still failing: local search from each planner's best attempt.
    for (const bestAttempt of bestAttempts) {
      if (best?.reason === 'cleared' || best?.reason === 'unfinished' || !bestAttempt || searchBudget <= 0) continue;
      const { prepared, devices } = bestAttempt;
      const evaluate = p => { const r = play(prepared.make(1), p, { devices, maxTime: probeTime }); delete r.leakedIds; return r; };
      const out = improvePlan(prepared.make(1), rec, bestAttempt.plan, prepared.data, evaluate, { budget: searchBudget });
      out.res.squad = out.plan.map(p => `${p.op.name}@${p.r},${p.c}${p.dir[0]}`); out.res.plan = compactPlan(out.plan); out.res.devices = devices;
      out.res.searched = out.tries;
      tries.push(out.res);
      if (fitness(out.res) > fitness(best)) { best = out.res; bestRun = { plan: out.plan, prepared, devices }; }
      if (verbose) console.log('  search', entry.id, out.res.reason, `${out.res.killed}/${out.res.total}`, out.tries);
    }
    // Robustness: the same plan by hand (reaction delays) and with other battle seeds.
    if (best?.reason === 'cleared' && bestRun && robustRuns > 0) {
      const robustness = run => {
        const replay = (seed, reaction) => { const r = play(run.prepared.make(seed), run.plan, { devices: run.devices, maxTime, reaction }); return r.reason === 'cleared' ? r.leaked : r.reason; };
        const seeds = [], timing = [];
        for (let k = 0; k < robustRuns; k++) seeds.push(replay(2 + k, null));
        for (let k = 0; k < robustRuns; k++) timing.push(replay(1, { rng: mulberry(7000 + k), max: reactionMax }));
        return { seeds, timing, passed: [...seeds, ...timing].filter(x => typeof x === 'number').length };
      };
      let robust = robustness(bestRun);
      // A fragile clear (fewer than 3 in 4 seeds hold): search on from it, scoring each plan by its worst run over
      // seed 1, two other seeds and one run with player delay. Those seeds and delays are not the ones scored above,
      // so the robustness reported stays an independent check.
      if (robustSearch > 0 && robust.seeds.filter(x => typeof x === 'number').length < robustRuns * 0.75) {
        const { prepared, devices } = bestRun;
        const worst = p => {
          const runs = [play(prepared.make(1), p, { devices, maxTime }), play(prepared.make(11), p, { devices, maxTime }),
            play(prepared.make(12), p, { devices, maxTime }), play(prepared.make(1), p, { devices, maxTime, reaction: { rng: mulberry(9000), max: reactionMax } })];
          for (const r of runs) delete r.leakedIds;
          return runs.reduce((a, b) => fitness(b) < fitness(a) ? b : a);
        };
        const out = improvePlan(prepared.make(1), rec, bestRun.plan, prepared.data, worst, { budget: robustSearch, rng: mulberry(17) });
        const first = play(prepared.make(1), out.plan, { devices, maxTime }); delete first.leakedIds;
        const candidate = { plan: out.plan, prepared, devices };
        const again = first.reason === 'cleared' && out.plan !== bestRun.plan ? robustness(candidate) : null;
        if (verbose) console.log('  robust search', entry.id, out.tries, 'passed', robust.passed, '->', again?.passed ?? '-');
        if (again && (again.passed > robust.passed || again.passed === robust.passed && first.leaked < best.leaked)) {
          first.squad = out.plan.map(p => `${p.op.name}@${p.r},${p.c}${p.dir[0]}`); first.plan = compactPlan(out.plan); first.devices = devices;
          first.searched = (best.searched ?? 0) + out.tries; first.robustSearched = true;
          best = first; bestRun = candidate; robust = again;
        }
      }
      const score = runs => `${runs.filter(x => typeof x === 'number').length}/${runs.length}`;
      best.robustSeeds = score(robust.seeds); best.robustTiming = score(robust.timing); best.robustRuns = { seeds: robust.seeds, timing: robust.timing };
    }
  } catch (error) {
    best = { reason: 'crash', error: String(error?.stack ?? error).split('\n').slice(0, 4).join(' | ') };
  }
  results[entry.id] = { ...best, attempts: tries.length, ms: Date.now() - t0 };
  const anomalyKinds = [...new Set(tries.flatMap(t => (t.anomalies ?? []).map(a => a.kind)))];
  if (anomalyKinds.length) results[entry.id].anomalyKinds = anomalyKinds;
  // Engine errors in any attempt, not only the best one.
  const failed = tries.filter(t => t.errors);
  if (failed.length) { results[entry.id].attemptErrors = [...new Set(failed.flatMap(t => t.errorSamples.map(e => String(e?.message ?? e?.error ?? JSON.stringify(e)))))].slice(0, 5); console.log('  engine errors', entry.id, results[entry.id].attemptErrors.join(' | ')); }
  console.log(entry.id.padEnd(8), (best?.reason ?? '?').padEnd(10), best?.robustSeeds ? `seeds ${best.robustSeeds} timing ${best.robustTiming}` : '', anomalyKinds.length ? `[${anomalyKinds.join(',')}]` : '', best?.killed != null ? `${best.killed}/${best.total} leak ${best.leaked} life ${best.life} err ${best.errors} t ${best.time}` : (best?.error ?? ''), `(${tries.length} tries, ${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(results, null, 1));
}
const counts = {}; for (const r of Object.values(results)) counts[r.reason] = (counts[r.reason] ?? 0) + 1;
console.log('summary', counts);
