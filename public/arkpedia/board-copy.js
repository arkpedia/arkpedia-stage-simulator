// SPDX-License-Identifier: GPL-3.0-or-later
// A copy of the finished board on the graphics card. A stage's scene is expensive to draw and hardly ever changes; what
// moves on it all the time (the pulse of the entries and exits) is drawn over the copy instead of with the whole scene.
import * as THREE from '/vendor/three.module.js';

export class BoardCopy {
  constructor(renderer) {
    this.renderer = renderer; this.size = new THREE.Vector2(); this.texture = null;
    this.material = new THREE.ShaderMaterial({ uniforms: { board: { value: null } }, depthTest: false, depthWrite: false,
      vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D board; varying vec2 at; void main() { gl_FragColor = vec4(texture2D(board, at).rgb, 1.0); }' });
    this.scene = new THREE.Scene(); this.camera = new THREE.Camera();
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material); sheet.frustumCulled = false; this.sheet = sheet; this.scene.add(sheet);
  }
  /** Keeps what the renderer has just drawn; the canvas forgets it once the frame is shown. */
  take() {
    const { x, y } = this.renderer.getDrawingBufferSize(this.size);
    if (this.texture?.image.width !== x || this.texture.image.height !== y) {
      this.texture?.dispose(); this.texture = new THREE.FramebufferTexture(x, y); this.texture.minFilter = this.texture.magFilter = THREE.NearestFilter;
      this.material.uniforms.board.value = this.texture;
    }
    this.renderer.copyFramebufferToTexture(this.texture);
  }
  /** Puts the copy back, for something to be drawn over it. */
  put() { this.renderer.render(this.scene, this.camera); }
  dispose() { this.texture?.dispose(); this.material.dispose(); this.sheet.geometry.dispose(); }
}
