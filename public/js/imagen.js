// Direcciones de las imágenes de carta. Lo usan el servidor y las páginas, para que las dos partes pidan lo mismo.
// Una imagen es [ruta, versión, ancho, alto, tono]. Si la ruta empieza por /img/carta/ es un escaneo propio; si no, está en la wiki.
/** Proyecto de Vercel donde viven las fotos en la versión publicada. */
export const FOTOS = 'https://inazumatracker-fotos.vercel.app';
const WIKI = 'https://static.wikia.nocookie.net/inazuma-eleven/images';
/** Anchos a los que se guardan los escaneos propios, además del original (pipeline/prepara_escaneos.py usa los mismos). */
export const ANCHOS = [160, 240, 320, 480, 640, 960];
/** En la wiki además hay uno de 100, para las miniaturas de 48 a 60 px. Los propios no lo tienen en disco. */
const EN_WIKI = [100, ...ANCHOS];
/** Hasta este ancho, de la wiki se pide el original: ya lo tiene hecho, y las copias reducidas a veces las fabrica en el momento y tardan el doble. */
const ORIGINAL = 420;
/** Lo que se enseña de una carta de la que no hay ninguna foto. */
export const SIN = ['/img/sin-carta.svg', '1', 756, 1056];
const esSin = (im) => im[0] === SIN[0];
export const propia = (im) => im[0].startsWith('/img/carta/');
/** Los que existen de un escaneo propio de `w` píxeles: los que son bastante menores que él, y él mismo. */
export const anchosDe = (w) => [...ANCHOS.filter((a) => a < w * 0.9), w];
/** La imagen a `w` píxeles de ancho, o al siguiente tamaño que haya. Sin `w`, o si no llega, el original. */
export function foto(im, w) {
  const [ruta, ver, ancho] = im; if (esSin(im)) return ruta;
  if (propia(im)) return `${ruta}-${(w && anchosDe(ancho).find((a) => a >= w)) || ancho}.webp?v=${ver}`;
  const a = EN_WIKI.find((x) => x >= w) ?? w; return `${WIKI}/${ruta}/revision/latest${a && a < ancho && (a === 100 || ancho > ORIGINAL) ? `/scale-to-width-down/${a}` : ''}?cb=${ver}`;
}
/** Las resoluciones que se ofrecen, para que elija el navegador. Sin `tope`, todas las útiles hasta el original; con él, solo miniaturas. */
export function juego(im, tope) {
  if (esSin(im)) return `${im[0]} ${im[2]}w`;
  const w = im[2]; const l = (as) => as.map((a) => `${foto(im, a)} ${a}w`);
  if (propia(im)) return l(anchosDe(w).filter((a) => (tope ? a <= tope : a >= Math.min(320, w)))).join(', ');
  if (w <= ORIGINAL) return [...(tope < 200 && w > 111 ? l([100]) : []), `${foto(im)} ${w}w`].join(', ');
  if (tope) return [...l(EN_WIKI.filter((a) => a < w * 0.9 && a <= tope)), ...(w <= tope ? [`${foto(im)} ${w}w`] : [])].join(', ');
  const u = (a) => `${WIKI}/${im[0]}/revision/latest/scale-to-width-down/${a}?cb=${im[1]}`; const grande = w > 2400;
  return [...[320, 480, 720, 960, 1280, 1680].filter((a) => a < w).map((a) => `${u(a)} ${a}w`), `${grande ? u(2000) : foto(im)} ${grande ? 2000 : w}w`].join(', ');
}
/** De una dirección ya hecha a su imagen, sabiendo el ancho del original. Null si es de otro sitio, como una foto del usuario. */
export function deUrl(src, w) {
  if (src.endsWith(SIN[0])) return SIN;
  const a = /(\/img\/carta\/[\w-]+-\d)-\d+\.webp\?v=(\w+)$/.exec(src); if (a) return [a[1], a[2], w];
  const b = /^https:\/\/static\.wikia\.nocookie\.net\/inazuma-eleven\/images\/(.+)\/revision\/latest(?:\/scale-to-width-down\/\d+)?\?cb=(\d+)(?:&r=\d)?$/.exec(src); return b && [b[1], b[2], w];
}
export const deWiki = (src) => src.startsWith(WIKI);
/** La misma imagen de la wiki para volver a pedirla; la segunda vez, sin reducir. Cambia la dirección para no esperar a la petición atascada. */
export const deNuevo = (src, n) => `${(n ? src.replace(/\/scale-to-width-down\/\d+/, '') : src).replace(/&r=\d$/, '')}&r=${n + 1}`;
/** El referer de cada intento: primero el normal de la web y, si falla, sin él; luego otra vez el normal.
 * No pongas «no-referrer» de entrada: la protección de la wiki toma muchas de esas peticiones por robots y contesta 403 (en Chrome, casi la mitad). */
export const politica = (intento) => (intento % 2 ? 'no-referrer' : '');
