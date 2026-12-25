import * as THREE from "three";

const QUAD = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const LEVELS = 5;

/** Bloom, light shafts from the far end, tone curve, grain. */
export class Post {
  private scene: THREE.WebGLRenderTarget;
  private mips: THREE.WebGLRenderTarget[] = [];
  private rays: THREE.WebGLRenderTarget[] = [];
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private stage = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private down: THREE.ShaderMaterial;
  private up: THREE.ShaderMaterial;
  private shaft: THREE.ShaderMaterial;
  readonly final: THREE.ShaderMaterial;
  readonly glow = { value: new THREE.Color(1, 1, 1) };

  constructor(private gl: THREE.WebGLRenderer) {
    const rt = (opts: THREE.RenderTargetOptions = {}) =>
      new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, ...opts });
    this.scene = rt({ depthBuffer: true, samples: 4 });
    for (let i = 0; i < LEVELS; i++) this.mips.push(rt());
    this.rays = [rt(), rt()];
    const pass = (uniforms: Record<string, THREE.IUniform>, fragmentShader: string, extra = {}) =>
      new THREE.ShaderMaterial({ uniforms, vertexShader: QUAD, fragmentShader, depthTest: false, depthWrite: false, ...extra });
    this.down = pass({ t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } }, /* glsl */ `
      varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float first;
      vec3 s(float x, float y) { vec3 c = min(texture2D(t, vUv + vec2(x, y) * px).rgb, 12.0);
        if (first > 0.5) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(0.35, 1.3, l); } return c; }
      void main() {
        vec3 c = s(0.0, 0.0) * 4.0 + s(-1.0, -1.0) + s(1.0, -1.0) + s(-1.0, 1.0) + s(1.0, 1.0);
        gl_FragColor = vec4(c / 8.0, 1.0);
      }`);
    this.up = pass({ t: { value: null }, px: { value: new THREE.Vector2() } }, /* glsl */ `
      varying vec2 vUv; uniform sampler2D t; uniform vec2 px;
      vec3 s(float x, float y) { return texture2D(t, vUv + vec2(x, y) * px).rgb; }
      void main() {
        vec3 c = s(-1.0, 0.0) + s(1.0, 0.0) + s(0.0, -1.0) + s(0.0, 1.0);
        c = c * 2.0 + s(-1.0, -1.0) + s(1.0, -1.0) + s(-1.0, 1.0) + s(1.0, 1.0) + s(0.0, 0.0) * 4.0;
        gl_FragColor = vec4(c / 16.0 * 0.85, 1.0);
      }`, { blending: THREE.AdditiveBlending, transparent: true });
    this.shaft = pass({ t: { value: null }, sun: { value: new THREE.Vector2() }, reach: { value: 0.1 }, masked: { value: 1 }, glow: this.glow, aspect: { value: 1 } }, /* glsl */ `
      varying vec2 vUv; uniform sampler2D t; uniform vec2 sun; uniform float reach, masked, aspect; uniform vec3 glow;
      void main() {
        vec2 d = (sun - vUv) * reach; vec3 c = vec3(0.0); float w = 1.0, all = 0.0;
        for (int i = 0; i < 9; i++) {
          vec2 p = vUv + d * float(i); vec2 q = (p - sun) * vec2(aspect, 1.0);
          c += min(texture2D(t, p).rgb, 3.0) * w * mix(1.0, smoothstep(0.26, 0.03, length(q)), masked); all += w; w *= 0.93;
        }
        c /= all; // shafts have the colour of the light, whatever they pass
        if (masked > 0.5) c = glow * dot(c, glow) / dot(glow, glow);
        gl_FragColor = vec4(c, 1.0);
      }`);
    this.final = pass({
      t: { value: null }, bloom: { value: null }, rays: { value: null }, time: { value: 0 },
      pulse: { value: 0 }, red: { value: 0 }, flash: { value: 0 }, dim: { value: 0 }, glow: this.glow,
    }, /* glsl */ `
      varying vec2 vUv; uniform sampler2D t, bloom, rays; uniform float time, pulse, red, flash, dim; uniform vec3 glow;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      vec3 tone(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
      void main() {
        vec2 c = vUv - 0.5; float r2 = dot(c, c);
        vec2 uv = vUv - c * pulse * (0.35 * r2 + 0.03 * sin(length(c) * 40.0 - time * 30.0));
        float ab = 0.005 * r2 + pulse * 0.01;
        vec3 col = vec3(texture2D(t, uv + c * ab).r, texture2D(t, uv).g, texture2D(t, uv - c * ab).b);
        col += texture2D(bloom, uv).rgb * 0.27;
        col += texture2D(rays, uv).rgb * 0.75;
        col = mix(col, vec3(dot(col, vec3(0.3, 0.5, 0.2))) * vec3(1.6, 0.16, 0.08), red * (0.35 + 1.6 * r2));
        col *= 1.0 - 1.15 * r2 * (1.0 - 0.5 * flash);
        col *= 1.0 - dim * 0.72;
        col += (glow * 1.6 + 0.4) * flash;
        col = tone(col * 1.25);
        col = pow(col, vec3(1.0 / 2.2));
        col += (hash(gl_FragCoord.xy + fract(time) * 61.0) - 0.5) * 0.035;
        gl_FragColor = vec4(col, 1.0);
      }`);
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  size(w: number, h: number) {
    this.scene.setSize(w, h);
    this.mips.forEach((m, i) => m.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
    for (const r of this.rays) r.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
    this.shaft.uniforms.aspect.value = w / h;
  }

  private draw(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = m;
    this.gl.setRenderTarget(to);
    this.gl.render(this.stage, this.cam);
  }

  render(scene: THREE.Scene, camera: THREE.Camera, sun: THREE.Vector2) {
    const gl = this.gl;
    gl.autoClear = true;
    gl.setRenderTarget(this.scene);
    gl.render(scene, camera);
    gl.autoClear = false;
    let from = this.scene;
    this.mips.forEach((m, i) => {
      this.down.uniforms.t.value = from.texture;
      this.down.uniforms.px.value.set(1 / from.width, 1 / from.height);
      this.down.uniforms.first.value = i === 0 ? 1 : 0;
      this.draw(this.down, m);
      from = m;
    });
    // shafts take the bright parts before the bloom spreads them
    this.shaft.uniforms.sun.value.copy(sun);
    this.shaft.uniforms.t.value = this.mips[1].texture;
    this.shaft.uniforms.reach.value = 0.1;
    this.shaft.uniforms.masked.value = 1; // only what surrounds the light casts shafts
    this.draw(this.shaft, this.rays[0]);
    this.shaft.uniforms.t.value = this.rays[0].texture;
    this.shaft.uniforms.reach.value = 0.012;
    this.shaft.uniforms.masked.value = 0;
    this.draw(this.shaft, this.rays[1]);
    for (let i = LEVELS - 1; i > 0; i--) {
      const src = this.mips[i];
      this.up.uniforms.t.value = src.texture;
      this.up.uniforms.px.value.set(1 / src.width, 1 / src.height);
      this.draw(this.up, this.mips[i - 1]);
    }
    const f = this.final.uniforms;
    f.t.value = this.scene.texture;
    f.bloom.value = this.mips[0].texture;
    f.rays.value = this.rays[1].texture;
    this.draw(this.final, null);
  }
}
