import './styles.css';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { ScrollToPlugin } from 'gsap/ScrollToPlugin';
import { SplitText } from 'gsap/SplitText';
import Lenis from 'lenis';
import { createFlight, IDS } from './flight.js';
import { initWork } from './work.js';
import { initContact } from './contact.js';
import { createPreloader } from './preloader.js';
import { createPaging } from './paging.js';

gsap.registerPlugin(ScrollTrigger, ScrollToPlugin, SplitText);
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
const hasGL = webglOK();
// with WebGL the preloader shows a faint outline until the real 3D cube can take
// its place; without it (or with reduced motion) the flat 2D face carries it
const loader = createPreloader({ gsap, reduced, ghost: hasGL && !reduced });
// Test hook for the local dev server only; stripped from production builds.
if (import.meta.env.DEV && new URLSearchParams(location.search).has('debug')) window.__wode = state;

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
    state.paging?.stop(); // the nav tween owns the scroll now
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
/* Text motion: copy rises line by line (masked) when its section arrives,  */
/* and drifts off / fades as the section scrolls away. Desktop passes the   */
/* horizontal tween as containerAnimation. Off under reduced motion.        */
/* ------------------------------------------------------------------------ */
function textMotion(container) {
  if (reduced) return; // content is simply there; no motion
  const desk = !!container;
  // play on arrival, reset once scrolled back before the start: it replays
  // every time a section is reached again
  const at = (el, parent) => ({
    trigger: desk ? parent : el,
    ...(desk ? { containerAnimation: container, start: 'left 84%' } : { start: 'top 92%' }),
    toggleActions: 'play none none reset',
  });
  const lines = (el, parent, delay = 0) => el && SplitText.create(el, {
    type: 'lines', mask: 'lines', autoSplit: true,
    onSplit: (self) => gsap.from(self.lines, {
      yPercent: 115, duration: 1.05, ease: 'expo.out', stagger: 0.09, delay: desk ? delay : 0, scrollTrigger: at(el, parent),
    }),
  });
  const wipe = (el, parent, delay = 0, round = '') => el && gsap.fromTo(el, { clipPath: `inset(0% 100% 0% 0%${round})` }, {
    clipPath: `inset(0% 0% 0% 0%${round})`, duration: 1.1, ease: 'expo.out', delay: desk ? delay : 0, scrollTrigger: at(el, parent),
  });
  const lift = (els, parent, delay = 0) => {
    const list = els.filter(Boolean);
    if (!list.length) return;
    const from = { y: 26, autoAlpha: 0 };
    const to = { y: 0, autoAlpha: 1, duration: 0.85, ease: 'power3.out' };
    if (desk) gsap.fromTo(list, from, { ...to, stagger: 0.07, delay, scrollTrigger: at(list[0], parent) });
    else list.forEach((el) => gsap.fromTo(el, from, { ...to, scrollTrigger: at(el, parent) }));
  };

  // ABOUT
  const about = $('#about .about-copy');
  lines($('#about .about-tag'), about, 0);
  $$('#about .about-statement').forEach((row, i) => {
    wipe(row.querySelector('.about-logo'), about, 0.08 + i * 0.14);
    lines(row.querySelector('.about-heading'), about, 0.16 + i * 0.14);
  });
  lines($('#about .about-desc'), about, 0.42);
  wipe($('#about .about-cta'), about, 0.62, ' round 999px');
  // WORK (the ring blooms in on arrival; its cards live in WebGL)
  lift([$('#work .work-tabs'), $('#work .work-catnav')], $('#work'), 0);
  lift([$('#work .work-foot')], $('#work'), 0.35);
  ScrollTrigger.create({
    ...(desk ? { trigger: '#work', containerAnimation: container, start: 'left 55%', end: 'right 45%' }
      : { trigger: '#work .work-stage', start: 'top 72%', end: 'bottom 28%' }),
    onEnter: () => state.ring?.bloom(),
    onEnterBack: () => state.ring?.bloom(),
  });
  // WHY
  lines($('#why .why-title'), $('#why'), 0);
  if (desk) {
    gsap.fromTo(['#why .why-frame', '.why-lines-front img'], { scale: 1.08, autoAlpha: 0 }, {
      scale: 1, autoAlpha: 1, duration: 1.4, ease: 'expo.out', scrollTrigger: { ...at(null, '#why'), start: 'left 55%' },
    });
  }
  // CONTACT
  const col = $('#contact .contact-col');
  lift($$('#contact .contact-tabs > *'), col, 0);
  lift($$('#contact .contact-form > *'), col, 0.18);

  // DRIFT: as a section leaves, its copy floats off a little faster than
  // the page and fades (scrubbed with the scroll)
  if (desk) {
    const out = (panel) => ({ trigger: panel, containerAnimation: container, start: 'left left', end: 'right left', scrub: true });
    gsap.to('#about .about-copy', { x: () => -window.innerWidth * 0.08, opacity: 0.12, ease: 'none', scrollTrigger: out('#about') });
    gsap.to('#work .work-head', { x: () => -window.innerWidth * 0.06, opacity: 0.1, ease: 'none', scrollTrigger: out('#work') });
    gsap.to('#why .why-title', { x: () => -window.innerWidth * 0.05, opacity: 0.1, ease: 'none', scrollTrigger: out('#why') });
  } else {
    // only once the section has shown all of itself (its last stop), so
    // nothing is half-faded while a page is at rest
    [['#about', '#about .about-tag, #about .about-statement, #about .about-desc, #about .about-cta'],
      ['#work', '#work .work-head'], ['#why', '#why .why-title']].forEach(([sec, sel]) => {
      $$(sel).forEach((el, i) => gsap.to(el, {
        y: -(36 + i * 12), opacity: 0, ease: 'none',
        scrollTrigger: { trigger: sec, start: 'bottom bottom', end: 'bottom 15%', scrub: true },
      }));
    });
  }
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
    if (document.documentElement.classList.contains('pl-lock')) state.lenis.stop(); // resumes after the preloader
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

  textMotion(state.hTween);

  // Home parallax as the first panel slides away
  const homeOut = { trigger: '#home', containerAnimation: state.hTween, start: 'left left', end: 'right left', scrub: true };
  gsap.to('.letter-w', { x: () => -window.innerWidth * 0.06, ease: 'none', scrollTrigger: homeOut });
  gsap.to('.letter-o', { x: () => -window.innerWidth * 0.02, ease: 'none', scrollTrigger: homeOut });
  gsap.to('.letter-d', { x: () => window.innerWidth * 0.04, ease: 'none', scrollTrigger: homeOut });
  gsap.to('.letter-e', { x: () => window.innerWidth * 0.09, ease: 'none', scrollTrigger: homeOut });
  gsap.to('.script', { y: -40, ease: 'none', scrollTrigger: homeOut });

  // Rubik tilt toward the pointer
  const tilt = { x: 0, y: 0, px: null };
  const onMove = (e) => {
    tilt.px = e.clientX / window.innerWidth;
    tilt.y = (tilt.px - 0.5) * 0.28;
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
  textMotion(null);

  if (!reduced) mobileScrub();
  // one swipe = one section (native scrolling stays under reduced motion)
  const paging = reduced ? null : createPaging({ gsap, ids: IDS });
  state.paging = paging;
  state.paged = !!paging && coarse;

  flight.refresh();
  const onResize = () => flight.refresh();
  window.addEventListener('resize', onResize);
  return () => { window.removeEventListener('resize', onResize); paging?.destroy(); state.paging = null; state.paged = false; };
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
  // (both settle exactly when the page comes to rest on WHY)
  gsap.fromTo('.why-top', { xPercent: -16, autoAlpha: 0.35 }, { xPercent: 0, autoAlpha: 1, ease: 'none', scrollTrigger: { trigger: '#why', start: 'top 90%', end: 'top 8%', scrub: 0.5 } });
  gsap.fromTo('.why-bottom', { xPercent: 16, autoAlpha: 0.35 }, { xPercent: 0, autoAlpha: 1, ease: 'none', scrollTrigger: { trigger: '#why', start: 'top 75%', end: 'top top', scrub: 0.5 } });
}

/* ------------------------------------------------------------------------ */
/* Frame loop: flight → rubik, nav state, why outline overlay                */
/* ------------------------------------------------------------------------ */
let whyBox = { w: 0, h: 0 };
const damp = (a, b, l, dt) => a + (b - a) * (1 - Math.exp(-l * dt));
const smooth01 = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };

