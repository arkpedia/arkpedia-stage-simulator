// SPDX-License-Identifier: GPL-3.0-or-later
// Draws the client's own shot and impact effects (shared/arkpedia/client-effect.js) on the battle overlay. Every frame
// the triangles of all running effects are gathered by picture and drawn together, in the client's sorting order.
import { ClientEffect } from '/shared/arkpedia/client-effect.js';
import { actEffects, fetchShotEffect, fetchShotTable, projectileOf } from '/shared/arkpedia/shot-art.js';
const P = globalThis.PIXI, FLOATS = 11, LOADS = 6, LONGEST = 4;

// The client's particle shaders: picture times colour times two (the two is in the colour already). An added pixel
// leaves the alpha alone, so covering and adding share one blend mode and keep their order.
const VERTEX = `precision highp float; attribute vec2 aPosition; attribute vec4 aUv; attribute vec4 aColor; attribute float aAdd;
uniform mat3 translationMatrix; uniform mat3 projectionMatrix; varying vec4 vUv; varying vec4 vColor; varying float vAdd;
void main() { gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aPosition, 1.)).xy, 0., 1.); vUv = aUv; vColor = aColor; vAdd = aAdd; }`;
const FRAGMENT = `precision mediump float; varying vec4 vUv; varying vec4 vColor; varying float vAdd; uniform sampler2D uMap; uniform sampler2D uRam; uniform float uChannel;
void main() { vec4 t = texture2D(uMap, vUv.xy); if (uChannel > .5) t = vec4(uChannel < 1.5 ? t.r : uChannel < 2.5 ? t.g : t.b);
  vec4 c = t * texture2D(uRam, vUv.zw) * vColor; float a = clamp(c.a, 0., 1.); gl_FragColor = vec4(clamp(c.rgb, 0., 4.) * a, a * (1. - vAdd)); }`;

/** One draw call's triangles. */
class Batch {
  constructor() {
    this.data = new Float32Array(FLOATS * 256); this.index = new Uint32Array(768); this.count = this.size = 0;
    this.buffer = new P.Buffer(this.data, false, false); this.ids = new P.Buffer(this.index, false, true);
    const geometry = new P.Geometry(), stride = FLOATS * 4;
    geometry.addAttribute('aPosition', this.buffer, 2, false, P.TYPES.FLOAT, stride, 0).addAttribute('aUv', this.buffer, 4, false, P.TYPES.FLOAT, stride, 8)
      .addAttribute('aColor', this.buffer, 4, false, P.TYPES.FLOAT, stride, 24).addAttribute('aAdd', this.buffer, 1, false, P.TYPES.FLOAT, stride, 40).addIndex(this.ids);
    this.mesh = new P.Mesh(geometry, P.Shader.from(VERTEX, FRAGMENT, { uMap: P.Texture.WHITE, uRam: P.Texture.WHITE, uChannel: 0 }));
    this.mesh.blendMode = P.BLEND_MODES.NORMAL;
  }
  begin(material) {
    this.count = this.size = 0;
    const u = this.mesh.shader.uniforms; u.uMap = material.view.map; u.uRam = material.view.ram; u.uChannel = material.channel ?? 0;
    return this;
  }
  use(material) { this.material = material; return this; }
  vertex(x, y, u, v, color) {
    if ((this.count + 1) * FLOATS > this.data.length) { const grown = new Float32Array(this.data.length * 2); grown.set(this.data); this.data = grown; }
    const { mapSt: a, ramSt: b, view, add } = this.material, d = this.data, o = this.count * FLOATS, t = view.tint;
    d[o] = x; d[o + 1] = y;
    // The pictures' first row is the top one; the client counts from the bottom.
    d[o + 2] = a ? u * a[0] + a[2] : u; d[o + 3] = 1 - (a ? v * a[1] + a[3] : v); d[o + 4] = b ? u * b[0] + b[2] : u; d[o + 5] = 1 - (b ? v * b[1] + b[3] : v);
    for (let i = 0; i < 4; i++) d[o + 6 + i] = color[i] * t[i];
    d[o + 10] = add ? 1 : 0;
    return this.count++;
  }
  triangle(a, b, c) {
    if (this.size + 3 > this.index.length) { const grown = new Uint32Array(this.index.length * 2); grown.set(this.index); this.index = grown; }
    this.index[this.size++] = a; this.index[this.size++] = b; this.index[this.size++] = c;
  }
  end() { this.buffer.update(this.data); this.ids.update(this.index); this.mesh.size = this.size; }
}

