import './styles.css';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { ScrollToPlugin } from 'gsap/ScrollToPlugin';
import Lenis from 'lenis';
import { createFlight, IDS } from './flight.js';
import { initWork } from './work.js';
import { initContact } from './contact.js';

gsap.registerPlugin(ScrollTrigger, ScrollToPlugin);
ScrollTrigger.config({ ignoreMobileResize: true });

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = window.matchMedia('(pointer: coarse)').matches;
const DESKTOP_MQ = '(min-width: 1024px)';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const state = {
  desktop: window.matchMedia(DESKTOP_MQ).matches,
  hTween: null,      // desktop horizontal tween
  lenis: null,
  active: 0,
  rubik: null,
  flightOut: null,
};
const flight = createFlight();
if (new URLSearchParams(location.search).has('debug')) window.__wode = state;

/* ------------------------------------------------------------------------ */
/* Navigation                                                               */
/* ------------------------------------------------------------------------ */
const navLinks = $$('.nav-link');
const navPill = $('.nav-active');
const menuLinks = $$('.mobile-menu-nav a');

function setActive(idx) {
  if (idx === state.active && navPill.dataset.ready) return;
  state.active = idx;
  navPill.dataset.ready = '1';
  navLinks.forEach((a, i) => a.classList.toggle('is-active', i === idx - 1));
  menuLinks.forEach((a, i) => a.classList.toggle('is-active', i === idx));
  const link = navLinks[idx - 1];
  if (!link) { gsap.to(navPill, { autoAlpha: 0, duration: 0.3 }); return; }
  gsap.to(navPill, {
    x: link.offsetLeft, y: link.offsetTop, width: link.offsetWidth, height: link.offsetHeight,
    autoAlpha: 1, duration: reduced ? 0 : 0.55, ease: 'power3.out',
  });
}

function scrollTargetFor(idx) {
  if (state.desktop && state.hTween) {
    const st = state.hTween.scrollTrigger;
    return st.start + (st.end - st.start) * (idx / (IDS.length - 1));
  }
  const el = document.getElementById(IDS[idx]);
  return el.getBoundingClientRect().top + window.scrollY;
}

function goTo(idx, immediate = false) {
  idx = Math.max(0, Math.min(IDS.length - 1, idx));
  const y = scrollTargetFor(idx);
  const dur = immediate || reduced ? 0 : Math.min(1.6, 0.7 + Math.abs(idx - state.active) * 0.22);
  if (state.lenis) {
    state.lenis.scrollTo(y, { duration: dur, easing: (t) => 1 - Math.pow(1 - t, 4), immediate: dur === 0, force: true });
  } else {
    gsap.to(window, { scrollTo: { y, autoKill: true }, duration: dur, ease: 'power3.inOut', overwrite: true });
  }
}

document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-goto]');
  if (!a) return;
  e.preventDefault();
  const idx = IDS.indexOf(a.dataset.goto);
  if (document.body.classList.contains('menu-open')) closeMenu(() => goTo(idx));
  else goTo(idx);
});
$('.scroll-next').addEventListener('click', () => goTo(state.active >= IDS.length - 1 ? 0 : state.active + 1));
$('.dock-btn').addEventListener('click', () => goTo(state.active >= IDS.length - 1 ? 0 : state.active + 1));
$$('a[href="#capability-profile"]').forEach((a) => a.addEventListener('click', (e) => e.preventDefault()));