const rubikLayer = $('.rubik-layer');
const FACE_CUBE = 1.12; // preloader: cube size × the ghost outline's width
const headerEl = $('.site-header');
const headerBox = { h: headerEl.offsetHeight };
new ResizeObserver(() => { headerBox.h = headerEl.offsetHeight; }).observe(headerEl);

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
    out = state.paged ? flight.paged() : flight.mobile();
  }
  // preloader: the cube sits on the ghost outline, then blooms and blends (k)
  // into the slot the flight gives it, so the hand-over lands exactly there
  const pre = state.preload;
  if (pre) {
    pre.slot = out.size;
    if (pre.follow) { const b = loader.faceBox(); pre.x = b.x; pre.y = b.y; pre.size = b.w * FACE_CUBE; }
    const k = pre.k, mix = (a, b) => a + (b - a) * k;
    out = { ...out, x: mix(pre.x, out.x), y: mix(pre.y, out.y), size: mix(pre.size, out.size), swoop: 0, bank: 0, exact: true };
  }
  state.flightOut = out;
  const scrolled = !state.desktop && window.scrollY > 24;
  if (scrolled !== state.scrolled) { state.scrolled = scrolled; document.body.classList.toggle('is-scrolled', scrolled); }
  // on phones the header bar (z60) would wash out a cube that rises into it
  // (the docked mini cube, or a flight passing the top): lift the canvas above
  // it while they overlap. The switch happens at the bar's transparent fringe.
  if (!state.desktop && !pre) {
    const top = out.y - out.size * 0.5, edge = headerBox.h + 28;
    const over = state.layerOver ? top < edge + 10 : top < edge;
    if (over !== state.layerOver) { state.layerOver = over; rubikLayer.classList.toggle('is-over', over); }
  } else if (state.layerOver) { state.layerOver = false; rubikLayer.classList.remove('is-over'); }
  setActive(out.active);

  const rb = state.rubik;
  if (rb) {
    rb.setTarget(out);
    // a precise quarter turn per section, alternating the axis (Y, X, Y, X)
    // like a mechanism indexing, plus a bank into the curve of the flight
    const seg = Math.min(Math.floor(out.P), IDS.length - 2), sf = smooth01(out.P - seg);
    const spinY = (Math.ceil(seg / 2) + (seg % 2 ? 0 : sf)) * Math.PI * 0.5;
    const spinX = (Math.floor(seg / 2) + (seg % 2 ? sf : 0)) * Math.PI * 0.5;
    rb.fx.scrollSpin = damp(rb.fx.scrollSpin, spinY, 6, dt);
    rb.fx.scrollSpinX = damp(rb.fx.scrollSpinX, spinX, 6, dt);
    rb.fx.bank = reduced ? 0 : out.bank || 0;
    const tilt = state.tilt;
    rb.fx.tiltX = damp(rb.fx.tiltX, tilt ? tilt.x : 0, 3, dt);
    rb.fx.tiltY = damp(rb.fx.tiltY, tilt ? tilt.y : 0, 3, dt);
    if (pre) rb.fx.open = pre.open;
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
  if (!hasGL) return;
  const [{ createRubik }, { createRing }] = await Promise.all([import('./rubik.js'), import('./ring.js')]);
  loader?.mark('modules');
  const canvas = $('#rubik-canvas');
  const rb = createRubik(canvas, { reducedMotion: reduced, mobile: !state.desktop, tier: pickTier() });
  state.rubik = rb;
  if (loader?.ghost) rb.fx.noTurns = true; // the preloader's cube beats, it doesn't twist
  new ResizeObserver(() => rb.resize()).observe(canvas);
  const ring = createRing({ stage: $('.work-stage'), anchor: $('.anchor-work'), mobile: !state.desktop, reduced, onSelect: work.onSelect });
  rb.addLayer(ring);
  work.attachRing(ring);
  state.ring = ring;
  await rb.warm();
  holdIn3D(rb);
  loader?.mark('warm');
  return rb;
}
// ghost preloader: the warmed-up cube takes the faint outline's place and
// beats with the preloader's clock (its pieces burst out from the centre)
function holdIn3D(rb) {
  if (!loader?.ghost || !loader.adopt()) { rb.fx.noTurns = false; return; }
  state.preload = { x: 0, y: 0, size: 0, open: 0, k: 0, follow: true };
  rb.fx.solo = true;
  rb.fx.beat = loader.pulse;
  gsap.fromTo(rb.fx, { intro: 0 }, { intro: 1, duration: 0.8, ease: 'back.out(1.5)' });
}
function revealRubik() {
  const rb = state.rubik;
  if (!rb) return;
  // the preloader's face lands opened up: the cube appears the same way, then
  // its pieces snap together with a little spring
  gsap.fromTo(rb.fx, { intro: reduced ? 0 : 0.6 }, { intro: 1, duration: reduced ? 0.01 : 1.4, ease: 'elastic.out(1, 0.6)' });
  if (!reduced) gsap.fromTo(rb.fx, { open: 1.1 }, { open: 0, duration: 0.8, ease: 'power2.in', delay: 0.12 });
  if (!reduced) { rb.fx.scrollSpin = -Math.PI * 0.75; }
}

