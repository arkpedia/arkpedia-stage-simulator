// SPDX-License-Identifier: GPL-3.0-or-later
// Chapter 17's boss system `env_v073_mainline17_boss_ctrl`: the firewalls of AMa-10, its two Isomers and the last boss.
// Its serialized data is configuration only (per boss: the wall's shape, how long a hole stays and how many strikes
// break it). The rules themselves are compiled code, so they are taken from PRTS (the bosses' pages) and marked
// [PRTS] below; the simulator's own readings are marked [inference]. Runtime: arkpedia-stage-mainline17.js.
//
// A firewall [PRTS]:
// - AMa-10 and the Isomers: around the boss's eight tiles (range `x-4`), one wall on each of the four sides.
// - Tiles inside it cannot be deployed on.
// - Physical or Arts damage that has a source is cut to 10% when a wall lies between the source and the boss.
// - When the players remove a Leak Source (by holding it), a hole shows on one side for `vulnerabilityButtonDuration`
//   (5) s; struck `vulnerabilityRequiredClickCount` (3) times it breaks that side: its three tiles can be deployed on
//   and nothing is cut through it.
// Readings [inference]:
// - "Between": a source on the boss's tile or one of the eight around it is inside, and nothing is cut. From outside,
//   the side is the one the straight line from the source to the boss comes in through. On an exact diagonal both
//   sides at that corner count: the cut stands unless both are broken.
// - A tile of the ring can be deployed on once any side it belongs to is broken (a corner belongs to two).
// - With several bosses standing, each gets a hole: on its unbroken side nearest to the Leak Source that was removed.
import environments from '../../data/arkpedia-environment-native-source.json' with { type: 'json' };

export const MAINLINE17_BOSS_SYSTEM = 'env_v073_mainline17_boss_ctrl';
export const FIREWALL_BOSSES = Object.freeze(['enemy_1590_muama', 'enemy_1591_mutwin', 'enemy_1591_mutwin_2']);
export const LAST_BOSS = 'enemy_1593_musnake';
export const FIREWALL_SIDES = Object.freeze(['top', 'bottom', 'left', 'right']);
const BOSS_UI = 'mainline17_battle_ui_plugin_boss';

export function mainline17BossNativeReviewed(e = environments) {
  const rows = (e.envSystems?.[MAINLINE17_BOSS_SYSTEM] ?? []).map(r => r.data), [system, config] = rows, walls = config?._bossFirewallEffectConfigs ?? [];
  const ring = id => walls.find(w => w.bossId === id);
  return rows.length === 2 && system?._sideType === 2 && walls.length === 4 && config._bossIdForStory === LAST_BOSS
    && FIREWALL_BOSSES.every(id => ring(id)?.firewallRangeId === 'x-4' && ring(id).vulnerabilityButtonDuration === 5 && ring(id).vulnerabilityRequiredClickCount === 3)
    && ring(LAST_BOSS)?.firewallWidth === 7 && ring(LAST_BOSS).firewallHeight === 4 && ring(LAST_BOSS).vulnerabilityButtonDuration === 5
    && ring(LAST_BOSS).vulnerabilityRequiredClickCount === 3;
}

/** What the runtime needs of a boss's wall: the hole's time and strikes. The ring is the eight tiles around it. */
export function firewallDefinition(bossId) {
  if (!mainline17BossNativeReviewed() || !FIREWALL_BOSSES.includes(bossId)) throw Error(`Unsupported firewall boss: ${bossId}`);
  return { holeSeconds: 5, strikes: 3, cut: .1 };
}

/** The level's rule. Built: the form with the boss interface alone (H17-4). 17-18's also moves the view between two
 * areas and plays a story; that form is refused until those are built. */
export function compileMainline17BossRule(rune) {
  const bb = rune?.blackboard ?? [], [id, ui, ...rest] = bb;
  if (!mainline17BossNativeReviewed() || id?.key !== 'key' || id.valueStr !== MAINLINE17_BOSS_SYSTEM || id.value !== 0
    || ui?.key !== 'ui_plugin_name' || ui.valueStr !== BOSS_UI || ui.value !== 0 || rest.length) throw Error('Unsupported chapter 17 boss rule');
  return true;
}

/** Which side of the ring around (row, col) the straight line from a source at (y, x) comes in through; null from
 * inside the ring; two sides on an exact diagonal. Rows grow upward on the board: `top` is the higher row. */
export function firewallSidesFrom(row, col, y, x) {
  const dy = y - row, dx = x - col;
  if (Math.max(Math.abs(dy), Math.abs(dx)) <= 1.5) return null;
  if (Math.abs(Math.abs(dy) - Math.abs(dx)) < 1e-9) return [dy > 0 ? 'top' : 'bottom', dx > 0 ? 'right' : 'left'];
  return Math.abs(dy) > Math.abs(dx) ? [dy > 0 ? 'top' : 'bottom'] : [dx > 0 ? 'right' : 'left'];
}
/** The three tiles of a side of the ring around (row, col). */
export function firewallSideTiles(row, col, side) {
  return [-1, 0, 1].map(k => side === 'top' ? [row + 1, col + k] : side === 'bottom' ? [row - 1, col + k] : side === 'left' ? [row + k, col - 1] : [row + k, col + 1]);
}
