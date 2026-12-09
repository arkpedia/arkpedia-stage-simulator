// SPDX-License-Identifier: GPL-3.0-or-later
// 15-2's rune, compiled without the device evidence so the battle import graph (stage-rules.js) stays free of it.
// The devices it tunes are reviewed in ./stage-sword-bearer.js, whose gate in stage-devices.js blocks the stage
// when that review fails.
export const LORD_SHADOW = 'trap_761_skzthx', SWORD_BEARER_RUNE = 'char_talent_blackb_assign';

/** 15-2's rune: Shadows of the Lord's talent 1 with `duration` and `live_duration` set (`talent_key` "1"). */
export function compileSwordBearerRule(rune) {
  const rows = rune?.blackboard ?? [];
  const str = key => rows.filter(x => x.key === key).map(x => x.value === 0 && typeof x.valueStr === 'string' ? x.valueStr : null);
  const num = key => rows.filter(x => x.key === key).map(x => x.valueStr == null && Number.isFinite(x.value) ? x.value : null);
  const [char] = str('char'), [talent] = str('talent_key'), [duration] = num('duration'), [liveDuration] = num('live_duration');
  if (rune?.key !== SWORD_BEARER_RUNE || rows.length !== 4 || char !== LORD_SHADOW || talent !== '1'
    || !(duration > 0) || !(liveDuration > 0) || rune.professionMask !== 1023 || rune.buildableMask !== 'ALL' || rune.difficultyMask !== 'ALL')
    throw Error('Unsupported Shadows of the Lord talent rule');
  return { duration, liveDuration };
}