/* Mobile menu ------------------------------------------------------------- */
const menu = $('#mobile-menu');
const menuBtn = $('.menu-btn');
let menuTl = null;
function openMenu() {
  document.body.classList.add('menu-open');
  menuBtn.setAttribute('aria-expanded', 'true');
  menuBtn.setAttribute('aria-label', 'Close menu');
  menu.setAttribute('aria-hidden', 'false');
  menu.inert = false;
  state.lenis?.stop();
  document.documentElement.style.overflow = 'hidden';
  menuTl?.kill();
  menuTl = gsap.timeline()
    .to(menu, { autoAlpha: 1, duration: reduced ? 0 : 0.35, ease: 'power2.out' })
    .fromTo(menuLinks, { y: 46, autoAlpha: 0, rotate: 2 }, { y: 0, autoAlpha: 1, rotate: 0, duration: 0.7, ease: 'expo.out', stagger: 0.06 }, 0.08)
    .fromTo('.mobile-menu-foot', { y: 20, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.6, ease: 'power3.out' }, 0.3);
  menuLinks[state.active]?.focus({ preventScroll: true });
}
function closeMenu(after) {
  document.body.classList.remove('menu-open');
  menuBtn.setAttribute('aria-expanded', 'false');
  menuBtn.setAttribute('aria-label', 'Open menu');
  menu.setAttribute('aria-hidden', 'true');
  menu.inert = true;
  document.documentElement.style.overflow = '';
  state.lenis?.start();
  menuTl?.kill();
  menuTl = gsap.to(menu, { autoAlpha: 0, duration: reduced ? 0 : 0.28, ease: 'power2.in', onComplete: () => after?.() });
}
menu.inert = true;
menuBtn.addEventListener('click', () => (document.body.classList.contains('menu-open') ? closeMenu() : openMenu()));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.body.classList.contains('menu-open')) { closeMenu(); menuBtn.focus(); }
  if (!state.desktop || e.target.closest('input, textarea')) return;
  if (e.key === 'ArrowRight') { e.preventDefault(); goTo(state.active + 1); }
  if (e.key === 'ArrowLeft') { e.preventDefault(); goTo(state.active - 1); }
});

/* ------------------------------------------------------------------------ */
/* Intro                                                                    */
/* ------------------------------------------------------------------------ */
function intro() {
  const scripts = $$('.script');
  gsap.set(['.letter', '.slogan span', '.site-header', '.hero-scroll'], { autoAlpha: 0 });
  gsap.set(scripts, { autoAlpha: 1, clipPath: 'inset(-40% 100% -40% -12%)' });
  document.body.classList.remove('is-loading');
  if (reduced) {
    gsap.set(scripts, { clipPath: 'inset(-40% -12% -40% -12%)' });
    return gsap.to(['.letter', '.slogan span', '.site-header', '.hero-scroll'], { autoAlpha: 1, duration: 0.6 });
  }
  return gsap.timeline({ defaults: { ease: 'expo.out' }, delay: 0.05 })
    .fromTo('.site-header', { y: -24 }, { y: 0, autoAlpha: 1, duration: 1.1 }, 0)
    .fromTo('.letter-w', { xPercent: -28, rotate: -6 }, { xPercent: 0, rotate: 0, autoAlpha: 1, duration: 1.5 }, 0.05)
    .fromTo('.letter-o', { yPercent: -22, rotate: 8 }, { yPercent: 0, rotate: 0, autoAlpha: 1, duration: 1.5 }, 0.12)
    .fromTo('.letter-d', { yPercent: 24 }, { yPercent: 0, autoAlpha: 1, duration: 1.5 }, 0.2)
    .fromTo('.letter-e', { xPercent: 30, rotate: 6 }, { xPercent: 0, rotate: 0, autoAlpha: 1, duration: 1.5 }, 0.26)
    .to(scripts, { clipPath: 'inset(-40% -12% -40% -12%)', duration: 1.15, ease: 'power2.inOut', stagger: 0.2 }, 0.55)
    .fromTo('.slogan span', { yPercent: 120 }, { yPercent: 0, autoAlpha: 1, duration: 1, stagger: 0.045 }, 0.75)
    .fromTo('.hero-scroll', { y: 16 }, { y: 0, autoAlpha: 1, duration: 0.9 }, 1.2);
}

