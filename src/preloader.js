// Preloader. With WebGL (ghost mode) a faint 3×3 outline holds the spot while
// the 3D modules load; once the shaders are warm the real Rubik pops in on the
// same spot (main.js draws it) and beats like a heart: its pieces burst out and
// close, rippling from the centre, a little faster as loading nears the end.
// At 100% the cube breathes in, blooms big at the centre of the screen, then
// flies into the hero's slot and snaps shut as the background fades.
// Without WebGL (or with reduced motion) the flat 2D face does the same dance:
// its tiles beat, a row or column twists between beats, and at 100% it blooms
// and gathers into the slot where the cube appears.
// The counter follows the real loading work: fonts, images, the 3D modules and
// the shader warm-up.

const COLORS = ['#ffb62f', '#f98822', '#f7cb95'];
const WEIGHTS = { html: 8, fonts: 17, load: 25, modules: 20, warm: 30 };
const MIN_TIME = 1.1;   // s — never flash by, even from cache
const MAX_TIME = 9;     // s — never hold the page hostage
const HOLD_3D = 1.6;    // s — once the 3D cube is in, let it beat a while before 100%

export function createPreloader({ gsap, reduced, ghost = false }) {
  const root = document.getElementById('preloader');
  if (!root) return null;
  const face = root.querySelector('.pl-face');
  const tiles = [...face.children];
  const num = root.querySelector('.pl-num');
  const meta = root.querySelector('.pl-meta');
  const html = document.documentElement;
  html.classList.add('pl-lock');
  if (ghost) root.classList.add('is-ghost');
  let adopted = false, hold = 0;

  // ---- colours + twisting ---------------------------------------------------
  const start = [1, 0, 2, 0, 1, 0, 2, 1, 0];
  tiles.forEach((t, i) => t.style.setProperty('--c', COLORS[start[i]]));
  const cell = () => tiles[0].offsetWidth + parseFloat(getComputedStyle(face).columnGap || 0);

  let twisting = !reduced && !ghost;
  let lastLine = -1;
  function twist() {
    if (!twisting || twist.busy) return;
    twist.busy = true;
    const row = Math.random() < 0.5;
    let line = Math.floor(Math.random() * 3);
    if (line + (row ? 0 : 3) === lastLine) line = (line + 1) % 3;
    lastLine = line + (row ? 0 : 3);
    const dir = Math.random() < 0.5 ? 1 : -1;
    const idx = [0, 1, 2].map((j) => (row ? line * 3 + j : j * 3 + line));
    const c = cell();
    const depth = -1.5 * c; // the turning axis runs through the cube's centre
    const axis = row ? 'rotationY' : 'rotationX';
    const tl = twist.tl = gsap.timeline({ onComplete: () => { twist.busy = false; } });
    idx.forEach((i, j) => {
      const t = tiles[i];
      const off = (1 - j) * c; // from this tile to the slab's centre line
      const half = t.offsetWidth / 2;
      const origin = row ? `${half + off}px ${half}px ${depth}px` : `${half}px ${half + off}px ${depth}px`;
      const next = COLORS[Math.floor(Math.random() * COLORS.length)];
      gsap.set(t, { transformOrigin: origin });
      tl.to(t, { [axis]: 90 * dir * (row ? 1 : -1), duration: 0.17, ease: 'power2.in' }, 0)
        .add(() => t.style.setProperty('--c', next), 0.17)
        .fromTo(t, { [axis]: -90 * dir * (row ? 1 : -1) }, { [axis]: 0, duration: 0.25, ease: 'back.out(1.6)', immediateRender: false }, 0.17);
    });
  }
  let wobble = null;
  const startWobble = () => {
    wobble = gsap.fromTo(face, { rotationX: 14, rotationY: -18 }, {
      rotationX: 6, rotationY: 16, duration: 2.6, ease: 'sine.inOut', yoyo: true, repeat: -1,
    });
  };
  if (!reduced && !ghost) startWobble();

  // ---- heartbeat ------------------------------------------------------------
  // Each tile is pushed out from the centre (the gaps open), swells and rises
  // toward the viewer on every beat; the beat reaches the corners ~0.1 s after
  // the middle tile. Between beats a slow ripple keeps the face breathing.
  const grid = tiles.map((_, i) => {
    const cx = (i % 3) - 1, cy = Math.floor(i / 3) - 1;
    return { cx, cy, d: Math.hypot(cx, cy) };
  });
  tiles.forEach((t, i) => t.style.setProperty('--d', grid[i].d.toFixed(2))); // ghost ripple delay
  const set = tiles.map((t) => ({
    x: gsap.quickSetter(t, 'x', 'px'), y: gsap.quickSetter(t, 'y', 'px'),
    z: gsap.quickSetter(t, 'z', 'px'), s: gsap.quickSetter(t, 'scale'),
  }));
  const countEl = root.querySelector('.pl-count');
  const setCount = gsap.quickSetter(countEl, 'scale');
  const lobe = (x, rise, fall) => Math.exp(-((x / (x < 0 ? rise : fall)) ** 2));
  // lub-dub: a strong beat, a softer echo 0.24 s later, then rest
  const heart = (t) => lobe(t - 0.1, 0.045, 0.11) + 0.58 * lobe(t - 0.34, 0.045, 0.12);
  // the beat clock, shared with the 3D cube in ghost mode (amp fades it in/out)
  const pulse = { t: 0, period: 1.12, amp: 0 };
  let beating = !reduced, beatT = 0, beats = 0, clock = 0;
  const beat = (_, dtMs) => {
    if (!beating) return;
    const dt = Math.min(dtMs, 50) / 1000;
    clock += dt;
    const period = 1.12 - 0.3 * Math.min(1, shown / 100); // the pulse quickens near the end
    beatT += dt;
    if (beatT >= period) { beatT -= period; beats++; }
    pulse.t = beatT; pulse.period = period;
    setCount(1 + 0.04 * heart(beatT));
    if (ghost) return; // the 3D cube beats instead
    // twist a slab in the quiet between every other beat
    if (beats % 2 === 1 && beatT > 0.48 && twist.last !== beats) { twist.last = beats; twist(); }
    const c = cell();
    tiles.forEach((t, i) => {
      const g = grid[i];
      let tt = beatT - g.d * 0.075;
      if (tt < 0) tt += period;
      const e = heart(tt);
      const drift = Math.sin(clock * 2.3 - g.d * 1.4) * 0.5 + 0.5; // slow breathing ripple
      set[i].x(g.cx * c * 0.2 * e);
      set[i].y(g.cy * c * 0.2 * e);
      set[i].z(c * (0.36 * e + 0.08 * drift));
      set[i].s(1 + (g.d ? 0.1 : 0.16) * e);
    });
  };
  if (!reduced) gsap.ticker.add(beat);

  // ---- progress -------------------------------------------------------------
  let target = 0, shown = 0;
  const done = new Set();
  const t0 = performance.now();
  function mark(name) {
    if (done.has(name) || !(name in WEIGHTS)) return;
    done.add(name);
    target = Math.min(100, target + WEIGHTS[name]);
  }
  let resolveFinished;
  const finished = new Promise((r) => { resolveFinished = r; });
  const tick = (_, dtMs) => {
    const dt = Math.min(dtMs, 50) / 1000;
    const elapsed = (performance.now() - t0) / 1000;
    if (elapsed > MAX_TIME) target = 100;
    // ease toward the real progress, but cap the speed so 0→100 takes MIN_TIME
    // (and, once the 3D cube is in, so the rest takes HOLD_3D)
    const cap = (adopted ? hold : 100 / MIN_TIME) * dt;
    const gap = target - shown;
    shown = Math.min(target, shown + Math.min(cap, Math.max(gap * 6 * dt, 12 * dt)));
    const v = Math.floor(shown);
    if (num.textContent !== String(v)) {
      num.textContent = v;
      root.setAttribute('aria-valuenow', v);
    }
    if (shown >= 100) { gsap.ticker.remove(tick); resolveFinished(); }
  };
  gsap.ticker.add(tick);
  mark('html');
  (document.fonts?.ready || Promise.resolve()).then(() => mark('fonts'));
  if (document.readyState === 'complete') mark('load');
  else window.addEventListener('load', () => mark('load'), { once: true });

  // ---- ghost mode: hand over to the 3D cube -------------------------------
  /** The 3D cube is ready on the ghost face's spot: fade the outline out. */
  function adopt() {
    if (!ghost || adopted || shown >= 100) return false;
    adopted = true;
    hold = Math.max(1, 100 - shown) / HOLD_3D;
    html.classList.add('pl-3d'); // the cube's canvas rises above the preloader
    gsap.to(face, { autoAlpha: 0, scale: 0.9, duration: 0.45, ease: 'power2.out' });
    gsap.to(pulse, { amp: 1, duration: 0.7, ease: 'power1.inOut' });
    return true;
  }
  /** The 3D cube never made it in: bring the flat face to life instead. */
  function unghost() {
    if (!ghost || adopted) return;
    ghost = false;
    root.classList.remove('is-ghost');
    if (!reduced) { twisting = true; startWobble(); }
  }
  const fin = (onDone) => () => {
    root.remove();
    html.classList.remove('pl-lock', 'pl-3d');
    onDone?.();
  };

  // 3D exit: tween the placement main.js draws the cube from. `place` holds
  // x, y, size (px), open (piece spread) and k (0 → 1 blends into the slot
  // the flight puts the cube in, so it lands exactly there); `bloom` is the
  // size (px) it opens up to at the centre of the screen.
  function exit3d({ place, bloom, onStart, onBloom, onGather, onLand, onDone }) {
    beating = false;
    gsap.ticker.remove(beat);
    onStart?.();
    return gsap.timeline({ onComplete: fin(onDone) })
      .to(meta, { y: 18, autoAlpha: 0, duration: 0.4, ease: 'power2.in' }, 0)
      .to(pulse, { amp: 0, duration: 0.3, ease: 'power1.out' }, 0)
      // breathe in
      .to(place, { size: place.size * 0.86, duration: 0.26, ease: 'power2.inOut' }, 0)
      // bloom: big at the centre of the screen, pieces flying apart
      .add(() => onBloom?.(), 0.26)
      .to(place, { x: innerWidth / 2, y: innerHeight / 2, size: bloom, open: 1.1, duration: 0.6, ease: 'expo.out' }, 0.26)
      .to(root.querySelector('.pl-bg'), { autoAlpha: 0, duration: 0.8, ease: 'power2.inOut' }, 0.5)
      // gather into the hero's slot and snap shut on arrival
      .add(() => onGather?.(), 0.66)
      .to(place, { k: 1, duration: 0.74, ease: 'expo.inOut' }, 0.66)
      .to(place, { open: 0, duration: 0.62, ease: 'power3.in' }, 0.76)
      .add(() => onLand?.(), 1.38);
  }

  // ---- exit: breathe in, bloom open, gather into the hero's cube slot ------
  function exit({ target: slot, place, bloom, onStart, onBloom, onGather, onLand, onDone } = {}) {
    if (ghost && adopted && place && !reduced) return exit3d({ place, bloom, onStart, onBloom, onGather, onLand, onDone });
    unghost(); // (no-op unless the cube never came)
    twisting = false;
    beating = false;
    gsap.ticker.remove(beat);
    twist.tl?.kill(); // a slab may be mid-turn: square it up
    gsap.killTweensOf(tiles);
    gsap.set(tiles, { rotationX: 0, rotationY: 0, transformOrigin: '50% 50% 0px' });
    wobble?.kill();
    onStart?.();
    const done = fin(onDone);
    const fr = face.getBoundingClientRect();
    const tr = slot?.getBoundingClientRect();
    const usable = tr && tr.width > 4 && tr.bottom > 0 && tr.top < innerHeight && tr.right > 0 && tr.left < innerWidth;
    if (reduced || !usable) {
      onLand?.();
      return gsap.timeline({ onComplete: done })
        .to(meta, { autoAlpha: 0, duration: 0.3 }, 0)
        .to(root, { autoAlpha: 0, duration: 0.5 }, 0.1);
    }
    const c = cell();
    const scale = (tr.width * 0.62) / fr.width;
    const grow = (Math.min(innerWidth, innerHeight) * 0.7) / fr.width;
    const dx = tr.left + tr.width / 2 - (fr.left + fr.width / 2);
    const dy = tr.top + tr.height / 2 - (fr.top + fr.height / 2);
    const rnd = grid.map(() => [Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random()]);
    gsap.set(face, { z: 0 });
    return gsap.timeline({ onComplete: done })
      .to(meta, { y: 18, autoAlpha: 0, duration: 0.4, ease: 'power2.in' }, 0)
      // breathe in: the tiles huddle together
      .to(face, { rotationX: 0, rotationY: 0, scale: 0.9, duration: 0.26, ease: 'power2.inOut' }, 0)
      .to(tiles, { x: (i) => -grid[i].cx * c * 0.05, y: (i) => -grid[i].cy * c * 0.05, z: 0, scale: 0.92, duration: 0.26, ease: 'power2.inOut' }, 0)
      // bloom: the face opens up big, tiles fly apart and tumble a little
      .to(face, { scale: grow, rotationX: 10, rotationY: -12, duration: 0.55, ease: 'expo.out' }, 0.26)
      .to(tiles, {
        x: (i) => grid[i].cx * c * 0.55 + rnd[i][0] * c * 0.12,
        y: (i) => grid[i].cy * c * 0.55 + rnd[i][1] * c * 0.12,
        z: (i) => c * (0.4 + rnd[i][2] * 0.9),
        rotationZ: (i) => rnd[i][0] * 22, rotationX: (i) => rnd[i][1] * 26,
        scale: 1, duration: 0.55, ease: 'expo.out',
      }, 0.26)
      .to(root.querySelector('.pl-bg'), { autoAlpha: 0, duration: 0.8, ease: 'power2.inOut' }, 0.5)
      // gather into the cube's slot, still a little apart (the 3D cube takes
      // over opened up the same way and snaps shut)
      .to(face, { x: dx, y: dy, scale, rotationX: 24, rotationY: -30, rotationZ: -8, duration: 0.68, ease: 'expo.inOut' }, 0.62)
      .to(tiles, {
        x: (i) => grid[i].cx * c * 0.22, y: (i) => grid[i].cy * c * 0.22, z: 0,
        rotationZ: 0, rotationX: 0, duration: 0.68, ease: 'expo.inOut',
      }, 0.62)
      .add(() => onLand?.(), 1.08)
      .to(face, { autoAlpha: 0, scale: scale * 1.08, duration: 0.28, ease: 'power1.out' }, 1.14);
  }

  return {
    mark, finished, exit, adopt, unghost, pulse,
    get ghost() { return ghost; },
    get adopted() { return adopted; },
    /** Centre (viewport px) and untransformed width of the face */
    faceBox: () => {
      const r = face.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: face.offsetWidth };
    },
  };
}
