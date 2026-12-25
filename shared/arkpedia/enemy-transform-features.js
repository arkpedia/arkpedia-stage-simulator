// SPDX-License-Identifier: GPL-3.0-or-later
// The numbers of the enemies that turn into something else (server/sim/content/arkpedia-enemy-transforms.js). What a level
// can change comes from the record; the rest is fixed in the prefabs (docs/ENEMY-TRANSFORMS-REVIEW.md).

/** ChangeToB, C and D: `_preDelay`; Mode_Fuchou_Anger: `_maxHpRatio`; ModeD's selector: `_maxNum`. */
export const DECODE_CHANGE = 2, DECODE_ANGER_BELOW = .5, DECODE_TARGETS = 2;
/** Born2Fly plays Start, which is this long. */
export const STATUE_RISE = .667;

const form = (bb, name) => {
  const of = key => bb[`Mode_${name}_Passive.${key}`];
  return { hp: of('max_hp'), atk: of('atk'), def: of('def'), res: of('magic_resistance'), move: of('move_speed'), bat: of('base_attack_time'), mass: of('mass_level') };
};
export const decodeBasisParams = ({ talents: { bb } }) => ({
  hits: { phys: bb['Passive.phy_max_count'], arts: bb['Passive.magic_max_count'] }, change: DECODE_CHANGE, targets: DECODE_TARGETS,
  anger: { ratio: DECODE_ANGER_BELOW, atk: bb['Mode_Fuchou_Anger.atk'] },
  forms: { fuchou: form(bb, 'Fuchou'), youling: form(bb, 'Youling'), shushi: form(bb, 'Shushi') },
});
export const stoneStatueParams = ({ talents: { bb } }) => ({ def: bb['stone.def'], res: bb['stone.magic_resistance'], duration: bb['stone.duration'], rise: STATUE_RISE });
