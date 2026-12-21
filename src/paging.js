// Phones: one swipe = one stop, and the page stays under the finger.
//  • drag: the page follows the finger 1:1 (applied once per frame), but it
//    can't be dragged past the stops either side of where the swipe began
//    (a soft edge), so one swipe never skips a stop;
//  • release: a critically damped spring carries the page on at the finger's
//    own speed into the next stop — or back, if the swipe was short and slow.
//    The launch speed is capped so the spring never overshoots a stop;
//  • touching while it glides catches the page mid-flight; the next swipe
//    counts from the stop it was heading to, so quick swipes chain cleanly;
//  • a mostly-horizontal drag is left to whatever is under it (the card ring).
// Native scrolling comes back while a field is focused (keyboard up), while
// the menu or preloader is open, and for two-finger pinch-zoom.

import { pageStops } from './flight.js';

const FIELD = 'input, textarea, select, [contenteditable="true"]';
const OMEGA = 8.8;         // spring stiffness (rad/s): 90% there in ~0.45 s
const FLICK = 220;         // px/s: a release faster than this always pages
const SHORT = 0.12;        // fraction of vh: a slow drag past this pages too
const SLOP = 7;            // px before a touch picks an axis

export function createPaging({ gsap, ids }) {
  const sections = ids.map((id) => document.getElementById(id));
  let y = window.scrollY, v = 0;   // page position (px) and speed (px/s)
  let target = null;               // spring goal; null = at rest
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

  function springTo(goal, speed = 0) {
    target = goal;
    const x0 = y - goal;
    // heading toward the goal faster than the spring can absorb would carry
    // the page past the stop — cap it there; heading away, damp it hard
    if (speed * x0 < 0) speed = Math.sign(speed) * Math.min(Math.abs(speed), OMEGA * Math.abs(x0));
    else speed *= 0.25;
    v = speed;
  }

  function tick(_, deltaMs) {
    if (drag?.axis === 'y') {
      if (drag.want !== y) { y = drag.want; window.scrollTo(0, y); }
      return;
    }
    if (target == null) return;
    let dt = Math.min(deltaMs / 1000, 1 / 20);
    while (dt > 1e-6) {
      const h = Math.min(dt, 1 / 240);
      v += (-OMEGA * OMEGA * (y - target) - 2 * OMEGA * v) * h;
      y += v * h;
      dt -= h;
    }
    if (Math.abs(y - target) < 0.8 && Math.abs(v) < 12) { y = target; v = 0; target = null; }
    window.scrollTo(0, y);
  }
  gsap.ticker.add(tick);

  const onStart = (e) => {
    if (e.touches.length !== 1 || blocked(e.target)) { drag = null; return; }
    const t = e.touches[0];
    const gliding = target != null;
    y = window.scrollY;
    const origin = gliding ? target : nearest(y);
    target = null; v = 0; // catch the page under the finger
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
      if (drag.axis === 'x') { if (drag.gliding) springTo(drag.origin, 0); return; }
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
    if (d.axis !== 'y') { if (d.gliding && d.axis !== 'x') springTo(d.origin, 0); return; }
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
    springTo(goal, speed);
  }

  const opts = { passive: false };
  document.addEventListener('touchstart', onStart, { passive: true });
  document.addEventListener('touchmove', onMove, opts);
  document.addEventListener('touchend', finish, { passive: true });
  document.addEventListener('touchcancel', finish, { passive: true });

  return {
    /** Let another animation (nav links) own the scroll. */
    stop() { target = null; v = 0; drag = null; },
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
