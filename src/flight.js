// Where should the Rubik be right now?
// Desktop: scrubbed by the horizontal progress P (0..4) between the anchor of
//          section i and i+1 — the cube glides while the panels slide.
// Mobile:  each section owns a slot (.rubik-anchor). The cube rides the slot
//          that is on screen, flies to the next one as it scrolls in, and docks
//          small in the bottom-right corner when no slot is visible.

export const IDS = ['home', 'about', 'work', 'why', 'contact'];

export const CFG = {
  home:    { rot: [0.38, 0.68, -0.14], shadow: 0.32, mode: 'alternating' },
  about:   { rot: [0.42, 0.72, -0.22], shadow: 0.22, mode: 'tumble' },
  work:    { rot: [0.30, -0.55, 0.08], shadow: 0.22, mode: 'tumble' },
  why:     { rot: [0.36, 0.65, -0.16], shadow: 0.26, mode: 'tumble' },
  contact: { rot: [0.40, 0.70, -0.20], shadow: 0.18, mode: 'tumble' },
};
// vertical swoop (fraction of viewport height) while flying between desktop panels
const ARC = [-0.05, 0.2, -0.18, 0.06];

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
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
  const dockEl = document.querySelector('.dock-btn');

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
    out.shadow = lerp(a.shadow, b.shadow, t);
    out.mode = f < 0.5 ? a.mode : b.mode;
  }

  const out = { x: 0, y: 0, size: 0, rx: 0, ry: 0, rz: 0, shadow: 0, mode: 'alternating', P: 0, active: 0, docked: false };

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
    out.P = P; out.active = Math.round(P); out.docked = false;
    return out;
  }

  const live = IDS.map(() => ({ x: 0, y: 0, size: 0, vis: 0 }));
  function mobile() {
    const vh = window.innerHeight, vw = window.innerWidth;
    const top = 56; // under the header the cube would collide with the logo/menu
    const dockSize = 62;
    const db = dockEl ? dockEl.getBoundingClientRect() : { left: vw - 90, top: vh - 90, width: 76, height: 76 };
    const dock = { x: db.left + db.width / 2, y: db.top + db.height / 2, size: dockSize };
    // On the last panel the form owns the bottom of the screen: no dock there,
    // the cube shrinks away instead of covering the buttons.
    const lastY = anchors[IDS.length - 1].getBoundingClientRect().top;

    let P = 0;
    for (let k = 0; k < IDS.length; k++) {
      const r = anchors[k].getBoundingClientRect();
      const L = live[k];
      L.x = r.left + r.width / 2; L.y = r.top + r.height / 2; L.size = Math.min(r.width, r.height);
      const visH = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, top));
      const frac = r.height > 0 ? visH / r.height : 0;
      L.vis = smoothstep(0.1, 0.55, frac);
      if (k > 0) P += clamp((vh * 0.92 - L.y) / (vh * 0.34), 0, 1);
    }
    P = clamp(P, 0, IDS.length - 1);
    if (P > 3.5 || lastY < vh * 0.5) dock.size = 0;
    const i = Math.min(Math.floor(P), IDS.length - 2);
    const f = P - i;
    const t = smooth(f);
    const mix = (L) => ({ x: lerp(dock.x, L.x, L.vis), y: lerp(dock.y, L.y, L.vis), size: lerp(dock.size, L.size, L.vis), vis: L.vis });
    const A = mix(live[i]), B = mix(live[i + 1]);
    out.x = lerp(A.x, B.x, t);
    out.y = lerp(A.y, B.y, t);
    out.size = lerp(A.size, B.size, t);
    blendCfg(i, f, out);
    const vis = lerp(A.vis, B.vis, t);
    out.shadow *= 0.7 * vis;
    out.docked = vis < 0.25;
    out.P = P; out.active = Math.round(P);
    return out;
  }

  refresh();
  return { refresh, desktop, mobile, get anchors() { return anchors; } };
}
