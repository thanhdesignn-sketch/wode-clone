// WORK ring — project cards on a tilted, curved carousel around the Rubik.
// The cards live in the cube's own WebGL scene, so depth does the layering:
// front cards pass in front of the cube, back cards sit behind it. Like a
// real cylinder seen from slightly above: the near half faces out (convex),
// the far half shows its inner face (concave), the sides turn edge-on, and
// the far cards stay sharp, only smaller with depth and a touch of haze.
import {
  Group, Mesh, PlaneGeometry, MeshBasicMaterial, TextureLoader, CanvasTexture,
  SRGBColorSpace, Raycaster, Vector2, DoubleSide, Color, Matrix4, Quaternion, Vector3, Euler,
} from 'three';

const N = 8;                 // slots on the ring
const STEP = (Math.PI * 2) / N;
const ASPECT = 1.2;          // card width / height
const WALL = new Color('#e7ddd2');

const _m = new Matrix4(), _shear = new Matrix4(), _q = new Quaternion(), _e = new Euler(), _p = new Vector3(), _s = new Vector3();

const smooth = (t) => t * t * (3 - 2 * t);
const smoothstep = (a, b, v) => smooth(Math.min(1, Math.max(0, (v - a) / (b - a))));
const damp = (a, b, l, dt) => a + (b - a) * (1 - Math.exp(-l * dt));

// A flat sheet cut into thin columns: the vertex shader bends it.
function cardGeometry() {
  return new PlaneGeometry(1, 1 / ASPECT, 40, 1);
}

