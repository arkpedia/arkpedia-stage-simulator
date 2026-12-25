// SPDX-License-Identifier: GPL-3.0-or-later
// Plays one effect of the client as tools/arkpedia/export-shot-effects.py wrote it: particles, trails and meshes that
// follow a point on the board. It only calculates; public/arkpedia/client-shots.js draws the triangles. This is a close
// likeness for a fight at normal speed, not the frame-exact player of native-effect-player.js.
// Effect axes: x is the way the shot flies, y across it on the board, -z up. Board axes: column, row, height.

const TAU = Math.PI * 2, RAD = Math.PI / 180, GRAVITY = 9.81;
/** The most particles one part of a battle effect has. */
export const MAX_PARTICLES = 60;
/** The value along `points` ([t, value...]) at `t`; an array of values when a point has several. */
export function along(points, t) {
  let i = 1;
  while (i < points.length - 1 && points[i][0] < t) i++;
  const a = points[i - 1], b = points[i] ?? a, d = b[0] - a[0], k = d > 0 ? Math.min(1, Math.max(0, (t - a[0]) / d)) : t >= b[0] ? 1 : 0;
  return a.length === 2 ? a[1] + (b[1] - a[1]) * k : a.slice(1).map((v, n) => v + (b[n + 1] - v) * k);
}
const mix = (a, b, k) => Array.isArray(a) ? a.map((v, i) => v + (b[i] - v) * k) : a + (b - a) * k;
/** A curve or colour of the export at time `t` (0 to 1), for a particle whose own random number is `r`. */
export function valueAt(c, t, r) {
  if (typeof c === 'number' || Array.isArray(c)) return c;
  if (c.r) return mix(c.r[0], c.r[1], r);
  if (c.any) return along(c.c, r);
  const high = along(c.c, t);
  return c.d ? mix(along(c.d, t), high, r) : high;
}
const place = (m, x, y, z) => [m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]];
const direct = (m, x, y, z) => [m[0] * x + m[1] * y + m[2] * z, m[4] * x + m[5] * y + m[6] * z, m[8] * x + m[9] * y + m[10] * z];
/** The effect's axes on the board at a point, turned towards `angle` and tipped up by `pitch`; `mirror` swaps left and right. */
const frameMatrix = ({ x, y, h, angle = 0, pitch = 0, mirror = false }) => {
  const c = Math.cos(angle), s = Math.sin(angle), p = Math.cos(pitch), q = Math.sin(pitch), k = mirror ? -1 : 1;
  return [k * c * p, -s, c * q, x, k * s * p, c, s * q, y, k * q, 0, -p, h];
};
const multiply = (a, b) => { const o = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) o.push(a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0)); return o; };
/** Turns a vector by Euler angles in radians, about z, then x, then y as Unity does. */
function turned([x, y, z], [ax, ay, az]) {
  let c, s;
  if (az) { c = Math.cos(az); s = Math.sin(az); [x, y] = [x * c - y * s, x * s + y * c]; }
  if (ax) { c = Math.cos(ax); s = Math.sin(ax); [y, z] = [y * c - z * s, y * s + z * c]; }
  if (ay) { c = Math.cos(ay); s = Math.sin(ay); [x, z] = [x * c + z * s, -x * s + z * c]; }
  return [x, y, z];
}

