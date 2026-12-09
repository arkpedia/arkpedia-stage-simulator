// SPDX-License-Identifier: GPL-3.0-or-later
// Siracusan Civilian (enemy_3004_speople): evidence in data/arkpedia-vgctrl-source.json (pinned CN battle/enm_pfb_20.ab and
// the speople_t template), review in docs/STAGE-VGCTRL-REVIEW.md, runtime arkpedia-enemy-siracusan-civilian.js.
import source from '../../data/arkpedia-vgctrl-source.json' with { type: 'json' };
import { vgctrlNativeReviewed } from './stage-vgctrl.js';

export const SIRACUSAN_CIVILIAN = 'enemy_3004_speople';
export const SIRACUSAN_CIVILIAN_TEXT = 'Gradually reduces Blood Debt over time while on the battlefield; however, increases Blood Debt by a significant amount upon dying';
export const isSiracusanCivilian = r => r?.prefabKey === SIRACUSAN_CIVILIAN;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ref = (v, id) => v?.m_FileID === 0 && v.m_PathID === id;

function prefabReviewed(n) {
  const P = new Map((n.prefabs[SIRACUSAN_CIVILIAN]?.components ?? []).map(c => [c.pathId, c]));
  const root = P.get('3277453641926378562')?.data, mode = P.get('-4467724160593034174')?.data;
  const select = P.get('-4104663358807800766')?.data, filter = P.get('4339052633970705474')?.data;
  const passive = P.get('5899965545644622914')?.data?._buffs ?? [];
  const objects = new Set([...P.values()].map(c => c.object));
  // NEUTRAL (`_sideTypeIndex` 2), blockable (`_blockVolume` 1), one mode with no attack, no NeutralTag object.
  return root?._sideTypeIndex === 2 && root._blockVolume === 1 && root._specialBlockCondition?._type === 0 && root._canNotExit === 0
    && root._delayToBorn === 0 && same(root._modes, [{ m_FileID: 0, m_PathID: '-4467724160593034174' }])
    && same(root._commonAbilities, [{ m_FileID: 0, m_PathID: '-4104663358807800766' }])
    && ['_combat', '_attack', '_attackTrigger'].every(k => ref(mode?.[k], '0')) && mode._generalAbilities.length === 0
    && !objects.has('NeutralTag') && same([...objects].sort(), ['Default', 'FaceSwitcher', 'Graphic', 'Passive', 'SelectVg', 'Shadow', 'Spine', SIRACUSAN_CIVILIAN])
    // SelectVg: both sides, every motion, TRAP_OR_ITEM, one target tagged vgctrl.
    && ref(select?._selector, '4339052633970705474') && filter?._targetSide === 3 && filter._targetMotion === 3 && filter._targetCategory === 2
    && filter._filterTag === 'vgctrl' && filter._limitTargetNum === 1 && filter._maxNum === 1 && filter._tagExcluded === 0 && filter._buffKey === ''
    // speople_t: for life, every second, the first one second in; and the killed log.
    && passive.length === 2 && passive[0].buffKey === 'speople_t' && passive[0].templateKey === 'speople_t' && passive[0].lifeTimeType === 2
    && passive[0].triggerLifeType === 2 && passive[0].triggerInterval === 1 && passive[0].waitFirstTriggerInterval === 1
    && passive[0].firstTriggerInterval === -1 && passive[0].blackboard.length === 0
    && passive[1].buffKey === 'speople_dead_log' && passive[1].templateKey === 'log_killed';
}

let reviewed;
export function siracusanCivilianNative(r, n = source) {
  if (!isSiracusanCivilian(r) || r.level !== 0 || r.applyWay !== 'NONE' || r.stats.dmgType !== 'none' || r.stats.motion !== 'WALK'
    || r.stats.lpr !== 0 || r.skills.length || r.notCountInTotal
    || !same(r.abilities, [{ text: SIRACUSAN_CIVILIAN_TEXT, format: 'NORMAL' }])
    || !same(Object.keys(r.talents.bb).sort(), ['Passive.speople_dead_vg.sp', 'Passive.speople_modify_vg.sp'])
    || !Number.isSafeInteger(r.talents.bb['Passive.speople_modify_vg.sp']) || !Number.isSafeInteger(r.talents.bb['Passive.speople_dead_vg.sp']))
    return false;
  if (n !== source) return prefabReviewed(n) && vgctrlNativeReviewed(n);
  return reviewed ??= prefabReviewed(source) && vgctrlNativeReviewed();
}

const ability = { kind: 'siracusanCivilian', params: r => ({ tick: r.talents.bb['Passive.speople_modify_vg.sp'],
  death: r.talents.bb['Passive.speople_dead_vg.sp'], interval: 1 }) };

export const SIRACUSAN_CIVILIAN_FEATURES = {
  [`ability:${SIRACUSAN_CIVILIAN_TEXT}`]: { matchesRecord: isSiracusanCivilian, covers: r => siracusanCivilianNative(r),
    unitProperties: { side: 'neutral' }, ability, nativeClaim: () => ({ active: 1 }),
    note: 'neutral, blockable, never attacks; −1 Blood Debt a second, +40 when killed', explains: text => text === SIRACUSAN_CIVILIAN_TEXT },
};
