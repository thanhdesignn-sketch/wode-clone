// Preloader — a flat 3×3 Rubik face with a pulse. Its tiles beat like a heart
// (a strong beat and a softer echo, rippling out from the centre tile, a
// little faster as loading nears the end) and now and then a row or column
// twists between beats. The counter follows the real loading work: fonts,
// images, the 3D modules and the shader warm-up. At 100% the face takes a
// breath, blooms open big, then gathers into the hero's cube slot, where the
// 3D Rubik takes over, still opened up, and snaps shut.

const COLORS = ['#ffb62f', '#f98822', '#f7cb95'];
const WEIGHTS = { html: 8, fonts: 17, load: 25, modules: 20, warm: 30 };
const MIN_TIME = 1.1;   // s — never flash by, even from cache
const MAX_TIME = 9;     // s — never hold the page hostage

export function createPreloader({ gsap, reduced }) {
  const root = document.getElementById('preloader');
  if (!root) return null;
  const face = root.querySelector('.pl-face');
  const tiles = [...face.children];
  const num = root.querySelector('.pl-num');
  const meta = root.querySelector('.pl-meta');
  const html = document.documentElement;
  html.classList.add('pl-lock');

  // ---- colours + twisting ---------------------------------------------------
  const start = [1, 0, 2, 0, 1, 0, 2, 1, 0];
  tiles.forEach((t, i) => t.style.setProperty('--c', COLORS[start[i]]));
  const cell = () => tiles[0].offsetWidth + parseFloat(getComputedStyle(face).columnGap || 0);

  let twisting = !reduced;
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
  const wobble = reduced ? null : gsap.fromTo(face, { rotationX: 14, rotationY: -18 }, {
    rotationX: 6, rotationY: 16, duration: 2.6, ease: 'sine.inOut', yoyo: true, repeat: -1,
  });

  // ---- heartbeat ------------------------------------------------------------
  // Each tile is pushed out from the centre (the gaps open), swells and rises
  // toward the viewer on every beat; the beat reaches the corners ~0.1 s after
  // the middle tile. Between beats a slow ripple keeps the face breathing.
  const grid = tiles.map((_, i) => {
    const cx = (i % 3) - 1, cy = Math.floor(i / 3) - 1;
    return { cx, cy, d: Math.hypot(cx, cy) };
  });
  const set = tiles.map((t) => ({
    x: gsap.quickSetter(t, 'x', 'px'), y: gsap.quickSetter(t, 'y', 'px'),
    z: gsap.quickSetter(t, 'z', 'px'), s: gsap.quickSetter(t, 'scale'),
  }));
  const countEl = root.querySelector('.pl-count');
  const setCount = gsap.quickSetter(countEl, 'scale');
  const lobe = (x, rise, fall) => Math.exp(-((x / (x < 0 ? rise : fall)) ** 2));
  // lub-dub: a strong beat, a softer echo 0.24 s later, then rest
  const heart = (t) => lobe(t - 0.1, 0.045, 0.11) + 0.58 * lobe(t - 0.34, 0.045, 0.12);
  let beating = !reduced, beatT = 0, beats = 0, clock = 0;
  const beat = (_, dtMs) => {
    if (!beating) return;
    const dt = Math.min(dtMs, 50) / 1000;
    clock += dt;
    const period = 1.12 - 0.3 * Math.min(1, shown / 100); // the pulse quickens near the end
    beatT += dt;
    if (beatT >= period) { beatT -= period; beats++; }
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
    setCount(1 + 0.04 * heart(beatT));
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
    const cap = (100 / MIN_TIME) * dt;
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

  // ---- exit: breathe in, bloom open, gather into the hero's cube slot ------
  function exit({ target: slot, onStart, onLand, onDone } = {}) {
    twisting = false;
    beating = false;
    gsap.ticker.remove(beat);
    twist.tl?.kill(); // a slab may be mid-turn: square it up
    gsap.killTweensOf(tiles);
    gsap.set(tiles, { rotationX: 0, rotationY: 0, transformOrigin: '50% 50% 0px' });
    wobble?.kill();
    onStart?.();
    const fin = () => {
      root.remove();
      html.classList.remove('pl-lock');
      onDone?.();
    };
    const fr = face.getBoundingClientRect();
    const tr = slot?.getBoundingClientRect();
    const usable = tr && tr.width > 4 && tr.bottom > 0 && tr.top < innerHeight && tr.right > 0 && tr.left < innerWidth;
    if (reduced || !usable) {
      onLand?.();
      return gsap.timeline({ onComplete: fin })
        .to(meta, { autoAlpha: 0, duration: 0.3 }, 0)
        .to(root, { autoAlpha: 0, duration: 0.5 }, 0.1);
    }
    const c = cell();
    const scale = (tr.width * 0.62) / fr.width;
    const bloom = (Math.min(innerWidth, innerHeight) * 0.7) / fr.width;
    const dx = tr.left + tr.width / 2 - (fr.left + fr.width / 2);
    const dy = tr.top + tr.height / 2 - (fr.top + fr.height / 2);
    const rnd = grid.map(() => [Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random()]);
    gsap.set(face, { z: 0 });
    return gsap.timeline({ onComplete: fin })
      .to(meta, { y: 18, autoAlpha: 0, duration: 0.4, ease: 'power2.in' }, 0)
      // breathe in: the tiles huddle together
      .to(face, { rotationX: 0, rotationY: 0, scale: 0.9, duration: 0.26, ease: 'power2.inOut' }, 0)
      .to(tiles, { x: (i) => -grid[i].cx * c * 0.05, y: (i) => -grid[i].cy * c * 0.05, z: 0, scale: 0.92, duration: 0.26, ease: 'power2.inOut' }, 0)
      // bloom: the face opens up big, tiles fly apart and tumble a little
      .to(face, { scale: bloom, rotationX: 10, rotationY: -12, duration: 0.55, ease: 'expo.out' }, 0.26)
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

  return { mark, finished, exit };
}
