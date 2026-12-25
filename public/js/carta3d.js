// Carta en 3D: se inclina, se arrastra para girarla, tiene dorso propio, brillo en las rarezas altas y vista ampliada.
// Solo cambia transform y opacity. El bucle se para cuando la carta está quieta, fuera de pantalla o con la pestaña oculta.
import { deUrl, juego as todas } from './imagen.js';
const quieto = matchMedia('(prefers-reduced-motion: reduce)');
const FUERTE = ['LR', 'DR', 'XR', 'VS', '11R', '★6'];
/** 0 sin brillo, 1 suave, 2 fuerte */
export const brillo = (rar, variante = '') => (FUERTE.includes(rar) ? 2 : rar === 'SR' || rar === '★5' || /kira|parallel|kakugen/i.test(variante) ? 1 : 0);
const el = (t, c, p = {}) => Object.assign(document.createElement(t), { className: c, ...p });
const lim = (v, a) => Math.max(-a, Math.min(a, v));
const vivas = new WeakMap();
/** Todas las resoluciones útiles de un escaneo hasta el original, sin ampliarlo nunca. Vacío si la imagen es de otro sitio. */
export const juego = (src, w) => { const im = w ? deUrl(src, w) : null; return im ? todas(im) : ''; };
/** Tamaño máximo según el escaneo, igual que en views.js: p por debajo de 350 px de lado corto, m hasta 600, g el resto. */
export const talla = (w, h) => { const n = Math.min(w, h); return n < 350 ? 'p' : n < 600 ? 'm' : 'g'; };
/** Todas miden lo mismo, sea cual sea su escaneo; solo cambia si es vertical o apaisada. */
const ANCHO = 380, ANCHO_H = 532;
const formato = (w, h) => (w > h ? (w / h > 1.52 ? '0 0 860 540' : '0 0 880 630') : '0 0 630 880');
const vista = new IntersectionObserver((l) => { for (const e of l) vivas.get(e.target)?.ve(e.isIntersecting); }, { rootMargin: '40px' });

