#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Trace one auto-player attempt: plan, deployments, deaths and leaks.
import { createSession, prepareStage, stageInfo, recon, chooseSquad, makePlan, play, mulberry } from './autoplay.mjs';
const [account, stageId, attempt = '0'] = process.argv.slice(2);
const session = await createSession(account);
const info = await stageInfo(session, stageId);
const rng = +attempt === 0 ? null : mulberry(1000 + +attempt);
// Recon needs a prepared battle; the squad does not change enemy movement, so probe with the default squad first.
const probe = await prepareStage(session, stageId, info.fixed ? [] : chooseSquad(session, info, { rng }).map(s => s.build));
const tracks = [...recon(probe.make(1)).tracks.values()], airShare = tracks.length ? tracks.filter(t => t.fly).length / tracks.length : 0;
let squad = info.fixed ? [] : chooseSquad(session, info, { rng, airShare, economy: process.env.ECONOMY === '1' });
const prepared = await prepareStage(session, stageId, squad.map(s => s.build));
if (info.fixed) {
  // Fixed squads: plan from the supplied bench, as run-story does.
  const bench = prepared.make(1).bench, ops = session.library.data.operators;
  squad = Object.entries(bench).filter(([, e]) => !e.noCard).map(([id, e]) => ({ id, op: ops[id], build: e.build,
    role: { PIONEER: 'vanguard', TANK: 'blocker', WARRIOR: 'blocker', MEDIC: 'medic' }[ops[id].profession] ?? (ops[id].position === 'MELEE' ? 'blocker' : 'ranged') }));
}
const rec = recon(prepared.make(1));
console.log('recon', { duration: rec.duration.toFixed(1), enemies: rec.total, fly: [...rec.tracks.values()].filter(t => t.fly).length });
const firstArrivals = [...rec.tracks.values()].map(t => t.tiles.at(-1)?.[1]).sort((a, b) => a - b).slice(0, 5);
console.log('first goal arrivals (no defence):', firstArrivals.map(x => x.toFixed(1)).join(' '));
const plan = makePlan(prepared.make(1), rec, squad, prepared.data, { rng });
for (const p of plan) console.log(' plan', p.op.name.padEnd(22), p.role.padEnd(8), `${p.r},${p.c} ${p.dir}`, 'cost', p.build && prepared.make(1).cost?.(p.id));
const battle = prepared.make(1);
battle.on('deploy', ({ unit }) => { if (unit.side === 'ally') console.log(battle.time.toFixed(1).padStart(6), 'deploy', unit.name, `${unit.tileR},${unit.tileC}`, 'dp', battle.dp); });
battle.on('enemyLeak', ({ enemy }) => console.log(battle.time.toFixed(1).padStart(6), 'LEAK', enemy.name, enemy.motion, 'from', enemy.spawnY, enemy.spawnX));
battle.on('death', ({ unit, reason, killer }) => { if (unit.side === 'ally' && unit.kind === 'op') console.log(battle.time.toFixed(1).padStart(6), 'ALLY DOWN', unit.name, reason, 'by', killer?.name); });
let lastLog = 0;
const res = play(battle, plan, { onStep: b => { if (b.time - lastLog >= 5 && b.time < 60) { lastLog = b.time; console.log(b.time.toFixed(1).padStart(6), 'dp', b.dp.toFixed(1), 'killed', b.killed, 'life', b.life, 'allies', b.allyUnits.filter(u => u.alive && u.kind === 'op').map(u => `${u.name}(${Math.round(u.hp)}/${u.s.maxHp} blk${u.blocking?.length ?? u.blocked?.length ?? '?'} sp${u.skill?.sp?.toFixed?.(0)}${u.skill?.active ? '*' : ''})`).join(' '), 'enemies', b.enemies.filter(e => e.alive).length); } } });
console.log(res);
{
  const b = prepared.make(1), keyOf = (r, c) => r * 50 + c;
  const { COLS } = await import('../../../server/sim/constants.js');
  console.log('map (traffic enemies per tile; m/R deployable; G goal; S spawn):');
  for (let r = b.rect.r1; r >= b.rect.r0; r--) {
    let s = String(r).padStart(2) + ' ';
    for (let c = b.rect.c0; c <= b.rect.c1; c++) {
      const t = b.grid.tile(r, c), tr = rec.traffic.get(r * COLS + c), n = tr ? tr.enemies.size + tr.airEnemies.size : 0;
      const g = /end/.test(t.key) ? ' G ' : /start/.test(t.key) ? ' S ' : null;
      s += g ?? (n ? String(n).padStart(2) + (t.build === 'MELEE' ? 'm' : t.build === 'RANGED' ? 'R' : ' ') : t.build === 'MELEE' ? ' m ' : t.build === 'RANGED' ? ' R ' : t.pass === 'ALL' ? ' . ' : ' # ');
    }
    console.log(s);
  }
}