/** Where a shape gives birth to a particle, and the direction it leaves in. */
export function birth(shape, random) {
  if (!shape) return { at: [0, 0, 0], way: [0, 0, 1] };
  const { type, radius, thick, arc } = shape, a = random() * arc * RAD, far = radius * Math.sqrt((1 - thick) ** 2 + random() * (1 - (1 - thick) ** 2));
  let at = [0, 0, 0], way = [0, 0, 1];
  if (type === 0 || type === 1 || type === 2 || type === 3) {
    const z = random() * 2 - 1, f = Math.sqrt(1 - z * z); way = [Math.cos(a) * f, Math.sin(a) * f, type > 1 ? Math.abs(z) : z]; at = way.map(v => v * far);
  } else if (type === 4 || type === 7 || type === 8 || type === 9) {
    const spread = Math.sin(Math.min(89, shape.angle) * RAD), k = radius > 1e-4 ? far / radius : Math.sqrt(random());
    way = [Math.cos(a) * spread * k, Math.sin(a) * spread * k, Math.cos(Math.min(89, shape.angle) * RAD)]; at = [Math.cos(a) * far, Math.sin(a) * far, 0];
    if (type > 7) { const deep = random() * shape.length; at = at.map((v, i) => v + way[i] * deep); }
  } else if (type === 5 || type === 15 || type === 16) at = [random() - .5, random() - .5, random() - .5];
  else if (type === 10 || type === 11) { way = [Math.cos(a), Math.sin(a), 0]; at = way.map(v => v * far); }
  else if (type === 12) { at = [(random() * 2 - 1) * radius, 0, 0]; way = [0, 1, 0]; }
  else if (type === 17) { const b = random() * TAU, r = (shape.length || .2) * random(); way = [Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b)]; at = [Math.cos(a) * radius + way[0] * r, Math.sin(a) * radius + way[1] * r, way[2] * r]; }
  if (shape.random && random() < shape.random) { const z = random() * 2 - 1, b = random() * TAU, f = Math.sqrt(1 - z * z); way = [Math.cos(b) * f, Math.sin(b) * f, z]; }
  if (shape.sphere) { const l = Math.hypot(...at) || 1; way = way.map((v, i) => v + (at[i] / l - v) * shape.sphere); }
  const angles = shape.turn.map(v => v * RAD), long = Math.hypot(...way) || 1;
  return { at: turned(at.map((v, i) => v * shape.scale[i]), angles).map((v, i) => v + shape.position[i]), way: turned(way.map(v => v / long), angles) };
}

/**
 * The numbers a particle hands to its material at this moment of its life, or null: where its picture (0, 1), its mask
 * (2, 3) and its ripple (4, 5) have moved to, and what it adds to the mask's amount (6) and the ripple's strength (7).
 */
export function dataAt(data, k, r) {
  const at = (c, i) => c === undefined ? 0 : valueAt(c, k, r[i]), pair = (list, i) => list ? [at(list[0], i), at(list[1], i + 1)] : [0, 0];
  return [...pair(data.main, 0), ...pair(data.cut, 1), ...pair(data.wave, 2), at(data.amount, 2), at(data.by, 3)];
}
/** The colour of the corner that is being written; a batch copies it. */
const TINTED = [0, 0, 0, 0];
/** A white colour the shader leaves alone. */
const WHITE = [1, 1, 1, 1];
/** The moment of an animator's clip `time` seconds after it began: [its length, whether it repeats]. */
const within = ([length, repeats], time) => repeats && length > 0 ? time % length : Math.min(time, length);
/** Whether a part that a clip switches on and off is on: `shown` lists [time, on]. */
export const isShown = (node, time) => { if (!node.shown) return true; const t = within(node.shows, time); return !!(node.shown.findLast(s => s[0] <= t + 1e-6) ?? node.shown[0])[1]; };
/** What a clip has a part's material at now, by the fields of `paint`; null when it does not change. */
export const paintAt = (node, time) => node.paint ? Object.fromEntries(Object.entries(node.paint).map(([field, points]) => { const v = along(points, within(node.clip, time)); return [field, Array.isArray(v) ? v : [v]]; })) : null;
const times = (a, b) => [a[0] * b[0], a[1] * b[1], a[2] * b[2], a[3] * b[3]];

/** Whether an effect goes on until it is stopped. */
export const loops = spec => spec.nodes.some(node => node.particles?.loop);
/** Whether an effect goes from one unit to another, so that both its ends have to be named. */
export const spans = spec => spec.nodes.some(node => node.line && !node.line.points);