class Carta {
  constructor(caja) {
    this.caja = caja; const c = this.carta = caja.querySelector('.c3d-carta'); const f = this.frente = c.querySelector('.c3d-frente');
    this.img = f.querySelector('img:not(.previa)');
    for (let i = 0; i < 4; i++) c.prepend(el('span', `c3d-canto c3d-canto-${i}`));
    const d = el('div', 'c3d-cara c3d-dorso'); d.append(el('img', '', { alt: '', draggable: false, referrerPolicy: 'no-referrer' })); c.append(d); this.dorso();
    this.foil = el('span', 'c3d-foil'); this.luz = el('span', 'c3d-luz'); f.append(this.foil, this.luz); this.luzD = el('span', 'c3d-luz'); d.append(this.luzD);
    this.suelo = caja.querySelector('.c3d-suelo'); if (this.img) this.img.draggable = false;
    // Las caras se pintan a varias veces su tamaño y se reducen: al girar, el navegador las aplana a 1x y sin esto se ven borrosas
    this.s = Number(getComputedStyle(caja).getPropertyValue('--s')) || 1;
    this.libre = 'libre' in caja.dataset; this.reposo = 'reposo' in caja.dataset && !quieto.matches;
    Object.assign(this, { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, base: 0, mx: 0, my: 0, gx: 0, gy: 0, dentro: false, arrastra: false, rapido: 1 });
    if ('entra' in caja.dataset && !quieto.matches) this.y = -200;
    this.escucha(); this.pinta(); vista.observe(caja); caja.classList.add('is-viva');
  }
  /** Pone detrás lo que diga data-dorso y, si falta o no carga, el dibujo de su serie. Con data-gira va de pie en una carta tumbada. */
  dorso() {
    const { dorso, serie } = this.caja.dataset, i = this.carta.querySelector('.c3d-dorso img'), dibujo = `/img/dorso-${serie || 'ie'}.svg`; i.dataset.respaldo = dibujo; i.hidden = false; i.classList.toggle('is-girada', 'gira' in this.caja.dataset);
    i.src = dorso || dibujo;
  }
  ve(si) { this.visible = si; if (si) this.anda(); }
  anda() { if (this.raf || !this.visible || document.hidden) return; this.antes = performance.now(); this.raf = requestAnimationFrame(this.paso); }
  paso = (t) => {
    this.raf = 0; if (!this.caja.isConnected) { vista.unobserve(this.caja); return; }
    if (!this.visible || document.hidden) return;
    let dt = Math.min(0.05, (t - this.antes) / 1000); this.antes = t;
    const reposa = this.reposo && !this.dentro && !this.arrastra && !this.tecla;
    if (!this.arrastra) {
      const s = t / 1000; this.ty = this.base + this.mx + this.gx + (this.tecla ?? 0) + (reposa ? Math.sin(s * 0.75) * 19 : 0); this.tx = this.my + this.gy + (reposa ? Math.sin(s * 0.53) * 5 : 0);
    }
    if (quieto.matches) { this.x = this.tx; this.y = this.ty; this.vx = this.vy = 0; } else {
      const S = this.arrastra ? 900 : 70 * this.rapido, C = this.arrastra ? 60 : 13 * Math.sqrt(this.rapido);
      for (; dt > 0; dt -= 0.008) { const h = Math.min(dt, 0.008); this.vx += (S * (this.tx - this.x) - C * this.vx) * h; this.vy += (S * (this.ty - this.y) - C * this.vy) * h; this.x += this.vx * h; this.y += this.vy * h; }
    }
    this.pinta();
    if (this.trueque && Math.cos(this.y * Math.PI / 180) < 0) { this.trueque(); this.trueque = null; }
    const fin = Math.abs(this.tx - this.x) + Math.abs(this.ty - this.y) < 0.05 && Math.abs(this.vx) + Math.abs(this.vy) < 0.2;
    if (fin) { this.rapido = 1; if (!reposa && !this.arrastra) { this.x = this.tx; this.y = this.ty; this.pinta(); return; } }
    this.raf = requestAnimationFrame(this.paso);
  };
  pinta() {
    const { x, y } = this; const a = (((y % 360) + 540) % 360) - 180; const cara = Math.abs(a) > 90 ? lim(a - Math.sign(a) * 180, 90) : a; const g = Math.min(1, Math.hypot(cara, x) / 28);
    this.carta.style.transform = `translateZ(-1.6px) rotateX(${x.toFixed(2)}deg) rotateY(${y.toFixed(2)}deg)`;
    this.foil.style.transform = `scale(${this.s}) translate3d(${(cara * 0.62).toFixed(2)}%, ${(x * 0.7).toFixed(2)}%, 0)`; this.foil.style.opacity = (0.34 + g * 0.5).toFixed(3);
    const luz = `scale(${this.s}) translate3d(${(-cara * 0.9).toFixed(2)}%, ${(x * 1.1).toFixed(2)}%, 0)`; this.luz.style.transform = luz; this.luzD.style.transform = luz; this.luz.style.opacity = this.luzD.style.opacity = (0.25 + g * 0.6).toFixed(3);
    if (this.suelo) { const w = Math.abs(Math.cos(a * Math.PI / 180)); this.suelo.style.transform = `scaleX(${(0.35 + w * 0.65).toFixed(3)})`; }
  }
  escucha() {
    const c = this.caja; let id = null, x0, y0, ox, oy, lx, lt, v = 0, movido = false;
    c.addEventListener('pointerdown', (e) => { if (e.button || id !== null) return; id = e.pointerId; x0 = lx = e.clientX; y0 = e.clientY; lt = e.timeStamp; ox = this.y; oy = this.x; v = 0; movido = false; });
    c.addEventListener('pointermove', (e) => {
      if (id === null) { if (e.pointerType === 'mouse' && !quieto.matches) this.apunta(e); return; }
      if (e.pointerId !== id) return; const dx = e.clientX - x0, dy = e.clientY - y0;
      if (!this.arrastra) { if (Math.hypot(dx, dy) < 7 || (!this.libre && e.pointerType !== 'mouse' && Math.abs(dx) < Math.abs(dy))) return; this.arrastra = movido = true; this.tecla = undefined; c.setPointerCapture(id); c.classList.add('is-cogida'); }
      v = v * 0.6 + ((e.clientX - lx) / Math.max(1, e.timeStamp - lt)) * 0.4; lx = e.clientX; lt = e.timeStamp;
      const k = 200 / Math.max(180, c.clientWidth); this.ty = ox + dx * k; this.tx = lim(oy - dy * k * 0.6, 32); this.anda();
    });
    const suelta = (e) => {
      if (e.pointerId !== id) return; id = null; if (!this.arrastra) return; this.arrastra = false; c.classList.remove('is-cogida'); this.mx = this.my = 0; this.dentro = false;
      this.base = Math.round((this.ty + (e.type === 'pointerup' && e.timeStamp - lt < 80 ? v * 130 : 0)) / 180) * 180; this.anda();
    };
    c.addEventListener('pointerup', suelta); c.addEventListener('pointercancel', suelta);
    c.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !this.arrastra) { this.mx = this.my = 0; this.dentro = false; this.anda(); } });
    c.addEventListener('dragstart', (e) => e.preventDefault());
    c.addEventListener('click', (e) => { if (movido) { movido = false; e.preventDefault(); e.stopPropagation(); return; } if (!this.libre && 'ampliar' in c.dataset) amplia(c); }, true);
    c.addEventListener('keydown', (e) => {
      if (e.target !== c || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); this.tecla = (this.tecla ?? 0) + (e.key === 'ArrowLeft' ? -30 : 30); if (Math.abs(this.tecla) >= 180) { this.base += Math.sign(this.tecla) * 180; this.tecla -= Math.sign(this.tecla) * 180; } this.anda(); }
      if (e.key === 'Home') { e.preventDefault(); this.derecha(); }
      if (e.key === ' ') { e.preventDefault(); this.gira(); }
      if (e.key === 'Enter' && 'ampliar' in c.dataset) { e.preventDefault(); amplia(c); }
    });
    c.addEventListener('blur', () => { if (this.tecla !== undefined) { this.base = Math.round((this.base + this.tecla) / 180) * 180; this.tecla = undefined; this.anda(); } });
  }
  apunta(e) { const r = this.caja.getBoundingClientRect(); this.dentro = true; this.mx = lim(((e.clientX - r.x) / r.width - 0.5) * 38, 19); this.my = lim(-((e.clientY - r.y) / r.height - 0.5) * 26, 13); this.anda(); }
  gira() { this.tecla = undefined; this.base += 180; this.anda(); return Math.abs(this.base / 180) % 2 === 1; }
  derecha() { this.tecla = undefined; this.base = Math.round(this.base / 360) * 360; this.anda(); }
  /** Cambia de carta mientras da una vuelta entera. Si ya estaba girando, aprovecha esa vuelta: así no se ve a medias la de antes. */
  cambia(hazlo) {
    if (quieto.matches || !this.visible) { this.trueque = null; hazlo(); return; }
    const girando = !!this.trueque; this.trueque = hazlo; if (girando) return; this.derecha(); this.base += 360; this.rapido = 1.7; this.anda();
  }
  /** Deja la carta de frente y con el cambio que estuviera a medias ya hecho. */
  asienta() { const t = this.trueque; this.trueque = null; t?.(); this.derecha(); if (t) { this.y = this.base; this.vy = 0; } this.pinta(); this.anda(); }
  /** Se acaba de conseguir: sube, da una vuelta y cae. */
  salta() { if (quieto.matches) return; this.derecha(); this.base += 360; this.rapido = 2.2; this.anda(); this.caja.animate([{ transform: 'none' }, { transform: 'translateY(-34px)', offset: 0.4, easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)' }, { transform: 'translateY(4px)', offset: 0.8 }, { transform: 'none' }], { duration: 640, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' }); }
  pausa(si) { this.reposo = !si; this.anda(); }
}

