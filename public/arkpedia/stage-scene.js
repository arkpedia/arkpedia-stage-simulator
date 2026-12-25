// SPDX-License-Identifier: GPL-3.0-or-later
// Draws the client's own scene of a stage with the client's own formula, read from its shaders (Unity's Standard surface).
// Lamps are baked: a second picture holds what falls on every surface. The sun is computed, with a picture of its shadows.
// The client computes in the colours as stored, so nothing here is converted from or to linear light.
import * as THREE from '/vendor/three.module.js';
import { fetchStageEffects } from '/shared/arkpedia/stage-effects.js';
import { fetchScene, sceneMesh, sceneSurroundings } from '/shared/arkpedia/stage-scenes.js';
const VERTEX = `
  attribute vec2 uv1; attribute vec4 colour; uniform vec4 st;
  varying vec2 vMap; varying vec2 vLight; varying vec3 vNormal; varying vec3 vPlace; varying vec4 vColour;
  #ifdef PIECE
    uniform vec4 piece; varying vec4 vInside;
  #endif
  void main() {
    #ifdef PIECE
      vInside = vec4(position.xy - piece.xy, piece.zw - position.xy);
    #endif
    vMap = uv * st.xy + st.zw; vLight = uv1; vNormal = normal; vPlace = (modelMatrix * vec4(position, 1.0)).xyz; vColour = vec4(1.0);
    #ifdef COLOUR
      vColour = colour;
    #endif
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
// The client darkens the edges of the screen, on each map in its own way.
const EDGE = `
  #ifdef PIECE
    varying vec4 vInside;
  #endif
  uniform vec2 screen; uniform vec4 edge; uniform float edgeRound; uniform vec3 edgeColor; varying vec3 vPlace;
  #ifdef HAZE
    uniform vec3 hazeFrom; uniform vec3 hazeWay; uniform vec4 hazeColor;
  #endif
  vec3 framed(vec3 color) {
    #ifdef PIECE
      if (min(min(vInside.x, vInside.y), min(vInside.z, vInside.w)) < 0.0) discard;
    #endif
    // Haze thickens along its way, slowly at first (fitted to the game's own previews). What only adds light fades in it.
    #ifdef HAZE
      float reach = clamp(dot(vPlace - hazeFrom, hazeWay), 0.0, 1.0), thick = reach * reach * reach * hazeColor.a;
      #ifdef ADD
        color *= 1.0 - thick;
      #else
        color = mix(color, hazeColor.rgb, thick);
      #endif
    #endif
    #ifdef EDGE
      vec2 away = pow(min(abs(gl_FragCoord.xy / screen - edge.xy) * edge.z, 1.0), vec2(edgeRound));
      color *= mix(edgeColor, vec3(1.0), pow(clamp(1.0 - dot(away, away), 0.0, 1.0), edge.w));
    #endif
    return color;
  }`;
const LIT = `${EDGE}
  uniform sampler2D map; uniform sampler2D map2; uniform sampler2D light; uniform sampler2D shade; uniform sampler2D glowMap; uniform sampler2D metalMap; uniform sampler2D relief;
  uniform samplerCube around; uniform float aroundMost; uniform float lightMost; uniform float bright; uniform float shadeDepth;
  uniform vec3 color; uniform vec3 color2; uniform vec3 turn; uniform vec3 glow; uniform vec3 ambient; uniform vec3 sunTo; uniform vec3 sunColor;
  uniform float cutoff; uniform float alpha; uniform float metal; uniform float gloss; uniform float reliefScale;
  varying vec2 vMap; varying vec2 vLight; varying vec3 vNormal; varying vec4 vColour;
  void main() {
    vec4 base = vec4(1.0);
    #ifdef MAP
      base = texture2D(map, vMap);
    #endif
    #ifdef TURN
      float turned = smoothstep(turn.x, turn.y, vColour.r) * turn.z;
      #ifdef MAP2
        base.rgb = mix(base.rgb, texture2D(map2, vMap).rgb, turned);
      #else
        base.rgb = mix(base.rgb, color2, turned);
      #endif
    #endif
    base *= vec4(color, alpha);
    if (base.a < cutoff) discard;
    float m = metal, g = gloss;
    #ifdef METAL_MAP
      vec2 mg = texture2D(metalMap, vMap).rg; m = mg.x; g = mg.y * gloss;
    #endif
    vec3 n = normalize(vNormal);
    #ifdef BOTH
      if (!gl_FrontFacing) n = -n;
    #endif
    #ifdef RELIEF
      vec3 bump = texture2D(relief, vMap).xyz * 2.0 - 1.0; bump.xy *= reliefScale;
      vec3 px = cross(dFdy(vPlace), n), py = cross(n, dFdx(vPlace)); vec2 ux = dFdx(vMap), uy = dFdy(vMap);
      vec3 along = px * ux.x + py * uy.x, across = px * ux.y + py * uy.y; float longest = max(dot(along, along), dot(across, across));
      if (longest > 0.0) n = normalize((along * bump.x + across * bump.y) * inversesqrt(longest) + n * bump.z);
    #endif
    vec3 view = normalize(cameraPosition - vPlace);
    vec3 shine = mix(vec3(0.2209163), base.rgb, m); float dull = 0.7790837 * (1.0 - m); vec3 matt = base.rgb * dull;
    vec3 falls = ambient;
    #ifdef BAKED
      vec3 root = texture2D(light, vLight).rgb; falls = root * root * lightMost;
    #endif
    vec3 seen = matt * falls * bright;
    float rough = 1.0 - g, a = rough * rough;
    #ifdef SUN
      vec3 halfway = normalize(view + sunTo); float nh = clamp(dot(n, halfway), 0.0, 1.0), lh = clamp(dot(sunTo, halfway), 0.0, 1.0), lit = clamp(dot(n, sunTo), 0.0, 1.0);
      #ifdef SHADE
        lit *= mix(1.0, texture2D(shade, vLight).r, shadeDepth);
      #endif
      float glint = clamp(a / ((nh * nh * (a * a - 1.0) + 1.00001) * max(0.32, lh) * (a + 1.5)) - 0.0001, 0.0, 100.0);
      seen += (matt + glint * shine) * sunColor * lit;
    #endif
    #ifdef AROUND
      vec3 back = reflect(-view, n); float edge = 1.0 - clamp(dot(n, view), 0.0, 1.0); edge *= edge; edge *= edge;
      vec3 mirrored = textureCubeLodEXT(around, vec3(back.xy, -back.z), max(0.0, rough * (1.7 - 0.7 * rough) * 6.0 - 2.0)).rgb;
      seen += mirrored * mirrored * aroundMost * (1.0 - 0.28 * rough * a) * mix(shine, vec3(clamp(g + 1.0 - dull, 0.0, 1.0)), edge);
    #endif
    #ifdef GLOW
      vec3 own = glow;
      #ifdef GLOW_MAP
        own *= texture2D(glowMap, vMap).rgb;
      #endif
      seen += own;
    #endif
    #ifdef SOLID
      base.a = 1.0;
    #endif
    gl_FragColor = vec4(framed(seen), base.a);
  }`;
const PLAIN = `${EDGE}
  uniform sampler2D map; uniform vec3 color; uniform float alpha; varying vec2 vMap; varying vec4 vColour;
  void main() {
    vec4 base = vColour;
    #ifdef MAP
      base *= texture2D(map, vMap);
    #endif
    #ifdef SOLID
      base.a = 1.0;
    #endif
    gl_FragColor = vec4(framed(base.rgb * color), clamp(base.a * alpha, 0.0, 1.0));
  }`;
const triple = v => new THREE.Vector3(...(v ?? [0, 0, 0]));
function material(m, mesh, scene, texture, around, screen, piece) {
  const { edge, haze } = scene, defines = { ...(haze && { HAZE: 1 }), ...(m.kind === 'add' && { ADD: 1 }), ...(edge && { EDGE: 1 }), ...(piece && { PIECE: 1 }) }, own = (name, path) => { if (path) defines[name] = 1; return { value: path ? texture(path) : null }; };
  const common = { map: own('MAP', m.map), color: { value: triple(m.color) }, alpha: { value: m.alpha ?? 1 }, st: { value: new THREE.Vector4(...(m.mapSt ?? [1, 1, 0, 0])) },
    hazeFrom: { value: triple(haze?.from) }, hazeWay: { value: triple(haze?.way).divideScalar(haze?.far ?? 1) }, hazeColor: { value: new THREE.Vector4(...(haze?.color ?? [0, 0, 0, 0])) },
    piece: { value: new THREE.Vector4(...(piece ? [...piece.from, ...piece.to] : [0, 0, 0, 0])) }, screen: { value: screen }, edge: { value: new THREE.Vector4(...(edge?.centre ?? [0, 0]), edge?.strength ?? 0, edge?.soft ?? 0) }, edgeRound: { value: edge?.round ?? 1 }, edgeColor: { value: triple(edge?.color) } };
  if (mesh.colour) defines.COLOUR = 1;
  // The transparency of a solid surface's picture is only for its holes; some use it for something else.
  const clear = !['lit', 'plain'].includes(m.kind); if (!clear) defines.SOLID = 1;
  const shared = { vertexShader: VERTEX, defines, transparent: clear, depthWrite: !clear };
  if (['add', 'blend', 'plain'].includes(m.kind)) return new THREE.ShaderMaterial({ ...shared, fragmentShader: PLAIN, uniforms: common,
    side: clear ? THREE.DoubleSide : THREE.FrontSide, blending: m.kind === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending });
  const light = scene.lights[mesh.light], { sun } = scene;
  if (sun) defines.SUN = 1;
  if (around && !m.dull) defines.AROUND = 1;
  if (m.glow) defines.GLOW = 1;
  if (m.turn && mesh.colour) defines.TURN = 1;
  if (m.both) defines.BOTH = 1;
  const value = value => ({ value });
  return new THREE.ShaderMaterial({ ...shared, fragmentShader: LIT, side: m.both ? THREE.DoubleSide : THREE.FrontSide, uniforms: { ...common,
    map2: own('MAP2', m.map2), light: own('BAKED', light?.map), shade: own('SHADE', light?.shade), glowMap: own('GLOW_MAP', m.glowMap), metalMap: own('METAL_MAP', m.metalMap), relief: own('RELIEF', m.relief),
    around: value(around), aroundMost: value(scene.around?.most ?? 0), lightMost: value(light?.most ?? 1), bright: value(m.bright ?? 1), shadeDepth: value(m.shade ?? 1),
    color2: value(triple(m.color2)), turn: value(triple(m.turn)), glow: value(triple(m.glow)), ambient: value(triple(scene.ambient)), sunTo: value(triple(sun?.to)), sunColor: value(triple(sun?.color)),
    cutoff: value(m.cutoff ?? 0), metal: value(m.metal ?? 0), gloss: value(m.gloss ?? 0), reliefScale: value(m.reliefScale ?? 1) } });
}
function surroundings(scene, buffer) {
  if (!scene.around) return null;
  const [largest, ...smaller] = sceneSurroundings(scene.around, buffer).map(faces => faces.map(f => new THREE.DataTexture(f.data, f.width, f.height)));
  const cube = new THREE.CubeTexture(largest); cube.mipmaps = smaller.map(image => ({ image }));
  cube.format = THREE.RGBAFormat; cube.magFilter = THREE.LinearFilter; cube.minFilter = THREE.LinearMipmapLinearFilter; cube.generateMipmaps = false; cube.needsUpdate = true;
  return cube;
}
/** The stage's scene as { group, heights, dispose }, or null where the client's scene has not been exported. */
export async function loadStageScene(stage, sd, anisotropy = 1) {
  // Without its effects a stage is still whole.
  const [found, effects] = await Promise.all([fetchScene(stage, sd), fetchStageEffects(stage, sd).catch(error => { console.warn('Could not load the stage effects', error); return null; })]);
  if (!found) return null;
  if (effects?.haze) found.scene.haze = effects.haze;
  const { scene, buffer, file } = found, group = new THREE.Group(), textures = new Map(), made = [];
  // Two arenas are never seen together: each is drawn whole, with all that lies around it in the client, and the other one is left out.
  const sides = scene.pieces?.map(({ by }) => ({ by, from: [-1e6, -1e6], to: [1e6, 1e6] })) ?? [null];
  const dispose = () => { for (const thing of [...textures.values(), ...made]) thing.dispose(); };
  try {
    const pictures = new Map(await Promise.all(Object.entries(scene.files).map(async ([path, entry]) =>
      // Three.js has a picture's first row at the bottom, and an ImageBitmap has to be turned while it is made.
      [path, await createImageBitmap(new Blob([await file(entry)], { type: 'image/webp' }), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })])));
    const lights = new Set(scene.lights.flatMap(l => [l.map, l.shade]));
    const texture = path => {
      if (!textures.has(path)) {
        const t = new THREE.Texture(pictures.get(path)); t.flipY = false; t.needsUpdate = true;
        if (lights.has(path)) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
        else { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = anisotropy; }
        textures.set(path, t);
      }
      return textures.get(path);
    };
    const screen = new THREE.Vector2(1, 1), around = surroundings(scene, buffer); if (around) made.push(around);
    scene.meshes.forEach((mesh, i) => {
      const arrays = sceneMesh(mesh, buffer), geometry = new THREE.BufferGeometry(); made.push(geometry);
      for (const [name, axes] of [['position', 3], ['uv', 2], ['uv1', 2], ['normal', 3], ['colour', 4]]) if (arrays[name]) geometry.setAttribute(name, new THREE.BufferAttribute(arrays[name], axes));
      geometry.setIndex(new THREE.BufferAttribute(arrays.index, 1));
      for (const [side, piece] of sides.entries()) {
        const look = material(scene.materials[mesh.material], mesh, scene, texture, around, screen, piece), part = new THREE.Mesh(geometry, look); made.push(look);
        if (piece) part.position.set(...piece.by, 0);
        part.userData.side = side; part.visible = !side;
        part.renderOrder = i; if (scene.edge) part.onBeforeRender = renderer => renderer.getDrawingBufferSize(screen);
        group.add(part);
      }
    });
    const show = side => { if (scene.pieces) for (const part of group.children) part.visible = part.userData.side === side; };
    return { group, show, heights: scene.heights, effects, pieces: scene.pieces, dispose };
  } catch (error) { dispose(); throw error; }
}