export class ClientEffect {
  /** `spec` is an effect from `parseClientEffect`. */
  constructor(spec, { random = Math.random, most = MAX_PARTICLES } = {}) {
    this.spec = spec; this.most = most; this.random = random; this.time = 0; this.stopped = null; this.wait = spec.wait ?? 0;
    this.nodes = spec.nodes.map(node => ({ node, matrix: node.matrix, list: [], line: [], owed: 0, fired: [], delay: node.particles ? valueAt(node.particles.delay, 0, random()) + (node.shown?.find(s => s[1])?.[0] ?? 0) : 0 }));
  }
  /** Whether a beam still fades by a clip of its own, which it does even if its shot has landed. */
  fading(node) { return !!node.line && !!node.clip && !node.clip[1] && this.time < node.clip[0]; }
  /** Lets what is in the air fade and starts nothing new. */
  stop() { this.stopped ??= this.time; }
  /** Whether nothing of it is left to see. */
  get done() {
    // One that a number of its buff sizes is gone the moment that number is.
    if (this.stopped !== null && (this.wait > 0 || this.spec.cut)) return true;
    if (this.wait > 0) return false;
    // What only stands there or trails along ends with the particles around it.
    const quiet = this.stopped !== null || !this.held && this.nodes.every(({ node, delay }) => !node.particles || !node.particles.loop && this.time > delay + node.particles.length / node.particles.speed);
    const life = Math.max(this.spec.life, .05);
    if (this.stopped !== null && this.time - this.stopped > life + .6) return true;
    if (this.stopped === null && this.time < (this.spec.span ?? 0)) return false;
    return quiet && this.nodes.every(n => !n.list.length && (!n.node.trail || n.line.length < 2) && !this.fading(n.node));
  }
  /** Moves the effect to a frame ({ x, y, h, angle, pitch }, or with a `matrix` of its own) and plays `dt` seconds. A beam goes from one of its `ends` to the other. */
  update(dt, frame) {
    if (!dt && this.at) return;
    if (this.wait > 0) { this.wait -= dt; return; } // The client starts some effects a moment late.
    const root = frame.matrix ?? frameMatrix(frame), from = this.at ?? frame, step = Math.hypot(frame.x - from.x, frame.y - from.y, frame.h - from.h);
    this.at = { ...frame }; this.time += dt;
    for (const n of this.nodes) {
      const last = n.matrix; n.matrix = multiply(root, n.node.move ? along(n.node.move, within(n.node.turns, this.time)) : n.node.matrix);
      if (n.node.particles) {
        if (!this.warm(n)) continue;
        this.particles(n, dt * n.node.particles.speed, step, this.time === dt ? n.matrix : last);
      }
      else if (n.node.trail) this.follow(n.line, [n.matrix[3], n.matrix[7], n.matrix[11]], n.node.trail.time, this.stopped === null);
    }
  }
  follow(line, at, time, growing) {
    const now = this.time, head = line[0];
    if (growing) {
      if (!head || line.length < 2 || Math.hypot(at[0] - line[1].at[0], at[1] - line[1].at[1], at[2] - line[1].at[2]) > .04) line.unshift({ at, born: now });
      else { head.at = at; head.born = now; }
    }
    while (line.length && now - line.at(-1).born > time) line.pop();
  }
  /** One that is prewarmed starts as if a whole round of it had passed already, without its delay. Whether it runs yet. */
  warm(n) {
    const p = n.node.particles;
    if (!p.prewarm || !p.loop || n.warm) return true;
    if (this.stopped !== null || !isShown(n.node, this.time)) return false;
    n.warm = true; n.delay = 0;
    const steps = Math.min(60, Math.ceil(p.length * 30)) || 1;
    for (let i = 0; i < steps; i++) this.particles(n, p.length / steps, 0, n.matrix);
    return true;
  }
  particles(n, dt, step, last) {
    const p = n.node.particles, { random } = this, before = n.clock ?? -n.delay, clock = n.clock = before + dt;
    if (clock >= 0 && this.stopped === null && isShown(n.node, this.time)) {
      const alive = p.loop || before < p.length, t = Math.min(1, (p.loop ? clock % p.length : clock) / p.length);
      if (alive) {
        const flow = valueAt(p.rate ?? 0, t, random()), owed = n.owed;
        n.owed += flow * Math.min(dt, clock) + valueAt(p.perTile ?? 0, t, random()) * step;
        // Those of a steady flow alone are as old as the moment they were due; one that dies now makes room for the next.
        const steady = flow > 0 && n.owed - owed <= flow * dt + 1e-9; let bursts = 0;
        for (const [i, burst] of (p.bursts ?? []).entries()) {
          const round = p.loop ? Math.floor(clock / p.length) : 0, cycles = burst.cycles || Infinity;
          if (n.fired[i]?.round !== round) n.fired[i] = { round, count: 0 };
          while (n.fired[i].count < cycles && round * p.length + burst.at + n.fired[i].count * Math.max(.01, burst.every) <= clock) {
            n.fired[i].count++;
            if (burst.chance >= 1 || random() < burst.chance) { const count = Math.round(valueAt(burst.count, t, random())); n.owed += count; bursts += count; }
          }
        }
        const whole = Math.floor(n.owed + 1e-6), room = Math.min(p.max, this.most) - n.list.filter(q => q.age + dt < q.life - 1e-6).length;
        for (let i = 0; i < whole; i++) {
          // Along a fast flight the births are spread between the last place and this one.
          if (i >= room) break;
          this.bear(n, p, t, step > .02 ? mix(last, n.matrix, (i + 1) / whole) : n.matrix);
          if (steady && !bursts) n.list.at(-1).age = Math.min(0, (n.owed - i - 1) / flow - dt);
        }
        n.owed -= whole;
      }
    }
    for (let i = n.list.length - 1; i >= 0; i--) {
      const q = n.list[i];
      if ((q.age += dt) >= q.life) { if (q.line?.length > 1 && !q.dead) { q.dead = true; } if (!q.dead || (this.follow(q.line, q.line[0].at, q.lineTime, false), q.line.length < 2)) n.list.splice(i, 1); continue; }
      const k = q.age / q.life, v = q.velocity;
      const local = (vector, world) => world && !p.world ? this.inward(n.matrix, vector) : !world && p.world ? direct(q.basis, ...vector) : vector;
      if (p.gravity) { const g = valueAt(p.gravity, k, q.r[0]) * GRAVITY * dt, d = p.world ? [0, -g, 0] : this.inward(n.matrix, [0, -g, 0]); for (let a = 0; a < 3; a++) v[a] += d[a]; }
      if (p.force) { const f = local(p.force.v.map((c, a) => valueAt(c, k, q.r[a])), p.force.world); for (let a = 0; a < 3; a++) v[a] += f[a] * dt; }
      if (p.limit) {
        const speed = Math.hypot(...v), top = valueAt(p.limit.speed, k, q.r[1]); let keep = 1;
        if (speed > top) keep = 1 - (1 - top / speed) * (1 - (1 - p.limit.dampen) ** (dt * 30));
        keep *= Math.max(0, 1 - valueAt(p.limit.drag, k, q.r[1]) * dt);
        for (let a = 0; a < 3; a++) v[a] *= keep;
      }
      const drift = p.drift ? local(p.drift.v.map((c, a) => valueAt(c, k, q.r[a])), p.drift.world) : null;
      const wave = p.noise ? valueAt(p.noise.strength, k, q.r[2]) : 0;
      for (let a = 0; a < 3; a++) q.at[a] += (v[a] + (drift?.[a] ?? 0) + (wave ? wave * Math.sin(q.r[a] * 40 + q.age * p.noise.frequency * 6 + a * 2) : 0)) * dt;
      if (p.spin) for (let a = 0; a < 3; a++) q.turn[a] += valueAt(p.spin[a], k, q.r[3]) * dt * q.flip;
      if (q.line) this.follow(q.line, p.world ? q.at.slice() : place(n.matrix, ...q.at), q.lineTime, true);
    }
  }
  /** A board direction in a node's own axes. The matrices only turn and scale, so the transpose will do. */
  inward(m, [x, y, z]) {
    const size = m[0] ** 2 + m[4] ** 2 + m[8] ** 2 || 1;
    return [(m[0] * x + m[4] * y + m[8] * z) / size, (m[1] * x + m[5] * y + m[9] * z) / size, (m[2] * x + m[6] * y + m[10] * z) / size];
  }
  bear(n, p, t, matrix) {
    const { random } = this, r = [random(), random(), random(), random()], { at, way } = birth(p.shape, random), speed = valueAt(p.velocity, t, random());
    const q = { r, age: 0, life: Math.max(.01, valueAt(p.life, t, random())), at, velocity: way.map(v => v * speed), basis: matrix, flip: p.flip && random() < p.flip ? -1 : 1,
      turn: p.turn.map(c => valueAt(c, t, r[3])), size: p.size.map(c => valueAt(c, t, r[0])), color: valueAt(p.color, t, random()), frame: p.sheet ? valueAt(p.sheet.start, t, random()) : 0, row: p.sheet?.anyRow ? Math.floor(random() * p.sheet.y) : p.sheet?.row };
    if (p.world) { q.at = place(matrix, ...at); q.velocity = direct(matrix, ...q.velocity); }
    if (p.trail && random() < p.trail.ratio) { q.line = []; q.lineTime = valueAt(p.trail.time, t, r[1]) * q.life; }
    n.list.push(q);
  }
  /**
   * Writes the triangles of this moment. `project(column, row, height)` gives { x, y, s }, s being a tile's size there.
   * `batch(material, order, part)` gets the part when a clip changes its material (`part.paint`) and gives where they go: { vertex(x, y, u, v, color, data), triangle(a, b, c) }; `data` is that of `dataAt`.
   */
  draw(project, batch) {
    if (!this.at) return;
    for (const n of this.nodes) {
      const { node } = n;
      n.paint = paintAt(node, this.time);
      if (node.trail) this.ribbon(n.line, node.trail.time, k => along(node.trail.width.c, k), k => along(node.trail.color, k), node.trail.material, project, (material, order) => batch(material, order, n), node.order);
      else if (node.line) {
        const ends = node.line.points?.map(p => place(n.matrix, ...p)) ?? this.at.ends;
        if (ends && (this.stopped === null || this.fading(node)) && isShown(node, this.time)) this.ribbon(ends.map(at => ({ at })), 0, k => along(node.line.width.c, k), k => along(node.line.color, k), node.line.material, project, (material, order) => batch(material, order, n), node.order, node.line.tile);
      } else if (node.solid) { if (this.stopped === null && isShown(node, this.time)) this.shape(node.solid.mesh, node.solid.material, (x, y, z) => { const m = n.matrix; return project(m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]); }, WHITE, (material, order) => batch(material, order, n), node.order, [0, 0, 1, 1]); }
      else this.sprites(n, node.particles, project, n.paint ? (material, order) => batch(material, order, material === node.particles.material ? n : null) : batch, node.order);
    }
  }
  /** `tile`: the picture repeats on every tile of the way instead of stretching along it. */
  ribbon(line, time, width, color, material, project, batch, order, tile = 0) {
    if (line.length < 2) return;
    const points = line.map(({ at }) => project(...at)), out = batch(material, order), lengths = [0];
    for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
    const whole = lengths.at(-1);
    if (whole < .5) return;
    const reach = tile ? line.slice(1).reduce((sum, { at }, i) => sum + Math.hypot(...at.map((v, a) => v - line[i].at[a])), 0) : 1;
    let one, two;
    for (let i = 0; i < points.length; i++) {
      const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)], d = Math.hypot(b.x - a.x, b.y - a.y) || 1, k = lengths[i] / whole, w = width(k) * points[i].s / 2, c = color(k);
      const nx = -(b.y - a.y) / d * w, ny = (b.x - a.x) / d * w, p = out.vertex(points[i].x + nx, points[i].y + ny, k * reach, 0, c), q = out.vertex(points[i].x - nx, points[i].y - ny, k * reach, 1, c);
      if (i) { out.triangle(one, two, p); out.triangle(two, q, p); }
      one = p; two = q;
    }
  }
  shape(name, material, at, color, batch, order, [u0, v0, du, dv], data) {
    const { position, uv, index, color: own } = this.spec.meshes[name], out = batch(material, order), count = position.length / 3;
    let first = 0;
    for (let i = 0; i < count; i++) {
      const p = at(position[i * 3], position[i * 3 + 1], position[i * 3 + 2]);
      if (own) for (let k = 0; k < 4; k++) TINTED[k] = color[k] * own[i * 4 + k];
      const id = out.vertex(p.x, p.y, u0 + uv[i * 2] * du, v0 + uv[i * 2 + 1] * dv, own ? TINTED : color, data);
      if (!i) first = id;
    }
    // A batch numbers its corners one after another.
    for (let i = 0; i < index.length; i += 3) out.triangle(first + index[i], first + index[i + 1], first + index[i + 2]);
  }
  sprites(n, p, project, batch, order) {
    const scale = p.scale ?? [1, 1, 1], m = n.matrix;
    for (const q of n.list) {
      const k = Math.min(1, q.age / q.life), color = p.colorOver ? times(q.color, valueAt(p.colorOver, k, q.r[1])) : q.color;
      const over = p.sizeOver?.map(c => valueAt(c, k, q.r[2])), size = [0, 1, 2].map(a => (q.size[a] ?? q.size[0]) * (over ? over[a] ?? over[0] : 1) * scale[a]);
      if (q.line) this.ribbon(q.line, q.lineTime, t => valueAt(p.trail.width, t, q.r[0]) * (p.trail.bySize ? size[0] : 1), t => p.trail.inherit ? times(color, valueAt(p.trail.color, t, q.r[1])) : valueAt(p.trail.color, t, q.r[1]), p.trail.material, project, batch, order);
      if (q.dead || p.mode === 'none' || color[3] <= .002 || !size[0]) continue;
      const centre = p.world ? q.at : place(m, ...q.at), at = project(...centre); let [px, py] = p.pivot ?? [0, 0];
      const data = p.data && dataAt(p.data, k, q.r);
      let window = [0, 0, 1, 1];
      if (p.sheet) {
        const { x, y } = p.sheet, count = q.row == null ? x * y : x, frame = Math.floor(((valueAt(p.sheet.frame, k, q.r[3]) * p.sheet.cycles + q.frame) % 1 + 1) % 1 * count), column = frame % x, row = q.row ?? Math.floor(frame / x);
        window = [column / x, 1 - (row + 1) / y, 1 / x, 1 / y];
      }
      if (p.mode === 'mesh') {
        const basis = p.world ? q.basis : m, unit = Math.hypot(basis[0], basis[4], basis[8]) || 1;
        this.shape(p.mesh, p.material, (mx, my, mz) => {
          const [x, y, z] = turned([mx * size[0], my * size[1], mz * size[2]], q.turn);
          if (p.align === 0) return { x: at.x + x * at.s, y: at.y - y * at.s };
          if (p.align === 1) return project(centre[0] + x, centre[1] + y, centre[2] - z);
          const d = direct(basis, x / unit, y / unit, z / unit); return project(centre[0] + d[0], centre[1] + d[1], centre[2] + d[2]);
        }, color, batch, order, window, data);
        continue;
      }
      let ax, ay, bx, by;
      if (p.mode === 'stretch') {
        const v = p.world ? q.velocity : direct(m, ...q.velocity), speed = Math.hypot(...v);
        if (!speed) continue;
        const reach = p.stretch[0] < 0 ? -1 : 1, long = Math.abs(size[1] * p.stretch[0]) + speed * Math.abs(p.stretch[1]), tip = project(centre[0] + v[0] / speed * .1, centre[1] + v[1] / speed * .1, centre[2] + v[2] / speed * .1);
        // The picture's left edge is at the particle and the rest trails behind it along the flight, or reaches ahead where the
        // length is negative. It shortens when the flight points at the viewer. The pivot moves it along the flight.
        const fx = (tip.x - at.x) * 10 * long, fy = (tip.y - at.y) * 10 * long, d = Math.hypot(fx, fy) || 1, along = py - reach / 2;
        ax = -reach * fx; ay = -reach * fy; bx = -fy / d * size[0] * at.s; by = fx / d * size[0] * at.s;
        at.x += fx * along + bx * px; at.y += fy * along + by * px; px = py = 0;
      } else if (p.align === 2 || p.align === 1) {
        const basis = p.align === 1 ? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0] : p.world ? q.basis : m, unit = Math.hypot(basis[0], basis[4], basis[8]) || 1, turn = [q.turn[0], q.turn[1], -q.turn[2]];
        const side = v => { const d = direct(basis, ...turned(v, turn).map(c => c / unit)), e = project(centre[0] + d[0], centre[1] + d[1], centre[2] + d[2]); return [e.x - at.x, e.y - at.y]; };
        [ax, ay] = side([size[0], 0, 0]); [bx, by] = side([0, size[1], 0]);
      } else {
        const c = Math.cos(q.turn[2]), s = Math.sin(q.turn[2]), w = size[0] * at.s, h = size[1] * at.s;
        ax = c * w; ay = s * w; bx = s * h; by = -c * h;
      }
      const out = batch(p.material, order), x = at.x + ax * px + bx * py, y = at.y + ay * px + by * py, [u, v, du, dv] = window;
      const a = out.vertex(x - ax / 2 - bx / 2, y - ay / 2 - by / 2, u, v, color, data), b = out.vertex(x + ax / 2 - bx / 2, y + ay / 2 - by / 2, u + du, v, color, data),
        c = out.vertex(x + ax / 2 + bx / 2, y + ay / 2 + by / 2, u + du, v + dv, color, data), d = out.vertex(x - ax / 2 + bx / 2, y - ay / 2 + by / 2, u, v + dv, color, data);
      out.triangle(a, b, c); out.triangle(a, c, d);
    }
  }
}

