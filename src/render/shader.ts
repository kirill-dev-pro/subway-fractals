import * as THREE from "three";

export const LIGHTS = 8;

export interface Palette { dark: number[]; mid: number[]; glow: number[]; accent: number[] }
export const PALETTES: Palette[] = [
  { dark: [0.002, 0.009, 0.022], mid: [0.006, 0.085, 0.17], glow: [0.2, 0.78, 1.15], accent: [1, 0.13, 0.025] },
  { dark: [0.015, 0.002, 0.004], mid: [0.17, 0.012, 0.014], glow: [1.25, 0.2, 0.1], accent: [0.25, 0.75, 1] },
  { dark: [0.012, 0.009, 0.005], mid: [0.13, 0.08, 0.028], glow: [1.2, 0.76, 0.32], accent: [0.06, 0.4, 1.1] },
  { dark: [0.008, 0.009, 0.012], mid: [0.1, 0.11, 0.13], glow: [1.05, 1.1, 1.2], accent: [1.15, 0.03, 0.04] },
];

/** Uniform objects shared by every material: set once a frame, seen by all. */
export const U = {
  uS: { value: 0 },
  uTime: { value: 0 },
  uBend: { value: new THREE.Vector2() },
  uTwist: { value: 0 },
  uTurn: { value: new THREE.Vector4(-1e3, 160, 1, 0) },
  uLightDir: { value: new THREE.Vector3(0, 0, -1) },
  uDark: { value: new THREE.Color() },
  uMid: { value: new THREE.Color() },
  uGlow: { value: new THREE.Color() },
  uAccent: { value: new THREE.Color() },
  uFog: { value: 1 / 145 },
  uFeet: { value: new THREE.Vector3() },
  uUp: { value: new THREE.Vector3(0, 1, 0) },
  uWave: { value: new THREE.Vector4(0, 0, 0, 0) }, // centre, radius
  uWavePower: { value: 0 },
  uStreak: { value: 0.3 },
  uHalo: { value: 1 },
  uLPos: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector4()) }, // xyz, reach
  uLDir: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector4()) }, // xyz, 1 = spot
  uLCol: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector3()) },
};

/**
 * The shaft is straight for the rules and curls up only on its way to the
 * screen: it sways and twists a little everywhere, and in a turn swings by a
 * quarter along an arc. The runner's own place and heading stay fixed.
 */
export const BEND = /* glsl */ `
uniform vec2 uBend; uniform float uTwist;
uniform vec4 uTurn; // how far into the turn the runner is, its length, its side
vec2 arc(float q) { // sideways, forwards
  float R = uTurn.y / 1.5707963, a = clamp(q, 0.0, uTurn.y) / R;
  return vec2(R * (1.0 - cos(a)) + max(q - uTurn.y, 0.0), R * sin(a) + min(q, 0.0));
}
vec3 bend(vec3 p, inout vec3 n) {
  float d = max(0.0, -p.z);
  float a = uTwist * d / (1.0 + d / 200.0), c = cos(a), s = sin(a);
  mat2 tw = mat2(c, s, -s, c);
  p.xy = tw * p.xy + uBend * d * d / (1.0 + d / 150.0);
  n.xy = tw * n.xy;
  float q = uTurn.x - p.z, R = uTurn.y / 1.5707963;
  float a0 = clamp(uTurn.x, 0.0, uTurn.y) / R, phi = clamp(q, 0.0, uTurn.y) / R - a0;
  vec2 rel = arc(q) - arc(uTurn.x);
  float fwd = dot(rel, vec2(sin(a0), cos(a0))), lat = dot(rel, vec2(cos(a0), -sin(a0)));
  float sp = sin(phi), cp = cos(phi), u = dot(p.xy, uTurn.zw), nu = dot(n.xy, uTurn.zw);
  p = vec3(p.xy + uTurn.zw * (lat + u * cp - u), u * sp - fwd);
  n = vec3(n.xy + uTurn.zw * (nu * cp - n.z * sp - nu), nu * sp + n.z * cp);
  return p;
}
vec3 bend(vec3 p) { vec3 n = vec3(0.0); return bend(p, n); }`;

// what a turn is, worked out once for all the places asked about while it stays the same
let seenAt = NaN, seenLen = NaN, R = 1, a0 = 0, sin0 = 0, cos0 = 1, fromSide = 0, fromAhead = 0;
const ax = new THREE.Vector3(), ay = new THREE.Vector3(), az = new THREE.Vector3();

