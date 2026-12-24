// SPDX-License-Identifier: GPL-3.0-or-later
// Draws the client's own shot and impact effects (shared/arkpedia/client-effect.js) on the battle overlay. Every frame
// the triangles of all running effects are gathered by picture and drawn together, in the client's sorting order.
import { ClientEffect, loops } from '/shared/arkpedia/client-effect.js';
import { again, actEffects, fetchShotEffect, fetchShotTable, projectileOf } from '/shared/arkpedia/shot-art.js';
const P = globalThis.PIXI, FLOATS = 11, LOADS = 6, LONGEST = 4, ENDING = 20;

// The client's particle shaders: picture times colour times two (the two is in the colour already). An added pixel
// leaves the alpha alone, so covering and adding share one blend mode and keep their order. A `ready` picture (2) is
// already dimmed by its own transparency. A pixel is at most fully bright before it blends, as on the client's screen: a doubled
// colour fills out a thin rim and leaves a bubble see-through.
const VERTEX = `precision highp float; attribute vec2 aPosition; attribute vec4 aUv; attribute vec4 aColor; attribute float aAdd;
uniform mat3 translationMatrix; uniform mat3 projectionMatrix; varying vec4 vUv; varying vec4 vColor; varying float vAdd;
void main() { gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aPosition, 1.)).xy, 0., 1.); vUv = aUv; vColor = aColor; vAdd = aAdd; }`;
const FRAGMENT = `precision mediump float; varying vec4 vUv; varying vec4 vColor; varying float vAdd; uniform sampler2D uMap; uniform sampler2D uRam; uniform float uChannel;
void main() { vec4 t = texture2D(uMap, vUv.xy); if (uChannel > .5) t = vec4(uChannel < 1.5 ? t.r : uChannel < 2.5 ? t.g : t.b);
  vec4 c = t * texture2D(uRam, vUv.zw) * vColor; float a = clamp(c.a, 0., 1.), ready = step(1.5, vAdd);
  gl_FragColor = vec4(clamp(c.rgb, 0., 1.) * mix(a, clamp(vColor.a, 0., 1.), ready), a * (1. - vAdd * (1. - ready))); }`;

// The same for a material with a soft mask, a ripple or scrolling pictures (tools/arkpedia/export-shot-effects.py, `form_of`).
// A mask shows what is brighter than its amount, over an edge; a ripple moves the picture, and the mask with it if it says so.
const FORMED_VERTEX = `precision highp float; attribute vec2 aPosition; attribute vec2 aUv; attribute vec4 aColor; attribute vec4 aData; attribute vec4 aMore;
uniform mat3 translationMatrix; uniform mat3 projectionMatrix; uniform vec4 uMapSt; uniform vec4 uRamSt; uniform vec4 uCutSt; uniform vec4 uCut2St; uniform vec4 uWaveSt; uniform vec2 uMapFlow; uniform vec2 uCutFlow; uniform vec2 uWaveFlow;
varying vec4 vMapRam; varying vec4 vCut; varying vec2 vWave; varying vec4 vColor; varying vec2 vDrive;
void main() { gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aPosition, 1.)).xy, 0., 1.); vColor = aColor; vDrive = aMore.zw;
  vMapRam = vec4(aUv * uMapSt.xy + uMapSt.zw + aData.xy + uMapFlow, aUv * uRamSt.xy + uRamSt.zw);
  vCut = vec4(aUv * uCutSt.xy + uCutSt.zw + aData.zw + uCutFlow, aUv * uCut2St.xy + uCut2St.zw); vWave = aUv * uWaveSt.xy + uWaveSt.zw + aMore.xy + uWaveFlow; }`;
