// Rubik 3D scene — vanilla three.js.
// Studio reflections: a small "lightformer" scene (softboxes + strip lights) is
// baked once into a PMREM environment map, so the clearcoat tiles reflect real
// highlights. The key softbox sits top-right to match the sun ray in the
// background photo.
import {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, Color, PlaneGeometry,
  MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, DirectionalLight,
  HemisphereLight, PMREMGenerator, BufferAttribute, Vector3, Matrix3, Matrix4, Quaternion,
  SRGBColorSpace, NeutralToneMapping, DoubleSide, MathUtils,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const TILE_COLORS = ['#ffb62f', '#f98822', '#f7cb95'];
const INNER_COLOR = '#ead8c7';
const CAM_Z = 9.8;
const FOV = 36;
// Projected height of the cube (rotated ~3/4 view) in cube units; used to map
// an anchor box in CSS pixels to a world scale.
const CUBE_SPAN = 4.6;

const easeBackOut = (t, s = 1.25) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2);
const damp = (a, b, lambda, dt) => MathUtils.lerp(a, b, 1 - Math.exp(-lambda * dt));

function buildEnvironment(renderer) {
  const pmrem = new PMREMGenerator(renderer);
  const env = new Scene();
  env.background = new Color('#5f544b'); // warm, dim studio → reflections keep contrast
  const plane = new PlaneGeometry(1, 1);
  const light = (hex, intensity, w, h, pos, look = [0, 0, 0]) => {
    const mat = new MeshBasicMaterial({ color: new Color(hex).multiplyScalar(intensity), side: DoubleSide });
    const m = new Mesh(plane, mat);
    m.scale.set(w, h, 1);
    m.position.set(...pos);
    m.lookAt(...look);
    env.add(m);
  };
  light('#fff1dc', 11, 3.2, 3.2, [7, 7, 6]);    // key softbox — top right, warm (the sun)
  light('#ffffff', 8, 16, 0.7, [0, 8.5, 1.5]);   // overhead strip → crisp line on top faces
  light('#f6f1ea', 3.4, 3, 8, [-8, 1, 4]);       // soft fill from the left
  light('#ffe2c2', 5, 9, 1.2, [3, 2.5, -8]);     // rim from behind
  light('#e9d2b6', 1.3, 26, 26, [0, -7, 0]);     // warm floor bounce (cream floor)
  light('#ffffff', 6, 0.6, 7, [-4, 3, 8]);       // thin vertical strip → glint on front faces
  const rt = pmrem.fromScene(env, 0.03);
  pmrem.dispose();
  plane.dispose();
  return rt.texture;
}

function makeCubieGeometry(base, faceColors, faceIds) {
  // RoundedBoxGeometry keeps BoxGeometry's 6 groups (+x,-x,+y,-y,+z,-z):
  // bake one colour per face into vertex colours → one draw call per cubie.
  // Coloured tiles also get an id: their live colour comes from a uniform
  // palette so tiles can swap colours without touching the geometry.
  const g = base.clone();
  const count = g.attributes.position.count;
  const colors = new Float32Array(count * 3);
  const tile = new Float32Array(count);
  const ids = new Float32Array(count);
  const index = g.index ? g.index.array : null; // RoundedBoxGeometry is non-indexed
  const tmp = new Color();
  g.groups.forEach((grp, fi) => {
    const hex = faceColors[grp.materialIndex ?? fi];
    tmp.set(hex);
    const isTile = hex !== INNER_COLOR ? 1 : 0;
    const id = faceIds[grp.materialIndex ?? fi];
    for (let i = grp.start; i < grp.start + grp.count; i++) {
      const v = index ? index[i] : i;
      colors[v * 3] = tmp.r; colors[v * 3 + 1] = tmp.g; colors[v * 3 + 2] = tmp.b;
      tile[v] = isTile;
      ids[v] = id;
    }
  });
  g.setAttribute('color', new BufferAttribute(colors, 3));
  g.setAttribute('aTile', new BufferAttribute(tile, 1));
  g.setAttribute('aTileId', new BufferAttribute(ids, 1));
  // one random (amount, phase) per cubie for the exploded-view pulse
  const amt = 0.45 + Math.random() * 0.55, ph = Math.random();
  const rnd = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) { rnd[i * 2] = amt; rnd[i * 2 + 1] = ph; }
  g.setAttribute('aRnd', new BufferAttribute(rnd, 2));
  g.clearGroups();
  return g;
}