/* ------------------------------------------------------------------------ */
/* Section reveals (shared builder; desktop passes containerAnimation)      */
/* ------------------------------------------------------------------------ */
function reveals(container) {
  if (reduced) return; // content is simply there; no entrance motion
  const st = (trigger, extra = {}) => (container
    ? { trigger, containerAnimation: container, start: 'left 62%', once: true, ...extra }
    : { trigger, start: 'top 78%', once: true, ...extra });

  // ABOUT — mirrors the original's staggered slide-ins
  gsap.fromTo('#about .about-tag', { y: -36, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.8, ease: 'power3.out', scrollTrigger: st('#about .about-copy') });
  gsap.fromTo('#about [data-reveal="x"]', { x: container ? 56 : 28, autoAlpha: 0 }, {
    x: 0, autoAlpha: 1, duration: 0.9, ease: 'power3.out', stagger: 0.12, scrollTrigger: st('#about .about-copy'),
  });
  // WORK
  gsap.fromTo('#work .work-head', { y: 24, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.8, ease: 'power3.out', scrollTrigger: st('#work') });
  gsap.fromTo('#work .work-stage', { y: 40, autoAlpha: 0, rotationX: 8, transformPerspective: 900 }, {
    y: 0, autoAlpha: 1, rotationX: 0, duration: 1.1, ease: 'expo.out', scrollTrigger: st('#work .work-stage'),
  });
  gsap.fromTo('#work .work-foot', { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.8, scrollTrigger: st('#work .work-foot', container ? {} : { start: 'top 92%' }) });
  // WHY
  gsap.fromTo('#why .why-title', { x: -30, autoAlpha: 0 }, { x: 0, autoAlpha: 1, duration: 0.9, ease: 'power3.out', scrollTrigger: st('#why') });
  if (container) {
    gsap.fromTo(['#why .why-frame', '.why-lines-front img'], { scale: 1.08, autoAlpha: 0 }, {
      scale: 1, autoAlpha: 1, duration: 1.4, ease: 'expo.out', scrollTrigger: st('#why', { start: 'left 55%' }),
    });
  }
  // CONTACT
  gsap.fromTo('#contact .contact-tabs', { y: 24, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.8, ease: 'power3.out', scrollTrigger: st('#contact .contact-col') });
  gsap.fromTo('#contact .contact-form > *', { y: 26, autoAlpha: 0 }, {
    y: 0, autoAlpha: 1, duration: 0.8, ease: 'power3.out', stagger: 0.07, scrollTrigger: st('#contact .contact-col'),
  });
}

/* ------------------------------------------------------------------------ */
/* Responsive modes                                                          */
/* ------------------------------------------------------------------------ */
const mm = gsap.matchMedia();
const whyLines = $('.why-lines-front');
const whyFill = $('.why-fill');

