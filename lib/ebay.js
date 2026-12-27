// Anuncios abiertos de una carta en eBay, por su API oficial y al momento. Solo se enseñan, con su enlace:
// el contrato de eBay prohíbe calcular precios con ellos, así que no se guardan ni tocan el valor de ninguna carta.
// Sin EBAY_CLIENT_ID y EBAY_CLIENT_SECRET no hace nada.
const API = 'https://api.ebay.com', HORA = 3600e3, MAX = 1500, R = String.raw;
const LOTE = /\b(?:lots?|lotes?|lotto|lotti|set|sets|boosters?|display|pack|bundle|collection|colecci[oó]n|joblot)\b|\d\s*(?:cartas|cards|cartes|karten)\b|\bx\s*[2-9]\b/i;
const ENLACE = /^https:\/\/www\.ebay\.[a-z.]+\/itm\/(?:[^/?]+\/)?(\d+)/;
const liso = (t) => t.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/** Si el título de un anuncio es de esa carta, suelta. `s`: su expansión. */
export function esDe(titulo, c, s) {
  const t = titulo.normalize('NFKC').replace(/−/g, '-'), n = Number(c.num); if (!n || LOTE.test(t)) return false;
  const de = new RegExp(R`(?<!\d)0*${n}\s*/\s*0*(\d{2,3})(?!\d)`).exec(t); if (de && Number(de[1]) !== s.n) return false;
  const num = R`0*${n}(?!\d)`, promo = /^IG-([PA]\d)$/.exec(c.set)?.[1];
  if (/^\d-\d$/.test(c.set)) return new RegExp(R`(?<![\w-])${c.set}(?:\s*-\s*${num}|[\s/]*${num}\s*/)`).test(t);
  if (promo || /^P\d?$/.test(c.set)) return new RegExp(R`(?<!EP-)\b${promo ? `(?:IG-?)?${promo}` : c.set}\s*-\s*${num}`, 'i').test(t) && (promo || !/\bGO\b/.test(t));
  const cod = new RegExp(R`(?<![A-Za-z\d])${c.set.replace(/-/g, R`\s*-?\s*`)}\s*[-/ ]?\s*${num}`, 'i').test(t); if (cod || !s.eu || !de || /japan|japon|giappon/i.test(t)) return cod; // «Earthquake 1-1 069/100» no es la FF-069
  const x = ` ${liso(t)} `; return liso(c.name).split(/[^a-z]+/).some((p) => p.length > 3 && x.includes(p));
}
/** Lo que se le pide al buscador de eBay para esa carta. */
export const busca = (c, s) => (s.eu ? `inazuma eleven (${Number(c.num)}/${s.n},${c.num.padStart(3, '0')}/${s.n},${c.set}${c.num})` : `inazuma ${c.set.replace(/^IG-(?=[PA]\d)/, '')} ${c.num}`);

let llave = null; const vistos = new Map();
async function token(pide) {
  if (llave?.hasta > Date.now()) return llave.t;
  const clave = Buffer.from(`${process.env.EBAY_CLIENT_ID}:${process.env.EBAY_CLIENT_SECRET}`).toString('base64');
  const r = await pide(`${API}/identity/v1/oauth2/token`, { method: 'POST', signal: AbortSignal.timeout(6000), headers: { authorization: `Basic ${clave}`, 'content-type': 'application/x-www-form-urlencoded' }, body: `grant_type=client_credentials&scope=${encodeURIComponent(`${API}/oauth/api_scope`)}` });
  if (!r.ok) throw new Error(`eBay no da acceso (${r.status})`);
  const j = await r.json(); llave = { t: j.access_token, hasta: Date.now() + (j.expires_in - 120) * 1000 }; return llave.t;
}
const euros = (p) => (p?.currency === 'EUR' && Number.isFinite(Number(p.value)) ? Number(p.value) : null);
/** Los anuncios de esa carta: primero los de precio fijo, del más barato al más caro. Se recuerdan una hora; si eBay falla, ninguno. */
export async function anuncios(c, s, pide = fetch) {
  if (!process.env.EBAY_CLIENT_ID || !process.env.EBAY_CLIENT_SECRET || c.var) return [];
  const ya = vistos.get(c.id); if (ya?.hasta > Date.now()) return ya.l;
  let l = [], dura = HORA;
  try {
    const mira = async (web) => {
      const r = await pide(`${API}/buy/browse/v1/item_summary/search?${new URLSearchParams({ q: busca(c, s), limit: '100' })}`, { headers: { authorization: `Bearer ${await token(pide)}`, 'x-ebay-c-marketplace-id': web }, signal: AbortSignal.timeout(6000) });
      if (!r.ok) { if (r.status === 401) llave = null; throw new Error(`eBay responde ${r.status}`); }
      return ((await r.json()).itemSummaries ?? []).filter((i) => esDe(i.title ?? '', c, s) && euros(i.price) != null && ENLACE.test(i.itemWebUrl ?? ''));
    };
    let r = await mira('EBAY_ES'); if (!r.length) r = (await Promise.all(['EBAY_FR', 'EBAY_DE'].map(mira))).flat(); // hay vendedores que solo salen en sus webs
    l = [...new Map(r.map((i) => [ENLACE.exec(i.itemWebUrl)[1], i])).values()]
      .map((i) => ({ titulo: i.title, eur: euros(i.price), envio: euros(i.shippingOptions?.[0]?.shippingCost), url: i.itemWebUrl.split('?')[0], subasta: !i.buyingOptions?.includes('FIXED_PRICE') }))
      .sort((a, b) => a.subasta - b.subasta || a.eur + (a.envio ?? 0) - b.eur - (b.envio ?? 0));
  } catch (e) { console.error(e.message); dura = 60e3; }
  if (vistos.size >= MAX) vistos.delete(vistos.keys().next().value);
  vistos.set(c.id, { l, hasta: Date.now() + dura }); return l;
}
export const olvida = () => { llave = null; vistos.clear(); };