/**
 * The same in JS; with `frame`, ax and az get the directions that x and z are bent into: 1 at p itself,
 * 2 on the shaft's axis beside p. Far from the axis the first leans with every twist, and past the
 * centre of an arc it turns inside out.
 */
function warp(p: THREE.Vector3, squeeze: boolean, frame: 0 | 1 | 2): THREE.Vector3 {
  const { x: q0, y: L, z: tx, w: ty } = U.uTurn.value;
  if (q0 !== seenAt || L !== seenLen) {
    seenAt = q0; seenLen = L; R = L / (Math.PI / 2); a0 = Math.min(Math.max(q0, 0), L) / R; sin0 = Math.sin(a0); cos0 = Math.cos(a0);
    fromSide = R * (1 - cos0) + Math.max(q0 - L, 0); fromAhead = R * sin0 + Math.min(q0, 0);
  }
  const d = Math.max(0, -p.z), g = 1 + d / 200, h = 1 + d / 150, tw = U.uTwist.value, a = (tw * d) / g, c = Math.cos(a), s = Math.sin(a);
  const k = (d * d) / h, bx = U.uBend.value.x, by = U.uBend.value.y;
  const x = c * p.x - s * p.y + bx * k, y = s * p.x + c * p.y + by * k;
  const q = q0 - p.z, aq = Math.min(Math.max(q, 0), L) / R, sq = Math.sin(aq), cq = Math.cos(aq);
  const side = R * (1 - cq) + Math.max(q - L, 0) - fromSide, ahead = R * sq + Math.min(q, 0) - fromAhead;
  const fwd = side * sin0 + ahead * cos0, lat = side * cos0 - ahead * sin0;
  const sp = sq * cos0 - cq * sin0, cp = cq * cos0 + sq * sin0; // of the angle turned through between here and the runner
  const u0 = x * tx + y * ty;
  let u = u0;
  if (squeeze && u0 > 0 && q > 0 && q < L) {
    const w = Math.min(1, Math.min(q, L - q) / 30);
    u += (R * 0.95 * (1 - Math.exp(-u0 / (R * 0.95))) - u) * w;
  }
  if (frame) {
    const ux = c * tx + s * ty, px = frame === 2 ? 0 : p.x, py = frame === 2 ? 0 : p.y, uf = frame === 2 ? (bx * tx + by * ty) * k : u0;
    ax.set(c + tx * ux * (cp - 1), s + ty * ux * (cp - 1), ux * sp);
    let zx = 0, zy = 0; // how the twist and the sway move the place as it goes along
    if (p.z < 0) { const da = tw / (g * g), dk = (2 * d * h - (d * d) / 150) / (h * h); zx = da * (s * px + c * py) - bx * dk; zy = da * (s * py - c * px) - by * dk; }
    const uz = zx * tx + zy * ty, pq = q > 0 && q < L ? 1 / R : 0, w = uz * (cp - 1) + uf * sp * pq - sp;
    az.set(zx + tx * w, zy + ty * w, uz * sp - uf * cp * pq + cp);
  }
  const move = lat + u * cp - u0;
  return p.set(x + tx * move, y + ty * move, u * sp - fwd);
}

/** The same in JS. Scenery that would reach over the centre of an arc is drawn in. */
export const bend = (p: THREE.Vector3, squeeze = false) => warp(p, squeeze, 0);

const c0 = new THREE.Vector3(), c1 = new THREE.Vector3(), basis = new THREE.Matrix4();
/**
 * Moves a rigid thing into the bent shaft whole, by the frame at a point on its own z. What stands
 * out there rather than runs along (`upright`) turns with the shaft's cross-section instead.
 */
export function bendRigid(m: THREE.Matrix4, z = 0, out = new THREE.Matrix4(), squeeze = false, upright = false): THREE.Matrix4 {
  c0.set(0, 0, z).applyMatrix4(m);
  warp(c1.copy(c0), squeeze, upright ? 2 : 1);
  az.normalize();
  ay.crossVectors(az, ax).normalize();
  ax.crossVectors(ay, az);
  basis.makeBasis(ax, ay, az);
  c0.negate().applyMatrix4(basis).add(c1);
  return out.multiplyMatrices(basis.setPosition(c0), m);
}

/** Light seen in a direction: a blaze at the end of the shaft, dusk elsewhere. */
export const ENV = /* glsl */ `
uniform vec3 uLightDir, uDark, uMid, uGlow, uAccent;
vec3 env(vec3 d) {
  float a = max(0.0, dot(d, uLightDir));
  float a3 = a * a * a, a24 = pow(a, 24.0);
  return uDark * (0.7 + 0.6 * a) + uMid * (0.75 * a3 + 0.12) + uGlow * (0.42 * a24 * a3 + 1.25 * pow(a, 190.0));
}`;

