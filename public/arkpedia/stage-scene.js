// SPDX-License-Identifier: GPL-3.0-or-later
// Draws the client's own scene of a stage. Its light is baked: a second picture holds what falls on every surface.
import * as THREE from '/vendor/three.module.js';
import { fetchScene, sceneMesh } from '/shared/arkpedia/stage-scenes.js';
const VERTEX = `
  attribute vec2 uv1; uniform vec4 st; varying vec2 vMap; varying vec2 vLight;
  void main() { vMap = uv * st.xy + st.zw; vLight = uv1; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// Unity's light maps on phones are RGBM: colour times a range of 5 in gamma, so 34.49 and the power 2.2 in linear light.
// A metal gives back less of the light around it; four parts in a hundred of every other surface shine.
const LIT = `
  uniform sampler2D map; uniform sampler2D light; uniform sampler2D glowMap; uniform sampler2D metalMap;
  uniform vec3 color; uniform vec3 glow; uniform vec3 ambient; uniform float cutoff; uniform float alpha; uniform float metal;
  varying vec2 vMap; varying vec2 vLight;
  void main() {
    vec4 base = texture2D(map, vMap); base.rgb *= color; base.a *= alpha;
    if (base.a < cutoff) discard;
    float m = metal;
    #ifdef METAL_MAP
      m = texture2D(metalMap, vMap).r;
    #endif
    vec3 falls = ambient;
    #ifdef BAKED
      vec4 baked = texture2D(light, vLight); falls = baked.rgb * 34.493242 * pow(baked.a, 2.2);
    #endif
    vec3 shine = mix(vec3(0.04), base.rgb, m);
    vec3 seen = base.rgb * 0.96 * (1.0 - m) * falls + shine * falls * SHINE;
    #ifdef GLOW
      vec3 own = glow;
      #ifdef GLOW_MAP
        own *= texture2D(glowMap, vMap).rgb;
      #endif
      seen += own;
    #endif
    gl_FragColor = vec4(seen, base.a);
    #include <colorspace_fragment>
  }`;
const PLAIN = `
  uniform sampler2D map; uniform vec3 color; uniform float alpha; varying vec2 vMap;
  void main() { vec4 base = texture2D(map, vMap); gl_FragColor = vec4(base.rgb * color, min(1.0, base.a * alpha));
    #include <colorspace_fragment>
  }`;
function material(m, light, scene, texture) {
  const map = m.map ? texture(m.map, true) : null, common = { map: { value: map }, color: { value: new THREE.Vector3(...m.color) },
    alpha: { value: m.alpha ?? 1 }, st: { value: new THREE.Vector4(...(m.mapSt ?? [1, 1, 0, 0])) } };
  if (m.kind === 'add' || m.kind === 'blend') return new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: PLAIN, uniforms: common,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: m.kind === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending });
  const defines = { SHINE: '0.35' };
  if (light != null) defines.BAKED = 1;
  if (m.glow) defines.GLOW = 1;
  if (m.glowMap) defines.GLOW_MAP = 1;
  if (m.metalMap) defines.METAL_MAP = 1;
  return new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: LIT, defines, transparent: m.kind === 'glass', depthWrite: m.kind !== 'glass',
    uniforms: { ...common, light: { value: light == null ? null : texture(scene.lights[light], true) }, glowMap: { value: m.glowMap ? texture(m.glowMap, true) : null },
      metalMap: { value: m.metalMap ? texture(m.metalMap, false) : null }, glow: { value: new THREE.Vector3(...(m.glow ?? [0, 0, 0])) },
      ambient: { value: new THREE.Vector3(...scene.ambient) }, cutoff: { value: m.cutoff ?? 0 }, metal: { value: m.metal ?? 0 } } });
}
/** The stage's scene as { group, heights, dispose }, or null where the client's scene has not been exported. */
export async function loadStageScene(stage, sd, anisotropy = 1) {
  const found = await fetchScene(stage, sd);
  if (!found) return null;
  const { scene, buffer, file } = found, group = new THREE.Group(), textures = new Map(), made = [];
  const dispose = () => { for (const thing of [...textures.values(), ...made]) thing.dispose(); };
  try {
    const pictures = new Map(await Promise.all(Object.entries(scene.files).map(async ([path, entry]) =>
      // Three.js has a picture's first row at the bottom, and an ImageBitmap has to be turned while it is made.
      [path, await createImageBitmap(new Blob([await file(entry)], { type: 'image/webp' }), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })])));
    const texture = (path, colour) => {
      if (!textures.has(path)) {
        const t = new THREE.Texture(pictures.get(path));
        t.flipY = false; t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true;
        if (scene.lights.includes(path)) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
        else { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = anisotropy; }
        textures.set(path, t);
      }
      return textures.get(path);
    };
    for (const mesh of scene.meshes) {
      const arrays = sceneMesh(mesh, buffer), geometry = new THREE.BufferGeometry(), look = material(scene.materials[mesh.material], mesh.light, scene, texture);
      for (const [name, size] of [['position', 3], ['uv', 2], ['uv1', 2]]) geometry.setAttribute(name, new THREE.BufferAttribute(arrays[name], size));
      geometry.setIndex(new THREE.BufferAttribute(arrays.index, 1));
      made.push(geometry, look); group.add(new THREE.Mesh(geometry, look));
    }
    return { group, heights: scene.heights, dispose };
  } catch (error) { dispose(); throw error; }
}
