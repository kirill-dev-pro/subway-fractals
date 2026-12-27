import * as THREE from "three";
import { LITE, TUNE } from "./quality";
import { UNPACK } from "./shader";

const QUAD = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const LEVELS = 5;

const DEPTH = /* glsl */ `uniform sampler2D depth; uniform vec2 px;
float far(vec2 uv) { float z = texture2D(depth, uv).r * 2.0 - 1.0; return 240.0 / (1200.1 - z * 1199.9); }`; // near 0.1, far 1200
const HASH = /* glsl */ `float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }`;

/** How much of the sky a corner sees; at half size. */
const CORNERS = /* glsl */ `varying vec2 vUv; ${DEPTH} uniform vec2 lens;
  #define LOOKS ${LITE ? 7 : 12}
  const vec2 SPIRAL[LOOKS] = vec2[LOOKS](${Array.from({ length: LITE ? 7 : 12 }, (_, i) => `vec2(${Math.cos(i * 2.4).toFixed(6)}, ${Math.sin(i * 2.4).toFixed(6)})`).join(", ")});
  vec3 at(vec2 uv) { float d = far(uv); return vec3((uv * 2.0 - 1.0) * lens * d, -d); }
  void main() {
    vec3 p = at(vUv);
    if (-p.z > 90.0) { gl_FragColor = vec4(1.0); return; }
    vec3 a = at(vUv + vec2(px.x, 0.0)) - p, a2 = p - at(vUv - vec2(px.x, 0.0)), b = at(vUv + vec2(0.0, px.y)) - p, b2 = p - at(vUv - vec2(0.0, px.y));
    vec3 n = normalize(cross(abs(a.z) < abs(a2.z) ? a : a2, abs(b.z) < abs(b2.z) ? b : b2));
    float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832, sum = 0.0;
    float reach = 1.1 + 0.02 * -p.z; vec2 t = vec2(cos(turn), sin(turn));
    for (int i = 0; i < LOOKS; i++) { // the looks go round in a spiral, turned by a chance angle for every pixel
      float r = (float(i) + 0.5) / float(LOOKS); vec2 e = SPIRAL[i];
      vec3 v = at(vUv + vec2(e.x * t.x - e.y * t.y, e.y * t.x + e.x * t.y) * r * reach * 0.5 / lens / -p.z) - p;
      float l = length(v);
      sum += max(0.0, dot(v / l, n) - 0.08) * smoothstep(reach * 1.6, reach * 0.4, l);
    }
    gl_FragColor = vec4(vec3(clamp(1.0 - 1.9 * sum / float(LOOKS), 0.0, 1.0)), 1.0);
  }`;