/** Da vida a una carta ya puesta en la página. */
export function activa(caja) { if (!vivas.has(caja)) vivas.set(caja, new Carta(caja)); return vivas.get(caja); }
export const de = (caja) => vivas.get(caja);

/** Crea una carta. `w` y `h` son el tamaño del escaneo original; `detras` es el escaneo de la otra cara, si la hay. */
export function carta3d({ src, w, h, previa = '', srcset = juego(src, w), sizes = '', rar = '', variante = '', alt = '', nombre = '', codigo = '', serie = 'ie', detras = '', gira = false, entra = false, reposo = false, libre = false, ampliar = false }) {
  const caja = el('div', 'c3d'); const d = caja.dataset; d.brillo = brillo(rar, variante); d.serie = serie; d.talla = talla(w, h); if (detras) d.dorso = detras; if (gira) d.gira = ''; if (entra) d.entra = ''; if (reposo) d.reposo = ''; if (libre) d.libre = ''; if (ampliar) d.ampliar = '';
  caja.classList.toggle('is-wide', w > h); const hueco = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); hueco.setAttribute('viewBox', formato(w, h)); d.px = Math.min(w, h); hueco.setAttribute('class', 'c3d-talla'); hueco.setAttribute('aria-hidden', 'true');
  const img = el('img', '', { alt, decoding: 'async', referrerPolicy: 'no-referrer' }); if (srcset) { img.sizes = sizes || `${w > h ? ANCHO_H : ANCHO}px`; img.srcset = srcset; } img.src = src;
  const sin = el('span', 'c3d-sin'); sin.setAttribute('aria-hidden', 'true'); sin.append(el('b', '', { textContent: nombre || alt.replace(/^Carta /, '') }), el('span', '', { textContent: codigo }));
  const f = el('div', 'c3d-cara c3d-frente'); f.append(sin); if (previa) f.append(el('img', 'previa', { src: previa, alt: '', referrerPolicy: 'no-referrer' })); f.append(img); const c = el('div', 'c3d-carta'); c.append(hueco, f); caja.append(el('span', 'c3d-suelo'), c);
  caja.tabIndex = 0; caja.setAttribute('role', 'group'); caja.setAttribute('aria-label', `${alt}. Flechas izquierda y derecha para girarla${ampliar ? ', Intro para ampliarla' : ''}.`);
  activa(caja); return caja;
}

