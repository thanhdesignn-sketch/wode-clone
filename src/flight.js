// Where should the Rubik be right now?
// Desktop: scrubbed by the horizontal progress P (0..4) between the anchor of
//          section i and i+1 — the cube glides while the panels slide.
// Mobile:  each section owns a slot (.rubik-anchor). The cube is glued to its
//          slot (moves 1:1 with the finger, no easing lag). Once its slot has
//          climbed high, the cube eases off and drifts down to meet the next
//          slot — a pure function of the scroll position, so it never lurches
//          and never leaves the screen.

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

  const out = { x: 0, y: 0, size: 0, rx: 0, ry: 0, rz: 0, mode: 'alternating', P: 0, active: 0, docked: false, exact: false };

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
    out.size = lerp(A.size, B.size, t);
    blendCfg(i, f, out);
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
    out.exact = true;
    out.docked = false;
    out.P = P; out.active = Math.round(P);
    return out;
  }

  // Paged phones (one swipe = one stop): inside a section the cube rides its
  // slot; between the section's last stop and the next section's top it
  // glides from where the slot RESTED to where the next slot WILL rest. Both
  // ends are on screen and the page is still at both ends, so it lands dead
  // on its slot at every stop.
  function paged() {
    const vw = window.innerWidth, vh = window.innerHeight, n = IDS.length;
    const sec = sections.map((s) => s.getBoundingClientRect());
    for (let k = 0; k < n; k++) {
      const r = anchors[k].getBoundingClientRect();
      const L = live[k];
      L.x = r.left + r.width / 2; L.y = r.top + r.height / 2; L.size = Math.min(r.width, r.height);
    }
    // Inside a tall section the cube moves at half the page's speed (so it
    // stays whole on screen), except in WORK where the card ring is built
    // around its slot and it must stay glued.
    const follow = (j) => (IDS[j] === 'work' ? 1 : 0.5);
    const keep = (j, y, size) => (follow(j) < 1 ? clamp(y, size * 0.5 + 12, vh - size * 0.5 - 12) : y);
    let P = 0, g = -1, gf = 0, gd = 0;
    for (let k = 1; k < n; k++) {
      const over = tallOver(sec[k - 1].height, vh);
      const d = -sec[k - 1].top - over; // scrolled past section k-1's last stop
      const f = clamp(d / Math.max(sec[k].top - sec[k - 1].top - over, 1), 0, 1);
      P += f;
      if (f > 0 && f < 1) { g = k; gf = f; gd = d; }
    }
    if (g < 0) {
      const j = clamp(Math.round(P), 0, n - 1), L = live[j];
      const inside = clamp(-sec[j].top, 0, tallOver(sec[j].height, vh));
      out.x = L.x; out.y = keep(j, L.y + inside * (1 - follow(j)), L.size); out.size = L.size;
      blendCfg(Math.min(j, n - 2), j === n - 1 ? 1 : 0, out);
      out.P = j;
    } else {
      const A = live[g - 1], B = live[g];
      const t = 0.5 * gf + 0.5 * smooth(gf);
      const swoop = Math.sin(Math.PI * gf);
      out.x = lerp(A.x, B.x, t) + swoop * vw * 0.14 * ((g - 1) % 2 ? -1 : 1);
      const overA = tallOver(sec[g - 1].height, vh);
      const yA = keep(g - 1, A.y + gd + overA * (1 - follow(g - 1)), A.size); // where it rested
      const yB = keep(g, B.y - sec[g].top, B.size); // where it will rest
      out.y = lerp(yA, yB, t);
      out.size = lerp(A.size, B.size, t) * (1 - 0.24 * swoop);
      blendCfg(g - 1, gf, out);
        out.P = g - 1 + gf;
    }
    out.exact = true; out.docked = false; out.active = Math.round(out.P);
    return out;
  }

  refresh();
  return { refresh, desktop, mobile, paged, get anchors() { return anchors; } };
}