/** The lens, the shutter, the film and its print. */
const FINAL = /* glsl */ `varying vec2 vUv; uniform sampler2D t, bloom, rays, ao; uniform float time, pulse, red, flash, dim, rush, expo; uniform vec3 glow;
  ${DEPTH} ${HASH} ${UNPACK}
  #define RUN ${LITE ? 4 : 7}
  vec3 film(vec3 v) { // AgX, after Troy Sobotka
    v = mat3(0.842479062, 0.042328242, 0.042375655, 0.0784336, 0.878468636, 0.0784336, 0.079223745, 0.079166127, 0.879142974) * v;
    v = clamp((log2(max(v, 1e-6)) + 12.47393) / 16.5, 0.0, 1.0);
    vec3 a = v * v, b = a * a;
    v = 15.5 * b * a - 40.14 * b * v + 31.96 * b - 6.868 * a * v + 0.4298 * a + 0.1191 * v - 0.00232;
    v = pow(max(v, 0.0), vec3(1.22)); v = mix(vec3(dot(v, vec3(0.2126, 0.7152, 0.0722))), v, 1.36);
    return mat3(1.196879, -0.052896852, -0.052971636, -0.098020881, 1.15190313, -0.09804345, -0.099029744, -0.098961177, 1.151073673) * v;
  }
  void main() {
    vec2 c = vUv - 0.5; float r2 = dot(c, c);
    vec2 uv = vUv - c * (pulse * (0.35 * r2 + 0.03 * sin(length(c) * 40.0 - time * 30.0)) - 0.035 * (r2 - 0.25)); // a wide lens
    float seed = hash(gl_FragCoord.xy + fract(time) * 61.0);
    // the shutter is open for a moment: the sides of the frame run
    vec3 col = vec3(0.0); vec2 run = c * smoothstep(0.02, 0.4, r2) * (0.026 * rush + pulse * 0.05);
    // as many looks along the way as it takes for them to lie two pixels apart: in the middle of the frame, where little runs, one or two
    int looks = clamp(int(length(run / px) * 0.5) + 1, 1, RUN);
    for (int i = 0; i < looks; i++) col += min(unpack(texture2D(t, uv - run * ((float(i) + seed) / float(looks))).rgb), 30.0);
    float shade = 0.0; // corners are in shade; the grain of that is smoothed over four looks
    for (int k = 0; k < 4; k++) shade += texture2D(ao, uv - run * 0.5 + px * 2.0 * vec2(float(k % 2) * 2.0 - 1.0, float(k / 2) * 2.0 - 1.0)).r * 0.25;
    col *= shade / float(looks);
    col += texture2D(bloom, uv).rgb * 0.1 + texture2D(rays, uv).rgb * 0.12;
    col = mix(col, vec3(dot(col, vec3(0.3, 0.5, 0.2))) * vec3(1.5, 0.3, 0.2), red * (0.3 + 1.4 * r2));
    col *= 1.0 - 0.75 * r2;
    col *= 1.0 - dim * 0.6;
    col += glow * 0.8 * flash;
    col = clamp(film(col * expo), 0.0, 1.0);
    float l = dot(col, vec3(0.3, 0.6, 0.1));
    col = mix(col, col * col * (3.0 - 2.0 * col), 0.45); // printed on film: more contrast, cold shadows, warm lights
    col *= mix(vec3(0.86, 1.0, 1.16), vec3(1.07, 1.0, 0.9), smoothstep(0.08, 0.72, l));
    col = clamp(col, 0.0, 1.0);
    gl_FragColor = vec4(col, dot(col, vec3(0.299, 0.587, 0.114))); // how light it is, for the pass that smooths
  }`;

/**
 * Stairs that are left in the finished picture: on edges inside a surface, where the first smoothing
 * does not look, and on those it has too few looks for. After FXAA by Timothy Lottes: find the edge
 * a pixel lies on, walk along it both ways to its ends, and move the pixel across it by as much as
 * the nearer end is close. The grain of the film comes after, or it would be taken for edges.
 */