mm.add(DESKTOP_MQ, () => {
  state.desktop = true;
  const track = $('#track');
  const n = IDS.length;
  const dist = () => track.scrollWidth - window.innerWidth;

  if (!coarse && !reduced) {
    state.lenis = new Lenis({ lerp: 0.085, wheelMultiplier: 0.9, smoothWheel: true });
    state.lenis.on('scroll', ScrollTrigger.update);
  }
  const lenisRaf = (t) => state.lenis?.raf(t * 1000);
  gsap.ticker.add(lenisRaf);

  state.hTween = gsap.to(track, {
    x: () => -dist(), ease: 'none',
    scrollTrigger: {
      trigger: track, pin: true, start: 'top top', end: () => '+=' + dist(),
      scrub: state.lenis || reduced ? true : 0.5, invalidateOnRefresh: true, anticipatePin: 1,
      // Snap without Lenis (touch laptops, reduced motion). No inertia: a
      // programmatic jump has huge velocity and would chain past the panel.
      snap: state.lenis ? false : { snapTo: 1 / (n - 1), inertia: false, directional: true, duration: reduced ? 0.01 : { min: 0.25, max: 0.7 }, delay: 0.08, ease: 'power2.inOut' },
    },
  });

  // Lenis-driven snap: ~140ms after the last wheel event, glide to a panel
  // (biased toward the scroll direction so small flicks still turn the page).
  // It reads Lenis' *target* so it doesn't wait for the smoothing tail; a
  // slower fallback catches keyboard/scrollbar scrolling once motion stops.
  let snapTimer = 0;
  let snapTo = -1;
  const snap = () => {
    const l = state.lenis, st = state.hTween?.scrollTrigger;
    if (!l || !st) return;
    const pos = l.targetScroll;
    if (pos < st.start - 1 || pos > st.end + 1) return;
    const frac = ((pos - st.start) / (st.end - st.start)) * (n - 1);
    const base = Math.floor(frac + 1e-4);
    const rem = frac - base;
    if (rem < 0.002 || rem > 0.998) return;
    const dir = l.direction || 1;
    const target = Math.min(n - 1, dir > 0 ? (rem > 0.04 ? base + 1 : base) : (rem < 0.96 ? base : base + 1));
    if (target === snapTo && l.isScrolling) return;
    snapTo = target;
    const dist = Math.abs(scrollTargetFor(target) - l.animatedScroll) / window.innerWidth;
    l.scrollTo(scrollTargetFor(target), { duration: 0.55 + Math.min(0.5, dist * 0.45), easing: (t) => 1 - Math.pow(1 - t, 3), onComplete: () => { snapTo = -1; } });
  };
  let wheelTimer = 0;
  let lastWheel = 0;
  const onWheel = () => {
    lastWheel = performance.now();
    snapTo = -1;
    clearTimeout(snapTimer);
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(snap, 140);
  };
  const onLenisScroll = () => {
    if (snapTo >= 0 || performance.now() - lastWheel < 400) return;
    clearTimeout(snapTimer);
    snapTimer = setTimeout(snap, 160);
  };
  window.addEventListener('wheel', onWheel, { passive: true });
  state.lenis?.on('scroll', onLenisScroll);

  reveals(state.hTween);

  // Home parallax as the first panel slides away
  const homeOut = { trigger: '#home', containerAnimation: state.hTween, start: 'left left', end: 'right left', scrub: true };
  gsap.to('.letter-w', { x: () => -window.innerWidth * 0.06, ease: 'none', scrollTrigger: homeOut });
  gsap.to('.letter-o', { x: () => -window.innerWidth * 0.02, ease: 'none', scrollTrigger: homeOut });
  gsap.to('.letter-d', { x: () => window.innerWidth * 0.04, ease: 'none', scrollTrigger: homeOut });
  gsap.to('.letter-e', { x: () => window.innerWidth * 0.09, ease: 'none', scrollTrigger: homeOut });
  gsap.to('.script', { y: -40, ease: 'none', scrollTrigger: homeOut });

  // Rubik tilt toward the pointer
  const tilt = { x: 0, y: 0 };
  const onMove = (e) => {
    tilt.y = (e.clientX / window.innerWidth - 0.5) * 0.28;
    tilt.x = (e.clientY / window.innerHeight - 0.5) * 0.2;
  };
  if (!coarse) window.addEventListener('pointermove', onMove, { passive: true });
  state.tilt = tilt;

  flight.refresh();
  ScrollTrigger.addEventListener('refresh', flight.refresh);

  return () => {
    state.desktop = false;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('wheel', onWheel);
    ScrollTrigger.removeEventListener('refresh', flight.refresh);
    gsap.ticker.remove(lenisRaf);
    clearTimeout(snapTimer);
    clearTimeout(wheelTimer);
    state.lenis?.destroy();
    state.lenis = null;
    state.hTween = null;
    state.tilt = null;
    gsap.set('#track', { clearProps: 'transform' });
  };
});

mm.add('(max-width: 1023px)', () => {
  state.desktop = false;
  reveals(null);

  if (!reduced) mobileScrub();

  flight.refresh();
  const onResize = () => flight.refresh();
  window.addEventListener('resize', onResize);
  return () => { window.removeEventListener('resize', onResize); };
});

function mobileScrub() {
  // Hero letters drift apart as you scroll down (scrubbed with the finger)
  const heroOut = { trigger: '#home', start: 'top top', end: 'bottom top', scrub: 0.4 };
  gsap.to('.letter-w', { yPercent: -35, ease: 'none', scrollTrigger: heroOut });
  gsap.to('.letter-o', { yPercent: -22, ease: 'none', scrollTrigger: heroOut });
  gsap.to('.letter-d, .letter-e', { yPercent: 18, ease: 'none', scrollTrigger: heroOut });
  gsap.to('.slogan-top', { y: -40, autoAlpha: 0.2, ease: 'none', scrollTrigger: heroOut });
  gsap.to('.hero-scroll', { autoAlpha: 0, ease: 'none', scrollTrigger: { ...heroOut, end: '15% top' } });

  // WHY — the two word blocks slide in from opposite sides, tied to the scroll
  gsap.fromTo('.why-top', { xPercent: -16, autoAlpha: 0.35 }, { xPercent: 0, autoAlpha: 1, ease: 'none', scrollTrigger: { trigger: '.why-stack', start: 'top 95%', end: 'top 35%', scrub: 0.5 } });
  gsap.fromTo('.why-bottom', { xPercent: 16, autoAlpha: 0.35 }, { xPercent: 0, autoAlpha: 1, ease: 'none', scrollTrigger: { trigger: '.why-stack', start: 'top 80%', end: 'center 45%', scrub: 0.5 } });
}

