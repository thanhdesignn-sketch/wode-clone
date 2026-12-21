// Phones: one swipe = one stop, and the page stays under the finger.
//  • drag: the page follows the finger 1:1 (applied once per frame), but it
//    can't be dragged past the stops either side of where the swipe began
//    (a soft edge), so one swipe never skips a stop;
//  • release: the page glides on into the next stop (≈0.8 s for a whole
//    screen, shorter for what is left of it) — or back, if the swipe was short
//    and slow. The glide starts at the finger's own speed and eases to rest,
//    and the launch speed is capped so it never overshoots a stop;
//  • touching while it glides catches the page mid-flight; the next swipe
//    counts from the stop it was heading to, so quick swipes chain cleanly;
//  • a mostly-horizontal drag is left to whatever is under it (the card ring).
// Native scrolling comes back while a field is focused (keyboard up), while
// the menu or preloader is open, and for two-finger pinch-zoom.

import { pageStops } from './flight.js';

const FIELD = 'input, textarea, select, [contenteditable="true"]';
const GLIDE = 0.8;         // s: a whole screen; a part of one takes less
const FLICK = 220;         // px/s: a release faster than this always pages
const SHORT = 0.12;        // fraction of vh: a slow drag past this pages too
const SLOP = 7;            // px before a touch picks an axis

export function createPaging({ gsap, ids }) {
  const sections = ids.map((id) => document.getElementById(id));
  let y = window.scrollY;          // page position (px)
  let target = null;               // where the glide ends; null = at rest
  let glide = null;                // { from, D, v0, T, t }
  let drag = null;

  const blocked = (el) => {
    if (document.documentElement.classList.contains('pl-lock') || document.body.classList.contains('menu-open')) return true;
    if (document.activeElement?.matches?.(FIELD)) return true; // keyboard up
    const ta = el?.closest?.('textarea');
    return !!ta && ta.scrollHeight > ta.clientHeight + 2;
  };
  const stops = () => pageStops(sections, window.innerHeight).map((s) => s.y);
  const nearest = (yy) => stops().reduce((b, s) => (Math.abs(s - yy) < Math.abs(b - yy) ? s : b), 0);
  function around(origin) {
    const list = stops();
    let prev = origin, next = origin;
    for (const s of list) { if (s < origin - 4) prev = s; else if (s > origin + 4) { next = s; break; } }
    return { prev, next };
  }
  // past the neighbouring stops the page only gives a little (rubber band)
  const soft = (want, lo, hi) => {
    const k = window.innerHeight * 0.5;
    if (want < lo) return lo - (lo - want) * k / (k + (lo - want)) * 0.4;
    if (want > hi) return hi + (want - hi) * k / (k + (want - hi)) * 0.4;
    return want;
  };

  // A cubic Hermite glide: starts at the release speed, lands at rest on the
  // stop after T seconds. A launch speed above 2.4·D/T would bulge past the
  // stop, so it is capped there; a finger moving away from the goal counts as 0.
  function glideTo(goal, speed = 0) {
    const D = goal - y, vh = window.innerHeight;
    if (Math.abs(D) < 0.5) { y = goal; window.scrollTo(0, y); target = null; glide = null; return; }
    const T = Math.min(GLIDE, Math.max(0.3, 0.3 + (GLIDE - 0.3) * Math.abs(D) / vh));
    const v0 = speed * D > 0 ? Math.sign(D) * Math.min(Math.abs(speed), (2.4 * Math.abs(D)) / T) : 0;
    target = goal;
    glide = { from: y, D, v0, T, t: 0 };
  }

  function tick(_, deltaMs) {
    if (drag?.axis === 'y') {
      if (drag.want !== y) { y = drag.want; window.scrollTo(0, y); }
      return;
    }
    if (!glide) return;
    const g = glide;
    g.t += Math.min(deltaMs / 1000, 1 / 20);
    const u = Math.min(1, g.t / g.T), u2 = u * u, u3 = u2 * u;
    y = g.from + (u3 - 2 * u2 + u) * g.T * g.v0 + (3 * u2 - 2 * u3) * g.D;
    if (u >= 1) { y = target; target = null; glide = null; }
    window.scrollTo(0, y);
  }
  gsap.ticker.add(tick);

  const onStart = (e) => {
    if (e.touches.length !== 1 || blocked(e.target)) { drag = null; return; }
    const t = e.touches[0];
    const gliding = target != null;
    y = window.scrollY;
    const origin = gliding ? target : nearest(y);
    target = null; glide = null; // catch the page under the finger
    const { prev, next } = around(origin);
    drag = { x0: t.clientX, y0: t.clientY, start: y, origin, prev, next, gliding, axis: null, want: y, samples: [[performance.now(), y]] };
  };
  const onMove = (e) => {
    if (!drag) return;
    if (e.touches.length !== 1) { finish(); return; } // second finger: pinch is native
    const t = e.touches[0];
    if (!drag.axis) {
      const dx = t.clientX - drag.x0, dy = t.clientY - drag.y0;
      if (e.cancelable) e.preventDefault();
      if (Math.hypot(dx, dy) < SLOP) return;
      drag.axis = Math.abs(dy) > Math.abs(dx) * 1.15 ? 'y' : 'x';
      if (drag.axis === 'x') { if (drag.gliding) glideTo(drag.origin, 0); return; }
      drag.y0 = t.clientY; // start following from here: no jump by the slop
    }
    if (e.cancelable) e.preventDefault();
    if (drag.axis !== 'y') return;
    drag.want = soft(drag.start - (t.clientY - drag.y0), drag.prev, drag.next);
    const now = performance.now();
    drag.samples.push([now, drag.want]);
    while (drag.samples.length > 2 && now - drag.samples[0][0] > 100) drag.samples.shift();
  };
  function finish() {
    const d = drag;
    drag = null;
    if (!d) return;
    if (d.axis !== 'y') { if (d.gliding && d.axis !== 'x') glideTo(d.origin, 0); return; }
    y = d.want; // the frame may not have applied the last move yet
    // release speed over the last ~100 ms (px/s, + = moving down the page)
    const now = performance.now();
    const [t0, y0] = d.samples[0];
    const last = d.samples[d.samples.length - 1];
    const idle = now - last[0] > 120; // finger held still before lifting
    const speed = idle ? 0 : ((last[1] - y0) / Math.max(16, last[0] - t0)) * 1000;
    const dist = y - d.origin, vh = window.innerHeight;
    let goal = d.origin;
    if (speed > FLICK || (dist > vh * SHORT && speed > -FLICK * 0.5)) goal = d.next;
    else if (speed < -FLICK || (dist < -vh * SHORT && speed < FLICK * 0.5)) goal = d.prev;
    glideTo(goal, speed);
  }

  const opts = { passive: false };
  document.addEventListener('touchstart', onStart, { passive: true });
  document.addEventListener('touchmove', onMove, opts);
  document.addEventListener('touchend', finish, { passive: true });
  document.addEventListener('touchcancel', finish, { passive: true });

  return {
    /** Let another animation (nav links) own the scroll. */
    stop() { target = null; glide = null; drag = null; },
    get busy() { return target != null || !!drag; },
    destroy() {
      gsap.ticker.remove(tick);
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove, opts);
      document.removeEventListener('touchend', finish);
      document.removeEventListener('touchcancel', finish);
    },
  };
}