const SMOOTH = /* glsl */ `varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float time, crisp;
  ${HASH}
  #define WALK ${LITE ? 6 : 10}
  float light(vec2 at) { return texture2D(t, at).a; }
  void main() {
    vec4 mid = texture2D(t, vUv); vec3 col = mid.rgb;
    float m = mid.a, n = light(vUv + vec2(0.0, px.y)), s = light(vUv - vec2(0.0, px.y)), e = light(vUv + vec2(px.x, 0.0)), w = light(vUv - vec2(px.x, 0.0));
    float low = min(m, min(min(n, s), min(e, w))), high = max(m, max(max(n, s), max(e, w))), span = high - low;
    if (span > max(0.04, high * 0.125)) {
      float ne = light(vUv + px), nw = light(vUv + vec2(-px.x, px.y)), se = light(vUv + vec2(px.x, -px.y)), sw = light(vUv - px);
      float across = abs(nw + sw - 2.0 * w) + 2.0 * abs(n + s - 2.0 * m) + abs(ne + se - 2.0 * e);
      float along = abs(nw + ne - 2.0 * n) + 2.0 * abs(w + e - 2.0 * m) + abs(sw + se - 2.0 * s);
      bool flat_ = across >= along; // the edge lies flat: its steps go up and down
      float a = flat_ ? s : w, b = flat_ ? n : e, da = abs(a - m), db = abs(b - m);
      float side = da >= db ? -1.0 : 1.0, mean = 0.5 * ((da >= db ? a : b) + m), jump = 0.25 * max(da, db);
      float step_ = side * (flat_ ? px.y : px.x);
      vec2 on = vUv + (flat_ ? vec2(0.0, step_) : vec2(step_, 0.0)) * 0.5, go = flat_ ? vec2(px.x, 0.0) : vec2(0.0, px.y);
      vec2 p = on - go, q = on + go; float ep = light(p) - mean, eq = light(q) - mean;
      bool fp = abs(ep) >= jump, fq = abs(eq) >= jump;
      for (int i = 0; i < WALK; i++) {
        if (fp && fq) break;
        float far = i < 2 ? 1.0 : i < 4 ? 2.0 : i < 6 ? 4.0 : 8.0;
        if (!fp) { p -= go * far; ep = light(p) - mean; fp = abs(ep) >= jump; }
        if (!fq) { q += go * far; eq = light(q) - mean; fq = abs(eq) >= jump; }
      }
      float dp = flat_ ? vUv.x - p.x : vUv.y - p.y, dq = flat_ ? q.x - vUv.x : q.y - vUv.y;
      float end = dp < dq ? ep : eq, shift = 0.5 - min(dp, dq) / (dp + dq);
      if ((end < 0.0) == (m < mean)) shift = 0.0; // the edge turns away at that end: this pixel is on its far side
      float lone = clamp(abs((2.0 * (n + s + e + w) + ne + nw + se + sw) / 12.0 - m) / span, 0.0, 1.0); // a pixel unlike all round it
      lone = lone * lone * (3.0 - 2.0 * lone); shift = max(shift, lone * lone * 0.6);
      col = texture2D(t, vUv + (flat_ ? vec2(0.0, step_) : vec2(step_, 0.0)) * shift).rgb;
    }
    // enlarged for a screen finer than the scene, the picture is given back the edge the enlarging took: each pixel is moved away from the mean of those round it
    col += clamp((m - 0.25 * (n + s + e + w)) * crisp, -0.07, 0.07);
    col += (hash(gl_FragCoord.xy + fract(time) * 61.0) - 0.5) * 0.045 * (1.0 - 0.6 * dot(col, vec3(0.3, 0.6, 0.1)));
    gl_FragColor = vec4(col, 1.0);
  }`;

/** The layer of the things that are solid: drawn for their depth first, when that is asked. */
export const SOLID = 1;
const WHITE = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); WHITE.needsUpdate = true;

/** Bloom, light shafts from the sun, shade in the corners, film, smoothing, grain. */
export class Post {
  private scene: THREE.WebGLRenderTarget;
  private mips: THREE.WebGLRenderTarget[] = [];
  private rays: THREE.WebGLRenderTarget[] = [];
  private ao = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private print = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private stage = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private down: THREE.ShaderMaterial;
  private up: THREE.ShaderMaterial;
  private shaft: THREE.ShaderMaterial;
  private corners: THREE.ShaderMaterial;
  private smooth: THREE.ShaderMaterial;
  readonly final: THREE.ShaderMaterial;

  private px = { value: new THREE.Vector2() };
  /** How much the last pass sharpens: nothing while it gives the screen the scene's own pixels. */
  readonly crisp = { value: 0 };
  readonly rush = { value: 0 };
  readonly expo = { value: 1 };
  readonly glow = { value: new THREE.Color(1, 1, 1) };

