// SPDX-License-Identifier: GPL-3.0-or-later
// Stands stage devices on the board: the client's own model where there is one, the shape of
// shared/arkpedia/device-shapes.js otherwise and until the model has arrived. The board is drawn only when something on
// it changes, so `sync` says whether it did.
import * as THREE from '/vendor/three.module.js';
import { deviceKey, deviceShape } from '/shared/arkpedia/device-shapes.js';
import { fetchDeviceModel, hasDeviceArt } from '/shared/arkpedia/device-art.js';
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

/** The client's model as geometries and materials, shared by every device of its kind. */
async function buildArt(id, sd) {
  const { model, texture } = await fetchDeviceModel(id, sd), textures = new Map(), loader = new THREE.TextureLoader();
  for (const name of Object.keys(model.textures)) {
    const url = URL.createObjectURL(new Blob([await texture(name)], { type: 'image/webp' }));
    try { const map = await loader.loadAsync(url); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; textures.set(name, map); }
    finally { URL.revokeObjectURL(url); }
  }
  const pieces = model.meshes.map(mesh => {
    const geometry = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]]) geometry.setAttribute(name, new THREE.BufferAttribute(mesh[name], size));
    geometry.setIndex(new THREE.BufferAttribute(mesh.index, 1));
    return { geometry, map: textures.get(mesh.map) ?? null, emissiveMap: textures.get(mesh.emissiveMap) ?? null };
  });
  return { pieces, dispose() { for (const { geometry } of pieces) geometry.dispose(); for (const map of textures.values()) map.dispose(); } };
}
const artMesh = ({ geometry, map, emissiveMap }) => {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map, color: map ? 0xffffff : 0x8b979c, roughness: .8, metalness: .1,
    ...(emissiveMap ? { emissive: 0xffffff, emissiveMap } : {}) }));
  mesh.userData = { glow: !!emissiveMap, art: true };
  return mesh;
};

export class DeviceModels {
  /** `ready` is called when a model has arrived and the board should be drawn again. */
  constructor(scene, { sd = null, ready = () => {} } = {}) { this.scene = scene; this.models = new Map(); this.art = new Map(); this.sd = sd; this.ready = ready; }
  /** The client's model of a device once it is here. It is asked for once; a failure leaves the drawn shape. */
  artOf(id) {
    const key = deviceKey(id);
    if (!hasDeviceArt(key)) return null;
    let entry = this.art.get(key);
    if (!entry) {
      this.art.set(key, entry = { art: null });
      buildArt(key, this.sd).then(art => { if (this.closed) art.dispose(); else { entry.art = art; this.ready(); } },
        error => console.warn(`Could not load the original model of ${key}`, error));
    }
    return entry.art;
  }
  /** `devices`: { id, key, x, y, z, dir, charge (0 to 1, or null), dim }. Returns whether the board changed. */
  sync(devices) {
    let changed = false;
    const live = new Set();
    for (const device of devices) {
      const parts = deviceShape(device.key);
      if (!parts) continue;
      live.add(device.id);
      const art = this.artOf(device.key);
      let model = this.models.get(device.id);
      if (model && model.art !== art) { this.drop(device.id, model); model = null; }
      if (!model) {
        const group = new THREE.Group();
        // The parts that show a loaded weapon stay on the client's model: they tell when it fires.
        const pieces = [...(art ? art.pieces.map(artMesh) : []), ...parts.filter(spec => !art || spec[3].loaded).map(spec => { const mesh = part(spec); mesh.userData = spec[3]; return mesh; })];
        group.add(...pieces);
        this.models.set(device.id, model = { group, pieces, art });
        this.scene.add(group);
      }
      // Twenty steps of charge are as fine as the glow shows, and keep the board from being redrawn every frame.
      const charge = device.charge == null ? 1 : Math.round(device.charge * 20) / 20, [dr, dc] = dirVec(device.dir);
      const state = `${device.x},${device.y},${device.z},${dr},${dc},${charge},${!!device.dim}`;
      if (model.state === state) continue;
      model.state = state; changed = true;
      model.group.position.set(device.x, device.y, device.z); model.group.visible = this.seen?.(device.y) ?? true;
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
  /** Shows only the devices on rows for which `seen(row)` holds. */
  show(seen) { this.seen = seen; for (const { group } of this.models.values()) group.visible = seen(group.position.y); }
  drop(id, { group, pieces }) {
    group.removeFromParent();
    for (const mesh of pieces) { if (!mesh.userData.art) mesh.geometry.dispose(); mesh.material.dispose(); }
    this.models.delete(id);
  }
  clear() { for (const [id, model] of this.models) this.drop(id, model); }
  destroy() { this.closed = true; this.clear(); for (const { art } of this.art.values()) art?.dispose(); this.art.clear(); }
}
