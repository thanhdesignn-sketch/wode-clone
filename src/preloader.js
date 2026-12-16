// Preloader — a flat 3×3 Rubik face that keeps twisting its rows and columns
// (CSS 3D, each slab turns around the cube's own centre) while a counter
// follows the real loading work: fonts, images, the 3D modules and the shader
// warm-up. On exit the flat face flies into the cube's slot and hands over to
// the 3D Rubik, which pops in on the same spot.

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
    if (!twisting) return;
    const row = Math.random() < 0.5;
    let line = Math.floor(Math.random() * 3);
    if (line + (row ? 0 : 3) === lastLine) line = (line + 1) % 3;
    lastLine = line + (row ? 0 : 3);
    const dir = Math.random() < 0.5 ? 1 : -1;
    const idx = [0, 1, 2].map((j) => (row ? line * 3 + j : j * 3 + line));
    const c = cell();
    const depth = -1.5 * c; // the turning axis runs through the cube's centre
    const axis = row ? 'rotationY' : 'rotationX';
    const tl = gsap.timeline({ onComplete: () => gsap.delayedCall(0.14, twist) });
    idx.forEach((i, j) => {
      const t = tiles[i];
      const off = (1 - j) * c; // from this tile to the slab's centre line
      const half = t.offsetWidth / 2;
      const origin = row ? `${half + off}px ${half}px ${depth}px` : `${half}px ${half + off}px ${depth}px`;
      const next = COLORS[Math.floor(Math.random() * COLORS.length)];
      gsap.set(t, { transformOrigin: origin });
      tl.to(t, { [axis]: 90 * dir * (row ? 1 : -1), duration: 0.22, ease: 'power2.in' }, 0)
        .add(() => t.style.setProperty('--c', next), 0.22)
        .fromTo(t, { [axis]: -90 * dir * (row ? 1 : -1) }, { [axis]: 0, duration: 0.3, ease: 'back.out(1.6)', immediateRender: false }, 0.22);
    });
  }
  const wobble = reduced ? null : gsap.fromTo(face, { rotationX: 14, rotationY: -18 }, {
    rotationX: 6, rotationY: 16, duration: 2.6, ease: 'sine.inOut', yoyo: true, repeat: -1,
  });
  if (!reduced) gsap.delayedCall(0.25, twist);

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

  // ---- exit: fly into the cube's slot --------------------------------------
  function exit({ target: slot, onStart, onLand, onDone } = {}) {
    twisting = false;
    gsap.killTweensOf(tiles);
    gsap.set(tiles, { rotationX: 0, rotationY: 0 });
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
    const scale = (tr.width * 0.62) / fr.width;
    const dx = tr.left + tr.width / 2 - (fr.left + fr.width / 2);
    const dy = tr.top + tr.height / 2 - (fr.top + fr.height / 2);
    return gsap.timeline({ onComplete: fin })
      .to(meta, { y: 18, autoAlpha: 0, duration: 0.45, ease: 'power2.in' }, 0)
      .to(face, { x: dx, y: dy, scale, rotationX: 24, rotationY: -30, rotationZ: -8, duration: 0.95, ease: 'expo.inOut' }, 0.05)
      .add(() => onLand?.(), 0.72)
      .to(face, { autoAlpha: 0, scale: scale * 1.12, duration: 0.3, ease: 'power1.out' }, 0.78)
      .to(root.querySelector('.pl-bg'), { autoAlpha: 0, duration: 0.7, ease: 'power2.inOut' }, 0.45);
  }

  return { mark, finished, exit };
}
