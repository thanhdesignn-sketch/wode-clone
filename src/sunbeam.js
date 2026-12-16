// Sun beam: a soft shaft of light from the window (top-right of the screen,
// where the sun sits in the background photo) onto the Rubik, with a warm
// halo where it lands and a few dust motes drifting in the light.
// Everything is additive and lives just behind the cube, so the cube itself
// blocks the shaft and appears lit by it.
import {
  Group, Mesh, PlaneGeometry, ShaderMaterial, BufferGeometry, BufferAttribute, Points,
  CustomBlending, AddEquation, OneFactor, ZeroFactor,
} from 'three';

// Pure "add light" over whatever is under the canvas: rgb adds, alpha stays 0.
const additive = {
  transparent: true, depthWrite: false, toneMapped: false,
  blending: CustomBlending, blendEquation: AddEquation,
  blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
};

const BEAM_VS = /* glsl */`
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const BEAM_FS = /* glsl */`
  uniform float uTime, uW0, uHit, uI;
  varying vec2 vUv;
  void main() {
    float x = vUv.x;
    float y = vUv.y - 0.5;
    float hw = mix(uW0, 0.5, x);
    float edge = 1.0 - smoothstep(hw * 0.25, hw, abs(y));
    float along = smoothstep(0.0, 0.32, x) * (1.0 - smoothstep(uHit - 0.04, uHit + 0.22, x));
    float ray = 0.72 + 0.28 * sin((y / hw) * 7.0 + uTime * 0.35 + sin(x * 4.0 + uTime * 0.2) * 1.4);
    float a = edge * along * ray * uI;
    gl_FragColor = vec4(vec3(1.0, 0.92, 0.76) * a, 0.0);
  }
`;
const GLOW_FS = /* glsl */`
  uniform float uI;
  varying vec2 vUv;
  void main() {
    float d = length(vUv - 0.5) * 2.0;
    float a = pow(clamp(1.0 - d, 0.0, 1.0), 2.2) * uI;
    gl_FragColor = vec4(vec3(1.0, 0.9, 0.72) * a, 0.0);
  }
`;
const DUST_VS = /* glsl */`
  attribute vec4 aSeed;
  uniform float uTime, uW0, uHit, uPx;
  varying float vA;
  void main() {
    float x = fract(aSeed.x + uTime * (0.012 + aSeed.w * 0.02));
    float hw = mix(uW0, 0.5, x) * 0.85;
    float y = (aSeed.y - 0.5) * 2.0 * hw + sin(uTime * (0.4 + aSeed.z) + aSeed.x * 30.0) * 0.03;
    vec3 p = vec3(x, y, 0.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = (1.2 + aSeed.z * 2.6) * uPx;
    float along = smoothstep(0.08, 0.35, x) * (1.0 - smoothstep(uHit - 0.05, uHit + 0.12, x));
    vA = along * (0.35 + 0.65 * (0.5 + 0.5 * sin(uTime * (1.2 + aSeed.w * 2.0) + aSeed.y * 40.0)));
  }
`;
const DUST_FS = /* glsl */`
  uniform float uI;
  varying float vA;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = (1.0 - smoothstep(0.2, 1.0, d)) * vA * uI;
    gl_FragColor = vec4(vec3(1.0, 0.95, 0.85) * a, 0.0);
  }
`;

export function createSunBeam({ dust = 60, reduced = false } = {}) {
  const object = new Group();
  object.renderOrder = -2;

  // shaft: unit quad spanning x ∈ [0,1] (source → past the cube), y ∈ [-.5,.5]
  const shaftGeo = new PlaneGeometry(1, 1);
  shaftGeo.translate(0.5, 0, 0);
  const shaftU = { uTime: { value: 0 }, uW0: { value: 0.1 }, uHit: { value: 0.8 }, uI: { value: 0 } };
  const shaft = new Mesh(shaftGeo, new ShaderMaterial({ uniforms: shaftU, vertexShader: BEAM_VS, fragmentShader: BEAM_FS, ...additive }));
  shaft.renderOrder = -2;
  const axis = new Group(); // positioned at the source, rotated toward the cube, scaled (length, width)
  axis.add(shaft);
  object.add(axis);

  // halo where the light lands (behind the cube, nudged toward the sun)
  const glowU = { uI: { value: 0 } };
  const glow = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({ uniforms: glowU, vertexShader: BEAM_VS, fragmentShader: GLOW_FS, ...additive }));
  glow.renderOrder = -2;
  object.add(glow);

  // dust motes, in the shaft's local space
  let dustU = null;
  if (dust > 0) {
    const g = new BufferGeometry();
    const seeds = new Float32Array(dust * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    g.setAttribute('aSeed', new BufferAttribute(seeds, 4));
    g.setAttribute('position', new BufferAttribute(new Float32Array(dust * 3), 3));
    dustU = { uTime: { value: 0 }, uW0: shaftU.uW0, uHit: shaftU.uHit, uPx: { value: 1 }, uI: { value: 0 } };
    const pts = new Points(g, new ShaderMaterial({ uniforms: dustU, vertexShader: DUST_VS, fragmentShader: DUST_FS, ...additive }));
    pts.frustumCulled = false;
    pts.renderOrder = -2;
    axis.add(pts);
  }

  let t = 0;
  return {
    object,
    /**
     * ctx: x, y (cube centre, world, z = 0), size (cube span, world), W, H (CSS px),
     * upp (world units per px at z = 0), camZ, dpr, strength (0..1), visible.
     */
    update(ctx) {
      t += reduced ? 0 : ctx.dt;
      const on = ctx.visible && ctx.size > 0.05 && ctx.strength > 0.01;
      object.visible = on;
      if (!on) return;
      const z = -0.9 * ctx.size;                              // just behind the cube
      const k = ctx.upp * (ctx.camZ - z) / ctx.camZ;           // world per px at that depth
      const sx = (ctx.W * 0.56) * k, sy = (ctx.H * 0.62) * k;   // source: above the top-right corner
      const tx = ctx.x * ((ctx.camZ - z) / ctx.camZ), ty = ctx.y * ((ctx.camZ - z) / ctx.camZ);
      const dx = tx - sx, dy = ty - sy;
      const reach = Math.hypot(dx, dy);
      const len = reach + ctx.size * 0.9;
      axis.position.set(sx, sy, z);
      axis.rotation.set(0, 0, Math.atan2(dy, dx));
      axis.scale.set(len, ctx.size * 1.9, 1);
      shaftU.uHit.value = reach / len;
      shaftU.uW0.value = 0.07;
      shaftU.uTime.value = t;
      const s = ctx.strength;
      shaftU.uI.value = 0.2 * s * (reduced ? 1 : 0.94 + 0.06 * Math.sin(t * 0.7));

      // halo: centred a little up-right of the cube, toward the light
      const ux = -dx / reach, uy = -dy / reach;
      glow.position.set(tx + ux * ctx.size * 0.22, ty + uy * ctx.size * 0.22, z - 0.01);
      glow.scale.setScalar(ctx.size * 2.3);
      glowU.uI.value = 0.26 * s;

      if (dustU) {
        dustU.uTime.value = t;
        dustU.uPx.value = ctx.dpr || 1;
        dustU.uI.value = 0.9 * s;
      }
    },
  };
}
