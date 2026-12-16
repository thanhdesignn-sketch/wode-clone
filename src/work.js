// WORK — categories + projects. Renders the bundled snapshot immediately, then
// refreshes from the live API (same-origin /api proxy on Vercel / Vite).
// With WebGL the projects are shown on the 3D card ring around the Rubik
// (ring.js); the DOM cards stay as the accessible list and the no-WebGL view.
import snapshot from './data/work-snapshot.json';

const ORIGIN = 'https://wode-website.vercel.app';
// Cover used by the original site for this project card
const COVERS = {
  'live-concert-ha-anh-tuan-the-rose': 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=900&q=75',
};
// Placeholder Design work, taken from the approved mock until real projects
// are published to the API for this category.
const DEMO = {
  design: [
    { id: 'demo-mooncake', title: 'Mooncake gift bag', year: 2025, image: '/images/work/design-mooncake.webp' },
    { id: 'demo-tea-pack', title: 'Tea packaging set', year: 2025, image: '/images/work/design-tea-pack.webp' },
    { id: 'demo-billboard', title: 'Outdoor billboard', year: 2025, image: '/images/work/design-billboard.webp' },
  ],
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

const ARROW = '<svg width="16" height="16" viewBox="0 0 38 38" fill="none" aria-hidden="true"><circle cx="8.5" cy="19" r="4.5" stroke="currentColor" stroke-width="2.6"/><line x1="13" y1="19" x2="33" y2="19" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><polyline points="27.5,13.5 33.5,19 27.5,24.5" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export function initWork({ gsap, reduced, onLayout }) {
  const tabs = document.querySelector('.work-tabs');
  const stage = document.querySelector('.work-stage');
  const list = document.querySelector('.work-list');
  const title = document.querySelector('.catnav-title');
  const caption = document.querySelector('.ring-caption');
  const capTitle = caption.querySelector('.rc-title');
  const capMeta = caption.querySelector('.rc-meta');
  const capView = caption.querySelector('.rc-view');
  let data = snapshot;
  let idx = 0;
  let ring = null;
  let lastDir = 1;

  const projectsOf = (cat) => data.projects.filter((p) => p.categoryId === cat.id).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  const itemsOf = (cat) => {
    const real = projectsOf(cat).map((p) => ({
      id: p.id, title: p.title, year: p.year, cat: cat.name,
      image: p.coverImage || p.cover || COVERS[p.slug] || null,
      href: `${ORIGIN}/work/${encodeURIComponent(p.slug || p.id)}`,
    }));
    if (real.length) return real;
    return (DEMO[cat.slug] || []).map((d) => ({ ...d, cat: cat.name, href: null, demo: true }));
  };

  function renderTabs() {
    tabs.replaceChildren(...data.categories.map((c, i) => {
      const b = el('button', 'work-tab', c.name);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.addEventListener('click', () => show(i, i > idx ? 1 : -1));
      return b;
    }));
  }

  function card(item, i) {
    const a = el(item.href ? 'a' : 'div', 'work-card');
    if (item.href) { a.href = item.href; a.target = '_blank'; a.rel = 'noopener'; } else a.tabIndex = 0;
    const media = el('div', 'work-card-media');
    if (item.image) {
      const img = el('img');
      img.src = item.image; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
      img.addEventListener('error', () => img.remove());
      media.append(img);
    }
    media.append(el('h3', 'work-card-title', item.title));
    const meta = el('div', 'work-card-meta');
    meta.append(el('span', 'work-card-cat', [item.cat, item.year].filter(Boolean).join(' · ')));
    if (item.href) {
      const view = el('span', 'work-card-view', 'View');
      view.insertAdjacentHTML('beforeend', ARROW);
      meta.append(view);
    }
    a.append(media, meta);
    // keyboard users drive the ring: focusing a card brings it to the front
    a.addEventListener('focus', () => { if (ring) { ring.bringToFront(i); showCaption(item); } });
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

  // ---- caption under the ring (hovered / tapped card) ------------------------
  let selected = null;
  function showCaption(item) {
    selected = item;
    if (!item) { caption.classList.remove('is-on'); return; }
    capTitle.textContent = item.title;
    capMeta.textContent = [item.cat, item.year].filter(Boolean).join(' · ');
    capView.hidden = !item.href;
    if (item.href) capView.href = item.href;
    caption.classList.add('is-on');
  }
  function onSelect(item, info) {
    if (info.hover) { showCaption(item); return; }
    if (info.activate) {
      // mouse: open right away; touch: first tap shows the caption, second opens
      if (item?.href && (info.pointerType === 'mouse' || selected === item)) window.open(item.href, '_blank', 'noopener');
      else showCaption(item);
      return;
    }
    showCaption(item);
  }

  function show(i, dir = 1) {
    const n = data.categories.length;
    idx = ((i % n) + n) % n;
    lastDir = dir;
    const cat = data.categories[idx];
    [...tabs.children].forEach((t, k) => { t.classList.toggle('is-active', k === idx); t.setAttribute('aria-selected', k === idx); });
    tabs.children[idx]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    showCaption(null);

    // title swap (mobile selector)
    if (reduced) title.textContent = cat.name;
    else gsap.timeline()
      .to(title, { yPercent: -60 * dir, autoAlpha: 0, duration: 0.18, ease: 'power2.in' })
      .add(() => { title.textContent = cat.name; })
      .fromTo(title, { yPercent: 60 * dir }, { yPercent: 0, autoAlpha: 1, duration: 0.45, ease: 'expo.out' });

    const items = itemsOf(cat);
    ring?.setItems(items, dir);
    let next;
    if (items.length) {
      next = el('div', 'work-rail');
      items.forEach((p, k) => next.append(card(p, k)));
    } else {
      next = el('div', 'work-empty');
      next.append(el('strong', '', 'No published projects in this category yet.'), el('span', '', 'New work is on the way — check back soon.'));
    }
    const prev = list.firstElementChild;
    const enter = () => {
      list.replaceChildren(next);
      stage.classList.toggle('is-empty', !items.length); // cube lifts to make room for the note
      if (!ring && next.classList.contains('work-rail')) coverflow(next);
      const visibleItems = ring ? (next.classList.contains('work-empty') ? [next] : []) : (next.classList.contains('work-rail') ? [...next.children] : [next]);
      if (!reduced && visibleItems.length) gsap.fromTo(visibleItems, { x: 60 * dir, rotationY: -14 * dir, autoAlpha: 0, transformPerspective: 1000 }, {
        x: 0, rotationY: 0, autoAlpha: 1, duration: 0.8, ease: 'expo.out', stagger: 0.07, clearProps: 'transform',
      });
      onLayout?.();
    };
    if (prev && !reduced && !ring) gsap.to(prev, { x: -50 * dir, autoAlpha: 0, duration: 0.22, ease: 'power2.in', onComplete: enter });
    else enter();
  }

  document.querySelectorAll('.catnav-btn').forEach((b) => b.addEventListener('click', () => show(idx + Number(b.dataset.dir), Number(b.dataset.dir))));

  // DOM fallback (no WebGL): swipe the empty state / stage to change category
  let sx = 0, sy = 0;
  stage.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  stage.addEventListener('touchend', (e) => {
    if (ring) return; // with the ring, horizontal swipes turn the ring
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    const rail = list.querySelector('.work-rail');
    const canScroll = rail && rail.scrollWidth > rail.clientWidth + 4;
    if (!canScroll && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) show(idx + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1);
  }, { passive: true });

  const firstWithWork = () => {
    const design = data.categories.findIndex((c) => c.slug === 'design');
    if (design >= 0 && itemsOf(data.categories[design]).length) return design;
    return Math.max(0, data.categories.findIndex((c) => itemsOf(c).length));
  };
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
    show(keep >= 0 && itemsOf(data.categories[keep]).length ? keep : firstWithWork(), 1);
  });

  return {
    /** Switch to the WebGL ring once the 3D scene is up. */
    attachRing(r) {
      ring = r;
      stage.classList.add('is-ring');
      const cat = data.categories[idx];
      const rail = list.querySelector('.work-rail');
      rail?.querySelectorAll('.work-card').forEach((c) => gsap.set(c, { clearProps: 'transform' }));
      ring.setItems(cat ? itemsOf(cat) : [], lastDir);
      onLayout?.(); // the cube's Work slot moved into the ring centre
    },
    onSelect,
  };
}
