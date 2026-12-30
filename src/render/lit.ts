import * as THREE from "three";
import type { Hero } from "./hero";
import type { Pool } from "./pool";
import { LITE } from "./quality";
import { BEND, bend, LIGHTS, U } from "./shader";

/** What is lit by the sky, on top of U: the sun, its shadow, which way the sky's up is. */
export const SKY = {
  uSun: { value: new THREE.Vector3(0.4, 0.6, -0.7) }, // towards it
  uSunCol: { value: new THREE.Color(1, 1, 1) },
  uSky: { value: new THREE.Matrix3() }, // from the shaft to the sky's own frame
  uShadowM: { value: new THREE.Matrix4() },
  uShadowT: { value: null as THREE.Texture | null },
  uNight: { value: 0 },
};

export const VERT_LIT = /* glsl */ `
attribute vec3 aM; // metres a picture covers, how metallic, kind
attribute vec4 aC; // colour, texture layer
#ifdef USE_INSTANCING
attribute vec4 aFx; // seed, lamps on, brightness, how far along the track
#else
uniform vec3 uFx;
#endif
#ifdef PARTS // one mesh of many parts, each moved by itself: which part a corner belongs to, and where the parts are
attribute float aPart; uniform vec4 uPart[PARTS * 3]; uniform vec3 uPartFx[PARTS];
#endif
varying vec3 vP, vN, vL, vLN, vM, vFx; varying vec4 vC; varying float vFar;
invariant gl_Position; // drawn twice, for depth and for colour: both times to the same place, to the last bit
${BEND}
void main() {
  mat4 m = modelMatrix;
  vec3 fx;
#ifdef USE_INSTANCING
  m = m * instanceMatrix; fx = aFx.xyz; vFar = aFx.w;
#if defined(TRACK) && !defined(CURVED)
  vFar -= position.z * sign(instanceMatrix[2].z); // a carriage is long: each part of it knows how far along the track it is, whichever way it faces
#endif
#else
  fx = uFx; vFar = 0.0;
#endif
#ifdef PARTS
  int part = int(aPart + 0.5);
  m = transpose(mat4(uPart[part * 3], uPart[part * 3 + 1], uPart[part * 3 + 2], vec4(0.0, 0.0, 0.0, 1.0)));
  fx = uPartFx[part];
#endif
  vec4 w = m * vec4(position, 1.0);
  vP = w.xyz;
  vN = normalize(mat3(m) * normal);
#ifdef CURVED
  vFar = -vP.z;
  vP = bend(vP, vN);
#endif
  vL = position * length(m[1].xyz);
  vLN = normal; vM = aM; vFx = fx; vC = aC;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`;

/** The start of every sunlit fragment shader. */
export const LIT = /* glsl */ `
precision highp float;
#define TAPS ${LITE ? 5 : 10}
uniform float uTime, uS, uFog, uWavePower, uNight;
uniform vec3 uFeet, uUp, uAccent, uGlow; uniform vec4 uWave;
uniform vec4 uLPos[${LIGHTS}], uLDir[${LIGHTS}], uLBall[${LIGHTS}]; uniform vec3 uLCol[${LIGHTS}]; uniform int uLCount;
uniform vec3 uSun, uSunCol; uniform mat3 uSky; uniform mat4 uShadowM; uniform highp sampler2D uShadowT;
varying vec3 vP, vN, vL, vLN, vM, vFx; varying vec4 vC; varying float vFar;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void dissolve() { // whatever gets between the camera and the runner
  if (vP.z > 0.7 && dot(vP - uFeet, uUp) > 0.9) {
    vec3 chest = uFeet + uUp, line = cameraPosition - chest;
    float off = length(vP - chest - line * clamp(dot(vP - chest, line) / dot(line, line), 0.0, 1.0));
    if (ign(gl_FragCoord.xy + 5.588 * floor(fract(uTime) * 60.0)) > smoothstep(1.3, 3.2, off)) discard;
  }
}
const vec2 SPIRAL[TAPS] = vec2[TAPS](${Array.from({ length: LITE ? 5 : 10 }, (_, i) => { const r = Math.sqrt((i + 0.5) / (LITE ? 5 : 10)); return `vec2(${(Math.cos(i * 2.4) * r).toFixed(6)}, ${(Math.sin(i * 2.4) * r).toFixed(6)})`; }).join(", ")});
float sunlight(vec3 n, float soft) { // 1 in the sun, 0 in the shade
  vec3 c = (uShadowM * vec4(vP + n * 0.07 + uSun * 0.05, 1.0)).xyz * 0.5 + 0.5;
  float edge = max(abs(c.x - 0.5), abs(c.y - 0.5));
  if (edge > 0.499 || c.z > 0.999) return 1.0;
#ifdef CUT_SUN
  return step(c.z - 0.0007, texture2D(uShadowT, c.xy).r);
#endif
  float a = ign(gl_FragCoord.xy) * 6.2832, sum = 0.0; vec2 t = vec2(cos(a), sin(a)) * soft; // the looks go round in a spiral, turned by a chance angle for every pixel
  for (int i = 0; i < TAPS; i++) { vec2 e = SPIRAL[i]; sum += step(c.z - 0.0007, texture2D(uShadowT, c.xy + vec2(e.x * t.x - e.y * t.y, e.y * t.x + e.x * t.y)).r); }
  return mix(sum / float(TAPS), 1.0, smoothstep(0.42, 0.499, edge));
}
float footprint() { // the runner's own shadow shows where gravity will put them down
  vec3 q = vP - uFeet; float along = dot(q, uUp);
  if (along > 0.25) return 0.0;
  return smoothstep(1.15, 0.15, length(q - uUp * along)) * exp(along * 0.12);
}
float wavefront() {
  if (uWavePower <= 0.0) return 0.0; // no wave is on its way most of the time
  float wv = length(vP - uWave.xyz) - uWave.w;
  return (exp(-abs(wv) * 0.35) + 0.25 * exp(min(wv, 0.0) * 0.06) * step(wv, 0.0)) * uWavePower;
}`;

