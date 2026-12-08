/* SLATEHOOD: docs (+ docs/verify), the token page and the 404: section scroll-spy, mobile section menu, entrance, supply from config. */
(() => {
  'use strict';
  const start = () => {
    const H = window.HD; if (!H) return setTimeout(start, 30);
    const { $, $$ } = H;

    /* scroll-spy: highlight the section in view in the left nav and the mobile menu */
    const secs = $$('.art section[id]');
    const links = $$('.dside a[href^="#"], .dmenu a[href^="#"]');
    if (secs.length && links.length && 'IntersectionObserver' in window) {
      const vis = new Map();
      const paint = () => { const cur = secs.find((s) => vis.get(s.id)); if (cur) links.forEach((a) => a.classList.toggle('is-on', a.getAttribute('href') === '#' + cur.id)); };
      const io = new IntersectionObserver((es) => { es.forEach((e) => vis.set(e.target.id, e.isIntersecting)); paint(); }, { rootMargin: '-90px 0px -55% 0px' });
      secs.forEach((s) => io.observe(s));
    }
    /* entrance (token page, 404) */
    if (!H.REDUCE && window.gsap && $('[data-hero]')) window.gsap.from('[data-hero]', { y: 24, opacity: 0, duration: 1.1, ease: 'expo.out', stagger: 0.07, delay: 0.05, clearProps: 'transform,opacity' });
    /* the mobile section menu closes after a pick */
    const dm = $('.dmenu'); if (dm) dm.addEventListener('click', (e) => { if (e.target.closest('a')) dm.open = false; });
    /* supply from config */
    $$('[data-supply]').forEach((el) => { if (H.CFG.supply) el.textContent = H.CFG.supply; });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
