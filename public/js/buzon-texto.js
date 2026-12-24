// Lo que se puede sacar de un texto compartido, sin abrir ningún enlace. Lo usan la página y el servidor.
const PAISES_VINTED = 'es|fr|it|pt|de|be|nl|lu|at|ie|com|co\\.uk|pl|cz|sk|lt|lv|ee|se|dk|fi|hu|ro|hr|gr|si';
const WEBS = [['Vinted', new RegExp(`^(?:www\\.)?vinted\\.(?:${PAISES_VINTED})$`)], ['Wallapop', /^(?:[a-z]{1,4}\.)?wallapop\.com$/]];
export const MONEDAS = ['EUR', 'GBP', 'USD', 'JPY'];

/** Web, enlace limpio (sin rastreo) y clave, que es la misma para un anuncio aunque cambie su título. `error` si no sirve. */
export function leeEnlace(texto) {
  let u;
  try { u = new URL(String(texto ?? '').trim()); } catch { return { error: 'Eso no es un enlace.' }; }
  const host = u.hostname.toLowerCase(); const web = WEBS.find(([, r]) => r.test(host))?.[0];
  if (!web || !/^https?:$/.test(u.protocol) || u.port || u.username) return { error: 'El enlace tiene que ser de Vinted o Wallapop.' };
  if (/^\/(?:[a-z]{2}\/)?(?:members?|users?|usuarios?|profile|perfil)(?:\/|$)/i.test(u.pathname)) return { error: 'Ese enlace es de un perfil. Copia el del anuncio.' };
  const ruta = u.pathname.replace(/\/+$/, ''); const url = `https://${host}${ruta}`.slice(0, 500);
  const vinted = web === 'Vinted' && /^\/(?:[a-z]{2}\/)?items\/(\d{3,15})(?:-[^/]*)?$/.exec(ruta);
  if (vinted) return { web, url, clave: `https://${host.replace(/^(?:www\.)?/, 'www.')}/items/${vinted[1]}` };
  const walla = web === 'Wallapop' && /^\/(?:[a-z]{2}\/)?item\/([\w%.~-]{3,300})$/.exec(ruta);
  if (walla) return { web, url, clave: `https://es.wallapop.com/item/${walla[1].toLowerCase()}` };
  if (ruta.length < 2) return { error: 'Ese enlace es de la portada. Copia el del anuncio.' };
  if (/^\/(?:[a-z]{2}\/)?(?:catalog|search|brand|app\/search)(?:\/|$)/i.test(ruta)) return { error: 'Ese enlace es de una búsqueda. Copia el del anuncio.' };
  return { web, url, clave: url }; // enlace corto de la app
}

const NUM = String.raw`\d{1,3}(?:[.,\s ]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`;
const PRECIO = new RegExp(String.raw`(?<![\d.,])(?:(€|£|\$|¥|￥)\s?(${NUM})|(${NUM})\s?(€|£|\$|¥|円|euros?\b|eur\b|gbp\b|usd\b|jpy\b))`, 'giu');
const SIMBOLO = { '€': 'EUR', euro: 'EUR', euros: 'EUR', eur: 'EUR', '£': 'GBP', gbp: 'GBP', $: 'USD', usd: 'USD', '¥': 'JPY', '￥': 'JPY', 円: 'JPY', jpy: 'JPY' };
/** «1.234,50», «1,234.50», «12,5» o «1 200» a número. NaN si no se entiende. */
export function leeImporte(s) {
  let t = String(s ?? '').replace(/[\s €£$¥￥]/g, '');
  if (!/^\d[\d.,]*$/.test(t)) return NaN;
  const dec = /[.,](\d{1,2})$/.exec(t); const entero = (dec ? t.slice(0, dec.index) : t);
  if (/[.,]/.test(entero) && !/^\d{1,3}(?:[.,]\d{3})+$/.test(entero)) return NaN;
  t = entero.replace(/[.,]/g, '') + (dec ? `.${dec[1]}` : '');
  return Number(t);
}
const precios = (t) => [...t.matchAll(PRECIO)].map((m) => ({ precio: leeImporte(m[2] ?? m[3]), moneda: SIMBOLO[(m[1] ?? m[4]).toLowerCase()] })).filter((p) => p.precio > 0);

