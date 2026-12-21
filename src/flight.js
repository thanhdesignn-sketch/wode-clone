// Where should the Rubik be right now?
// Desktop: scrubbed by the horizontal progress P (0..4) between the anchor of
//          section i and i+1 — the cube glides while the panels slide.
// Phones:  paged() — one swipe = one stop; the cube rests at a placement per
//          stop and flies between them (see paged()). mobile() is the free-
//          scroll fallback (reduced motion, mouse-driven narrow windows).

export const IDS = ['home', 'about', 'work', 'why', 'contact'];

export const CFG = {
  home:    { rot: [0.38, 0.68, -0.14], mode: 'alternating' },
  about:   { rot: [0.42, 0.72, -0.22], mode: 'tumble' },
  work:    { rot: [0.30, -0.55, 0.08], mode: 'tumble' },
  why:     { rot: [0.36, 0.65, -0.16], mode: 'tumble' },
  contact: { rot: [0.40, 0.70, -0.20], mode: 'tumble' },
};
// vertical swoop (fraction of viewport height) while flying between desktop panels
const ARC = [-0.05, 0.2, -0.18, 0.06];

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
/** How far a section runs past one screen; slivers under 6% vh don't count. Shared with paging. */
export const tallOver = (h, vh) => (h - vh > vh * 0.06 ? h - vh : 0);
const lerp = (a, b, t) => a + (b - a) * t;

/**
 * Resting scroll positions for one-swipe paging: every section's top, plus
 * extra stops (≤ 80% vh apart) inside sections taller than the screen.
 * Returns [{ y, j, first }] sorted, clamped to the scrollable range.
 */
export function pageStops(sections, vh) {
  const max = Math.max(0, document.documentElement.scrollHeight - vh);
  const sy = window.scrollY;
  const list = [];
  sections.forEach((el, j) => {
    const top = el.getBoundingClientRect().top + sy;
    list.push({ y: top, j, first: true });
    const over = tallOver(el.offsetHeight, vh);
    if (over > 0) {
      const n = Math.ceil(over / (vh * 0.8));
      for (let i = 1; i <= n; i++) list.push({ y: top + (over * i) / n, j, first: false });
    }
  });
  const out = [];
  for (const s of list) {
    s.y = Math.round(Math.min(max, Math.max(0, s.y)));
    const prev = out[out.length - 1];
    if (!prev || s.y - prev.y > 8) out.push(s);
  }
  return out;
}
const smooth = (t) => t * t * (3 - 2 * t);
const smoothstep = (a, b, v) => smooth(clamp((v - a) / (b - a), 0, 1));

function visibleAnchor(id) {
  const list = document.querySelectorAll(`.rubik-anchor[data-section="${id}"]`);
  for (const el of list) if (el.offsetParent !== null && el.offsetWidth > 0) return el;
  return list[0];
}

