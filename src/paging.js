// Phones: one swipe = one stop. The page no longer free-scrolls under the
// finger; a vertical swipe glides it to the next stop and the Rubik (a pure
// function of the scroll) flies along. Stops are the section tops, plus extra
// stops inside sections taller than the screen so nothing gets skipped.
// Native scrolling comes back while a field is focused (keyboard up), while
// the menu or preloader is open, and for pinch-zoom. A tap still focuses a
// field: only touchmove is cancelled.

import { tallOver } from './flight.js';

const FIELD = 'input, textarea, select, [contenteditable="true"]';

export function createPaging({ gsap, ids, ease = 'power3.inOut' }) {
  let tween = null;
  let tracking = false, fired = false, axis = null;
  let sx = 0, sy = 0, st = 0;

  const blocked = (target) => {
    const html = document.documentElement;
    if (html.classList.contains('pl-lock') || document.body.classList.contains('menu-open')) return true;
    // keyboard up: let the browser scroll the focused field into view
    if (document.activeElement?.matches?.(FIELD)) return true;
    // a textarea with more text than fits scrolls on its own
    const ta = target?.closest?.('textarea');
    return !!ta && ta.scrollHeight > ta.clientHeight + 2;
  };

  function stops() {
    const vh = window.innerHeight;
    const max = Math.max(0, document.documentElement.scrollHeight - vh);
    const list = [];
    for (const id of ids) {
      const el = document.getElementById(id);
      if (!el) continue;
      const top = el.getBoundingClientRect().top + window.scrollY;
      list.push(top);
      // taller than the screen: walk down it in steps of at most 80% vh
      const over = tallOver(el.offsetHeight, vh);
      if (over > 0) {
        const n = Math.ceil(over / (vh * 0.8));
        for (let i = 1; i <= n; i++) list.push(top + (over * i) / n);
      }
    }
    list.push(max);
    return list
      .map((y) => Math.round(Math.min(max, Math.max(0, y))))
      .sort((a, b) => a - b)
      .filter((y, i, a) => i === 0 || y - a[i - 1] > 8);
  }

  function next(dir) {
    const y = window.scrollY;
    const list = stops();
    if (dir > 0) return list.find((s) => s > y + 4) ?? null;
    for (let i = list.length - 1; i >= 0; i--) if (list[i] < y - 4) return list[i];
    return null;
  }

  function go(dir) {
    if (tween?.isActive()) return false; // one move at a time
    const y = next(dir);
    if (y == null) return false;
    const d = Math.abs(y - window.scrollY) / window.innerHeight;
    tween = gsap.to(window, {
      scrollTo: { y, autoKill: false },
      duration: Math.min(0.95, Math.max(0.5, 0.42 + 0.5 * d)),
      ease,
      overwrite: true,
    });
    return true;
  }

  const onStart = (e) => {
    tracking = e.touches.length === 1 && !blocked(e.target);
    if (!tracking) return;
    fired = false; axis = null;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY; st = performance.now();
  };
  const onMove = (e) => {
    if (!tracking) return;
    if (e.touches.length !== 1) { tracking = false; return; } // pinch: hands off
    const dx = e.touches[0].clientX - sx, dy = e.touches[0].clientY - sy;
    if (!axis && Math.hypot(dx, dy) > 8) axis = Math.abs(dy) > Math.abs(dx) ? 'y' : 'x';
    if (e.cancelable) e.preventDefault(); // the page only moves through go()
    // fire while the finger is still down, so the page answers at once
    if (axis === 'y' && !fired && Math.abs(dy) > 36) { fired = true; go(dy < 0 ? 1 : -1); }
  };
  const onEnd = (e) => {
    if (!tracking) return;
    tracking = false;
    if (axis !== 'y' || fired) return;
    const dy = e.changedTouches[0].clientY - sy;
    const v = Math.abs(dy) / Math.max(1, performance.now() - st); // px/ms
    if (Math.abs(dy) > 18 || v > 0.3) go(dy < 0 ? 1 : -1);
  };

  const opts = { passive: false };
  document.addEventListener('touchstart', onStart, { passive: true });
  document.addEventListener('touchmove', onMove, opts);
  document.addEventListener('touchend', onEnd, { passive: true });
  document.addEventListener('touchcancel', onEnd, { passive: true });

  return {
    go,
    stops,
    get busy() { return !!tween?.isActive(); },
    destroy() {
      tween?.kill();
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove, opts);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', onEnd);
    },
  };
}