// Physical bend, all in card units (x in -0.5..0.5, z toward the viewer):
//  • uBend: the card follows the ring — convex on the near side (edges fall
//    away), concave on the far side where you look at the ring's inner face.
//  • uFlex: signed paper flex from the card's own spring. It deepens the curve
//    and curls the trailing edge back and in, like a print swept through air.
//  • uPersp: a stronger, card-local perspective (view units) so curved edges
//    and turned cards foreshorten like a close-up lens, without touching the
//    camera the Rubik uses.
function patchCard(mat, u) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uBend, uFlex, uPersp;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float bx = position.x;
        float trail = smoothstep(0.12, -0.5, bx * sign(uFlex)); // 1 at the trailing edge
        float fl = abs(uFlex);
        transformed.z += -uBend * bx * bx - fl * (0.42 * bx * bx + 0.2 * trail * trail);
        transformed.x -= uFlex * 0.05 * trail * trail;`)
      .replace('#include <project_vertex>', `
        vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
        vec4 mvCenter = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float dz = mvPosition.z - mvCenter.z;
        mvPosition.xy = mvCenter.xy + (mvPosition.xy - mvCenter.xy) * (uPersp / max(uPersp - dz, uPersp * 0.3));
        gl_Position = projectionMatrix * mvPosition;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uBlurMap;
        uniform float uBlur, uFade, uHover;
        uniform vec3 uWall;`)
      .replace('#include <map_fragment>', `
        vec4 sharpC = texture2D(map, vMapUv);
        vec4 blurC = texture2D(uBlurMap, vMapUv);
        vec4 texC = mix(sharpC, blurC, uBlur);
        texC.rgb = mix(texC.rgb, uWall, uFade);
        diffuseColor *= texC;
        // rounded corners + a hairline of light along the edge
        vec2 q = (vMapUv - 0.5) * vec2(${ASPECT.toFixed(2)}, 1.0);
        vec2 h = vec2(${(ASPECT / 2).toFixed(2)}, 0.5);
        float r = 0.075;
        vec2 kq = abs(q) - (h - r);
        float d = length(max(kq, 0.0)) + min(max(kq.x, kq.y), 0.0) - r;
        float fw = max(fwidth(d) * 1.2, 1e-4);
        float inside = 1.0 - smoothstep(-fw, fw, d);
        float rim = smoothstep(-0.016, -0.002, d) * inside;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), rim * (0.55 + 0.3 * uHover) * (1.0 - uBlur * 0.6));
        diffuseColor.a *= inside;
        if (diffuseColor.a < 0.02) discard;`);
  };
  mat.customProgramCacheKey = () => 'wode-ring-card';
}

/** Soft copy of an image for the out-of-focus back cards. */
function blurCopy(img) {
  const small = document.createElement('canvas');
  small.width = 36; small.height = 30;
  const sctx = small.getContext('2d');
  sctx.drawImage(img, 0, 0, small.width, small.height);
  const c = document.createElement('canvas');
  c.width = 144; c.height = 120;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, 0, 0, c.width, c.height);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** Fallback face when a project has no usable image: brand gradient + title. */
function titleCard(title) {
  const c = document.createElement('canvas');
  c.width = 600; c.height = 500;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 600, 500);
  g.addColorStop(0, '#f7cb95'); g.addColorStop(0.55, '#f98822'); g.addColorStop(1, '#f25c2a');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 600, 500);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 38px "Montserrat Alternates", sans-serif';
  const words = String(title || '').split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > 500 && line) { lines.push(line); line = w; } else line = test;
  }
  if (line) lines.push(line);
  lines.slice(-4).forEach((l, i, arr) => ctx.fillText(l, 48, 500 - 56 - (arr.length - 1 - i) * 46));
  return c;
}

export function createRing({ stage, anchor, mobile = false, reduced = false, onSelect }) {
  const object = new Group();
  const tilt = new Group();
  object.add(tilt);
  object.visible = false;

  const geo = cardGeometry();
  const loader = new TextureLoader();
  loader.setCrossOrigin('anonymous');
  const cache = new Map(); // url → { tex, blur }

  const blank = new CanvasTexture(titleCard(''));
  blank.colorSpace = SRGBColorSpace;

  const cards = [];
  for (let k = 0; k < N; k++) {
    const u = {
      uBlurMap: { value: blank }, uBlur: { value: 0 }, uFade: { value: 0 }, uHover: { value: 0 }, uWall: { value: WALL },
      uBend: { value: 0 }, uFlex: { value: 0 }, uPersp: { value: 1 },
    };
    const mat = new MeshBasicMaterial({ map: blank, transparent: true, side: DoubleSide, toneMapped: false });
    patchCard(mat, u);
    const mesh = new Mesh(geo, mat);
    mesh.matrixAutoUpdate = false; // composed by hand each frame (TRS × shear)
    mesh.userData.k = k;
    tilt.add(mesh);
    // a/av: this card's own ring angle and speed (it trails `rot`, see update)
    cards.push({ mesh, u, item: null, appear: 0, hover: 0, flex: 0, flexV: 0, a: 0, av: 0 });
  }

  function texturesFor(item) {
    const key = item.image || 'title:' + item.title;
    if (cache.has(key)) return Promise.resolve(cache.get(key));
    const viaCanvas = () => {
      const canvas = titleCard(item.title);
      const tex = new CanvasTexture(canvas);
      tex.colorSpace = SRGBColorSpace;
      const entry = { tex, blur: blurCopy(canvas) };
      cache.set(key, entry);
      return entry;
    };
    if (!item.image) return Promise.resolve(viaCanvas());
    return new Promise((resolve) => {
      loader.load(item.image, (tex) => {
        tex.colorSpace = SRGBColorSpace;
        tex.anisotropy = 4;
        const entry = { tex, blur: blurCopy(tex.image) };
        cache.set(key, entry);
        resolve(entry);
      }, undefined, () => resolve(viaCanvas()));
    });
  }

  // ---- state ----------------------------------------------------------------
  let items = [];
  // rot: what is drawn; rotV: its angular speed (rad/s). Free, rot rides a
  // light spring to rotTarget (keeps the speed of a fling, settles with a
  // small overshoot); dragged, it trails the finger by a few ms of smoothing.
  let rot = 0, rotTarget = 0, rotV = 0;
  let dragging = false, lastX = 0, moved = 0, downAt = 0, sx = 0, sy = 0, axis = null;
  let idle = 0;
  let hovered = -1;
  let grab = -1; // the card the finger holds: it leads, the others trail
  let pxR = 1; // last layout: ring radius in px (for drag scaling)
  // desktop: a front PAIR flanks the cube (slots at ±STEP/2, like the mock);
  // phone: one hero card sits dead-centre under the cube.
  const phase = mobile ? 0 : 0.5;
  const frontCos = mobile ? 0.85 : 0.55;
  const ray = new Raycaster();
  const ndc = new Vector2();
  let cam = null, lastW = 1, lastH = 1;

  async function setItems(list, dir = 1) {
    items = list;
    const token = {};
    setItems.token = token;
    // collapse current cards, then swap faces and bloom back in
    cards.forEach((c) => { c.target = 0; });
    if (!list.length) return;
    const slots = cards.map((_, k) => list[k % list.length]);
    const entries = await Promise.all(slots.map(texturesFor));
    if (setItems.token !== token) return;
    const swap = () => {
      cards.forEach((c, k) => {
        c.item = slots[k];
        c.mesh.material.map = entries[k].tex;
        c.u.uBlurMap.value = entries[k].blur;
        c.target = 1;
        c.delay = reduced ? 0 : 0.05 * ((k + N) % N);
      });
      rotTarget += reduced ? 0 : dir * STEP * 2;
    };
    // wait for the collapse when cards were showing
    const wasShowing = cards.some((c) => c.appear > 0.05);
    if (wasShowing && !reduced) setTimeout(() => { if (setItems.token === token) swap(); }, 260);
    else swap();
  }

  function bringToFront(k) {
    const phi = rotTarget + (k + phase) * STEP;
    const wrapped = Math.atan2(Math.sin(phi), Math.cos(phi));
    // phone: straight to the centre; desktop: the nearer of the front pair
    rotTarget -= mobile ? wrapped : wrapped - (STEP / 2) * Math.sign(wrapped || 1);
    idle = 0;
  }

  // arrival flourish: the cards fold away and bloom back in, front ones
  // first, while the ring swings a quarter turn into place
  let lastBloom = -1e9;
  function bloom() {
    const now = performance.now();
    if (reduced || now - lastBloom < 1500) return;
    lastBloom = now;
    cards.forEach((c, k) => {
      if (!(c.target > 0)) return;
      const phi = rot + (k + phase) * STEP;
      const away = Math.abs(Math.atan2(Math.sin(phi), Math.cos(phi))) / Math.PI; // 0 front … 1 back
      c.appear = 0;
      c.delay = 0.08 + away * 0.38;
    });
    rot -= STEP * 2;
    cards.forEach((c) => { c.a -= STEP * 2; }); // (hidden jump: the trail moves with it)
    idle = 0;
  }

  function pick(clientX, clientY) {
    if (!cam || !object.visible) return -1;
    ndc.set((clientX / lastW) * 2 - 1, -(clientY / lastH) * 2 + 1);
    ray.setFromCamera(ndc, cam);
    const hits = ray.intersectObjects(cards.filter((c) => c.appear > 0.5).map((c) => c.mesh), false);
    return hits.length ? hits[0].object.userData.k : -1;
  }

  // ---- input (pointer events on the DOM stage; the canvas ignores pointers) --
  const settle = (proj = rot) => { rotTarget = Math.round(proj / STEP) * STEP; };
  stage.addEventListener('pointerdown', (e) => {
    if (!items.length || e.button > 0) return;
    dragging = true; moved = 0; lastX = sx = e.clientX; sy = e.clientY; downAt = performance.now();
    // a mouse always turns the ring; a finger first shows which way it goes
    axis = e.pointerType === 'mouse' ? 'x' : null;
    rotTarget = rot;
    grab = pick(e.clientX, e.clientY);
    stage.setPointerCapture?.(e.pointerId);
  });
  stage.addEventListener('pointermove', (e) => {
    if (dragging) {
      if (!axis && Math.hypot(e.clientX - sx, e.clientY - sy) > 6) {
        axis = Math.abs(e.clientX - sx) >= Math.abs(e.clientY - sy) ? 'x' : 'y';
        if (axis === 'y') { dragging = false; settle(); return; } // a page swipe, not a spin
      }
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      moved += Math.abs(dx);
      rotTarget += (dx / Math.max(pxR, 1)) * 1.1;
      idle = 0;
    } else if (e.pointerType === 'mouse') {
      const k = pick(e.clientX, e.clientY);
      if (k !== hovered) {
        hovered = k;
        stage.style.cursor = k >= 0 ? 'pointer' : '';
        onSelect?.(k >= 0 ? cards[k].item : null, { hover: true });
      }
    }
  });
  const release = (e) => {
    if (!dragging) return;
    dragging = false;
    const quick = performance.now() - downAt < 350;
    if (moved < 6 && quick) {
      const k = pick(e.clientX, e.clientY);
      if (k >= 0) {
        const c = cards[k];
        const front = Math.cos(rot + (k + phase) * STEP) > frontCos;
        if (front) onSelect?.(c.item, { activate: true, pointerType: e.pointerType });
        else { bringToFront(k); onSelect?.(c.item, { hover: false }); }
      }
      return;
    }
    // fling: coast on the release speed (friction ≈ 0.3 s), then the spring
    // lands on the card nearest to where it would have stopped
    const v = Math.max(-8, Math.min(8, rotV));
    settle(rot + v * 0.3);
  };
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', () => { if (dragging) { dragging = false; settle(rot + rotV * 0.15); } });
  stage.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse' && hovered >= 0) { hovered = -1; stage.style.cursor = ''; onSelect?.(null, { hover: true }); }
  });

  // ---- per frame ------------------------------------------------------------
  function update({ dt, upp, W, H, camera, cube }) {
    cam = camera; lastW = W; lastH = H;
    const sr = stage.getBoundingClientRect();
    const ar = anchor.getBoundingClientRect();
    const onScreen = sr.right > -40 && sr.left < W + 40 && sr.bottom > -40 && sr.top < H + 40;
    const anyCard = cards.some((c) => c.appear > 0.001 || c.target > 0);
    object.visible = onScreen && anyCard;
    if (!object.visible) return;

    // autoplay: one quiet step every few seconds while nobody touches it
    if (!dragging && !reduced) {
      idle += dt;
      if (idle > 4.2) { idle = 0; rotTarget += STEP; grab = -1; }
    }
    if (reduced) { rot = damp(rot, rotTarget, 30, dt); rotV = 0; }
    else if (dragging) {
      const prev = rot;
      rot = damp(rot, rotTarget, 26, dt); // a few ms behind the finger: no stutter from uneven touch events
      rotV = damp(rotV, (rot - prev) / Math.max(dt, 1e-3), 30, dt);
    } else {
      // spring: k 58, damping ratio 0.74 → ~3% overshoot, settles in ~0.7 s
      const K = 58, C = 2 * 0.74 * Math.sqrt(K);
      for (let t = Math.min(dt, 0.1); t > 1e-5; t -= 1 / 120) {
        const h = Math.min(1 / 120, t);
        rotV += (K * (rotTarget - rot) - C * rotV) * h;
        rot += rotV * h;
      }
    }

    // Layout is solved in screen pixels, then lifted to its real depth with
    // the perspective undone: the composition stays exactly like the mock
    // (flat, poster-like spacing) while depth still layers cards vs the cube.
    const cx = ar.left + ar.width / 2, cy = ar.top + ar.height / 2;
    const P = Math.max(cube.size, ar.width); // cube box in px
    const camZ = camera.position.z;
    // dropF/dropB: how far the near/far half sits below/above the cube (the
    // ring is seen from above, the far half rises so it peeks over the cube);
    // roll: the whole ring leans, left side low, right side high
    let cardPx, Rx, off, dropF, dropB, zd, roll;
    if (mobile) {
      cardPx = Math.min(sr.width * 0.58, P * 1.5);
      Rx = sr.width * 0.74;
      off = P * 0.2; dropF = P * 0.56; dropB = P * 0.86; zd = P * 0.64; roll = 0.07;
    } else {
      cardPx = Math.min(P * 0.84, W * 0.235);
      Rx = Math.min(P * 1.12, W * 0.33);
      off = P * 0.12; dropF = P * 0.2; dropB = P * 0.6; zd = P * 0.64; roll = 0.11;
    }
    pxR = Rx;
    object.position.set(0, 0, 0);

    // Drag trail: every card has its own angle on a spring to the ring's.
    // The held card (or the front one) is stiff and sticks to the finger;
    // the farther round the ring, the softer the spring, so the cards trail
    // behind like beads on an elastic string, then catch up with ~5% overshoot.
    let lead = grab;
    if (lead < 0) { let best = -2; cards.forEach((c, k) => { const v = Math.cos(rot + (k + phase) * STEP); if (v > best) { best = v; lead = k; } }); }
    cards.forEach((c, k) => {
      if (reduced || !(c.appear > 0.001)) { c.a = rot; c.av = rotV; return; }
      const d = Math.min((k - lead + N) % N, (lead - k + N) % N); // 0 … N/2
      const w = 30 / (1 + d), z = 0.7;
      for (let t = Math.min(dt, 0.1); t > 1e-5; t -= 1 / 120) {
        const h = Math.min(1 / 120, t);
        c.av += (w * w * (rot - c.a) - 2 * z * w * c.av) * h;
        c.a += c.av * h;
      }
    });
    tilt.rotation.set(0, 0, 0);

    cards.forEach((c, k) => {
      const tgt = c.target ?? 0;
      if (c.delay > 0 && tgt > c.appear) c.delay -= dt;
      else c.appear = damp(c.appear, tgt, tgt > c.appear ? 5.5 : 12, dt);
      c.hover = damp(c.hover, k === hovered ? 1 : 0, 10, dt);
      const phi = c.a + (k + phase) * STEP;
      const s = Math.sin(phi), co = Math.cos(phi);
      const a = smooth(Math.min(1, Math.max(0, c.appear)));
      c.mesh.visible = a > 0.01;
      const grow = 0.7 + 0.3 * a;
      // spread the sides a little wider than a true ellipse (like the mock)
      const drop = co > 0 ? dropF : dropB;
      // and a hint of real perspective: the far half draws in toward the
      // middle, so near and far cards on the same side don't stack up
      const xPx = (cx - W / 2) + Rx * s * (1 + 0.3 * s * s) / (1 - 0.2 * co) * grow;
      const yPx = (H / 2 - cy) - (off + drop * co - roll * Rx * s) * grow
        + cardPx * (0.04 * Math.sin(k * 2.39 + 1) + 0.05 * c.hover); // a little height jitter per card
      const z = zd * co * grow * upp;
      const k2 = (camZ - z) / camZ; // undo perspective at this depth
      // turn: tangent to the ring. Near half faces out, far half shows its
      // inner face; both meet edge-on at the sides, so the swap never shows.
      const yaw = Math.atan(s / (Math.abs(co) < 1e-4 ? 1e-4 : co));
      // a vertical shear (edges stay upright) lets the card follow the slope
      // of the tilted ring on screen
      const slope = (drop * s + roll * Rx * co) / (Rx * (1 + 0.9 * s * s));
      const sh = Math.max(-0.3, Math.min(0.3, 0.55 * Math.sign(co) * slope));
      const depthS = 0.52 + 0.48 * (co + 1) * 0.5; // far cards about half size
      const sc = cardPx * upp * k2 * depthS * (0.6 + 0.4 * a) * (1 + 0.035 * c.hover);
      // paper flex: each card's own underdamped spring chases the speed it is
      // swept across the screen (near side and far side move opposite ways);
      // slightly different stiffness per card keeps the wobble organic
      if (reduced) { c.flex = 0; c.flexV = 0; }
      else {
        const want = Math.max(-1, Math.min(1, c.av * co * 0.17)); // its own speed: trailing cards flex as they catch up
        const kf = 150 + 9 * k, cf = 2 * 0.4 * Math.sqrt(kf), h = Math.min(dt, 1 / 30);
        c.flexV += (kf * (want - c.flex) - cf * c.flexV) * h;
        c.flex += c.flexV * h;
      }
      // constant curvature, like a sheet on a cylinder: convex outside, concave inside
      c.u.uBend.value = 0.42 * Math.max(-1, Math.min(1, co / 0.2));
      c.u.uFlex.value = c.flex;
      c.u.uPersp.value = sc * 2.7;
      _p.set(xPx * upp * k2, yPx * upp * k2, z);
      _q.setFromEuler(_e.set(0, yaw - 0.12 * c.flex, 0));
      _s.set(sc, sc, sc);
      _shear.set(1, 0, 0, 0, sh, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
      c.mesh.matrix.compose(_p, _q, _s).multiply(_shear);
      const back = smoothstep(0.3, -0.8, co);
      c.u.uBlur.value = back * 0.1;   // far cards stay sharp: depth comes from size and haze
      c.u.uFade.value = back * 0.2;
      c.u.uHover.value = c.hover;
      c.mesh.material.opacity = a;
    });
  }

  return {
    object, update, setItems, bringToFront, bloom,
    get items() { return items; },
    clearHover() { hovered = -1; },
  };
}