const FORMED_FRAGMENT = `precision highp float; varying vec4 vMapRam; varying vec4 vCut; varying vec2 vWave; varying vec4 vColor; varying vec2 vDrive;
uniform sampler2D uMap; uniform sampler2D uRam; uniform sampler2D uCut; uniform sampler2D uCut2; uniform sampler2D uWave; uniform vec4 uTint; uniform float uAdd; uniform vec4 uChannels; uniform float uCut2Channel; uniform vec3 uStops[5];
uniform vec4 uEdge; uniform float uFade; uniform vec4 uBy; uniform vec4 uTo;
vec4 look(sampler2D map, vec2 uv, vec3 stop) { return texture2D(map, vec2(stop.x > .5 ? clamp(uv.x, stop.z, 1. - stop.z) : uv.x, 1. - (stop.y > .5 ? clamp(uv.y, stop.z, 1. - stop.z) : uv.y))); }
float one(vec4 t, float channel) { return channel < .5 ? t.r : channel < 1.5 ? t.g : channel < 2.5 ? t.b : t.a; }
vec4 part(vec4 t, float channel) { return channel < .5 ? t : vec4(one(t, channel - 1.)); }
float mask(float d, float amount, float edge) { return clamp((d - amount) / edge + (amount > 0. ? 0. : 1.), 0., 1.); }
void main() { vec2 off = (one(look(uWave, vWave, uStops[4]), uChannels.w) - uBy.zw) * (uBy.xy + vDrive.y);
  vec4 c = part(look(uMap, vMapRam.xy + off * uTo.xy, uStops[0]), uChannels.x) * part(look(uRam, vMapRam.zw, uStops[1]), uChannels.y) * uTint;
  float amount = uEdge.x + vDrive.x, d = one(look(uCut, vCut.xy + off * uTo.zw, uStops[2]), uChannels.z);
  c.rgb *= vColor.rgb; float a = uFade > .5 ? c.a * clamp((d - 1. + vColor.a) / uEdge.y + vColor.a, 0., 1.) : c.a * vColor.a * mask(d, amount, uEdge.y);
  a = clamp(a * mask(one(look(uCut2, vCut.zw, uStops[3]), uCut2Channel), uEdge.z, uEdge.w), 0., 1.); gl_FragColor = vec4(clamp(c.rgb, 0., 1.) * a, a * (1. - uAdd)); }`;
const NONE = [0, 0, 0, 0, 0, 0, 0, 0], PLAIN = [1, 1, 0, 0], FORMED_FLOATS = 16;

/** One draw call's triangles. */
class Batch {
  constructor() {
    this.data = new Float32Array(FLOATS * 256); this.index = new Uint32Array(768); this.count = this.size = 0;
    this.buffer = new P.Buffer(this.data, false, false); this.ids = new P.Buffer(this.index, false, true);
    this.mesh = this.layout(); this.mesh.blendMode = P.BLEND_MODES.NORMAL;
  }
  layout() {
    const geometry = new P.Geometry(), stride = FLOATS * 4;
    geometry.addAttribute('aPosition', this.buffer, 2, false, P.TYPES.FLOAT, stride, 0).addAttribute('aUv', this.buffer, 4, false, P.TYPES.FLOAT, stride, 8)
      .addAttribute('aColor', this.buffer, 4, false, P.TYPES.FLOAT, stride, 24).addAttribute('aAdd', this.buffer, 1, false, P.TYPES.FLOAT, stride, 40).addIndex(this.ids);
    return new P.Mesh(geometry, P.Shader.from(VERTEX, FRAGMENT, { uMap: P.Texture.WHITE, uRam: P.Texture.WHITE, uChannel: 0 }));
  }
  begin(material) {
    this.count = this.size = 0;
    const u = this.mesh.shader.uniforms; u.uMap = material.view.map; u.uRam = material.view.ram; u.uChannel = material.channel ?? 0;
    return this;
  }
  use(material) { this.material = material; return this; }
  room(floats) { if ((this.count + 1) * floats > this.data.length) { const grown = new Float32Array(this.data.length * 2); grown.set(this.data); this.data = grown; } }
  vertex(x, y, u, v, color) {
    this.room(FLOATS);
    const { mapSt: a, ramSt: b, view, add, ready } = this.material, d = this.data, o = this.count * FLOATS, t = view.tint;
    d[o] = x; d[o + 1] = y;
    // The pictures' first row is the top one; the client counts from the bottom.
    d[o + 2] = a ? u * a[0] + a[2] : u; d[o + 3] = 1 - (a ? v * a[1] + a[3] : v); d[o + 4] = b ? u * b[0] + b[2] : u; d[o + 5] = 1 - (b ? v * b[1] + b[3] : v);
    for (let i = 0; i < 4; i++) d[o + 6 + i] = color[i] * t[i];
    d[o + 10] = add ? 1 : ready ? 2 : 0;
    return this.count++;
  }
  triangle(a, b, c) {
    if (this.size + 3 > this.index.length) { const grown = new Uint32Array(this.index.length * 2); grown.set(this.index); this.index = grown; }
    this.index[this.size++] = a; this.index[this.size++] = b; this.index[this.size++] = c;
  }
  end() { this.buffer.update(this.data); this.ids.update(this.index); this.mesh.size = this.size; }
}

