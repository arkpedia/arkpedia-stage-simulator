// SPDX-License-Identifier: GPL-3.0-or-later
// Builds shared/arkpedia/device-shapes.js on the board. The board is drawn only when something on it changes, so
// `sync` says whether it did.
import * as THREE from '/vendor/three.module.js';
import { deviceShape } from '/shared/arkpedia/device-shapes.js';
import { dirVec } from '/shared/direction.js';

function part([shape, size, [x, y, z], { color, glow, turn = 0, tilt = 0, forward }]) {
  let geometry;
  if (shape === 'box') geometry = new THREE.BoxGeometry(...size);
  else if (shape === 'gem') { geometry = new THREE.OctahedronGeometry(1); geometry.scale(size[0], size[0], size[1] / 2); }
  else { geometry = new THREE.CylinderGeometry(...size); geometry.rotateX(Math.PI / 2); }
  // A long part made upright is laid along the way the device faces.
  if (forward) geometry.rotateY(Math.PI / 2 - tilt);
  const material = new THREE.MeshStandardMaterial({ color, roughness: glow ? .35 : .75, metalness: glow ? 0 : .15, flatShading: true,
    ...(glow ? { emissive: color } : {}) });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z); mesh.rotation.z = turn;
  return mesh;
}

export class DeviceModels {
  constructor(scene) { this.scene = scene; this.models = new Map(); }
  /** `devices`: { id, key, x, y, z, dir, charge (0 to 1, or null), dim }. Returns whether the board changed. */
  sync(devices) {
    let changed = false;
    const live = new Set();
    for (const device of devices) {
      const parts = deviceShape(device.key);
      if (!parts) continue;
      live.add(device.id);
      let model = this.models.get(device.id);
      if (!model) {
        const group = new THREE.Group();
        const pieces = parts.map(spec => { const mesh = part(spec); mesh.userData = spec[3]; group.add(mesh); return mesh; });
        this.models.set(device.id, model = { group, pieces });
        this.scene.add(group);
      }
      // Twenty steps of charge are as fine as the glow shows, and keep the board from being redrawn every frame.
      const charge = device.charge == null ? 1 : Math.round(device.charge * 20) / 20, [dr, dc] = dirVec(device.dir);
      const state = `${device.x},${device.y},${device.z},${dr},${dc},${charge},${!!device.dim}`;
      if (model.state === state) continue;
      model.state = state; changed = true;
      model.group.position.set(device.x, device.y, device.z);
      model.group.rotation.z = Math.atan2(dr, dc);
      for (const mesh of model.pieces) {
        const { glow, loaded } = mesh.userData;
        if (loaded) mesh.visible = charge >= .35;
        if (glow) mesh.material.emissiveIntensity = .15 + .85 * charge;
        mesh.material.transparent = !!device.dim; mesh.material.opacity = device.dim ? .4 : 1;
      }
    }
    for (const [id, model] of this.models) if (!live.has(id)) { this.drop(id, model); changed = true; }
    return changed;
  }
  drop(id, { group, pieces }) {
    group.removeFromParent();
    for (const mesh of pieces) { mesh.geometry.dispose(); mesh.material.dispose(); }
    this.models.delete(id);
  }
  clear() { for (const [id, model] of this.models) this.drop(id, model); }
}
