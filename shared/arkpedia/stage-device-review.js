// SPDX-License-Identifier: GPL-3.0-or-later
// Compares every stage device with the prefabs, templates and tables its behaviour was written from. That evidence is
// large and never changes in a browser, so the browser does not read it: tools/arkpedia/device-reviews.mjs writes the
// outcome to data/arkpedia-device-reviews.json, and test/arkpedia-device-reviews.test.js runs the comparison again.
import { alladyNativeReviewed } from './stage-allerdale.js';
import { carapaceNativeReviewed } from './stage-carapaces.js';
import { netherseaNativeReviewed } from './stage-nethersea.js';
import { vgctrlNativeReviewed } from './stage-vgctrl.js';
import { gravityNativeReviewed } from './stage-gravity.js';
import { twigsNativeReviewed } from './stage-twigs.js';
import { powerArmorDeviceNativeReviewed } from './stage-power-armor.js';
import { magicCircuitNativeReviewed, resonatorNativeReviewed, fluxReflectorNativeReviewed } from './stage-magic-circuit.js';
import { altarSelectorReviewed } from './stage-altar.js';
import { mineNativeReviewed } from './stage-mines.js';
import { demolitionNativeReviewed } from './stage-demolition.js';
import { witheredAltarNativeReviewed } from './stage-withered-altars.js';
import { sceneryNativeReviewed } from './stage-scenery.js';
import { rewardDeviceNativeReviewed } from './stage-reward-devices.js';
import { gramophoneNativeReviewed } from './stage-gramophones.js';
import { flowGeneratorNativeReviewed } from './stage-flow-generators.js';
import { turretNativeReviewed } from './stage-turrets.js';
import { electricCoilNativeReviewed } from './stage-electric-coils.js';
import { manualDeviceNativeReviewed } from './stage-manual-devices.js';
import { capturableDeviceNativeReviewed } from './stage-capturable-devices.js';
import { shieldguardNativeReviewed } from './stage-shieldguard.js';
import { burdenbeastNativeReviewed } from './stage-burdenbeast.js';
import { bloodAltarNativeReviewed } from './stage-blood-altar.js';
import { bloodThroneNativeReviewed } from './stage-blood-throne.js';
import { lightOfGloryNativeReviewed } from './stage-light-of-glory.js';
import { charlesLynchNativeReviewed } from './stage-charles-lynch.js';
import { revenantCoreNativeReviewed, revenantGunNativeReviewed } from './stage-kindling-revenant.js';
import { weakeningNodeNativeReviewed } from './stage-weakening-node.js';
import { pollutedFacilityNativeReviewed, rockWallNativeReviewed, hiddenTunnelNativeReviewed } from './stage-mainline16-devices.js';
import { leakMarkerNativeReviewed } from './stage-mainline17-devices.js';
import { heatVentNativeReviewed } from './stage-heat-vent.js';
import { cartsNativeReviewed } from './stage-carts.js';
import { bombLoaderNativeReviewed } from './stage-bomb-loader.js';
import { frostsFriendNativeReviewed, oreFriendNativeReviewed } from './stage-r8-friendly-devices.js';
import { gasControllerNativeReviewed } from './stage-gas-controller.js';
import { swordBearerNativeReviewed } from './stage-sword-bearer.js';
import DEVICE_SOURCE from '../../data/arkpedia-device-source.json' with { type: 'json' };
import GRAVITY_SOURCE from '../../data/arkpedia-gravity-source.json' with { type: 'json' };
import { STAGE_DEVICES } from './stage-devices.js';
import { ristarEvidenceReviewed, crossroadsRistarReviewed } from './enemy-ristar-features.js';

/** Whether a device's evidence is still what its behaviour was written from. */
const reviewed = (spec, key) => { const device = { key }; return !(spec.carapace && !carapaceNativeReviewed()
    || spec.netherseaBrand && !netherseaNativeReviewed()
    || spec.vgctrl && !vgctrlNativeReviewed()
    || spec.gravity && !gravityNativeReviewed()
    || spec.twigs && !twigsNativeReviewed()
    || spec.powerArmor && !powerArmorDeviceNativeReviewed(device.key)
    || spec.reward && !rewardDeviceNativeReviewed(device.key)
    || spec.magicCircuit && !(spec.resonator ? resonatorNativeReviewed() : spec.reflector ? fluxReflectorNativeReviewed() : magicCircuitNativeReviewed())
    || spec.altar && !altarSelectorReviewed()
    || spec.frostsFriend && !frostsFriendNativeReviewed()
    || spec.oreFriend && !oreFriendNativeReviewed()
    || spec.mine && !mineNativeReviewed()
    || (spec.demolition || spec.demolitionBlast) && !demolitionNativeReviewed()
    || spec.placedAltar && !witheredAltarNativeReviewed()
    || spec.scenery && !sceneryNativeReviewed(device.key)
    || spec.manual && !manualDeviceNativeReviewed(device.key)
    || spec.capturable && !capturableDeviceNativeReviewed(device.key)
    || spec.gramophone && !gramophoneNativeReviewed()
    || spec.flowGenerator && !flowGeneratorNativeReviewed()
    || spec.turret && !turretNativeReviewed()
    || spec.guard && !alladyNativeReviewed()
    || spec.shieldguard && !shieldguardNativeReviewed()
    || spec.burdenbeast && !burdenbeastNativeReviewed()
    || spec.bloodAltar && !bloodAltarNativeReviewed()
    || spec.bloodThrone && !bloodThroneNativeReviewed()
    || spec.lightOfGlory && !lightOfGloryNativeReviewed()
    || spec.charlesLynch && !charlesLynchNativeReviewed()
    || spec.weakeningNode && !weakeningNodeNativeReviewed()
    || spec.pollutedFacility && !pollutedFacilityNativeReviewed()
    || spec.rockWall && !rockWallNativeReviewed()
    || spec.hiddenTunnel && !hiddenTunnelNativeReviewed()
    || spec.leakMarker && !leakMarkerNativeReviewed()
    || spec.heatVent && !heatVentNativeReviewed()
    || (spec.cartLaunchpoint || spec.cartRoad) && !cartsNativeReviewed()
    || spec.revenantGun && !revenantGunNativeReviewed()
    || spec.revenantCore && !revenantCoreNativeReviewed()
    || spec.bombLoader && !bombLoaderNativeReviewed()
    || spec.gasController && !gasControllerNativeReviewed()
    || spec.swordBearer && !swordBearerNativeReviewed()
    || spec.electricCoil && !electricCoilNativeReviewed()); };
/** { reviewed: { name: [keys] }, pulse: the tiles of the x-1 range, as [row, column] from its centre, ristar, crossroadsRistar }. */
export function deviceReviews(devices = STAGE_DEVICES) {
  return { reviewed: Object.fromEntries(Object.entries(devices).map(([name, spec]) => [name, (spec.keys ?? []).filter(key => reviewed(spec, key))])),
    pulse: DEVICE_SOURCE.ranges['x-1'].grids.map(p => [p.row, p.col]),
    ristar: ristarEvidenceReviewed(GRAVITY_SOURCE),
    crossroadsRistar: crossroadsRistarReviewed(GRAVITY_SOURCE) };
}