/** One draw call of a material with a mask, a ripple or scrolling pictures. */
class FormedBatch extends Batch {
  layout() {
    const geometry = new P.Geometry(), stride = FORMED_FLOATS * 4, add = (name, size, at) => geometry.addAttribute(name, this.buffer, size, false, P.TYPES.FLOAT, stride, at * 4);
    add('aPosition', 2, 0); add('aUv', 2, 2); add('aColor', 4, 4); add('aData', 4, 8); add('aMore', 4, 12);
    return new P.Mesh(geometry.addIndex(this.ids), P.Shader.from(FORMED_VERTEX, FORMED_FRAGMENT, { ...formOf({}, {}), uMapFlow: [0, 0], uCutFlow: [0, 0], uWaveFlow: [0, 0] }));
  }
  begin(material, time) {
    this.count = this.size = 0;
    const u = this.mesh.shader.uniforms, flow = f => f ? f.map(v => v * time % 1) : [0, 0];
    Object.assign(u, material.view.form); u.uMapFlow = flow(material.flow); u.uCutFlow = flow(material.cut?.flow); u.uWaveFlow = flow(material.wave?.flow);
    return this;
  }
  vertex(x, y, u, v, color, data = NONE) {
    this.room(FORMED_FLOATS); const d = this.data, o = this.count * FORMED_FLOATS;
    d[o] = x; d[o + 1] = y; d[o + 2] = u; d[o + 3] = v;
    for (let i = 0; i < 4; i++) d[o + 4 + i] = color[i];
    for (let i = 0; i < 8; i++) d[o + 8 + i] = data[i];
    return this.count++;
  }
}
/** What the shader of a formed material needs to know that does not change. */
function formOf(m, pictures) {
  const white = P.Texture.WHITE, picture = name => pictures[name]?.texture ?? white, k = m.double ? 2 : 1, { cut, cut2, wave } = m;
  // Three numbers for each picture: whether it stops at its sides, at its top and bottom, and half a pixel of it.
  const stops = [m.map, m.ram, cut?.map, cut2?.map, wave?.map].flatMap(name => { const p = pictures[name]; return [p?.stops & 1 ? 1 : 0, p?.stops & 2 ? 1 : 0, p ? .5 / p.texture.width : 0]; });
  return { uMap: picture(m.map), uRam: picture(m.ram), uCut: picture(cut?.map), uCut2: picture(cut2?.map), uWave: picture(wave?.map), uMapSt: m.mapSt ?? PLAIN, uRamSt: m.ramSt ?? PLAIN, uCutSt: cut?.st ?? PLAIN, uCut2St: cut2?.st ?? PLAIN, uWaveSt: wave?.st ?? PLAIN,
    uTint: (m.tint ?? [1, 1, 1, 1]).map(v => v * k), uAdd: m.add ? 1 : 0, uChannels: [m.channel ?? 0, m.ramChannel ?? 0, cut?.channel ?? 0, wave?.channel ?? 0], uCut2Channel: cut2?.channel ?? 0, uStops: new Float32Array(stops),
    uEdge: [cut ? cut.amount : -9, cut?.edge ?? 1, cut2 ? cut2.amount : -9, cut2?.edge ?? 1], uFade: cut?.fade ? 1 : 0, uBy: [...wave?.by ?? [0, 0], ...wave?.mid ?? [0, 0]], uTo: wave ? [...wave.main, ...wave.cut] : [0, 0, 0, 0] };
}
/** A material as a clip has it at this moment. */
function repaint(m, paint, number) {
  const k = m.double ? 2 : 1, tint = paint.tint?.map(v => v * k);
  if (!m.view.formed) return { ...m, paint, mapSt: paint.mapSt ?? m.mapSt, ramSt: paint.ramSt ?? m.ramSt, view: { ...m.view, tint: tint ?? m.view.tint } };
  const { form } = m.view, [amount, edge, amount2, edge2] = form.uEdge;
  return { ...m, paint, view: { formed: true, key: `${m.view.key}#${number}`, form: { ...form, uTint: tint ?? form.uTint, uMapSt: paint.mapSt ?? form.uMapSt, uRamSt: paint.ramSt ?? form.uRamSt, uCutSt: paint.cutSt ?? form.uCutSt, uWaveSt: paint.waveSt ?? form.uWaveSt,
    uEdge: [paint.amount?.[0] ?? amount, paint.edge?.[0] ?? edge, paint.amount2?.[0] ?? amount2, edge2], uBy: paint.by ? [...paint.by, ...form.uBy.slice(2)] : form.uBy } } };
}
/** Whether a material needs the longer shader. */
const formed = (m, pictures) => !!(m.cut || m.cut2 || m.wave || m.flow || m.keyed || m.ramChannel || [m.map, m.ram].some(name => [1, 2].includes(pictures[name]?.stops)));