export function createFlight() {
  let anchors = IDS.map(visibleAnchor);
  let sections = IDS.map((id) => document.getElementById(id));
  let local = []; // desktop: anchor centres relative to their own panel

  function refresh() {
    anchors = IDS.map(visibleAnchor);
    sections = IDS.map((id) => document.getElementById(id));
    local = anchors.map((a, i) => {
      const r = a.getBoundingClientRect();
      const s = sections[i].getBoundingClientRect();
      return { x: r.left + r.width / 2 - s.left, y: r.top + r.height / 2 - s.top, size: Math.min(r.width, r.height) };
    });
  }

  function blendCfg(i, f, out) {
    const a = CFG[IDS[i]], b = CFG[IDS[Math.min(i + 1, IDS.length - 1)]];
    const t = smooth(f);
    out.rx = lerp(a.rot[0], b.rot[0], t);
    out.ry = lerp(a.rot[1], b.rot[1], t);
    out.rz = lerp(a.rot[2], b.rot[2], t);
    out.mode = f < 0.5 ? a.mode : b.mode;
  }

  const out = { x: 0, y: 0, size: 0, rx: 0, ry: 0, rz: 0, mode: 'alternating', swoop: 0, bank: 0, P: 0, active: 0, docked: false, exact: false };

  function desktop(P) {
    const n = IDS.length;
    P = clamp(P, 0, n - 1);
    const i = Math.min(Math.floor(P), n - 2);
    const f = P - i;
    const t = smooth(f);
    const A = local[i], B = local[i + 1];
    if (!A || !B) return out;
    out.x = lerp(A.x, B.x, t);
    out.y = lerp(A.y, B.y, t) + Math.sin(Math.PI * f) * ARC[i] * window.innerHeight;
    const swoop = Math.sin(Math.PI * f);
    out.size = lerp(A.size, B.size, t) * (1 - 0.16 * swoop);
    blendCfg(i, f, out);
    out.swoop = swoop; out.bank = (i % 2 ? -1 : 1) * 0.3 * swoop;
    out.P = P; out.active = Math.round(P); out.docked = false; out.exact = false;
    return out;
  }

  const live = IDS.map(() => ({ x: 0, y: 0, size: 0 }));
  // Stable viewport height: iOS/Android toolbars change innerHeight while
  // scrolling; thresholds use the largest height seen at this width.
  let vhW = 0, vhStable = 0;
  // a glide starts when the cube's slot has climbed to LEAVE·vh and lands
  // when the next slot reaches LAND·vh
  const LEAVE = 0.26, LAND = 0.5;

  function mobile() {
    const vw = window.innerWidth;
    if (vw !== vhW) { vhW = vw; vhStable = 0; }
    vhStable = Math.max(vhStable, window.innerHeight);
    const vh = vhStable;

    for (let k = 0; k < IDS.length; k++) {
      const r = anchors[k].getBoundingClientRect();
      const L = live[k];
      L.x = r.left + r.width / 2; L.y = r.top + r.height / 2; L.size = Math.min(r.width, r.height);
    }
    // P: k + progress of the glide from slot k-1 to slot k. The window runs
    // from "slot k-1 climbed to LEAVE·vh" to "slot k reached LAND·vh", so the
    // cube never leaves the screen. Blending the two moving slots with an
    // eased weight keeps the finger's speed at both ends (no kink): the cube
    // rides up, slows, then drifts down to meet the next slot.
    let P = 0;
    for (let k = 1; k < IDS.length; k++) {
      const span = Math.max(live[k].y - live[k - 1].y + (LEAVE - LAND) * vh, 0.3 * vh);
      P += clamp((LEAVE * vh - live[k - 1].y) / span, 0, 1);
    }
    P = clamp(P, 0, IDS.length - 1);
    const i = Math.min(Math.floor(P), IDS.length - 2);
    const f = P - i;
    const t = smooth(f);
    const A = live[i], B = live[i + 1];
    const swoop = Math.sin(Math.PI * f);
    out.x = lerp(A.x, B.x, t) + swoop * vw * 0.14 * (i % 2 ? -1 : 1);
    out.y = lerp(A.y, B.y, t);
    out.size = lerp(A.size, B.size, t) * (1 - 0.24 * swoop);
    blendCfg(i, f, out);
    out.swoop = swoop; out.bank = 0;
    out.exact = true;
    out.docked = false;
    out.P = P; out.active = Math.round(P);
    return out;
  }

  // Paged phones (one swipe = one stop). Every stop has a REST placement:
  //  • a section's first stop: the cube sits on the section's slot;
  //  • further stops inside a tall section: the cube moves to the biggest
  //    empty band between the copy (shrunk to fit), or — when there is no
  //    room — parks small in the header bar between the logo and the menu;
  //  • WORK stays glued to its slot (the card ring is built around it).
  // Between two stops the cube travels from one rest to the next as a pure
  // function of the scroll: across sections on a banked, receding arc (the
  // tiles burst apart on the way), within a section straight to its next rest.
  const AVOID = {
    about: '#about .about-tag, #about .about-statement, #about .about-desc, #about .about-cta',
    why: '#why .why-title, #why .why-top, #why .why-bottom',
    contact: '#contact .contact-tabs, #contact .contact-panel.is-active, #contact .mobile-foot',
  };
  const avoidEls = {};
  const header = { brand: null, menu: null };
  function restOf(stop, sy, vw, vh) {
    const j = stop.j, id = IDS[j];
    const shift = sy - stop.y; // add to a rect's current top → its top at that stop
    const r = anchors[j].getBoundingClientRect();
    const slot = { x: r.left + r.width / 2, y: r.top + r.height / 2 + shift, size: Math.min(r.width, r.height) };
    if (stop.first || id === 'work' || !AVOID[id]) return slot;
    const hb = header.menu ? header.menu.getBoundingClientRect() : null;
    const top = (hb ? hb.bottom : 64) + 8, bottom = vh - 8;
    if (!avoidEls[id]) avoidEls[id] = [...document.querySelectorAll(AVOID[id])];
    const iv = [];
    for (const el of avoidEls[id]) {
      const b = el.getBoundingClientRect();
      if (b.height < 1) continue;
      const t = b.top + shift, btm = b.bottom + shift;
      if (btm > top && t < bottom) iv.push([t, btm]);
    }
    iv.sort((a, b) => a[0] - b[0]);
    let cur = top, best = { h: 0, y: 0 };
    for (const [t, btm] of iv) { if (t - cur > best.h) best = { h: t - cur, y: (cur + t) / 2 }; cur = Math.max(cur, btm); }
    if (bottom - cur > best.h) best = { h: bottom - cur, y: (cur + bottom) / 2 };
    const size = Math.min(slot.size, best.h - 22);
    if (size >= 76) return { x: slot.x, y: best.y, size };
    // no room: a mini cube parked in the header bar
    const bb = header.brand?.getBoundingClientRect();
    const x = bb && hb ? (bb.right + hb.left) / 2 : vw * 0.62;
    const y = hb ? hb.top + hb.height / 2 : 36;
    return { x, y, size: Math.min(46, hb ? hb.height - 6 : 46) };
  }

  function paged() {
    const vw = window.innerWidth, vh = window.innerHeight, sy = window.scrollY;
    if (!header.menu) { header.menu = document.querySelector('.menu-btn'); header.brand = document.querySelector('.brand'); }
    const list = pageStops(sections, vh);
    let a = 0;
    while (a < list.length - 1 && list[a + 1].y <= sy + 0.5) a++;
    const A = list[a], B = list[Math.min(a + 1, list.length - 1)];
    const u = B === A ? 0 : clamp((sy - A.y) / (B.y - A.y), 0, 1);
    const RA = restOf(A, sy, vw, vh), RB = restOf(B, sy, vw, vh);
    if (B.j !== A.j) {
      // across sections: receding banked arc, alternating sides
      const t = 0.5 * u + 0.5 * smooth(u);
      const swoop = Math.sin(Math.PI * u);
      const side = A.j % 2 ? -1 : 1;
      out.x = lerp(RA.x, RB.x, t) + side * vw * 0.17 * swoop;
      out.y = lerp(RA.y, RB.y, t) - vh * 0.035 * Math.sin(2 * Math.PI * u);
      out.size = lerp(RA.size, RB.size, t) * (1 - 0.3 * swoop);
      blendCfg(A.j, u, out);
      out.P = A.j + u;
      out.swoop = swoop;
      out.bank = side * 0.42 * swoop;
    } else {
      // within a section: straight to the next rest (linear, so a glued
      // cube stays exactly on its slot)
      const t = IDS[A.j] === 'work' ? u : smooth(u);
      out.x = lerp(RA.x, RB.x, t); out.y = lerp(RA.y, RB.y, t); out.size = lerp(RA.size, RB.size, t);
      blendCfg(Math.min(A.j, IDS.length - 2), A.j === IDS.length - 1 ? 1 : 0, out);
      out.P = A.j;
      out.swoop = 0.55 * Math.sin(Math.PI * u);
      out.bank = 0;
    }
    out.exact = true; out.docked = false; out.active = Math.round(out.P);
    return out;
  }

  refresh();
  return { refresh, desktop, mobile, paged, get anchors() { return anchors; } };
}