const ENLACE = /https?:\/\/[^\s<>"']+/gi;
/** Frases que ponen las propias webs al compartir: nombran la web y a veces al vendedor. */
const deLaWeb = (f) => /\b(?:vinted|wallapop)\b/i.test(f) && /\b(?:mira|echa|vistazo|encontrado|descubre|interesar|gust\w+|comparte|compart\w+|check|look|found|regarde|guarda|anuncio de|art[ií]culo de)\b/i.test(f);
const limpia = (t) => t.replace(ENLACE, ' ').replace(/\s*[|·–—-]\s*(?:vinted|wallapop)\b.*$/i, '').replace(PRECIO, ' ').replace(/\s+/g, ' ').replace(/(?:\s+(?:por|for))?(?:\s+(?:en|on|su|sur|at)\s+(?:vinted|wallapop))\s*:?\s*$/i, '').replace(/^[\s"'«»“”:,.|·–—-]+|[\s"'«»“”:,|·–—-]+$/g, '').trim();
/** Quita correos, teléfonos y menciones: el título puede acabar junto a los precios, que son públicos. */
export const sinDatosPersonales = (t) => String(t ?? '').replace(/\S+@\S+\.\S+/g, ' ').replace(/(^|\s)@[\w.-]+/g, ' ').replace(ENLACE, ' ').replace(/(?<![\w/-])\+?\d(?:[\s.-]?\d){8,14}(?![\w/-])/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim();

function tituloDe(titulo, texto, enlace) {
  const frases = (t) => String(t ?? '').split(/[\r\n]+|(?<=[!?])\s+/).filter((f) => f.trim() && !deLaWeb(f)).map(limpia);
  const bueno = (t) => t.length >= 4 && /\p{L}{3}/u.test(t) && !/^(?:vinted|wallapop)$/i.test(t);
  const entre = /[«“"]([^«»“”"]{4,120})[»”"]/.exec(String(texto ?? ''))?.[1];
  const slug = (/\/item\/(.+?)(?:-\d+)?$/.exec(enlace?.url ?? '') ?? /\/items\/\d+-(.+)$/.exec(enlace?.url ?? ''))?.[1];
  let ruta = ''; try { ruta = decodeURIComponent(slug ?? '').replaceAll('-', ' '); } catch { /* enlace mal codificado */ }
  return sinDatosPersonales([...frases(titulo), limpia(entre ?? ''), ...frases(texto), ruta].find(bueno) ?? '').slice(0, 120);
}

/** Pistas de un texto compartido: { web, url, clave, titulo, precio, moneda, variosPrecios, por, n }. Lo que no está claro no viene. */
export function extrae({ titulo = '', texto = '', enlace = '' } = {}) {
  const todo = [enlace, texto, titulo].map((x) => String(x ?? '').slice(0, 4000)).join('\n'); const r = {};
  for (const [u] of todo.matchAll(ENLACE)) { const e = leeEnlace(u.replace(/[).,;!?\]}»”]+$/, '')); if (!e.error && !r.url) Object.assign(r, e); }
  const p = precios(`${titulo}\n${texto}`.replace(ENLACE, ' '));
  if (p.length) { Object.assign(r, p[0]); if (p.some((x) => x.precio !== p[0].precio)) r.variosPrecios = true; }
  const t = tituloDe(titulo, texto, r); if (t) r.titulo = t;
  const n = /(?<![\d/-])(\d{1,4})\s*(?:cartas?|cromos|cards?|cartes?|carte|枚)(?!\p{L})/iu.exec(t)?.[1];
  if (Number(n) > 1) Object.assign(r, { por: 'lote', n: Number(n) }); else if (/\b(?:lote|pack|lot|colecci[oó]n|bundle)\b/i.test(t)) r.por = 'lote';
  return r;
}
