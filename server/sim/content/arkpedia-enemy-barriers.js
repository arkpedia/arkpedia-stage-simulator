// SPDX-License-Identifier: GPL-3.0-or-later
import { inPhase } from './arkpedia-enemy-presentation.js';
import { prefabOf } from '../../../shared/arkpedia/enemy-kits.js';

// The phase each enters as its last layer breaks, by its first form. The others that use this look the same or name their own.
const BROKEN = { enemy_1060_emouse: 'SpeedUp', enemy_1509_mousek: 'NoShield' };
// What the client calls their layers, the first to break first: each shows for as long as it holds.
const shields = (name, ends = ['a', 'b', 'c']) => ends.map(end => `${name}[${end}]`);
const LAYERS = { enemy_1060_emouse: shields('emouse_shield'), enemy_1509_mousek: shields('mousek_shield'), enemy_1091_mdhmmr: shields('mdhmmr_shield'),
  enemy_1511_mdrock: ['a', 'b', 'c'].map(end => `enemy_mdrock_s_2[shield_${end}]`) };
const family = e => prefabOf(e)?.replace(/_\d$/, '');
/** Source layers share the ordinary post-mitigation shield pipeline. Overflow
 * crosses the original layers in this packet; newly created buffs never absorb
 * the packet again. Only depletion of the final layer changes the mode. */
export function layeredBarrier({ layers, amount, defense, speed, type, mods, afterMods }) {
  const refresh = (b, e) => {
    const key = i => LAYERS[family(e)]?.[i] ?? `ab:barrier:${i}`;
    for (let i = 0; i < layers; i++) b.removeBuff(e, key(i));
    b.removeBuff(e, 'ab:barrierBroken');
    b.addBuff(e, { key: 'ab:barrierDefense', persist: true, mods: mods ?? { defFlat: defense } });
    for (let i = 0; i < layers; i++) b.addBuff(e, {
      key: key(i), source: e, persist: true, visible: true, shield: amount, shieldTypes: [type],
      onShieldAbsorb(c) {
        if (!c.depleted) return;
        b.removeBuff(e, c.buff);
        if (i !== layers - 1) return;
        b.removeBuff(e, 'ab:barrierDefense');
        b.addBuff(e, { key: 'ab:barrierBroken', persist: true, visible: true, mods: afterMods ?? (speed == null ? {} : { moveMul: speed }) });
        const phase = BROKEN[family(e)]; if (phase) inPhase(e, phase);
        b.fx('shieldBreak', { x: e.x, y: e.y, id: e.id });
      },
    });
  };
  return { spawn: refresh, refresh };
}
