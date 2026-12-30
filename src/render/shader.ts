import * as THREE from "three";
import { VIEW } from "../sim/track";

export const LIGHTS = 8;

/**
 * Nothing is there all at once. What lies further along the track than `GONE[1]` is not drawn: the
 * track itself is not built beyond that. And
 * from `GONE[0]` on it is the sky behind it that shows more and more: so a house or a stretch of
 * track comes out of the air instead of being put there.
 */
export const GONE: [number, number] = [VIEW - 80, VIEW];
/** How much of a thing shows that far along the track. */
export function shown(far: number) { const k = Math.min(1, Math.max(0, (far - GONE[0]) / (GONE[1] - GONE[0]))); return 1 - k * k * (3 - 2 * k); }
/**
 * The track ends sooner than the town. At `END` stands the thing the music comes from, and the rails,
 * the fences and the trains come out of it: over the last `MELT` metres before it there is less and
 * less of them, and its light is on them; past it nothing of the track is drawn.
 */
export const END = GONE[0] + 12, MELT = 44;
/** How much of a thing on the track has come out of it that far along. */
export function emerged(far: number) { const k = Math.min(1, Math.max(0, (END - far) / MELT)); return k * k * (3 - 2 * k); }

/**
 * What the film does to the light, for a picture that is drawn straight to the screen (see \`PACK\`): one
 * over the picture's width and height, its exposure, a number that is another in every frame for the
 * grain; how red, how dim and how much of a flash the frame is; the colour of the flash.
 */
export const FILM = { uFilm: { value: new THREE.Vector4(1, 1, 1, 0) }, uMood: { value: new THREE.Vector4() }, uShine: { value: new THREE.Color() } };

/** Uniform objects shared by every material: set once a frame, seen by all. */
export const U = {
  ...FILM,
  uS: { value: 0 },
  uTime: { value: 0 },
  uBend: { value: new THREE.Vector2() },
  uTwist: { value: 0 },
  uTurn: { value: new THREE.Vector4(-1e3, 160, 1, 0) },
  uGlow: { value: new THREE.Color() },
  uAccent: { value: new THREE.Color() },
  uFog: { value: 1 / 145 },
  uFeet: { value: new THREE.Vector3() },
  uHeart: { value: new THREE.Vector4(0, 0, -1, 0) }, // which way the thing at the end of the track lies from the eye, and how wide it looks
  uUp: { value: new THREE.Vector3(0, 1, 0) },
  uWave: { value: new THREE.Vector4(0, 0, 0, 0) }, // centre, radius
  uWavePower: { value: 0 },
  uHalo: { value: 1 },
  uLPos: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector4()) }, // xyz, reach
  uLDir: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector4()) }, // xyz, 1 = spot
  uLCol: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector3()) },
  uLBall: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector4()) }, // a ball round all that a lamp lights: centre, radius squared
  uLCount: { value: 0 }, // how many of them are on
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

/** The film and its print: what light becomes on the screen. AgX, after Troy Sobotka; printed with more contrast, cold shadows and warm lights. */
export const DEVELOP = /* glsl */ `
vec3 develop(vec3 v) {
  v = mat3(0.842479062, 0.042328242, 0.042375655, 0.0784336, 0.878468636, 0.0784336, 0.079223745, 0.079166127, 0.879142974) * v;
  v = clamp((log2(max(v, 1e-6)) + 12.47393) / 16.5, 0.0, 1.0);
  vec3 a = v * v, b = a * a;
  v = 15.5 * b * a - 40.14 * b * v + 31.96 * b - 6.868 * a * v + 0.4298 * a + 0.1191 * v - 0.00232;
  v = pow(max(v, 0.0), vec3(1.22)); v = mix(vec3(dot(v, vec3(0.2126, 0.7152, 0.0722))), v, 1.36);
  v = clamp(mat3(1.196879, -0.052896852, -0.052971636, -0.098020881, 1.15190313, -0.09804345, -0.099029744, -0.098961177, 1.151073673) * v, 0.0, 1.0);
  float l = dot(v, vec3(0.3, 0.6, 0.1));
  v = mix(v, v * v * (3.0 - 2.0 * v), 0.45);
  return clamp(v * mix(vec3(0.86, 1.0, 1.16), vec3(1.07, 1.0, 0.9), smoothstep(0.08, 0.72, l)), 0.0, 1.0);
}`;

/**
 * Edges are averaged before the tone curve, and next to a sun or a lamp the average of light is all
 * light: the edge stays a stair. So everything is drawn squeezed below one and opened again by the
 * stage; light is added by `screened`, which cannot go past one.
 */
export const PACK = /* glsl */ `
#ifdef DIRECT
uniform vec4 uFilm, uMood; uniform vec3 uShine;
${DEVELOP}
vec3 pack(vec3 col) {
  vec2 c = gl_FragCoord.xy * uFilm.xy - 0.5; float r2 = dot(c, c);
  col = min(col, 30.0);
  col = mix(col, vec3(dot(col, vec3(0.3, 0.5, 0.2))) * vec3(1.5, 0.3, 0.2), uMood.x * (0.3 + 1.4 * r2));
  col *= (1.0 - 0.75 * r2) * (1.0 - uMood.y * 0.6);
#if DIRECT == 1
  col += uShine * uMood.z;
#endif
  col = develop(col * uFilm.z);
#if DIRECT == 1
  col += (fract(sin(dot(gl_FragCoord.xy + uFilm.w, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.045 * (1.0 - 0.6 * dot(col, vec3(0.3, 0.6, 0.1)));
#endif
  return col;
}
#else
vec3 pack(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b))); }
#endif
`;
export const UNPACK = /* glsl */ `vec3 unpack(vec3 c) { return c / max(1.0 - max(c.r, max(c.g, c.b)), 0.012); }`;
export const screened = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneMinusDstColorFactor, blendDst: THREE.OneFactor } as const;

/** A sky is drawn after everything solid and behind it, so only the part that shows is worked out. */
export const DOME_VERT = /* glsl */ `varying vec3 vD;
  void main() { vD = position; gl_Position = (projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0)).xyww; }`;
export function behind(sky: THREE.Mesh) { sky.renderOrder = 1e6; sky.frustumCulled = false; return sky; }

/** Cones of light in front of headlights. */
export const cone = () => new THREE.CylinderGeometry(0.75, 4.2, 26, 20, 1, true).rotateX(-Math.PI / 2).translate(0, 0, 13);
export function beam() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, ...screened, uniforms: { ...U },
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
        gl_FragColor = vec4(pack(c), 1.0);
      }`,
  });
}

/** Round glints that stay visible through the haze. */
export function flare() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, ...screened, uniforms: { ...U },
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
        gl_FragColor = vec4(pack(c), 1.0);
      }`,
  });
}