/* ------------------------------------------------------------------------ */
/* Frame loop: flight → rubik, nav state, why outline overlay                */
/* ------------------------------------------------------------------------ */
let whyBox = { w: 0, h: 0 };
const dockBtn = $('.dock-btn');
const damp = (a, b, l, dt) => a + (b - a) * (1 - Math.exp(-l * dt));

gsap.ticker.add((time, deltaMs) => {
  const dt = deltaMs / 1000;
  let out;
  if (state.desktop && state.hTween?.scrollTrigger) {
    out = flight.desktop(state.hTween.scrollTrigger.progress * (IDS.length - 1));
    // keep the outline layer glued to the WHY words (it sits above the canvas)
    if (out.P > 1.5) {
      const r = whyFill.getBoundingClientRect();
      if (r.width !== whyBox.w || r.height !== whyBox.h) {
        whyBox = { w: r.width, h: r.height };
        whyLines.style.width = r.width + 'px';
        whyLines.style.height = r.height + 'px';
      }
      whyLines.style.transform = `translate3d(${r.left}px, ${r.top}px, 0)`;
      whyLines.style.visibility = 'visible';
    } else whyLines.style.visibility = 'hidden';
  } else {
    out = flight.mobile();
  }
  state.flightOut = out;
  const scrolled = !state.desktop && window.scrollY > 24;
  if (scrolled !== state.scrolled) { state.scrolled = scrolled; document.body.classList.toggle('is-scrolled', scrolled); }
  setActive(out.active);
  dockBtn.classList.toggle('is-docked', !state.desktop && out.docked && out.P < 3.5);

  const rb = state.rubik;
  if (rb) {
    rb.setTarget(out);
    rb.fx.scrollSpin = damp(rb.fx.scrollSpin, out.P * Math.PI * 0.5, 6, dt);
    const tilt = state.tilt;
    rb.fx.tiltX = damp(rb.fx.tiltX, tilt ? tilt.x : 0, 3, dt);
    rb.fx.tiltY = damp(rb.fx.tiltY, tilt ? tilt.y : 0, 3, dt);
    rb.update(dt);
  }
});

/* ------------------------------------------------------------------------ */
/* Boot                                                                     */
/* ------------------------------------------------------------------------ */
$$('.rubik-anchor').forEach((a) => a.addEventListener('click', () => state.rubik?.burst(gsap)));

function webglOK() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}
function pickTier() {
  const mem = navigator.deviceMemory || 8;
  const cores = navigator.hardwareConcurrency || 8;
  const saveData = navigator.connection?.saveData;
  if (saveData || mem <= 2 || (coarse && cores <= 4)) return 'low';
  return 'high';
}

async function bootRubik() {
  if (!webglOK()) return;
  const { createRubik } = await import('./rubik.js');
  const canvas = $('#rubik-canvas');
  const rb = createRubik(canvas, { reducedMotion: reduced, mobile: !state.desktop, tier: pickTier() });
  state.rubik = rb;
  new ResizeObserver(() => rb.resize()).observe(canvas);
  gsap.fromTo(rb.fx, { intro: 0 }, { intro: 1, duration: reduced ? 0.01 : 1.6, ease: 'elastic.out(1, 0.6)' });
  if (!reduced) { rb.fx.scrollSpin = -Math.PI * 0.75; }
}

const introTl = intro();
initWork({ gsap, reduced, onLayout: () => ScrollTrigger.refresh() });
initContact({ gsap, reduced });

const startRubik = () => bootRubik().catch((err) => console.warn('Rubik disabled:', err));
if (document.readyState === 'complete') setTimeout(startRubik, 60);
else window.addEventListener('load', () => setTimeout(startRubik, 60), { once: true });

// deep links (#work etc.)
const hashIdx = IDS.indexOf(location.hash.slice(1));
if (hashIdx > 0) window.addEventListener('load', () => setTimeout(() => goTo(hashIdx, true), 50), { once: true });

document.fonts?.ready.then(() => ScrollTrigger.refresh());
export { introTl };
