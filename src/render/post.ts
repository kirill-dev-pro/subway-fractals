import * as THREE from "three";
import type { Grade } from "./pool";
import { LITE } from "./quality";
import { UNPACK } from "./shader";

const QUAD = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const LEVELS = 5, SAMPLES = LITE ? 2 : 4; // how many times an edge is looked at

const DEPTH = /* glsl */ `uniform sampler2D depth; uniform vec2 px;
float far(vec2 uv) { float z = texture2D(depth, uv).r * 2.0 - 1.0; return 240.0 / (1200.1 - z * 1199.9); }`; // near 0.1, far 1200
const HASH = /* glsl */ `float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }`;

/** A brush: every dab takes the calmest of its four corners, so edges stay and grain goes. */
const BRUSH = /* glsl */ `varying vec2 vUv; uniform sampler2D t; ${DEPTH}
  #define SIDE ${LITE ? 2 : 3} // a small screen gets the dab from four looks a corner, each between two pixels
  void main() {
    vec2 r = px * mix(0.75, 1.7, smoothstep(9.0, 70.0, far(vUv))) * ${LITE ? "1.5" : "1.0"};
    vec3 best = vec3(0.0); float calm = 1e9;
    for (int q = 0; q < 4; q++) {
      vec2 d = vec2(q == 0 || q == 3 ? 1.0 : -1.0, q < 2 ? 1.0 : -1.0);
      vec3 m = vec3(0.0), m2 = vec3(0.0);
      for (int i = 0; i < SIDE * SIDE; i++) {
        vec3 c = min(texture2D(t, vUv + d * r * (vec2(float(i % SIDE), float(i / SIDE)) + ${LITE ? "0.33" : "0.0"})).rgb, 6.0);
        m += c; m2 += c * c;
      }
      m /= float(SIDE * SIDE); m2 = abs(m2 / float(SIDE * SIDE) - m * m);
      float v = dot(m2, vec3(1.0)) / (0.02 + dot(m, m));
      if (v < calm) { calm = v; best = m; }
    }
    gl_FragColor = vec4(best, 1.0);
  }`;

const FINAL_WIND = /* glsl */ `varying vec2 vUv; uniform sampler2D t, bloom, rays; uniform float time, pulse, red, flash, dim; uniform vec3 glow;
  ${DEPTH} ${HASH}
  float grain(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y); }
  void main() {
    vec2 c = vUv - 0.5; float r2 = dot(c, c);
    vec2 uv = vUv - c * pulse * (0.3 * r2 + 0.025 * sin(length(c) * 40.0 - time * 30.0));
    vec3 col = texture2D(t, uv).rgb;
    // a pencil line where one thing ends in front of another
    float d = far(uv), w = 1.15;
    float e = abs(far(uv + vec2(px.x * w, 0.0)) + far(uv - vec2(px.x * w, 0.0)) - 2.0 * d) + abs(far(uv + vec2(0.0, px.y * w)) + far(uv - vec2(0.0, px.y * w)) - 2.0 * d);
    float line = smoothstep(0.012, 0.06, e / d) * (1.0 - smoothstep(18.0, 75.0, d));
    col = mix(col, col * vec3(0.34, 0.27, 0.3), line * 0.62);
    col += texture2D(bloom, uv).rgb * 0.13 + texture2D(rays, uv).rgb * 0.22;
    col = mix(col, vec3(dot(col, vec3(0.3, 0.5, 0.2))) * vec3(1.35, 0.62, 0.5), red * (0.3 + 1.2 * r2));
    col *= 1.0 - 0.32 * r2;
    col *= 1.0 - dim * 0.45;
    col += (glow * 0.5 + 0.35) * flash;
    vec3 over = max(col - 0.72, 0.0);
    col = min(col, 0.72) + 0.28 * (1.0 - exp(-over / 0.28));
    col = pow(col, vec3(1.0 / 2.2));
    vec2 p = gl_FragCoord.xy;
    col *= 0.985 + 0.03 * (0.6 * grain(p * 0.35) + 0.4 * grain(p * 0.11)); // paper
    gl_FragColor = vec4(col, 1.0);
  }`;

