// SPDX-License-Identifier: GPL-3.0-or-later
// Plays a real stage and notes what its enemies are said to look like: every phase, by enemy, and every name that the
// client's own table does not have.
import { readFile } from 'node:fs/promises';
import { createStageLibraryLoader } from '../../shared/arkpedia/stage-library.js';
import { applyStageContracts } from '../../shared/arkpedia/stage-contracts.js';
import { compileStageRules } from '../../shared/arkpedia/stage-rules.js';
import { defaultBuild } from '../../shared/arkpedia/loadout.js';
import { StandardBattle } from '../../server/sim/arkpedia.js';
import { unknownNames } from '../../tools/arkpedia/enemy-art-report.mjs';

const root = new URL('../../', import.meta.url), json = async file => JSON.parse(await readFile(new URL(file, root)));
const loader = createStageLibraryLoader(async url => new Response(await readFile(new URL(String(url).replace(/^\//, ''), root))));
const NEXT_TO = [[0, 0], [0, 1], [0, -1], [1, 0], [-1, 0]];

/** Damage without a source; of `ratio` of an enemy's own maximum HP, or enough to fell anything. */
export const strike = (battle, enemy, ratio = null, type = 'true') => battle.dealDamage(null, enemy, { amount: ratio === null ? 1e9 : enemy.s.maxHp * ratio, type, isAttack: false });
export const present = (battle, id) => battle.enemies.find(e => e.defId === id && e.alive && !e.hidden);

/**
 * `kills`: [seconds, enemy] is felled once. `block`: an operator who is hard to fell (`guard`) stands in the way of that enemy.
 * `each(battle, once)` runs after every step; `once(name, act)` does something a single time.
 */
export async function playStage({ stage: id, until, seed = 1, contracts = null, kills = [], block = null, guard = 'char_136_hsguma', each = null }) {
  const [{ stages }, mvp, { units }] = [await json('data/arkpedia-library.json'), await json('data/arkpedia-mvp.json'), await json('data/arkpedia-enemy-kits.json')];
  let stage = await loader.load(stages.find(entry => entry.id === id)); if (contracts) stage = applyStageContracts(stage, contracts, compileStageRules);
  const battle = new StandardBattle({ ...mvp, stage, enemies: { ...mvp.enemies, ...stage.enemies } }, { operators: [defaultBuild(mvp.operators[guard])] }, { seed });
  const wrong = new Set(), phases = new Map(), done = new Set(); let guarding = null; battle.life = 9999;
  const once = (name, act) => { if (!done.has(name) && act() !== false) done.add(name); };
  while (battle.time < until && !battle.finished) {
    battle.step();
    for (const [at, enemy] of kills) if (battle.time > at) once(`${at}:${enemy}`, () => { const e = present(battle, enemy); return e ? void strike(battle, e) : false; });
    const met = block && !guarding ? battle.enemies.find(e => e.defId === block && e.alive && !e.hidden && !e.isFlying && !e.blockedBy) : null;
    if (met) for (const [r, c] of NEXT_TO) {
      try { guarding = battle._deployOperator(guard, Math.round(met.y) + r, Math.round(met.x) + c, 'RIGHT', { fromSkill: true }) ?? null; } catch { /* nobody can stand there */ }
      if (guarding) { battle.addBuff(guarding, { key: 'test:guard', persist: true, mods: { hpPct: 500, atkPct: -.99 } }); guarding.hp = guarding.s.maxHp; break; }
    }
    each?.(battle, once);
    for (const e of battle.enemies) if (e.mem?.enemyPhase || e.mem?.enemyCast || e.mem?.enemyMoments || e.mem?.enemyShots) {
      const seen = phases.get(e.defId) ?? phases.set(e.defId, []).get(e.defId), now = e.mem.enemyPhase;
      if (now && !seen.includes(now)) seen.push(now);
      for (const line of unknownNames(units, e.def.raw?.prefabKey ?? e.defId, e)) wrong.add(line);
    }
  }
  return { battle, phases, wrong: [...wrong] };
}