export class ClientShots {
  /** `layer` receives the drawing and `under` what the client sorts behind the bodies; `project(column, row, height)` places a board point on screen;
   * `seen(row)` tells whether what stands on a row is shown. */
  constructor(layer, project, { sd = null, under = layer, table = () => fetchShotTable(sd), effect = fetchShotEffect, most, seen = () => true } = {}) {
    this.seen = seen;
    this.fetchEffect = effect; this.most = most;
    this.under = new P.Container(); under.addChild(this.under); this.root = new P.Container(); layer.addChild(this.root); this.project = project; this.sd = sd;
    this.table = null; this.specs = new Map(); this.textures = new Map(); this.queue = []; this.loading = 0; this.running = new Set(); this.batches = []; this.formedBatches = []; this.time = 0; this.parts = 0; this.asked = new Set();
    // `pending` until the table is here, or will not come.
    this.waiting = []; this.wanted = []; this.ready = []; this.pending = true;
    again(table).then(table => { this.table = table; this.pending = false; this.ask(this.wanted.splice(0)); for (const call of this.ready.splice(0)) call(table); for (const unit of this.waiting.splice(0)) this.prepare(...unit); }, error => { this.pending = false; console.warn('Could not load the original shot effects', error); });
  }
  /** The effects of a unit's shot, or null. `skill` is `s1` to `s3`, or `skill` for an enemy's. */
  shot(unitId, skill) { return this.table && projectileOf(this.table, unitId, skill); }
  /** Asks for effects by name, so they are here when they are needed. */
  /** Runs a function with the table, once it is here. */
  whenReady(call) { if (this.table) call(this.table); else this.ready.push(call); }
  ask(names) { if (!this.table) this.wanted.push(...names); else for (const name of names) if (this.table.effects[name]) this.spec(name); }
  /** Asks for everything a unit may fire, so it is here before the first shot. */
  prepare(unitId, skill, skillId) {
    const key = `${unitId}:${skillId ?? skill}`;
    if (this.asked.has(key)) return;
    if (!this.table) { if (!this.waiting.some(w => w[0] === unitId && w[2] === skillId)) this.waiting.push([unitId, skill, skillId]); return; }
    this.asked.add(key);
    for (const shot of [this.shot(unitId, null), this.shot(unitId, skill)]) for (const name of shot ? [shot.fly, ...shot.hit ?? [], ...shot.mark ?? []] : []) if (name) this.spec(name);
    this.ask(actEffects(this.table, unitId, skill, skillId));
  }
  /** Whether everything asked for has arrived or failed. */
  get idle() { return !!this.table && !this.loading && !this.queue.length; }
  /** An effect once it and its pictures are here. It is asked for once; a failure leaves the drawn shot. */
  spec(name) {
    let entry = this.specs.get(name);
    if (!entry) { this.specs.set(name, entry = { spec: null }); this.queue.push([name, entry]); this.pump(); }
    return entry.spec;
  }
  pump() {
    while (this.loading < LOADS && this.queue.length) {
      const [name, entry] = this.queue.shift(); this.loading++;
      again(() => this.load(name)).then(spec => { if (!this.closed) entry.spec = spec; }, error => console.warn(`Could not load the original effect ${name}`, error))
        .finally(() => { this.loading--; this.pump(); });
    }
  }
  async load(name) {
    const { spec, texture } = await this.fetchEffect(this.table, name, this.sd), pictures = new Map();
    await Promise.all(Object.entries(spec.textures).map(async ([key, { path, stops = 0 }]) => {
      if (!this.textures.has(path)) this.textures.set(path, texture(key).then(async bytes => {
        const image = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }), { premultiplyAlpha: 'none' });
        return new P.Texture(new P.BaseTexture(image, { wrapMode: stops === 3 ? P.WRAP_MODES.CLAMP : P.WRAP_MODES.REPEAT, alphaMode: P.ALPHA_MODES.NPM, mipmap: P.MIPMAP_MODES.OFF }));
      }).catch(error => { this.textures.delete(path); throw error; }));
      pictures.set(key, { path, stops, texture: await this.textures.get(path) });
    }));
    const known = Object.fromEntries(pictures);
    const dress = m => {
      // Alike materials share a draw call, whichever effect they are in.
      if (formed(m, known)) { const { view, ...own } = m; m.view = { formed: true, form: formOf(m, known), key: JSON.stringify([own, [m.map, m.ram, m.cut?.map, m.cut2?.map, m.wave?.map].map(name => known[name]?.path)]) }; return; }
      const map = pictures.get(m.map), ram = pictures.get(m.ram), k = m.double ? 2 : 1;
      m.view = { map: map.texture, ram: ram?.texture ?? P.Texture.WHITE, key: `${map.path}|${ram?.path ?? ''}|${m.channel ?? 0}`, tint: (m.tint ?? [1, 1, 1, 1]).map(v => v * k) };
    };
    for (const node of spec.nodes) { const part = node.particles ?? node.trail ?? node.solid ?? node.line; dress(part.material); if (part.trail) dress(part.trail.material); }
    return spec;
  }
  /** Starts an effect that is here, or returns null. `frame` is { x, y, h, angle }. */
  play(name, frame) {
    const spec = name && this.spec(name);
    if (!spec) return null;
    // One that goes round and round is cut off if nothing holds it; the others end by themselves, some of them late.
    const effect = new ClientEffect(spec, { most: this.most }); effect.frame = frame; effect.longest = loops(spec) ? LONGEST : ENDING; this.running.add(effect);
    return effect;
  }
  update(dt) {
    this.time += dt;
    for (const effect of this.running) {
      if (effect.track) effect.frame = effect.track();
      effect.update(dt, effect.frame);
      if (effect.done || !effect.held && effect.time > effect.longest) this.running.delete(effect);
    }
    const groups = new Map(), used = [];
    const batch = (material, order, part) => {
      // A part whose material a clip changes right now has that material to itself.
      if (part?.paint) material = part.dressed?.paint === part.paint ? part.dressed : part.dressed = repaint(material, part.paint, part.number ??= ++this.parts);
      const key = `${order}|${material.view.key}`; let b = groups.get(key);
      if (!b) { groups.set(key, b = material.view.formed ? (this.formedBatches.pop() ?? new FormedBatch()).begin(material, this.time) : (this.batches.pop() ?? new Batch()).begin(material)); b.order = order; used.push(b); }
      return b.use(material);
    };
    for (const effect of this.running) {
      // `row` is that of the unit or shot it belongs to: the effect itself may lie further back, on a body that leans.
      if (!this.seen(effect.frame.row ?? effect.frame.y)) continue;
      // One effect that cannot be drawn is given up; the others, and the fight, go on.
      try { effect.draw(effect.frame.project ?? this.project, batch); } catch (error) { this.running.delete(effect); console.warn('An effect could not be drawn', error); }
    }
    this.root.removeChildren(); this.under.removeChildren();
    for (const b of used.sort((a, b) => a.order - b.order)) { if (b.size) { b.end(); (b.order < 0 ? this.under : this.root).addChild(b.mesh); } (b instanceof FormedBatch ? this.formedBatches : this.batches).push(b); }
    this.root.visible = used.length > 0;
  }
  clear() { this.running.clear(); this.root.removeChildren(); this.under.removeChildren(); }
  destroy() {
    this.closed = true; this.clear(); this.queue.length = 0;
    for (const b of [...this.batches, ...this.formedBatches]) b.mesh.destroy();
    for (const t of this.textures.values()) t.then(texture => texture.destroy(true), () => {});
  }
}