  constructor(private gl: THREE.WebGLRenderer) {
    const rt = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    const depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.scene = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: true, samples: TUNE.samples, depthTexture });
    for (let i = 0; i < LEVELS; i++) this.mips.push(rt());
    this.rays = [rt(), rt()];
    const pass = (uniforms: Record<string, THREE.IUniform>, fragmentShader: string, extra = {}) =>
      new THREE.ShaderMaterial({ uniforms, vertexShader: QUAD, fragmentShader, depthTest: false, depthWrite: false, ...extra });
    this.down = pass({ t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } }, /* glsl */ `
      varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float first; ${UNPACK}
      vec3 s(float x, float y) { vec3 c = texture2D(t, vUv + vec2(x, y) * px).rgb;
        if (first > 0.5) c = unpack(c); // the scene squeezes its light, see PACK
        c = min(c, 12.0);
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
    const deep = { depth: { value: depthTexture }, px: this.px }, time = { value: 0 };
    this.corners = pass({ ...deep, lens: { value: new THREE.Vector2(1, 1) } }, CORNERS);
    this.smooth = pass({ t: { value: this.print.texture }, px: this.px, time, crisp: this.crisp }, SMOOTH);
    this.final = pass({
      ...deep, t: { value: null }, bloom: { value: null }, rays: { value: null }, ao: { value: this.ao.texture }, time,
      pulse: { value: 0 }, red: { value: 0 }, flash: { value: 0 }, dim: { value: 0 }, glow: this.glow, rush: this.rush, expo: this.expo,
    }, FINAL);
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  size(w: number, h: number) {
    this.scene.setSize(w, h);
    this.px.value.set(1 / w, 1 / h);
    this.ao.setSize(w >> 1, h >> 1);
    this.print.setSize(w, h);
    this.mips.forEach((m, i) => m.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
    for (const r of this.rays) r.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
    this.shaft.uniforms.aspect.value = w / h;
  }

  private draw(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = m;
    this.gl.setRenderTarget(to);
    this.gl.render(this.stage, this.cam);
  }

  /** The scene is given as many looks at an edge as `TUNE.samples` says now. */
  remake() { if (this.scene.samples !== TUNE.samples) { this.scene.samples = TUNE.samples; this.scene.dispose(); } }

  private bare = new Map<THREE.Material, THREE.ShaderMaterial>();
  /**
   * The scene itself. With `TUNE.pre` the solid things are drawn twice: first for their depth alone,
   * with a shader that does nothing, and then for their colour only where they are the nearest. A
   * surface is then worked out once for a pixel, however many lie behind one another.
   */
  private paint(scene: THREE.Scene, camera: THREE.PerspectiveCamera, solid: THREE.Mesh[]) {
    const gl = this.gl;
    gl.autoClear = true;
    if (!TUNE.pre) return gl.render(scene, camera);
    const kept = solid.map((m) => m.material as THREE.ShaderMaterial);
    solid.forEach((m, i) => {
      let b = this.bare.get(kept[i]);
      if (!b) this.bare.set(kept[i], b = new THREE.ShaderMaterial({ defines: { ...kept[i].defines, DEPTH_ONLY: 1 }, uniforms: kept[i].uniforms, vertexShader: kept[i].vertexShader, fragmentShader: kept[i].fragmentShader, side: kept[i].side, colorWrite: false }));
      m.material = b;
    });
    camera.layers.set(SOLID);
    gl.render(scene, camera);
    camera.layers.set(0);
    solid.forEach((m, i) => { m.material = kept[i]; kept[i].depthFunc = THREE.EqualDepth; kept[i].depthWrite = false; });
    gl.autoClear = false;
    gl.render(scene, camera);
    for (const m of kept) { m.depthFunc = THREE.LessEqualDepth; m.depthWrite = true; }
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, sun: THREE.Vector2, solid: THREE.Mesh[]) {
    const gl = this.gl;
    if (!TUNE.post) { gl.setRenderTarget(null); this.paint(scene, camera, solid); return; } // for the probe: the scene as it is, no film
    gl.setRenderTarget(this.scene);
    this.paint(scene, camera, solid);
    gl.autoClear = false;
    const tall = Math.tan((camera.fov * Math.PI) / 360);
    this.corners.uniforms.lens.value.set(tall * camera.aspect, tall);
    if (TUNE.ao) this.draw(this.corners, this.ao);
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
    f.ao.value = TUNE.ao ? this.ao.texture : WHITE;
    this.draw(this.final, TUNE.smooth ? this.print : null);
    if (TUNE.smooth) this.draw(this.smooth, null);
  }
}
