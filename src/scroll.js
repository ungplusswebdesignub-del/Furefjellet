// Scroll-regi: Lenis + GSAP ScrollTrigger. camState.t (0–3) er fremdriften langs 3D-kamerabanen i scene.js.
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
gsap.registerPlugin(ScrollTrigger);
ScrollTrigger.config({ ignoreMobileResize: true });

export const camState = { t: 0 };
export let lenis = null;

export function initScroll({ reduce, onChapter }) {
  if (!reduce) {
    lenis = new Lenis({ duration: 1.25, easing: t => Math.min(1, 1.001 - Math.pow(2, -10 * t)), smoothWheel: true });
    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add(t => lenis.raf(t * 1000));
    gsap.ticker.lagSmoothing(0);
    lenis.stop(); // startes når preloaderen er ferdig
  }
  const main = document.querySelector('main'), secs = [...main.querySelectorAll('[data-cam]')];

  // Sammenhengende kamerabane: høye kapitler «holder» nesten stille, overgangene følger scrollen
  let tl = null;
  function buildPath() {
    if (tl) { tl.scrollTrigger.kill(); tl.kill(); }
    camState.t = 0;
    tl = gsap.timeline({ scrollTrigger: { trigger: main, start: 'top top', end: 'bottom bottom', scrub: reduce ? true : 1.2 } });
    secs.forEach((el, i) => {
      const k = +el.dataset.cam, h = el.offsetHeight, hold = Math.max(0, h - window.innerHeight), next = secs[i + 1];
      if (hold > 1) tl.to(camState, { t: next ? k + 0.12 : k, duration: hold, ease: 'none' });
      if (next) tl.to(camState, { t: +next.dataset.cam, duration: h - hold, ease: 'sine.inOut' });
    });
  }
  buildPath();
  let w = window.innerWidth, timer;
  window.addEventListener('resize', () => { // høyden endres av mobilens adresselinje – bygg bare om når bredden endres
    if (window.innerWidth === w) return; w = window.innerWidth;
    clearTimeout(timer); timer = setTimeout(() => { buildPath(); ScrollTrigger.refresh(); }, 200);
  });

  secs.forEach(el => ScrollTrigger.create({ trigger: el, start: 'top 50%', end: 'bottom 50%', onToggle: s => { if (s.isActive) onChapter(el.dataset.chapter); } }));

  // Bildestripen glir sidelengs (på mobil sveipes den i stedet)
  const track = document.querySelector('.strip-track');
  // Bildene har naturlig bredde: lengden på stripen er først kjent når alle er lastet
  const imgs = [...track.querySelectorAll('img')]; imgs.forEach(i => { i.loading = 'eager'; });
  Promise.all(imgs.map(i => i.decode().catch(() => {}))).then(() => ScrollTrigger.refresh());
  gsap.matchMedia().add('(min-width: 861px)', () => {
    gsap.fromTo(track, { x: 0 }, { x: () => -Math.max(0, track.scrollWidth - window.innerWidth), ease: 'none', scrollTrigger: { trigger: '#galleri', start: 'top 60%', end: 'bottom 55%', scrub: reduce ? true : 1, invalidateOnRefresh: true } });
  });
  document.fonts?.ready.then(() => { buildPath(); ScrollTrigger.refresh(); });
  return () => ScrollTrigger.refresh();
}

// Maskerte linjer og skarpe avsløringer
export function initReveals(reduce) {
  if (reduce) { gsap.set('.rv', { visibility: 'visible' }); return; }
  gsap.set('.lines .ln-i', { yPercent: 115 });
  document.querySelectorAll('.lines').forEach(el => gsap.to(el.querySelectorAll('.ln-i'), { yPercent: 0, duration: 1.25, stagger: 0.12, ease: 'power4.out', scrollTrigger: { trigger: el, start: 'top 86%', once: true } }));
  document.querySelectorAll('.rv').forEach(el => gsap.fromTo(el, { visibility: 'visible', clipPath: 'inset(0% 0% 100% 0%)', y: 26 }, { clipPath: 'inset(0% 0% 0% 0%)', y: 0, duration: 1.1, ease: 'power3.out', clearProps: 'clipPath,transform', scrollTrigger: { trigger: el, start: 'top 90%', once: true } }));
}
export function heroIntro(reduce) {
  if (reduce) return;
  gsap.fromTo('.hero-title .ln-i', { yPercent: 112 }, { yPercent: 0, duration: 1.7, ease: 'power4.out', delay: 0.35 });
  gsap.fromTo('.hero-foot>*,.hero-coords,.scroll-cue', { clipPath: 'inset(0% 0% 100% 0%)', y: 18 }, { clipPath: 'inset(0% 0% 0% 0%)', y: 0, duration: 1.1, stagger: 0.1, ease: 'power3.out', delay: 0.8, clearProps: 'clipPath,transform' });
}
