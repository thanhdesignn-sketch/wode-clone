// WORK — categories + projects. Renders the bundled snapshot immediately, then
// refreshes from the live API (same-origin /api proxy on Vercel / Vite).
import snapshot from './data/work-snapshot.json';

const ORIGIN = 'https://wode-website.vercel.app';
// Cover used by the original site for this project card
const COVERS = {
  'live-concert-ha-anh-tuan-the-rose': 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=900&q=75',
};

async function fetchLive() {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 6000);
  try {
    const get = (p) => fetch(`/api/v1/public/work/${p}`, { signal: ctl.signal }).then((r) => (r.ok ? r.json() : Promise.reject(r.status)));
    const [c, p] = await Promise.all([get('categories'), get('projects')]);
    if (!Array.isArray(c?.data) || !Array.isArray(p?.data)) return null;
    return {
      categories: c.data.filter((x) => x.isActive !== false).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
      projects: p.data,
    };
  } catch { return null; } finally { clearTimeout(timer); }
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

export function initWork({ gsap, reduced, onLayout }) {
  const tabs = document.querySelector('.work-tabs');
  const stage = document.querySelector('.work-stage');
  const title = document.querySelector('.catnav-title');
  let data = snapshot;
  let idx = 0;

  const projectsOf = (cat) => data.projects.filter((p) => p.categoryId === cat.id).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

  function renderTabs() {
    tabs.replaceChildren(...data.categories.map((c, i) => {
      const b = el('button', 'work-tab', c.name);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.addEventListener('click', () => show(i, i > idx ? 1 : -1));
      return b;
    }));
  }

  function card(p, cat) {
    const a = el('a', 'work-card');
    a.href = `${ORIGIN}/work/${encodeURIComponent(p.slug || p.id)}`;
    a.target = '_blank';
    a.rel = 'noopener';
    const media = el('div', 'work-card-media');
    const src = COVERS[p.slug];
    if (src) {
      const img = el('img');
      img.src = src; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
      img.addEventListener('error', () => img.remove());
      media.append(img);
    }
    media.append(el('h3', 'work-card-title', p.title));
    const meta = el('div', 'work-card-meta');
    meta.append(el('span', 'work-card-cat', [cat.name, p.year].filter(Boolean).join(' · ')));
    const view = el('span', 'work-card-view', 'View');
    view.insertAdjacentHTML('beforeend', '<svg width="16" height="16" viewBox="0 0 38 38" fill="none" aria-hidden="true"><circle cx="8.5" cy="19" r="4.5" stroke="currentColor" stroke-width="2.6"/><line x1="13" y1="19" x2="33" y2="19" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><polyline points="27.5,13.5 33.5,19 27.5,24.5" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>');
    meta.append(view);
    a.append(media, meta);
    return a;
  }

  function coverflow(rail) {
    const cards = [...rail.children];
    if (cards.length < 2) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const rc = rail.getBoundingClientRect();
      const mid = rc.left + rc.width / 2;
      cards.forEach((c) => {
        const r = c.getBoundingClientRect();
        const d = Math.max(-1.4, Math.min(1.4, (r.left + r.width / 2 - mid) / r.width));
        gsap.set(c, { rotationY: d * -18, scale: 1 - Math.min(Math.abs(d), 1) * 0.08, transformPerspective: 1000 });
      });
    };
    rail.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(update); }, { passive: true });
    update();
  }

  function show(i, dir = 1) {
    const n = data.categories.length;
    idx = ((i % n) + n) % n;
    const cat = data.categories[idx];
    [...tabs.children].forEach((t, k) => { t.classList.toggle('is-active', k === idx); t.setAttribute('aria-selected', k === idx); });
    tabs.children[idx]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });

    // title swap (mobile selector)
    if (reduced) title.textContent = cat.name;
    else gsap.timeline()
      .to(title, { yPercent: -60 * dir, autoAlpha: 0, duration: 0.18, ease: 'power2.in' })
      .add(() => { title.textContent = cat.name; })
      .fromTo(title, { yPercent: 60 * dir }, { yPercent: 0, autoAlpha: 1, duration: 0.45, ease: 'expo.out' });

    const list = projectsOf(cat);
    let next;
    if (list.length) {
      next = el('div', 'work-rail');
      list.forEach((p) => next.append(card(p, cat)));
    } else {
      next = el('div', 'work-empty');
      next.append(el('strong', '', 'No published projects in this category yet.'), el('span', '', 'New work is on the way — check back soon.'));
    }
    const prev = stage.firstElementChild;
    const enter = () => {
      stage.replaceChildren(next);
      if (next.classList.contains('work-rail')) coverflow(next);
      const items = next.classList.contains('work-rail') ? [...next.children] : [next];
      if (!reduced) gsap.fromTo(items, { x: 60 * dir, rotationY: -14 * dir, autoAlpha: 0, transformPerspective: 1000 }, {
        x: 0, rotationY: 0, autoAlpha: 1, duration: 0.8, ease: 'expo.out', stagger: 0.07, clearProps: 'transform',
      });
      onLayout?.();
    };
    if (prev && !reduced) gsap.to(prev, { x: -50 * dir, autoAlpha: 0, duration: 0.22, ease: 'power2.in', onComplete: enter });
    else enter();
  }

  document.querySelectorAll('.catnav-btn').forEach((b) => b.addEventListener('click', () => show(idx + Number(b.dataset.dir), Number(b.dataset.dir))));

  // swipe on the empty state / stage edges to change category (mobile)
  let sx = 0, sy = 0;
  stage.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  stage.addEventListener('touchend', (e) => {
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    const rail = stage.querySelector('.work-rail');
    const canScroll = rail && rail.scrollWidth > rail.clientWidth + 4;
    if (!canScroll && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) show(idx + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1);
  }, { passive: true });

  const firstWithWork = () => Math.max(0, data.categories.findIndex((c) => projectsOf(c).length));
  renderTabs();
  show(firstWithWork(), 1);

  fetchLive().then((live) => {
    if (!live || !live.categories.length) return;
    const same = JSON.stringify(live.projects.map((p) => [p.id, p.title, p.categoryId])) === JSON.stringify(data.projects.map((p) => [p.id, p.title, p.categoryId]))
      && live.categories.length === data.categories.length;
    if (same) return;
    const currentId = data.categories[idx]?.id;
    data = live;
    renderTabs();
    const keep = data.categories.findIndex((c) => c.id === currentId);
    show(keep >= 0 && projectsOf(data.categories[keep]).length ? keep : firstWithWork(), 1);
  });
}