/** How much of the sky a corner sees; at half size. */
const CORNERS = /* glsl */ `varying vec2 vUv; ${DEPTH} uniform vec2 lens;
  #define LOOKS ${LITE ? 7 : 12}
  vec3 at(vec2 uv) { float d = far(uv); return vec3((uv * 2.0 - 1.0) * lens * d, -d); }
  void main() {
    vec3 p = at(vUv);
    if (-p.z > 90.0) { gl_FragColor = vec4(1.0); return; }
    vec3 a = at(vUv + vec2(px.x, 0.0)) - p, a2 = p - at(vUv - vec2(px.x, 0.0)), b = at(vUv + vec2(0.0, px.y)) - p, b2 = p - at(vUv - vec2(0.0, px.y));
    vec3 n = normalize(cross(abs(a.z) < abs(a2.z) ? a : a2, abs(b.z) < abs(b2.z) ? b : b2));
    float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832, sum = 0.0;
    float reach = 1.1 + 0.02 * -p.z;
    for (int i = 0; i < LOOKS; i++) {
      float r = (float(i) + 0.5) / float(LOOKS), k = float(i) * 2.4 + turn;
      vec3 v = at(vUv + vec2(cos(k), sin(k)) * r * reach * 0.5 / lens / -p.z) - p;
      float l = length(v);
      sum += max(0.0, dot(v / l, n) - 0.08) * smoothstep(reach * 1.6, reach * 0.4, l);
    }
    gl_FragColor = vec4(vec3(clamp(1.0 - 1.9 * sum / float(LOOKS), 0.0, 1.0)), 1.0);
  }`;

