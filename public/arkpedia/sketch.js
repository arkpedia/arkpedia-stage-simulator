// SPDX-License-Identifier: GPL-3.0-or-later
// Graphics that are described anew for every frame but drawn again only when the description has changed. Building shapes
// is most of what a bar or a marked tile costs, and nearly all of them look the way they did a moment ago.
const P = globalThis.PIXI;
const DRAWS = ['lineStyle', 'beginFill', 'endFill', 'drawRect', 'drawPolygon', 'drawCircle', 'drawEllipse', 'moveTo', 'lineTo'];

export class Sketch extends P.Graphics {
  constructor() { super(); this.told = []; this.shown = []; this.known = true; }
  clear() { if (!this.told) return super.clear(); this.told.length = 0; this.known = false; return this; }
  /** Draws what has been described since `clear`, if it differs from what is there. */
  settle() {
    if (this.known) return false;
    this.known = true;
    const { told, shown } = this;
    if (told.length === shown.length && told.every((v, i) => v === shown[i])) return false;
    super.clear();
    for (let i = 0; i < told.length;) {
      const name = DRAWS[told[i]], count = told[i + 1], values = told.slice(i + 2, i += 2 + count);
      if (name === 'drawPolygon') super.drawPolygon(values); else super[name](...values);
    }
    this.told = shown; this.shown = told;
    return true;
  }
  // The renderer calls this for whatever is visible, before it draws.
  updateTransform() { this.settle(); super.updateTransform(); }
}
DRAWS.forEach((name, number) => {
  Sketch.prototype[name] = function (...values) {
    const list = name === 'drawPolygon' ? values[0] : values;
    this.told.push(number, list.length); for (const value of list) this.told.push(value);
    this.known = false; return this;
  };
});