const SIZE = LITE ? 1024 : 2048;

/** The sun's view of the stretch around the runner, drawn as depth only. */
export class Shadow {
  private target: THREE.WebGLRenderTarget;
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 420);
  private rigid = this.flat(false);
  private curved = this.flat(true);
  private figure: THREE.ShaderMaterial | null = null;

  constructor() {
    const depthTexture = new THREE.DepthTexture(SIZE, SIZE, THREE.UnsignedIntType);
    this.target = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthTexture });
    SKY.uShadowT.value = depthTexture;
  }

  private flat(curved: boolean, defines: Record<string, number> = {}, more: Record<string, THREE.IUniform> = {}) {
    return new THREE.ShaderMaterial({
      defines: { ...(curved ? { CURVED: 1 } : {}), ...defines }, uniforms: { ...U, uFx: { value: new THREE.Vector3() }, ...more }, side: THREE.DoubleSide, colorWrite: false,
      vertexShader: VERT_LIT, fragmentShader: "void main() { gl_FragColor = vec4(1.0); }",
    });
  }

  render(gl: THREE.WebGLRenderer, scene: THREE.Scene, pools: Pool[], hero: Hero, others: THREE.Object3D[]) {
    const mid = bend(new THREE.Vector3(0, 0, -31)), cam = this.cam, sun = SKY.uSun.value;
    cam.position.copy(mid).addScaledVector(sun, 190);
    cam.up.set(0, 0, 1);
    cam.lookAt(mid);
    // just wide enough for the shaft from behind the camera to where haze takes over
    const across = 15, along = 50 * Math.sqrt(Math.max(0.05, 1 - sun.z * sun.z)) + 14 * Math.abs(sun.z);
    cam.left = -across - 3; cam.right = across + 3; cam.top = along; cam.bottom = -along;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    SKY.uShadowM.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);

    const kept: [THREE.Mesh, THREE.Material | THREE.Material[]][] = [], hidden: THREE.Object3D[] = [];
    const swap = (m: THREE.Mesh, to: THREE.Material) => { kept.push([m, m.material]); m.material = to; };
    for (const p of pools) {
      if (p.casts) { if (p.count) { swap(p.mesh, p.curved ? this.curved : this.rigid); p.mesh.visible = true; } }
      else if (p.mesh.visible) { p.mesh.visible = false; hidden.push(p.mesh); }
    }
    for (const o of others) if (o.visible) { o.visible = false; hidden.push(o); }
    swap(hero.mesh, this.figure ??= this.flat(false, { PARTS: hero.palette.uPartFx.value.length / 3 }, hero.palette));
    gl.autoClear = true;
    gl.setRenderTarget(this.target);
    gl.render(scene, cam);
    for (const [m, mat] of kept) m.material = mat;
    for (const o of hidden) o.visible = true;
    for (const p of pools) if (p.unseen) p.mesh.visible = false;
  }
}