export class ClientShots {
  /** `layer` receives the drawing and `under` what the client sorts behind the bodies; `project(column, row, height)` places a board point on screen. */
  constructor(layer, project, { sd = null, under = layer } = {}) {
    this.under = new P.Container(); under.addChild(this.under); this.root = new P.Container(); layer.addChild(this.root); this.project = project; this.sd = sd;
    this.table = null; this.specs = new Map(); this.textures = new Map(); this.queue = []; this.loading = 0; this.running = new Set(); this.batches = []; this.asked = new Set();
    this.waiting = []; this.wanted = [];
    fetchShotTable(sd).then(table => { this.table = table; this.ask(this.wanted.splice(0)); for (const unit of this.waiting.splice(0)) this.prepare(...unit); }, error => console.warn('Could not load the original shot effects', error));
  }
  /** The effects of a unit's shot, or null. `skill` is `s1` to `s3`, or `skill` for an enemy's. */
  shot(unitId, skill) { return this.table && projectileOf(this.table, unitId, skill); }
  /** Asks for effects by name, so they are here when they are needed. */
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
      this.load(name).then(spec => { if (!this.closed) entry.spec = spec; }, error => console.warn(`Could not load the original effect ${name}`, error))
        .finally(() => { this.loading--; this.pump(); });
    }
  }
  async load(name) {
    const { spec, texture } = await fetchShotEffect(this.table, name, this.sd), pictures = new Map();
    await Promise.all(Object.entries(spec.textures).map(async ([key, { path }]) => {
      if (!this.textures.has(path)) this.textures.set(path, texture(key).then(async bytes => {
        const image = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }), { premultiplyAlpha: 'none' });
        return new P.Texture(new P.BaseTexture(image, { wrapMode: P.WRAP_MODES.REPEAT, alphaMode: P.ALPHA_MODES.NPM, mipmap: P.MIPMAP_MODES.OFF }));
      }));
      pictures.set(key, { path, texture: await this.textures.get(path) });
    }));
    const dress = m => {
      const map = pictures.get(m.map), ram = pictures.get(m.ram), k = m.double ? 2 : 1;
      m.view = { map: map.texture, ram: ram?.texture ?? P.Texture.WHITE, key: `${map.path}|${ram?.path ?? ''}|${m.channel ?? 0}`, tint: (m.tint ?? [1, 1, 1, 1]).map(v => v * k) };
    };
    for (const node of spec.nodes) { const part = node.particles ?? node.trail ?? node.solid; dress(part.material); if (part.trail) dress(part.trail.material); }
    return spec;
  }
  /** Starts an effect that is here, or returns null. `frame` is { x, y, h, angle }. */
  play(name, frame) {
    const spec = name && this.spec(name);
    if (!spec) return null;
    const effect = new ClientEffect(spec); effect.frame = frame; this.running.add(effect);
    return effect;
  }
  update(dt) {
    for (const effect of this.running) {
      if (effect.track) effect.frame = effect.track();
      effect.update(dt, effect.frame);
      if (effect.done || !effect.held && effect.time > LONGEST) this.running.delete(effect);
    }
    const groups = new Map(), used = [];
    const batch = (material, order) => {
      const key = `${order}|${material.view.key}`; let b = groups.get(key);
      if (!b) { groups.set(key, b = (this.batches.pop() ?? new Batch()).begin(material)); b.order = order; used.push(b); }
      return b.use(material);
    };
    for (const effect of this.running) effect.draw(this.project, batch);
    this.root.removeChildren(); this.under.removeChildren();
    for (const b of used.sort((a, b) => a.order - b.order)) { if (b.size) { b.end(); (b.order < 0 ? this.under : this.root).addChild(b.mesh); } this.batches.push(b); }
    this.root.visible = used.length > 0;
  }
  clear() { this.running.clear(); this.root.removeChildren(); this.under.removeChildren(); }
  destroy() {
    this.closed = true; this.clear(); this.queue.length = 0;
    for (const b of this.batches) b.mesh.destroy();
    for (const t of this.textures.values()) t.then(texture => texture.destroy(true), () => {});
  }
}
