// Direcciones de las imágenes de carta. Lo usan el servidor y las páginas, para que las dos partes pidan lo mismo.
// Una imagen es [ruta, versión, ancho, alto, tono]. Si la ruta empieza por /img/carta/ es un escaneo propio; si no, está en la wiki.
const WIKI = 'https://static.wikia.nocookie.net/inazuma-eleven/images';
/** Anchos a los que se guardan los escaneos propios (pipeline/prepara_escaneos.py), además del original. */
export const ANCHOS = [160, 320, 480, 720];
export const propia = (im) => im[0].startsWith('/img/carta/');
const anchos = (w) => [...ANCHOS.filter((a) => a < w), w];
/** La imagen a `w` píxeles de ancho, o la más cercana por arriba. Sin `w`, o si no llega, el original. */
export function foto(im, w) {
  const [ruta, ver, ancho] = im;
  if (propia(im)) return `${ruta}-${anchos(ancho).find((a) => w && a >= w) ?? ancho}.webp?v=${ver}`;
  return `${WIKI}/${ruta}/revision/latest${w && w < ancho ? `/scale-to-width-down/${w}` : ''}?cb=${ver}`;
}
/** Todas las resoluciones útiles hasta el original, para que el navegador elija según el tamaño y la densidad de la pantalla. */
export function juego(im) {
  const w = im[2]; if (propia(im)) return anchos(w).map((a) => `${foto(im, a)} ${a}w`).join(', ');
  return [...[320, 480, 720, 960, 1280, 1680].filter((a) => a < w).map((a) => `${foto(im, a)} ${a}w`), `${foto(im, w > 2400 ? 2000 : 0)} ${w > 2400 ? 2000 : w}w`].join(', ');
}
/** De una dirección ya hecha a su imagen, sabiendo el ancho del original. Null si es de otro sitio, como una foto del usuario. */
export function deUrl(src, w) {
  const a = /(\/img\/carta\/[\w-]+-\d)-\d+\.webp\?v=(\w+)$/.exec(src); if (a) return [a[1], a[2], w];
  const b = /^https:\/\/static\.wikia\.nocookie\.net\/inazuma-eleven\/images\/(.+)\/revision\/latest(?:\/scale-to-width-down\/\d+)?\?cb=(\d+)$/.exec(src); return b && [b[1], b[2], w];
}