// One shader patch for the cube material:
//  • live tile colours (uniform palette indexed per tile) → random colour swaps
//  • "breathing light wave": a soft band travelling from the sun corner
//    (top-right) to bottom-left, in a frame that follows the cube's placement
//    but NOT its rotation
const TILE_COUNT = 54;
function patchMaterial(material, uniforms) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aTile;
        attribute float aTileId;
        attribute vec2 aRnd;
        uniform float uSpread, uTime, uBreath, uBeatT, uBeatP, uBeatA;
        float lobe(float x, float rise, float fall) { float w = x < 0.0 ? rise : fall; return exp(-(x * x) / (w * w)); }
        uniform vec3 uTileCol[${TILE_COUNT}];
        uniform vec3 uCenter;
        uniform float uScale;
        uniform vec3 uOff;   // this piece's physics offset (cube units, world axes)
        uniform mat3 uTumR;  // and its tumble about its own centre
        varying float vTile;
        varying vec3 vTileCol;
        varying vec3 vWaveP;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        // Per-piece motion, all along the piece's own direction from the cube
        // centre (world space) plus a swell around its own centre:
        //  • breathing at rest: each piece swells ±6% and drifts out a touch on
        //    its own 3 s phase (gaps open as it swells, so pieces never touch)
        //  • heartbeat (preloader): lub-dub travelling out from the centre piece
        //  • exploded view while travelling: random amount, quicker pulse
        {
          vec3 dirW = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz - uCenter;
          float len = length(dirW);
          float sc = max(uScale, 1e-4);
          vec3 nW = len > 1e-4 * sc ? dirW / len : vec3(0.0);
          float ph = aRnd.y * 6.2832;
          float br = sin(uTime * 2.0944 + ph) * uBreath;
          float bt = uBeatT - (len / sc) * 0.075;
          bt += bt < 0.0 ? uBeatP : 0.0;
          float hb = (lobe(bt - 0.1, 0.045, 0.11) + 0.58 * lobe(bt - 0.34, 0.045, 0.12)) * uBeatA;
          float ex = uSpread * aRnd.x * (0.68 + 0.32 * sin(uTime * 6.2 + ph));
          float push = ex + uBreath * 0.05 + 0.035 * br + 0.3 * hb;
          float grow = 1.0 + 0.06 * br + 0.12 * hb;
          vec4 mvC = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          // (the camera never rotates: view axes are world axes)
          mvPosition.xyz = mvC.xyz + uTumR * ((mvPosition.xyz - mvC.xyz) * grow) + (nW * push + uOff) * sc;
          gl_Position = projectionMatrix * mvPosition;
        }
        vWaveP = ((modelMatrix * vec4(transformed, 1.0)).xyz - uCenter) / max(uScale, 1e-4);
        vTile = aTile;
        vTileCol = uTileCol[int(aTileId + 0.5)];`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uFront;
        uniform float uAmp;
        varying float vTile;
        varying vec3 vTileCol;
        varying vec3 vWaveP;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, vTileCol, vTile);
        float waveS = dot(vWaveP, vec3(0.6623, 0.6623, 0.3502));
        float wavePulse = exp(-pow((waveS - uFront) / 0.9, 2.0)) * vTile * uAmp;
        diffuseColor.rgb *= 1.0 + wavePulse;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * wavePulse * 0.6;`)
;
  };
  material.customProgramCacheKey = () => 'wode-rubik-v6';
}

const easeInOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;