const decode = text => Uint8Array.from(atob(text), c => c.charCodeAt(0)).buffer;
/** Checks an effect file and turns its meshes into arrays. */
export function parseClientEffect(value) {
  if (value?.schemaVersion !== 1 || !Array.isArray(value.nodes) || !value.nodes.length || !(value.life >= 0)) throw Error('Invalid client effect');
  const meshes = {};
  for (const [name, mesh] of Object.entries(value.meshes)) {
    const m = meshes[name] = { position: new Float32Array(decode(mesh.position)), uv: new Float32Array(decode(mesh.uv)), index: new Uint16Array(decode(mesh.index)), color: mesh.color ? Float32Array.from(new Uint8Array(decode(mesh.color)), v => v / 255) : null };
    const count = m.position.length / 3;
    if (m.uv.length !== count * 2 || m.color && m.color.length !== count * 4 || m.index.length % 3 || m.index.some(i => i >= count)) throw Error('Invalid client effect mesh');
  }
  for (const node of value.nodes) {
    const part = node.particles ?? node.trail ?? node.solid ?? node.line;
    if (node.matrix?.length !== 12 || !node.matrix.every(Number.isFinite) || !part) throw Error('Invalid client effect node');
    for (const material of [part.material, part.trail?.material]) if (material) for (const map of [material.map, material.ram, material.cut?.map, material.cut2?.map, material.wave?.map]) if (map && !value.textures[map]) throw Error('Missing client effect texture');
    if (part.mesh && !meshes[part.mesh]) throw Error('Missing client effect mesh');
  }
  return { ...value, meshes };
}
