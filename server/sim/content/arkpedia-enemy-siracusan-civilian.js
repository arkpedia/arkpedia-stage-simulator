// SPDX-License-Identifier: GPL-3.0-or-later
// Siracusan Civilian (enemy_3004_speople; shared/arkpedia/enemy-siracusan-civilian-features.js, docs/STAGE-VGCTRL-REVIEW.md).
// A NEUTRAL route actor (`_sideTypeIndex` 2) with no attack and no NeutralTag: operators never select it, but they block
// it (`_blockVolume` 1), and enemy selectors, whose opposite side includes NEUTRAL, may attack it. Its `speople_t`
// passive changes the Blood Debt controller's gauge through `SelectVg` (BOTH sides, TRAP_OR_ITEM, tag `vgctrl`, one
// target): `tick` (−1) every second, the first one second after it appears, and `death` (+40) when it is killed. Leaving
// at its exit is no kill: no gift, no life lost. Without a controller the gifts reach nobody.
import { addDeviceSp, removeDeviceSp, selectedDeviceSpTargets } from './arkpedia-device-sp.js';

const SELECT_VG = Object.freeze({ side: 'both', tag: 'vgctrl', maxTargets: 1 });

export function siracusanCivilian(params) {
  const { tick, death, interval } = validate(params);
  const change = (b, e, amount) => {
    for (const target of selectedDeviceSpTargets(b, e, SELECT_VG)) {
      if (amount >= 0) addDeviceSp(b, target, amount);
      else removeDeviceSp(b, target, -amount);
    }
  };
  return {
    spawn(b, e, a) {
      e.lpr = 0; e.counted = false;
      e.profile.noAttack = true;
      e.profile.neutralExit = true;
      e.profile.enemyTargetable = true;
      a.life = e.deploySeq; a.next = b.time + interval;
    },
    tick(b, e, a) {
      if (!e.alive || e.deploySeq !== a.life) return;
      while (e.alive && b.time + 1e-9 >= a.next) { a.next += interval; change(b, e, tick); }
    },
    death(c, b, e) { if (c.reason === 'killed') change(b, e, death); },
  };
}
function validate(p) {
  if (!p || !Number.isSafeInteger(p.tick) || p.tick > 0 || p.tick < -1000 || !Number.isSafeInteger(p.death) || p.death < 0 || p.death > 1000
    || p.interval !== 1) throw Error('Invalid Siracusan Civilian parameters');
  return p;
}
siracusanCivilian.validate = validate;
