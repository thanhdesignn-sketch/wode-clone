// CONTACT — LET'S WORK / CONNECT tabs + the form's expand → sending → sent states.
// The form is UI only (no backend in scope): submission is simulated.
export function initContact({ gsap, reduced }) {
  const tabs = [...document.querySelectorAll('.contact-tab')];
  const panels = { work: document.getElementById('panel-work'), connect: document.getElementById('panel-connect') };
  let current = 'work';

  function select(name) {
    if (name === current) return;
    const dir = name === 'connect' ? 1 : -1;
    const from = panels[current], to = panels[name];
    current = name;
    tabs.forEach((t) => { const on = t.dataset.tab === name; t.classList.toggle('is-active', on); t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; });
    const swap = () => {
      from.hidden = true; from.classList.remove('is-active');
      to.hidden = false; to.classList.add('is-active');
      if (reduced) return;
      const items = name === 'connect' ? to.querySelectorAll('.connect-title, li, .connect-info, .social-btn') : to.children;
      gsap.fromTo(items, { x: 24 * dir, autoAlpha: 0 }, { x: 0, autoAlpha: 1, duration: 0.55, ease: 'power3.out', stagger: 0.035, clearProps: 'transform' });
    };
    if (reduced) swap();
    else gsap.to(from, { x: -30 * dir, autoAlpha: 0, duration: 0.22, ease: 'power2.in', onComplete: () => { gsap.set(from, { clearProps: 'all' }); swap(); } });
  }
  tabs.forEach((t) => {
    t.addEventListener('click', () => select(t.dataset.tab));
    t.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault(); e.stopPropagation();
        const next = tabs[(tabs.indexOf(t) + 1) % tabs.length];
        next.focus(); select(next.dataset.tab);
      }
    });
  });

  // ---- form -----------------------------------------------------------------
  const form = panels.work;
  const email = form.querySelector('#f-email');
  const msg = form.querySelector('.form-msg');
  const buttons = [...form.querySelectorAll('.action-btn')];
  let busy = false;

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (busy) return;
    const btn = e.submitter && e.submitter.classList.contains('action-btn') ? e.submitter : buttons[0];
    const ok = email.value.trim() && email.checkValidity();
    email.classList.toggle('is-invalid', !ok);
    if (!ok) {
      msg.textContent = 'Please enter a valid email so we can reply.';
      email.focus();
      if (!reduced) gsap.fromTo(email, { x: -8 }, { x: 0, duration: 0.5, ease: 'elastic.out(1, 0.3)' });
      return;
    }
    msg.textContent = '';
    busy = true;
    const other = buttons.find((b) => b !== btn);
    const label = btn.querySelector('.action-label');
    const original = label.textContent;
    const d = reduced ? 0 : 0.45;
    gsap.to(other, { flexGrow: 0, flexBasis: 0, paddingLeft: 0, paddingRight: 0, borderWidth: 0, autoAlpha: 0, duration: d, ease: 'power3.inOut' });
    gsap.to(btn, { flexGrow: 1, duration: d, ease: 'power3.inOut' });
    btn.classList.add('is-loading');
    label.textContent = 'Sending...';
    btn.setAttribute('aria-busy', 'true');
    setTimeout(() => {
      btn.classList.replace('is-loading', 'is-success');
      label.textContent = 'Sent!';
      btn.removeAttribute('aria-busy');
      msg.textContent = '';
      if (!reduced) gsap.fromTo(btn, { scale: 0.96 }, { scale: 1, duration: 0.6, ease: 'elastic.out(1, 0.4)' });
      setTimeout(() => {
        form.reset();
        btn.classList.remove('is-success');
        label.textContent = original;
        gsap.to([btn, other], { clearProps: 'all', duration: 0 });
        busy = false;
      }, 2600);
    }, reduced ? 400 : 1300);
  });
  email.addEventListener('input', () => { email.classList.remove('is-invalid'); msg.textContent = ''; });
}