const VERT = /* glsl */ `
attribute vec3 aM; // albedo, gloss, kind
#ifdef USE_INSTANCING
attribute vec3 aFx; // seed, lamps on, brightness
#else
uniform vec3 uFx;
#endif
varying vec3 vP, vN, vL, vLN, vM, vFx;
${BEND}
void main() {
  mat4 m = modelMatrix;
  vec3 fx;
#ifdef USE_INSTANCING
  m = m * instanceMatrix; fx = aFx;
#else
  fx = uFx;
#endif
  vec4 w = m * vec4(position, 1.0);
  vP = w.xyz;
  vN = normalize(mat3(m) * normal);
#ifdef CURVED
  vP = bend(vP, vN);
#endif
  vL = position * length(m[1].xyz);
  vLN = normal; vM = aM; vFx = fx;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`;

const FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uTex;
uniform float uTime, uFog, uWavePower;
uniform vec3 uFeet, uUp; uniform vec4 uWave;
uniform vec4 uLPos[${LIGHTS}], uLDir[${LIGHTS}]; uniform vec3 uLCol[${LIGHTS}];
varying vec3 vP, vN, vL, vLN, vM, vFx;
${ENV}
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  // whatever gets between the camera and the runner dissolves
  if (vP.z > 0.7 && dot(vP - uFeet, uUp) > 0.9) {
    vec3 chest = uFeet + uUp, line = cameraPosition - chest;
    float off = length(vP - chest - line * clamp(dot(vP - chest, line) / dot(line, line), 0.0, 1.0));
    if (hash(gl_FragCoord.xy) > smoothstep(1.3, 3.2, off)) discard;
  }
  vec3 view = vP - cameraPosition;
  float dist = length(view);
  vec3 V = view / dist, N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  float kind = floor(vM.z + 0.5);

  vec3 an = abs(vLN);
  vec2 uv = an.x > an.y && an.x > an.z ? vL.zy : an.y > an.z ? vL.xz : vL.xy;
  uv += vFx.x * 37.0;
  vec4 t = texture2D(uTex, uv / 7.0), big = texture2D(uTex, uv / 43.0 + 0.3);

  float grime = 0.35 + 0.9 * t.r * (0.5 + big.b);
  vec3 alb = vec3(vM.x * grime * mix(0.45, 1.0, t.g)) * vFx.z;
  float gloss = vM.y * smoothstep(0.25, 0.75, 0.6 * big.b + 0.5 * t.b);
  vec3 bump = vec3(t.r - 0.5, t.b - 0.5, big.r - 0.5) * 0.22;
  vec3 n = normalize(N + bump);

  vec3 R = reflect(V, n);
  float fres = 0.05 + 0.95 * pow(1.0 - max(0.0, -dot(V, n)), 4.0);
  float sky = 0.5 + 0.5 * dot(n, -V);
  vec3 col = alb * (env(n) * 1.1 + uMid * 0.55 + uGlow * 0.10 * max(0.0, dot(n, uLightDir) + 0.55) + uDark * sky);
  col += env(R) * fres * (0.10 + 0.9 * gloss) * vFx.z;

  for (int i = 0; i < ${LIGHTS}; i++) {
    if (uLPos[i].w <= 0.0) continue;
    vec3 L = uLPos[i].xyz - vP;
    float d = length(L); L /= d;
    float f = clamp(1.0 - d / uLPos[i].w, 0.0, 1.0);
    float att = f * f / (1.0 + d * d * 0.018);
    if (uLDir[i].w > 0.5) att *= smoothstep(0.86, 0.985, dot(-L, uLDir[i].xyz)) * 2.6;
    if (att <= 0.0) continue;
    float dif = max(0.0, dot(n, L)), spec = pow(max(0.0, dot(R, L)), 24.0) * (0.15 + gloss);
    col += uLCol[i] * att * (alb * dif * 1.6 + spec * 0.6);
  }

  // the runner's shadow shows where gravity will put them down
  vec3 q = vP - uFeet; float along = dot(q, uUp);
  if (along < 0.25) {
    float r = length(q - uUp * along);
    col *= 1.0 - 0.8 * smoothstep(1.15, 0.15, r) * exp(along * 0.12);
  }

  // a gravity turn runs over every surface
  float wv = length(vP - uWave.xyz) - uWave.w;
  float edge = exp(-abs(wv) * 0.35) + 0.25 * exp(min(wv, 0.0) * 0.06) * step(wv, 0.0);
  col += (uAccent * 0.55 + uGlow * 0.2) * edge * uWavePower * (0.15 + t.r) * (1.0 - t.g * 0.7);

  float fog = 1.0 - exp(-pow(dist * uFog, 1.35));
  vec3 glowing = vec3(0.0);
  if (kind == 1.0) glowing = vec3(1.0, 0.95, 0.88) * 7.0 * vFx.y;
  else if (kind == 2.0) glowing = uAccent * 5.0 * vFx.y;
  else if (kind == 3.0) {
    vec2 pos = vec2((-vL.z - 0.8) / 3.22, (vL.y + abs(vLN.y) * vL.x) / 3.0);
    vec2 cell = floor(pos) + floor(vFx.x * 91.0), in1 = fract(pos);
    float h = hash(cell);
    float on = step(0.62, h) * (0.6 + 0.4 * step(0.02, fract(h * 7.0 + uTime * 0.05)));
    vec2 bar = smoothstep(vec2(0.0), vec2(0.12), abs(fract(vec2(vL.z, uv.y) / vec2(0.644, 0.45)) - 0.5) * 2.0);
    float inside = 0.35 + 0.9 * big.b * t.b + 0.35 * step(0.6, hash(cell + 3.0)); // someone left the light on
    glowing = mix(uGlow, vec3(1.0, 0.6, 0.28), step(0.8, h) * 0.75) * on * inside * (0.25 + 0.75 * min(bar.x, bar.y)) * 0.3 * vFx.y * step(0.1, in1.x) * step(0.08, in1.y);
  } else if (kind == 4.0) { col = uDark * 0.3; glowing = uGlow * 0.05; }
  else if (kind == 5.0) {
    float chase = fract(uTime * 1.6 + vP.z * 0.02);
    glowing = uAccent * (1.5 + 7.0 * step(0.55, chase)) * vFx.y;
  } else if (kind == 6.0) glowing = uAccent * 1.4 * vFx.y;
  col += glowing;
  if (vFx.z < 0.5) fog *= 0.72; // giants keep their outline
  float keep = kind == 0.0 || kind == 4.0 ? 1.0 : 0.62; // lamps cut through the haze
  col = mix(col, env(V), fog * keep);
  gl_FragColor = vec4(col, 1.0);
}`;

/** Tileable concrete: r grain, g panel seams, b stains. */
function concrete(): THREE.DataTexture {
  const N = 512, data = new Uint8Array(N * N * 4);
  const lattice = (seed: number) => (x: number, y: number) => {
    const h = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
    return h - Math.floor(h);
  };
  const noise = (seed: number, x: number, y: number, first: number, octaves: number) => {
    const at = lattice(seed);
    let sum = 0, amp = 0.5, all = 0;
    for (let o = 0, f = first; o < octaves; o++, f *= 2, amp *= 0.55) {
      const px = (x / N) * f, py = (y / N) * f, ix = Math.floor(px), iy = Math.floor(py);
      let tx = px - ix, ty = py - iy;
      tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      const a = at(ix % f, iy % f), b = at((ix + 1) % f, iy % f), c = at(ix % f, (iy + 1) % f), d = at((ix + 1) % f, (iy + 1) % f);
      sum += amp * (a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty);
      all += amp;
    }
    return sum / all;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 4;
    const seam = Math.min(x % 256, 256 - (x % 256), y % 171, 171 - (y % 171));
    const dot = Math.hypot((x % 128) - 64, (y % 171) - 24) < 3 ? 0.4 : 1;
    data[i] = 255 * noise(1, x, y, 8, 5);
    data[i + 1] = 255 * Math.min(1, 0.15 + seam / 3) * dot;
    data[i + 2] = 255 * noise(3, x, y, 3, 4);
    data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
const tex = { value: null as THREE.DataTexture | null };
export const stains = () => { tex.value ??= concrete(); return tex; };

/**
 * Everything solid. The runner is always at z = 0, the shaft slides past.
 * Curved things are bent corner by corner, the rest is placed already bent.
 */
export function solid(curved: boolean, fx = new THREE.Vector3(0, 1, 1)) {
  return new THREE.ShaderMaterial({
    defines: curved ? { CURVED: 1 } : {},
    vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide,
    uniforms: { ...U, uTex: stains(), uFx: { value: fx } },
  });
}

/**
 * Edges are averaged before the tone curve, and next to a sun or a lamp the average of light is all
 * light: the edge stays a stair. A world may squeeze what it draws below one and let the stage open
 * it again; drawn so, light is added by `screened`, which cannot go past one.
 */
export const PACK = /* glsl */ `vec3 pack(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b))); }`;
export const UNPACK = /* glsl */ `vec3 unpack(vec3 c) { return c / max(1.0 - max(c.r, max(c.g, c.b)), 0.012); }`;
const screened = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneMinusDstColorFactor, blendDst: THREE.OneFactor } as const;
const added = { blending: THREE.AdditiveBlending } as const;

/** A sky is drawn after everything solid and behind it, so only the part that shows is worked out. */
export const DOME_VERT = /* glsl */ `varying vec3 vD;
  void main() { vD = position; gl_Position = (projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0)).xyww; }`;
export function behind(sky: THREE.Mesh) { sky.renderOrder = 1; sky.frustumCulled = false; return sky; }

export function backdrop() {
  return new THREE.ShaderMaterial({
    depthWrite: false, uniforms: { ...U }, vertexShader: DOME_VERT,
    fragmentShader: /* glsl */ `varying vec3 vD; ${ENV} void main() { gl_FragColor = vec4(env(normalize(vD)), 1.0); }`,
  });
}

/** Additive cones in front of headlights. */
export function beam(packed = false) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, ...(packed ? screened : added), uniforms: { ...U },
    vertexShader: /* glsl */ `attribute vec3 aFx; varying float vA; varying vec3 vN, vV; varying float vE;
      void main() {
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vec3 b = w.xyz;
        vA = uv.y; vE = aFx.y;
        vN = normalize(mat3(instanceMatrix) * normal); vV = normalize(b - cameraPosition);
        gl_Position = projectionMatrix * viewMatrix * vec4(b, 1.0);
      }`,
    fragmentShader: /* glsl */ `varying float vA, vE; varying vec3 vN, vV; uniform float uHalo; ${PACK}
      void main() {
        float rim = pow(abs(dot(normalize(vN), vV)), 1.5);
        vec3 c = vec3(1.0, 0.95, 0.86) * vE * uHalo * 0.16 * rim * vA * vA;
        gl_FragColor = vec4(${packed ? "pack(c)" : "c"}, 1.0);
      }`,
  });
}

/** Round glints that stay visible through the haze. */
export function flare(packed = false) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, ...(packed ? screened : added), uniforms: { ...U },
    vertexShader: /* glsl */ `attribute vec3 aFx; varying vec2 vUv; varying vec3 vFx; varying float vD;
      void main() {
        vec4 v = viewMatrix * vec4(instanceMatrix[3].xyz, 1.0);
        vD = -v.z; v.xyz *= 0.985; // in front of the lamp it belongs to
        v.xy += position.xy * length(instanceMatrix[0].xyz) * (1.0 + vD * 0.006);
        vUv = uv * 2.0 - 1.0; vFx = aFx; gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: /* glsl */ `varying vec2 vUv; varying vec3 vFx; varying float vD; uniform vec3 uAccent; uniform float uHalo; ${PACK}
      void main() {
        float r = length(vUv), g = pow(max(0.0, 1.0 - r), 3.0) + 0.25 * smoothstep(0.16, 0.05, r);
        vec3 c = mix(vec3(1.0, 0.95, 0.88), uAccent, vFx.x) * g * vFx.y * uHalo * exp(-vD * 0.006);
        gl_FragColor = vec4(${packed ? "pack(c)" : "c"}, 1.0);
      }`,
  });
}

/** Ash in the air, drawn out by speed. */
export function ash() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...U },
    vertexShader: /* glsl */ `attribute vec4 aSeed; uniform float uS, uTime, uStreak; varying float vA; ${BEND}
      void main() {
        vec3 p = position;
        p.z = mod(p.z + uS * (0.8 + 0.4 * aSeed.x), 110.0) - 100.0;
        p.x += sin(uTime * 0.7 + aSeed.y * 40.0) * 0.6; p.y += cos(uTime * 0.5 + aSeed.z * 40.0) * 0.6;
        p.z -= aSeed.w * uStreak;
        vA = (1.0 - aSeed.w * 0.8) * smoothstep(-100.0, -60.0, p.z) * (0.2 + aSeed.x);
        gl_Position = projectionMatrix * viewMatrix * vec4(bend(p), 1.0);
      }`,
    fragmentShader: /* glsl */ `varying float vA; uniform vec3 uGlow; void main() { gl_FragColor = vec4(uGlow * vA * 0.35, 1.0); }`,
  });
}
