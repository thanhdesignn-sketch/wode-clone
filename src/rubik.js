// Rubik 3D scene — vanilla three.js.
// Studio reflections: a small "lightformer" scene (softboxes + strip lights) is
// baked once into a PMREM environment map, so the clearcoat tiles reflect real
// highlights. The key softbox sits top-right to match the sun ray in the
// background photo.
import {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, Color, PlaneGeometry,
  MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, DirectionalLight,
  HemisphereLight, PMREMGenerator, BufferAttribute, CanvasTexture, Vector3, Matrix4,
  SRGBColorSpace, NeutralToneMapping, DoubleSide, MathUtils,
} from 'three';
import { createSunBeam } from './sunbeam.js';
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
  g.clearGroups();
  return g;
}

// One shader patch for the cube material:
//  • live tile colours (uniform palette indexed per tile) → random colour swaps
//  • "breathing light wave": a soft band travelling from the sun corner
//    (top-right) to bottom-left, in a frame that follows the cube's placement
//    but NOT its rotation
//  • a moving glossy streak: the reflection of a long strip light. It lives in
//    reflection space, so it slides across every tile like a real softbox
//    reflection as the strip (or the cube) moves.
const TILE_COUNT = 54;
function patchMaterial(material, uniforms) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aTile;
        attribute float aTileId;
        uniform vec3 uTileCol[${TILE_COUNT}];
        uniform vec3 uCenter;
        uniform float uScale;
        varying float vTile;
        varying vec3 vTileCol;
        varying vec3 vWaveP;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vWaveP = ((modelMatrix * vec4(transformed, 1.0)).xyz - uCenter) / max(uScale, 1e-4);
        vTile = aTile;
        vTileCol = uTileCol[int(aTileId + 0.5)];`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uFront;
        uniform float uAmp;
        uniform vec3 uBarN;
        uniform float uStreak;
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
      .replace('#include <opaque_fragment>', `
        {
          vec3 Vv = normalize(vViewPosition);
          vec3 Rr = reflect(-Vv, normalize(normal));
          float dBar = dot(Rr, uBarN);
          float streak = exp(-dBar * dBar * 90.0) * smoothstep(-0.35, 0.45, Rr.z);
          outgoingLight += vec3(1.0, 0.95, 0.86) * streak * uStreak * (0.55 + 0.45 * vTile);
        }
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'wode-rubik-v2';
}

const easeInOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;

function makeShadowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 63);
  g.addColorStop(0, 'rgba(40,32,24,0.9)');
  g.addColorStop(0.35, 'rgba(60,50,40,0.55)');
  g.addColorStop(0.7, 'rgba(100,88,75,0.18)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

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
    uBarN: { value: new Vector3(0, 0, 1) }, uStreak: { value: 0 },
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

  // ---- Glossy streak: reflection of a long strip light that sweeps across ----
  // The strip is a great circle in reflection space containing a fixed
  // diagonal direction D and a direction Q that slides left↔right.
  const STRIP_D = new Vector3(-0.55, 1, 0.1).normalize();
  const stripQ = new Vector3();
  const streak = { cur: 0.6, amp: 0 };
  function updateStreak(dt) {
    const target = fx.sweep + (reduced ? 0 : Math.sin(time * 0.55) * 0.22);
    streak.cur = damp(streak.cur, target, reduced ? 20 : 3.2, dt);
    stripQ.set(streak.cur, 0.18, 1).normalize();
    uniforms.uBarN.value.crossVectors(STRIP_D, stripQ).normalize();
    streak.amp = damp(streak.amp, fx.intro > 0.5 ? 0.85 : 0, 2, dt);
    uniforms.uStreak.value = streak.amp * (tier === 'high' ? 1 : 0.8);
  }

  // ---- Sun beam from the window (top-right) onto the cube, with dust --------
  const beam = createSunBeam({ dust: tier === 'high' ? (isMobile ? 34 : 70) : 0, reduced });
  scene.add(beam.object);

  // ---- Extra layers (e.g. the Work card ring) share this scene/camera -------
  const layers = [];

  // Soft contact shadow — a camera-facing ellipse below the cube
  const shadowTex = makeShadowTexture();
  const shadow = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0 }));
  shadow.renderOrder = -1;
  scene.add(shadow);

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
  const cur = { x: 0, y: 0, size: 0, rx: 0.38, ry: 0.68, rz: -0.14, shadow: 0 };
  const tgt = { x: 0, y: 0, size: 0, rx: 0.38, ry: 0.68, rz: -0.14, shadow: 0, mode: 'alternating' };
  let first = true;
  const fx = { pop: 1, intro: 0, scrollSpin: 0, tiltX: 0, tiltY: 0, freeze: false, waveFront: null, sweep: 0.6, beam: 1 };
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
    cur.shadow = damp(cur.shadow, tgt.shadow, 6, dt);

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
    root.rotation.set(cur.rx + fx.tiltX, cur.ry + fx.tiltY + fx.scrollSpin, cur.rz);
    root.visible = s > 0.002;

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
    } else {
      turn.pause -= dt;
      if (turn.pause <= 0) {
        if (turn.queue > 0) { turn.queue--; startTurn('tumble', true); }
        else startTurn(mode);
      }
    }

    // shadow
    const shOpacity = cur.shadow * fx.intro;
    shadow.visible = shOpacity > 0.01;
    if (shadow.visible) {
      shadow.position.set(wx, wy - sizeW * 0.62, -1.5 * s);
      shadow.scale.set(sizeW * 0.95, sizeW * 0.2, 1);
      shadow.material.opacity = shOpacity;
    }

    updateTiles(dt);
    updateStreak(dt);
    beam.update({
      dt, time, upp, W, H, camZ: CAM_Z, dpr,
      x: wx, y: wy, size: sizeW * fx.pop * Math.min(1, fx.intro), visible: root.visible,
      strength: Math.min(1, fx.intro) * fx.beam,
    });
    for (const layer of layers) layer.update({ dt, time, upp, W, H, camera, cube: { x: cur.x, y: cur.y, size: cur.size } });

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