export function createRubik(canvas, opts = {}) {
  const reduced = !!opts.reducedMotion;
  const isMobile = !!opts.mobile;
  let tier = opts.tier || 'high';
  const maxDpr = Math.min(window.devicePixelRatio || 1, tier === 'high' ? 2 : 1.5);
  let dpr = maxDpr;

  const renderer = new WebGLRenderer({
    canvas, alpha: true, antialias: maxDpr < 2, powerPreference: 'high-performance', stencil: false,
  });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.setPixelRatio(dpr);

  const scene = new Scene();
  scene.environment = buildEnvironment(renderer);
  scene.environmentIntensity = 1.0;

  const camera = new PerspectiveCamera(FOV, 1, 0.1, 100);
  camera.position.set(0, 0, CAM_Z);

  // Direct light keeps the form readable; it comes from the same top-right sun.
  const key = new DirectionalLight('#fff1de', 2.4);
  key.position.set(6, 8, 6);
  scene.add(key);
  scene.add(new HemisphereLight('#fff6ea', '#c9ad90', 0.6));

  // ---- Cube hierarchy: root (placement) → tumble (idle/spin) → core + pivot
  const root = new Group();
  const tumble = new Group();
  const core = new Group();
  const pivot = new Group();
  tumble.add(core, pivot);
  root.add(tumble);
  scene.add(root);

  const segments = tier === 'high' ? (isMobile ? 4 : 5) : 3;
  const base = new RoundedBoxGeometry(0.975, 0.975, 0.975, segments, 0.11);
  const material = tier === 'high'
    ? new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.07, ior: 1.5, envMapIntensity: 0.95 })
    : new MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0, envMapIntensity: 1.05 });

  // ---- Live tile palette (54 tiles) ----------------------------------------
  const PALETTE = TILE_COLORS.map((h) => new Color(h));
  const tileCol = new Float32Array(TILE_COUNT * 3);
  const tiles = []; // { from, to, t, dur } per tile, colours as palette indices
  const writeTile = (i, c) => { tileCol[i * 3] = c.r; tileCol[i * 3 + 1] = c.g; tileCol[i * 3 + 2] = c.b; };

  const uniforms = {
    uFront: { value: -10 }, uAmp: { value: reduced ? 0 : 0.2 },
    uCenter: { value: new Vector3() }, uScale: { value: 1 },
    uTileCol: { value: tileCol },
    uOff: { value: new Vector3() }, uTumR: { value: new Matrix3() },
    uSpread: { value: 0 }, uTime: { value: 0 }, uBreath: { value: 0 }, uBeatT: { value: 0 }, uBeatP: { value: 1 }, uBeatA: { value: 0 },
  };
  const wave = uniforms;
  patchMaterial(material, uniforms);
  const BEAT = 2.4, SWEEP = 1.5; // one breath every 2.4 s, the light crosses in 1.5 s

  const pickIdx = () => (Math.random() * PALETTE.length) | 0;
  const pieces = [];
  let nextId = 0;
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
    if (!x && !y && !z) continue;
    const outward = [x === 1, x === -1, y === 1, y === -1, z === 1, z === -1];
    const ids = outward.map((o) => {
      if (!o) return 0;
      const id = nextId++;
      const c = pickIdx();
      tiles[id] = { from: c, to: c, t: 1, dur: 1 };
      writeTile(id, PALETTE[c]);
      return id;
    });
    const faces = outward.map((o) => (o ? TILE_COLORS[0] : INNER_COLOR));
    const mesh = new Mesh(makeCubieGeometry(base, faces, ids), material);
    mesh.position.set(x, y, z);
    core.add(mesh);
    pieces.push(mesh);
    // physics body: offset + velocity (cube units), tumble θ + spin ω (rad)
    const body = {
      off: new Vector3(), vel: new Vector3(), th: new Vector3(), om: new Vector3(),
      amt: 0.55 + Math.random() * 0.45, axis: new Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
      rank: Math.abs(x) + Math.abs(y) + Math.abs(z), // corners 3, edges 2, centres 1
      R: new Matrix3(),
    };
    mesh.userData.body = body;
    // one shared material: hand this piece's offset + tumble to the shader
    mesh.onBeforeRender = () => {
      uniforms.uOff.value.copy(body.off);
      uniforms.uTumR.value.copy(body.R);
      material.uniformsNeedUpdate = true;
    };
  }
  base.dispose();

  // Random colour swaps across the whole cube: a tile every ~0.28 s blends to
  // another tone over ~1 s, so a few are always shifting — lively, not noisy.
  const tmpCol = new Color();
  let swapClock = 0;
  function updateTiles(dt) {
    if (reduced) return;
    swapClock -= dt;
    if (swapClock <= 0) {
      swapClock = 0.22 + Math.random() * 0.14;
      for (let tries = 0; tries < 6; tries++) {
        const i = (Math.random() * TILE_COUNT) | 0;
        const tl = tiles[i];
        if (tl.t < 1) continue;
        let n = pickIdx();
        if (n === tl.to) n = (n + 1 + ((Math.random() * 2) | 0)) % PALETTE.length;
        tl.from = tl.to; tl.to = n; tl.t = 0; tl.dur = 0.85 + Math.random() * 0.5;
        break;
      }
    }
    for (let i = 0; i < TILE_COUNT; i++) {
      const tl = tiles[i];
      if (tl.t >= 1) continue;
      tl.t = Math.min(1, tl.t + dt / tl.dur);
      tmpCol.copy(PALETTE[tl.from]).lerp(PALETTE[tl.to], easeInOutSine(tl.t));
      writeTile(i, tmpCol);
    }
  }

  // ---- Extra layers (e.g. the Work card ring) share this scene/camera -------
  const layers = [];

  // ---- Layer turns ---------------------------------------------------------
  const AX = { x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0), z: new Vector3(0, 0, 1) };
  const turn = { active: false, t: 0, dur: 0.95, axis: 'y', dir: 1, pieces: [], pause: 1.6, toggle: false, queue: 0 };
  const snapMatrix = new Matrix4();

  function startTurn(mode, fast = false) {
    let axis = 'y', layer = 1;
    if (mode === 'alternating') { layer = turn.toggle ? 0 : 1; turn.toggle = !turn.toggle; }
    else { axis = ['x', 'y', 'z'][(Math.random() * 3) | 0]; layer = [-1, 0, 1][(Math.random() * 3) | 0]; }
    pivot.rotation.set(0, 0, 0);
    pivot.updateMatrixWorld(true);
    const sel = pieces.filter((p) => Math.round(p.position[axis]) === layer);
    sel.forEach((p) => pivot.attach(p));
    turn.active = true; turn.t = 0; turn.axis = axis; turn.pieces = sel;
    turn.dir = Math.random() > 0.5 ? 1 : -1;
    turn.dur = fast ? 0.42 : reduced ? 1.6 : 0.95;
  }
  function endTurn() {
    pivot.setRotationFromAxisAngle(AX[turn.axis], turn.dir * Math.PI / 2);
    pivot.updateMatrixWorld(true);
    turn.pieces.forEach((p) => {
      core.attach(p);
      p.position.set(Math.round(p.position.x), Math.round(p.position.y), Math.round(p.position.z));
      snapMatrix.makeRotationFromQuaternion(p.quaternion);
      const e = snapMatrix.elements;
      for (const i of [0, 1, 2, 4, 5, 6, 8, 9, 10]) e[i] = Math.round(e[i]);
      p.quaternion.setFromRotationMatrix(snapMatrix);
    });
    pivot.rotation.set(0, 0, 0);
    turn.active = false; turn.pieces = [];
    turn.pause = turn.queue > 0 ? 0.05 : reduced ? 3.5 : 1.5;
  }

  // ---- Placement state (screen space in CSS px) -----------------------------
  let W = 1, H = 1, upp = 1; // world units per CSS px at z = 0
  const cur = { x: 0, y: 0, size: 0, rx: 0.38, ry: 0.68, rz: -0.14, spread: 0 };
  const tgt = { x: 0, y: 0, size: 0, rx: 0.38, ry: 0.68, rz: -0.14, mode: 'alternating' };
  let first = true;
  // noTurns: no layer twists (the preloader's heartbeat); solo: draw the cube
  // alone (other layers, like the work cards, stay hidden)
  const fx = { pop: 1, intro: 0, open: 0, breath: 1, beat: null, noTurns: false, solo: false, scrollSpin: 0, scrollSpinX: 0, bank: 0, tiltX: 0, tiltY: 0, freeze: false, waveFront: null };
  let yawStep = 0;

  function resize() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    if (w === W && h === H) return;
    W = w; H = h;
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    upp = (2 * CAM_Z * Math.tan(MathUtils.degToRad(FOV / 2))) / H;
  }
  resize();

  // ---- Adaptive quality -----------------------------------------------------
  let acc = 0, frames = 0, warm = 0, downgrades = 0;
  function watchPerf(dt) {
    warm += dt;
    if (warm < 2.5 || downgrades > 3) return;
    acc += dt; frames++;
    if (frames >= 90) {
      const avg = acc / frames;
      if (avg > 1 / 48 && dpr > 1) {
        dpr = Math.max(1, dpr - 0.35);
        renderer.setPixelRatio(dpr);
        renderer.setSize(W, H, false);
        downgrades++;
      }
      acc = 0; frames = 0;
    }
  }

  // ---- Piece physics -------------------------------------------------------
  // While the cube travels between sections its pieces come loose: each one
  // has inertia (it lags when the cube speeds up, flies on when it brakes), a
  // little gravity, air drag, an outward drift and its own tumble. Swipe hard
  // and they fly further. On arrival a spring pulls them home, corners first,
  // then edges, then centres, with a small overshoot as each one clicks in.
  const _home = new Vector3(), _f = new Vector3(), _q = new Quaternion(), _m4 = new Matrix4();
  const prevPos = new Vector3(), prevVel = new Vector3(), cubeAcc = new Vector3();
  let calm = 10, physFirst = true, lastWant = 0;
  const MAXOFF = 1.0; // cube units ≈ one piece width
  function stepPieces(dt, wx, wy, s, want) {
    if (reduced || s < 1e-4) return;
    if (physFirst || dt <= 0) { prevPos.set(wx, wy, 0); prevVel.set(0, 0, 0); physFirst = false; if (dt <= 0) return; }
    // the cube's own velocity / acceleration, in cube units
    const vx = (wx - prevPos.x) / dt / s, vy = (wy - prevPos.y) / dt / s;
    prevPos.set(wx, wy, 0);
    const ax = (vx - prevVel.x) / dt, ay = (vy - prevVel.y) / dt;
    prevVel.set(vx, vy, 0);
    cubeAcc.x = damp(cubeAcc.x, Math.max(-60, Math.min(60, ax)), 18, dt);
    cubeAcc.y = damp(cubeAcc.y, Math.max(-60, Math.min(60, ay)), 18, dt);
    const speed = Math.min(1, Math.hypot(vx, vy) / 6);
    const loose = want;
    const rise = Math.max(0, want - lastWant) / dt; lastWant = want; // take-off: kick them loose
    calm = loose > 0.12 ? 0 : calm + dt;
    root.updateMatrixWorld();
    const h = Math.min(dt, 1 / 30);
    for (const p of pieces) {
      const b = p.userData.body;
      p.getWorldPosition(_home);
      _home.x -= wx; _home.y -= wy; _home.normalize();
      // loose: weak spring toward an opened-up spot; home: staggered stiff spring
      const homing = calm > (3 - b.rank) * 0.07;
      const k = homing ? 95 : 38, c = 2 * (homing ? 0.52 : 0.5) * Math.sqrt(k);
      const open = homing ? 0 : loose * b.amt * (0.5 + 0.35 * speed);
      _f.copy(_home).multiplyScalar(open).sub(b.off).multiplyScalar(k);
      _f.addScaledVector(b.vel, -c);
      if (!homing) {
        _f.x -= cubeAcc.x * 0.05 * b.amt; _f.y -= cubeAcc.y * 0.05 * b.amt; // inertia
        _f.y -= 2.2 * loose;                                         // gravity
        _f.addScaledVector(_home, 9 * speed * loose * b.amt);       // swiped hard: flung out
        b.vel.addScaledVector(_home, Math.min(rise, 8) * 0.35 * b.amt * h);
      }
      b.vel.addScaledVector(_f, h);
      b.off.addScaledVector(b.vel, h);
      const L = b.off.length();
      if (L > MAXOFF) { b.off.multiplyScalar(MAXOFF / L); b.vel.multiplyScalar(0.6); }
      // tumble: spun up while loose, sprung square again at home
      const kt = homing ? 120 : 22, ct = 2 * (homing ? 0.55 : 0.6) * Math.sqrt(kt);
      _f.copy(b.th).multiplyScalar(-kt).addScaledVector(b.om, -ct);
      if (!homing) _f.addScaledVector(b.axis, (9 + 14 * speed) * loose * b.amt);
      b.om.addScaledVector(_f, h);
      b.th.addScaledVector(b.om, h);
      const ang = b.th.length();
      if (ang > 1e-4) b.R.setFromMatrix4(_m4.makeRotationFromQuaternion(_q.setFromAxisAngle(_f.copy(b.th).divideScalar(ang), ang)));
      else b.R.identity();
    }
  }

  let time = 0;
  function update(dt) {
    dt = Math.min(dt, 1 / 20);
    if (fx.freeze) dt = 0;
    time += dt;

    // placement: desktop eases toward the target; mobile (exact) follows the
    // scroll 1:1 — the target is already a smooth function of scroll there.
    if (first && tgt.size > 0) { Object.assign(cur, { x: tgt.x, y: tgt.y, size: tgt.size, rx: tgt.rx, ry: tgt.ry, rz: tgt.rz }); first = false; }
    if (tgt.exact) {
      cur.x = tgt.x; cur.y = tgt.y; cur.size = tgt.size;
    } else {
      const L = reduced ? 14 : 7.5;
      cur.x = damp(cur.x, tgt.x, L, dt);
      cur.y = damp(cur.y, tgt.y, L, dt);
      cur.size = damp(cur.size, tgt.size, L, dt);
    }
    cur.rx = damp(cur.rx, tgt.rx, 5, dt);
    cur.ry = damp(cur.ry, tgt.ry, 5, dt);
    cur.rz = damp(cur.rz, tgt.rz, 5, dt);
    // exploded view while travelling: quick to open, soft to close on arrival
    const want = reduced ? 0 : Math.min(1, tgt.swoop || 0);
    cur.spread = damp(cur.spread, want, want > cur.spread ? 9 : 3.6, dt);
    uniforms.uSpread.value = (reduced ? 0 : fx.open) * 0.34; // fx.open: preloader hand-over / tap burst
    uniforms.uTime.value = time;
    uniforms.uBreath.value = reduced ? 0 : fx.breath;
    // fx.beat = { t, period, amp }: the preloader drives the heartbeat
    uniforms.uBeatA.value = reduced || !fx.beat ? 0 : fx.beat.amp;
    if (fx.beat) { uniforms.uBeatT.value = fx.beat.t; uniforms.uBeatP.value = fx.beat.period; }

    const wx = (cur.x - W / 2) * upp;
    const wy = (H / 2 - cur.y) * upp;
    const sizeW = cur.size * upp;
    const beatT = (time % BEAT) / SWEEP;
    const sweep = beatT <= 1 ? easeInOutSine(beatT) : -1;
    wave.uFront.value = fx.waveFront ?? (sweep >= 0 ? 3.1 - 6.2 * sweep : -10);
    const breath = reduced || sweep < 0 ? 1 : 1 + 0.01 * Math.sin(Math.PI * sweep);
    const s = (sizeW / CUBE_SPAN) * fx.pop * fx.intro * breath;
    root.position.set(wx, wy, 0);
    root.scale.setScalar(Math.max(s, 0.0001));
    wave.uCenter.value.set(wx, wy, 0);
    wave.uScale.value = s;
    root.rotation.set(cur.rx + fx.tiltX + fx.scrollSpinX, cur.ry + fx.tiltY + fx.scrollSpin, cur.rz + fx.bank);
    root.visible = s > 0.002;
    stepPieces(dt, wx, wy, s, want);

    // idle motion
    const mode = tgt.mode;
    if (mode === 'alternating') {
      tumble.rotation.x = damp(tumble.rotation.x, 0, 2.5, dt);
      tumble.rotation.z = damp(tumble.rotation.z, Math.sin(time) * 0.05, 2.5, dt);
      tumble.rotation.y = damp(tumble.rotation.y, yawStep, 2.5, dt);
      tumble.position.y = Math.sin(time * 1.4) * 0.05;
    } else if (!reduced) {
      tumble.rotation.x += dt * 0.18;
      tumble.rotation.y += dt * 0.24;
      tumble.rotation.z += dt * 0.08;
      tumble.position.y = Math.sin(time * 1.2) * 0.05;
    }

    // layer turns
    if (turn.active) {
      turn.t += dt / turn.dur;
      if (turn.t >= 1) endTurn();
      else pivot.setRotationFromAxisAngle(AX[turn.axis], turn.dir * easeBackOut(turn.t) * Math.PI / 2);
    } else if (fx.noTurns) {
      turn.pause = Math.max(turn.pause, 0.9); // first twist a beat after it lifts
    } else {
      turn.pause -= dt;
      if (turn.pause <= 0) {
        if (turn.queue > 0) { turn.queue--; startTurn('tumble', true); }
        else startTurn(mode);
      }
    }

    updateTiles(dt);
    for (const layer of layers) {
      if (fx.solo) { if (layer.object) layer.object.visible = false; continue; }
      layer.update({ dt, time, upp, W, H, camera, cube: { x: cur.x, y: cur.y, size: cur.size } });
    }

    watchPerf(dt);
    renderer.render(scene, camera);
  }

  let lastMode = 'alternating';
  return {
    update,
    resize,
    setTarget(t) {
      Object.assign(tgt, t);
      if (t.mode && t.mode !== lastMode) {
        if (t.mode === 'alternating') {
          // re-align to a clean quarter turn so the cube faces front again
          const r = tumble.rotation;
          const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
          r.x = wrap(r.x); r.y = wrap(r.y); r.z = wrap(r.z);
          yawStep = Math.round(r.y / (Math.PI / 2)) * (Math.PI / 2);
        }
        lastMode = t.mode;
      }
    },
    fx,
    /** Tap/click: a quick flourish of spin + 3 snappy turns */
    burst(gsap) {
      if (reduced) { turn.queue = Math.max(turn.queue, 1); return; }
      turn.queue = 3;
      if (!turn.active) turn.pause = 0;
      // spin the whole cube once around Y, applied incrementally so it composes
      // with whatever idle motion is running
      const o = { v: 0 }; let prev = 0;
      gsap.to(o, {
        v: Math.PI * 2, duration: 1.4, ease: 'expo.out',
        onUpdate: () => {
          const d = o.v - prev; prev = o.v;
          if (lastMode === 'alternating') yawStep += d; else tumble.rotation.y += d;
        },
      });
      gsap.fromTo(fx, { pop: 0.88 }, { pop: 1, duration: 1.1, ease: 'elastic.out(1, 0.45)', overwrite: false });
    },
    nudgeYaw(dir = 1) { yawStep += dir * Math.PI / 2; },
    get dpr() { return dpr; },
    get tier() { return tier; },
    scene, camera, renderer,
    addLayer(layer) { layers.push(layer); if (layer.object) scene.add(layer.object); },
    /** Compile every shader up front (the preloader waits for this). */
    warm() {
      update(0);
      return renderer.compileAsync ? renderer.compileAsync(scene, camera).catch(() => {}) : Promise.resolve();
    },
    dispose() { renderer.dispose(); },
  };
}
