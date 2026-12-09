// SPDX-License-Identifier: GPL-3.0-or-later
// 14-18: the Kindling Revenant's beam system `env_v050_mainline14_lrdeadP2Ctrl` (its rule, damage and reach) and the
// identities the battle needs. The mechanism is described in stage-kindling-revenant.js, which reviews the devices; this
// file reads no device evidence, so the battle may import it.
import environments from '../../data/arkpedia-environment-native-source.json' with { type: 'json' };

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const REVENANT_SYSTEM = 'env_v050_mainline14_lrdeadP2Ctrl';
/** The first form (the controller in the cores; it is the wave's enemy) and the second form (summoned by the first). */
export const REVENANT_FIRST = 'enemy_1553_lrdead_2', REVENANT_SECOND = 'enemy_1553_lrdead';
export const SOUL_MAELSTROM = 'enemy_1428_lrsoul';

export function revenantSystemNativeReviewed(e = environments) {
  const rows = (e.envSystems?.[REVENANT_SYSTEM] ?? []).map(r => r.data), c = rows.find(r => '_markBuffKey' in r);
  return rows.length === 2 && rows[0]._sideType === 2 && same(rows[0]._blackboard, [])
    && c?._markBuffKey === 'enemy_lrdead[p2_mark]' && c._excludeBuffKey === 'enemy_lrking[mark][p1]' && c._row === 5
    && c._enemyEffectKeys?.length === 3 && c._allyEffectKeys?.length === 3 && c._enemyEffectStartCol === PREFAB_ENEMY_START;
}
/** The prefab's own `_enemyEffectStartCol` (not the blackboard's): Init sets the exceed offset to ally start - it + 2. */
const PREFAB_ENEMY_START = 5;

const BEAM_KEYS = ['key', 'difs', 'offsets', 'enemy_eff_start_col', 'ally_eff_start_col', 'base_enemy_atk', 'base_ally_atk',
  'bound_ally_atk', 'bound_enemy_atk', 'atk_scale_to_boss', 'dmg_interval', 'ally_atk_step', 'enemy_atk_step'];
/** The level's `env_system_new` rune for the beam system (14-18, H14-3). */
export function compileRevenantBeamRule(rune) {
  const bb = rune?.blackboard ?? [], get = k => bb.find(x => x.key === k);
  const list = k => String(get(k)?.valueStr ?? '').split('|').map(Number), n = k => get(k)?.valueStr == null ? get(k)?.value : NaN;
  const rule = { enemyStartCol: n('enemy_eff_start_col'), allyStartCol: n('ally_eff_start_col'), difs: list('difs'), offsets: list('offsets'),
    enemy: { base: n('base_enemy_atk'), step: n('enemy_atk_step'), bound: n('bound_enemy_atk') },
    ally: { base: n('base_ally_atk'), step: n('ally_atk_step'), bound: n('bound_ally_atk') },
    bossScale: n('atk_scale_to_boss'), interval: n('dmg_interval'), rows: 5 };
  // The controller reads every value from this blackboard (14-18: guns at 11, 150 + 25/energy up to 400, boss x100;
  // H14-3: guns at 12, enemy 50 / ally 200 + 50/energy up to 500, boss x60). The reach table (difs/offsets) and the 1 s
  // tick are the reviewed ones; anything else is refused.
  const side = s => [s.base, s.step, s.bound].every(Number.isSafeInteger) && s.base > 0 && s.step >= 0 && s.base <= s.bound;
  if (!revenantSystemNativeReviewed() || !same(bb.map(x => x.key), BEAM_KEYS) || get('key').valueStr !== REVENANT_SYSTEM
    || !same(rule.difs, [0, 1, 2, 3, 4, 5, 6]) || !same(rule.offsets, [1, 2, 3, 4, 5, 6, 7]) || rule.interval !== 1
    || !Number.isSafeInteger(rule.enemyStartCol) || !Number.isSafeInteger(rule.allyStartCol) || rule.enemyStartCol < 0
    || rule.allyStartCol - rule.offsets.at(-1) < rule.enemyStartCol || !side(rule.enemy) || !side(rule.ally)
    || !Number.isFinite(rule.bossScale) || rule.bossScale <= 0)
    throw Error('Unsupported Kindling Revenant beam rule');
  return rule;
}

/** Damage of one side's beams per tick at `energy` (>= 1). */
export const revenantBeamDamage = (side, energy) => Math.min(side.bound, side.base + side.step * (energy - 1));

/** Where the beams reach (Mainline14LrdeadP2Manager, native). `_UpdateEffectCrossCol` takes the raw lead
 * d = ally triggers - enemy triggers and sets the offset t: `offsets[i]` where d is `difs[i]`; past the last entry the
 * exceed offset (ally start - 5 + 2); below the first, 0.5 once the gold beams have ever fired, else -100.
 * `_ValidEntityShoulTakeDamage` compares a unit's column with cross = ally start - t: gold takes enemies at or past it,
 * red allies before it; neither bounds the other end. The marked Revenant is hit anywhere once d is past the table,
 * else where it stands at or past the cross. Columns are inclusive (unbounded ends are +-Infinity); `null` means that
 * side is not firing. */
export function revenantBeamReach(rule, enemyEnergy, allyEnergy, gold, bossCol = -Infinity) {
  const d = allyEnergy - enemyEnergy, i = rule.difs.indexOf(d), past = d > rule.difs.at(-1);
  const t = i >= 0 ? rule.offsets[i] : past ? rule.allyStartCol - PREFAB_ENEMY_START + 2 : gold ? 0.5 : -100;
  const cross = rule.allyStartCol - t, edge = Math.ceil(cross);
  return { cross, red: enemyEnergy > 0 ? [-Infinity, edge - 1] : null, gold: gold ? [edge, Infinity] : null,
    bossHit: !!gold && (past || bossCol >= cross) };
}