/* ---------- vista ampliada ---------- */
let visor, abierto = 0;
/** Enseña la carta a pantalla completa: siempre más grande que donde estaba, entera y centrada. La medida la pone el CSS, así que vale también al girar el móvil. */
function amplia(caja) {
  if (visor?.open) return; de(caja)?.asienta();
  const i = caja.querySelector('.c3d-frente img:not(.previa)'); const [w, h] = caja.querySelector('.c3d-talla').getAttribute('viewBox').split(' ').slice(2).map(Number); const { serie, dorso, px, foto } = caja.dataset; const r = w / h;
  const ancho = Math.round(Math.min(innerWidth - 12, (innerHeight - 92) * r));
  const grande = carta3d({ src: i.src, srcset: i.srcset || juego(i.src, w), sizes: `${ancho}px`, previa: i.naturalWidth ? i.currentSrc || i.src : '', w, h, alt: i.alt, nombre: caja.querySelector('.c3d-sin b')?.textContent, codigo: caja.querySelector('.c3d-sin span')?.textContent, serie, detras: dorso, gira: 'gira' in caja.dataset, libre: true, entra: true });
  grande.dataset.brillo = caja.dataset.brillo; grande.style.setProperty('--r', r);
  if (!visor) {
    visor = el('dialog', 'visor'); const b = el('div', 'visor-mandos'); const g = el('button', 'btn btn-quiet', { type: 'button', textContent: 'Dar la vuelta' }), x = el('button', 'btn', { type: 'button', textContent: 'Cerrar' }), n = el('a', 'visor-nota', { textContent: 'Escaneo pequeño. Usar mi foto' });
    g.onclick = () => de(visor.querySelector('.c3d')).gira(); x.onclick = () => visor.close(); n.onclick = () => visor.close(); b.append(g, x, n); visor.append(el('div', 'visor-carta'), b);
    // el segundo toque de un doble toque cae ya sobre la vista ampliada: no debe cerrarla
    visor.addEventListener('click', (e) => { if (performance.now() - abierto > 450 && (e.target === visor || e.target.classList.contains('visor-carta'))) visor.close(); }); visor.addEventListener('close', () => visor.querySelector('.visor-carta').replaceChildren()); addEventListener('pagehide', () => visor.close()); document.body.append(visor);
  }
  const nota = visor.querySelector('.visor-nota'); nota.hidden = !(Number(px) < 350) || 'mia' in caja.dataset || !foto; nota.href = `/carta/${foto}#mifoto`;
  visor.setAttribute('aria-label', `${i.alt}, ampliada`); visor.querySelector('.visor-carta').replaceChildren(grande);
  visor.showModal(); abierto = performance.now(); grande.focus({ preventScroll: true });
}

/* ---------- mandos y giroscopio ---------- */
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-c3d-mando]'); if (!b) return; const caja = b.closest('[data-c3d-zona]')?.querySelector('.c3d'); const c = de(caja); if (!c) return;
  if (b.dataset.c3dMando === 'girar') c.gira();
  if (b.dataset.c3dMando === 'ampliar') amplia(caja);
  if (b.dataset.c3dMando === 'pausa') { const si = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', si); c.pausa(si); }
});
for (const c of document.querySelectorAll('.c3d')) activa(c);
for (const b of document.querySelectorAll('[data-c3d-mando]')) b.hidden = b.dataset.c3dMando === 'pausa' && quieto.matches;
document.addEventListener('visibilitychange', () => { if (!document.hidden) for (const c of document.querySelectorAll('.c3d')) de(c)?.anda(); });
// Solo donde no hace falta pedir permiso (Android): en iPhone saldría un aviso y no compensa.
if (window.DeviceOrientationEvent && !DeviceOrientationEvent.requestPermission && matchMedia('(hover: none)').matches && !quieto.matches) {
  let b0, g0; addEventListener('deviceorientation', (e) => {
    if (e.beta == null || e.gamma == null) return; b0 ??= e.beta; g0 ??= e.gamma; b0 += (e.beta - b0) * 0.02; g0 += (e.gamma - g0) * 0.02;
    for (const x of document.querySelectorAll('.c3d')) { const c = de(x); if (!c?.visible) continue; const gx = lim((e.gamma - g0) * 0.9, 16), gy = lim(-(e.beta - b0) * 0.7, 11); if (Math.abs(gx - c.gx) + Math.abs(gy - c.gy) < 0.3) continue; c.gx = gx; c.gy = gy; c.anda(); }
  }, { passive: true });
}