const work = initWork({ gsap, reduced, onLayout: () => ScrollTrigger.refresh() });
initContact({ gsap, reduced });

// Boot: the 3D modules load while the preloader counts. With WebGL the warmed-up
// cube replaces the faint outline and beats; at 100% it blooms and flies into
// its hero slot. Without it the flat face flies there and the cube pops in.
// Either way the hero copy rises as it lands.
let introTl = null;
const hashIdx = IDS.indexOf(location.hash.slice(1)); // deep links (#work etc.)
const booted = bootRubik().catch((err) => { console.warn('Rubik disabled:', err); return null; });
booted.then(() => { loader?.mark('modules'); loader?.mark('warm'); });
function enter() {
  if (hashIdx > 0) goTo(hashIdx, true);
  const startIntro = () => { introTl = intro(); };
  if (!loader) { startIntro(); booted.then(revealRubik); return; }
  if (!state.preload) { // the 3D cube never made it in: the flat face exits instead
    loader.unghost();
    if (state.rubik) state.rubik.fx.noTurns = false;
  }
  // two frames so the deep-linked panel has been laid out before measuring
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const pre = state.preload, rb = state.rubik;
    if (pre && rb) {
      pre.follow = false;
      // bloom a little bigger than the slot it lands in (phones: its hero
      // slot is already big), but never wider than the screen
      const short = Math.min(innerWidth, innerHeight);
      const bloom = Math.min(Math.max(short * 0.5, (pre.slot || 0) * 1.12), innerWidth * 0.66);
      loader.exit({
        place: pre,
        bloom,
        onStart: () => gsap.delayedCall(0.8, startIntro), // the hero copy rises as the cube flies in
        onBloom: () => rb.nudgeYaw(-2), // half a turn as it opens…
        onGather: () => { rb.fx.solo = false; rb.nudgeYaw(-2); }, // …and another on the way home
        onDone: () => {
          state.preload = null;
          Object.assign(rb.fx, { beat: null, open: 0, noTurns: false, solo: false });
          state.lenis?.start();
          ScrollTrigger.refresh();
        },
      });
      return;
    }
    loader.exit({
      target: flight.anchors[Math.max(0, hashIdx)],
      onStart: () => gsap.delayedCall(reduced ? 0 : 0.7, startIntro), // the hero copy rises as the tiles gather
      onLand: () => booted.then(revealRubik),
      onDone: () => { state.lenis?.start(); ScrollTrigger.refresh(); },
    });
  }));
}
if (loader) loader.finished.then(enter);
else enter();

document.fonts?.ready.then(() => ScrollTrigger.refresh());
export { introTl };
