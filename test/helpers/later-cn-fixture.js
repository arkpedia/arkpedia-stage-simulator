// SPDX-License-Identifier: GPL-3.0-or-later
// A quiet stage with one operator of the CN client 26-12-16, and enemies that stand where a test puts them.
import assert from 'node:assert/strict';
import data from '../../data/arkpedia-mvp.json' with { type: 'json' };
import { StandardBattle } from '../../server/sim/arkpedia.js';
import { defaultBuild } from '../../shared/arkpedia/loadout.js';

export const GUARD = 'char_122_beagle', MELEE = 'char_208_melan';
export function make(id, skill = 1, { rank = 10, at, elite = 2, extra = [] } = {}) {
  const d = structuredClone(data); d.stage.geometry.waves[0].spawns = []; d.stage.battle.dp_per_second = 0;
  const op = d.operators[id], high = op.position === 'RANGED', build = { ...defaultBuild(op), elite, level: elite === 2 ? op.phases[2].maxLevel : 1, skillId: op.skills[skill - 1].id, skillRank: rank };
  const b = new StandardBattle(d, { operators: [build, defaultBuild(d.operators[GUARD]), defaultBuild(d.operators[MELEE]), ...extra.map(x => defaultBuild(d.operators[x]))] });
  b.autoFinish = false; b.setViewport('fullscreen-workspace'); b.getPlayer('arkpedia').dp = 99; b.timeLimit = 1000;
  const [row, col, dir] = at ?? (high ? [2, 4, 'UP'] : [3, 4, 'RIGHT']), dp = b.dp, u = b.deployOperator(id, row, col, dir); assert.ok(u, `${id} deploys`);
  const hits = []; b.on('damaged', h => { if (h.source === u || h.credit === u) hits.push({ time: b.time, target: h.target, amount: h.amount, type: h.dmg?.type, tags: h.dmg?.tags ?? [] }); });
  return { b, u, hits, cost: dp - b.dp, build, id };
}
export function enemy(f, row, col, { key = 'enemy_1007_slime', hp = 1e9 } = {}) {
  const e = f.b.spawnEnemy(key, { pos: [row, col] }); Object.assign(e.base, { maxHp: hp, atk: 0, def: 0, res: 0, moveSpeed: 0 }); e.markDirty(); void e.s; e.hp = hp;
  f.b.addBuff(e, { key: 'fixture:pin', flags: { noMove: true, disarm: true } }); f.b._buildEnemyIndex(); return e;
}
export const cast = f => { f.u.skill.setSpTotal(f.u.skill.spCost); assert.equal(f.b.activateOperator(f.id), true); };
export const until = (b, p, s = 30) => { const end = b.time + s; while (!p() && b.time < end) b.step(); assert.ok(p(), `Condition not reached at ${b.time}`); assert.deepEqual(b.errors, []); };
export const plain = f => f.hits.filter(h => !h.tags.length);