const FINAL_CITY = /* glsl */ `varying vec2 vUv; uniform sampler2D t, bloom, rays, ao; uniform float time, pulse, red, flash, dim, rush, expo; uniform vec3 glow;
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
    for (int i = 0; i < RUN; i++) col += min(unpack(texture2D(t, uv - run * ((float(i) + seed) / float(RUN))).rgb), 30.0);
    float shade = 0.0; // corners are in shade; the grain of that is smoothed over four looks
    for (int k = 0; k < 4; k++) shade += texture2D(ao, uv - run * 0.5 + px * 2.0 * vec2(float(k % 2) * 2.0 - 1.0, float(k / 2) * 2.0 - 1.0)).r * 0.25;
    col *= shade / float(RUN);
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
const SMOOTH = /* glsl */ `varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float time;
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
    col += (hash(gl_FragCoord.xy + fract(time) * 61.0) - 0.5) * 0.045 * (1.0 - 0.6 * dot(col, vec3(0.3, 0.6, 0.1)));
    gl_FragColor = vec4(col, 1.0);
  }`;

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
  final: THREE.ShaderMaterial;
  private finals: Record<Grade, THREE.ShaderMaterial>;
  private brush: THREE.ShaderMaterial;
  private corners: THREE.ShaderMaterial;
  private smooth: THREE.ShaderMaterial;
  private extra: Partial<Record<"dab" | "ao" | "print", THREE.WebGLRenderTarget>> = {};

  private w = 1;
  private h = 1;
  private depth = { value: null as THREE.Texture | null };
  private px = { value: new THREE.Vector2() };
  readonly rush = { value: 0 };
  readonly expo = { value: 1 };
  readonly glow = { value: new THREE.Color(1, 1, 1) };

  constructor(private gl: THREE.WebGLRenderer) {
    const rt = (opts: THREE.RenderTargetOptions = {}) =>
      new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, ...opts });
    this.scene = rt({ depthBuffer: true, samples: SAMPLES });
    for (let i = 0; i < LEVELS; i++) this.mips.push(rt());
    this.rays = [rt(), rt()];
    const pass = (uniforms: Record<string, THREE.IUniform>, fragmentShader: string, extra = {}) =>
      new THREE.ShaderMaterial({ uniforms, vertexShader: QUAD, fragmentShader, depthTest: false, depthWrite: false, ...extra });
    this.down = pass({ t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 }, packed: { value: 0 } }, /* glsl */ `
      varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float first, packed; ${UNPACK}
      vec3 s(float x, float y) { vec3 c = texture2D(t, vUv + vec2(x, y) * px).rgb;
        if (first * packed > 0.5) c = unpack(c);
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
    const film = {

      t: { value: null }, bloom: { value: null }, rays: { value: null }, time: { value: 0 },
      pulse: { value: 0 }, red: { value: 0 }, flash: { value: 0 }, dim: { value: 0 }, glow: this.glow,
    };
    const deep = { depth: this.depth, px: this.px };
    this.brush = pass({ t: { value: null }, ...deep }, BRUSH);
    this.corners = pass({ ...deep, lens: { value: new THREE.Vector2(1, 1) } }, CORNERS);
    this.smooth = pass({ t: { value: null }, px: this.px, time: film.time }, SMOOTH);
    this.finals = {
      wind: pass({ ...film, ...deep }, FINAL_WIND),
      city: pass({ ...film, ...deep, ao: { value: null }, rush: this.rush, expo: this.expo }, FINAL_CITY),
      tunnel: pass(film, /* glsl */ `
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
      }`),
    };
    this.final = this.finals.tunnel;
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  /** The other looks need to know how far things are, and one more picture to work on. */
  wear(grade: Grade) {

    this.final = this.finals[grade];
    this.scene.dispose();
    this.scene.depthTexture?.dispose();
    for (const r of Object.values(this.extra)) r.dispose();
    this.extra = {};
    const depthTexture = grade === "tunnel" ? null : new THREE.DepthTexture(this.w, this.h, THREE.UnsignedIntType);
    this.scene = new THREE.WebGLRenderTarget(this.w, this.h, { type: THREE.HalfFloatType, depthBuffer: true, samples: SAMPLES, depthTexture });
    this.depth.value = depthTexture;
    if (grade === "wind") this.extra.dab = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    if (grade === "city") this.extra.ao = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    if (grade === "city") this.extra.print = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    this.down.uniforms.packed.value = grade === "city" ? 1 : 0; // the city squeezes its light, see PACK
  }

  size(w: number, h: number) {
    this.w = w; this.h = h;
    this.scene.setSize(w, h);
    this.px.value.set(1 / w, 1 / h);
    this.extra.dab?.setSize(w, h);
    this.extra.ao?.setSize(w >> 1, h >> 1);
    this.extra.print?.setSize(w, h);
    this.mips.forEach((m, i) => m.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
    for (const r of this.rays) r.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
    this.shaft.uniforms.aspect.value = w / h;
  }

  private draw(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = m;
    this.gl.setRenderTarget(to);
    this.gl.render(this.stage, this.cam);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, sun: THREE.Vector2) {
    const gl = this.gl;
    gl.autoClear = true;
    gl.setRenderTarget(this.scene);
    gl.render(scene, camera);
    gl.autoClear = false;
    let from = this.scene;
    if (this.extra.dab) {
      this.brush.uniforms.t.value = from.texture;
      this.draw(this.brush, (from = this.extra.dab));
    }
    if (this.extra.ao) {
      const tall = Math.tan((camera.fov * Math.PI) / 360);
      this.corners.uniforms.lens.value.set(tall * camera.aspect, tall);
      this.draw(this.corners, this.extra.ao);
      this.final.uniforms.ao.value = this.extra.ao.texture;
    }
    const picture = from.texture;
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
    f.t.value = picture;
    f.bloom.value = this.mips[0].texture;
    f.rays.value = this.rays[1].texture;
    if (!this.extra.print) return this.draw(this.final, null);
    this.draw(this.final, this.extra.print);
    this.smooth.uniforms.t.value = this.extra.print.texture;
    this.draw(this.smooth, null);
  }
}
