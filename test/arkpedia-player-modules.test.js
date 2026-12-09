// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import mvp from '../data/arkpedia-mvp.json' with {type:'json'};
import modules from '../data/arkpedia-player-modules.json' with {type:'json'};
import { StandardBattle } from '../server/sim/arkpedia.js';
import { catalogueFor, defaultBuild, recordFor } from '../shared/arkpedia/loadout.js';
import { moduleCatalogue, moduleForSlot } from '../shared/arkpedia/player-modules.js';
import { equippedModule } from '../tools/arkpedia/story-autoplay/account.mjs';

const MUDROCK = 'char_311_mudrok', X = 'uniequip_002_mudrok';
const e2 = (id, extra = {}) => ({ ...defaultBuild(mvp.operators[id]), elite: 2, level: mvp.operators[id].phases[2].maxLevel, ...extra });

test('modules are offered only when player modules are enabled', () => {
  assert.deepEqual(catalogueFor(mvp)[MUDROCK].modules, []);
  assert.deepEqual(catalogueFor(mvp, { playerModules: true })[MUDROCK].modules.map(m => [m.id, m.code, m.maxStage, m.unlockElite]),
    [[X, 'UNY-X', 3, 2], ['uniequip_003_mudrok', 'UNY-Y', 3, 2]]);
  assert.throws(() => recordFor(e2(MUDROCK, { module: { id: X, stage: 3 } }), mvp), /Unavailable module/);
  assert.throws(() => new StandardBattle(mvp, { operators: [e2(MUDROCK, { module: { id: X, stage: 3 } })] }), /Unavailable module/);
});

test('a module stage adds its attributes and replaces the numbers of a talent that keeps its prefab', () => {
  const plain = recordFor(e2(MUDROCK), mvp);
  for (const stage of [1, 2, 3]) {
    const r = recordFor(e2(MUDROCK, { module: { id: X, stage } }), mvp, { playerModules: true });
    const phase = modules.operators[MUDROCK].modules[X].phases[stage - 1];
    for (const [key, value] of Object.entries(phase.attributes)) assert.equal(r.stats[key], plain.stats[key] + value, `${key} at stage ${stage}`);
    assert.equal(r.module.id, X); assert.equal(r.module.stage, stage);
    // Stage 1 has no talent part; stages 2 and 3 upgrade talent 0 in place (same prefab) and leave the trait effect unapplied.
    const talentPart = phase.parts.find(p => p.target === 'TALENT');
    if (talentPart) {
      // The default build is potential 1: the last candidate that needs no potential rank.
      const wanted = Object.fromEntries(talentPart.talents.filter(c => c.requiredPotentialRank === 0).at(-1).blackboard.map(b => [b.key, b.value]));
      for (const [key, value] of Object.entries(wanted)) assert.equal(r.talents[0].bb[key], value, `talent ${key} at stage ${stage}`);
      assert.ok(r.module.applied.some(a => a.talentIndex === 0));
    }
    assert.ok(r.module.unapplied.some(u => u.reason === 'trait effect'), 'the UNY-X trait effect is not simulated');
  }
});

test('a battle with player modules fields the moduled build', () => {
  const b = new StandardBattle(mvp, { operators: [e2(MUDROCK, { module: { id: X, stage: 3 } })] }, { nativeCombat: true, playerModules: true });
  b.setViewport('fullscreen-workspace'); b.addDp('arkpedia', 99);
  const u = b.deployOperator(MUDROCK, 2, 7, 'RIGHT');
  const plain = recordFor(e2(MUDROCK), mvp), bonus = modules.operators[MUDROCK].modules[X].phases[2].attributes;
  assert.equal(u.base.atk, plain.stats.atk + bonus.atk);
  for (let i = 0; i < 60; i++) b.step();
  assert.deepEqual(b.errors, []);
});

test('account slots follow the site map, and the highest unlocked stage is worn', () => {
  // Viviana: the map numbers her Δ module before her Y module.
  assert.equal(moduleForSlot('char_4098_vvana', 0), 'uniequip_002_vvana');
  assert.equal(moduleForSlot('char_4098_vvana', 1), 'uniequip_003_vvana');
  assert.equal(moduleForSlot(MUDROCK, 0), X);
  assert.equal(moduleForSlot(MUDROCK, 5), null);
  assert.deepEqual(equippedModule(MUDROCK, { 0: 0, 1: 2 }, 90), { id: 'uniequip_003_mudrok', stage: 3 });
  assert.deepEqual(equippedModule(MUDROCK, { 0: 2, 1: 2 }, 90), { id: X, stage: 3 });
  assert.equal(equippedModule(MUDROCK, { 0: 2 }, 59), null, 'below the unlock level');
  assert.ok(moduleCatalogue(MUDROCK).every(m => m.minLevel === 60));
});
