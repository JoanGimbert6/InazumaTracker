/**
 * Buzón de anuncios: lo que el usuario comparte de Vinted o Wallapop.
 * Nada de aquí abre esas webs: los datos llegan escritos o en capturas, y el enlace solo se guarda.
 * Un anuncio entra en los precios (data/lecturas/buzon.json) cuando su dueño lo confirma, nunca antes.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import * as D from './data.js';
import { db } from './db.js';
import { atomicWriteFile } from './actualiza.js';
import * as V from './vista-buzon.js';
import { MONEDAS, extrae, leeEnlace, leeImporte, sinDatosPersonales } from '../public/js/buzon-texto.js';

/* Las capturas y la lectura para los precios viven junto a la base de datos: con otra DB_PATH no se toca data/. */
const casa = path.dirname(db.location() ?? path.join(os.tmpdir(), 'inazuma-buzon', 'x'));
export const CAPTURAS = path.resolve(process.env.BUZON_CAPTURAS || path.join(casa, 'buzon'));
export const LECTURA = path.resolve(process.env.BUZON_LECTURA || path.join(casa, 'lecturas', 'buzon.json'));
export const TOPE = { bytes: 8 * 1024 * 1024, porAnuncio: 12, porUsuario: 600, bytesUsuario: 500 * 1024 * 1024, lado: 12_000, cartas: 300, dia: 60 };
export const DIAS = 7;

db.exec(`
CREATE TABLE IF NOT EXISTS anuncios(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  web TEXT NOT NULL DEFAULT '', url TEXT, clave TEXT, titulo TEXT NOT NULL DEFAULT '',
  cents INTEGER CHECK(cents BETWEEN 1 AND 1000000000), moneda TEXT NOT NULL DEFAULT 'EUR' CHECK(moneda IN ('EUR','GBP','USD','JPY')),
  por TEXT CHECK(por IN ('carta','lote')), n INTEGER CHECK(n BETWEEN 1 AND 5000),
  edicion TEXT NOT NULL DEFAULT '', estado TEXT NOT NULL DEFAULT '', cartas TEXT NOT NULL DEFAULT '[]',
  situacion TEXT NOT NULL DEFAULT 'abierto' CHECK(situacion IN ('abierto','vendido','retirado')), visto TEXT NOT NULL, vendida TEXT,
  confirmado INTEGER NOT NULL DEFAULT 0, propuesta TEXT, cola INTEGER NOT NULL DEFAULT 1, aviso TEXT NOT NULL DEFAULT '',
  creado TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS capturas(
  id TEXT PRIMARY KEY, anuncio_id INTEGER NOT NULL REFERENCES anuncios(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ext TEXT NOT NULL CHECK(ext IN ('png','jpg','webp')), bytes INTEGER NOT NULL, w INTEGER NOT NULL, h INTEGER NOT NULL, creado TEXT NOT NULL DEFAULT (datetime('now')));
CREATE UNIQUE INDEX IF NOT EXISTS anuncios_clave ON anuncios(user_id, clave) WHERE clave IS NOT NULL;
CREATE INDEX IF NOT EXISTS anuncios_user ON anuncios(user_id, situacion, visto);
CREATE INDEX IF NOT EXISTS capturas_anuncio ON capturas(anuncio_id);
CREATE INDEX IF NOT EXISTS capturas_user ON capturas(user_id);
`);
const q = (sql) => db.prepare(sql);
const COLS = ['web', 'url', 'clave', 'titulo', 'cents', 'moneda', 'por', 'n', 'edicion', 'estado', 'cartas', 'situacion', 'visto', 'vendida', 'confirmado', 'propuesta', 'cola', 'aviso'];
const st = {
  uno: q('SELECT * FROM anuncios WHERE id = ? AND user_id = ?'),
  porId: q('SELECT * FROM anuncios WHERE id = ?'),
  todos: q('SELECT * FROM anuncios WHERE user_id = ? ORDER BY id DESC'),
  porClave: q('SELECT id FROM anuncios WHERE user_id = ? AND clave = ?'),
  ultimoDia: q("SELECT count(*) n FROM anuncios WHERE user_id = ? AND creado > datetime('now', '-1 day')"),
  nuevo: q(`INSERT INTO anuncios(user_id, ${COLS.join(', ')}) VALUES(?${', ?'.repeat(COLS.length)}) RETURNING id`),
  guarda: q(`UPDATE anuncios SET ${COLS.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`),
  borra: q('DELETE FROM anuncios WHERE id = ? AND user_id = ?'),
  fotos: q('SELECT * FROM capturas WHERE anuncio_id = ? ORDER BY rowid'),
  fotosDe: q('SELECT * FROM capturas WHERE user_id = ? ORDER BY rowid'),
  foto: q('SELECT * FROM capturas WHERE id = ? AND user_id = ?'),
  peso: q('SELECT count(*) n, coalesce(sum(bytes), 0) b FROM capturas WHERE user_id = ?'),
  ponFoto: q('INSERT INTO capturas(id, anuncio_id, user_id, ext, bytes, w, h) VALUES(?, ?, ?, ?, ?, ?, ?)'),
  quitaFoto: q('DELETE FROM capturas WHERE id = ?'),
  exporta: q("SELECT * FROM anuncios WHERE confirmado = 1 AND situacion IN ('abierto', 'vendido') AND clave IS NOT NULL ORDER BY clave, situacion = 'vendido' DESC, visto DESC, id DESC"),
  cola: q("SELECT * FROM anuncios a WHERE cola = 1 AND confirmado = 0 AND propuesta IS NULL AND situacion <> 'retirado' AND EXISTS (SELECT 1 FROM capturas c WHERE c.anuncio_id = a.id) ORDER BY id"),
};
const enBloque = (f) => { db.exec('BEGIN IMMEDIATE'); try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };

const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
const SEGURIDAD = ['alta', 'media', 'baja'];
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
export const hoy = () => iso(Date.now());
const fechaBuena = (s) => /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s)) && iso(Date.parse(s)) === s && s >= '2008-11-15' && s <= hoy();

/** De fila de la base a objeto, sin las cartas que ya no estén en el catálogo. */
function lee(f) {
  if (!f) return null;
  const vale = (l) => l.filter((c) => D.cardById.has(c.id)); const p = f.propuesta ? JSON.parse(f.propuesta) : null;
  return { ...f, precio: f.cents == null ? null : f.cents / 100, cartas: vale(JSON.parse(f.cartas)), propuesta: p && { ...p, cartas: vale(p.cartas) } };
}
const valores = (a) => COLS.map((c) => (c === 'cartas' ? JSON.stringify(a.cartas) : c === 'propuesta' ? (a.propuesta ? JSON.stringify(a.propuesta) : null) : a[c]));
const guarda = (a) => st.guarda.run(...valores(a), a.id);

/* ---------- reparto de un lote: la regla y los pesos son los de pipeline/build_prices.py ---------- */
const PESOS = path.join(import.meta.dirname, '..', 'data', 'app', 'reparto.json');
let pesos = null; let pesosDe = 0;
function leePesos() {
  try {
    const { mtimeMs } = fs.statSync(PESOS);
    if (mtimeMs !== pesosDe) { const p = JSON.parse(fs.readFileSync(PESOS, 'utf8')); pesos = { ...p, ajeno: new RegExp(p.ajeno, 'iu'), danada: new RegExp(p.danada, 'iu') }; pesosDe = mtimeMs; }
  } catch { /* sin el archivo no hay estimación; con uno a medias vale el anterior */ }
  return pesos;
}
/** Misma cuenta que repartir_lote() de build_prices.py; test/reparto_casos.json comprueba las dos. */
export function reparteLote(eur, ids, peso, n, tipos, { min, max }) {
  const w = ids.map((i) => (typeof peso[i] === 'string' ? tipos[peso[i]] : peso[i]));
  const total = w.reduce((a, x) => a + x, 0) + tipos.comun * (Math.max(n || ids.length, ids.length) - ids.length);
  const razon = total > 0 ? eur / total : 0;
  if (!(total > 0) || razon < min || razon > max) return null;
  return Object.fromEntries(ids.map((id, i) => [id, Number(((eur * w[i]) / total).toFixed(2))]));
}
const cambio = { EUR: () => 1, GBP: () => D.stats.gbp, USD: () => D.stats.usd, JPY: () => D.stats.jpy };
/** El idioma que le toca a cada expansión europea. */
const idiomaDe = (id) => (D.setByCode.get(D.cardById.get(id).set).idioma === 'fr' ? 'francesa' : 'espanola');
const europea = (id) => Boolean(D.setByCode.get(D.cardById.get(id).set).eu);
/** Lo que toca a cada carta y, si el pipeline no lo va a contar, por qué. */
export function reparte(a) {
  const ids = a.cartas.map((c) => c.id); const r = { eur: null, partes: {}, resto: null, motivo: '' };
  if (!a.precio || !a.por || !ids.length) return r;
  const P = leePesos(); const txt = `${a.titulo} ${V.ESTADOS[a.estado] ?? ''}`;
  r.eur = Number((a.precio / cambio[a.moneda]()).toFixed(2));
  const otra = ids.some((id) => a.edicion && (europea(id) ? a.edicion !== idiomaDe(id) : a.edicion !== 'japonesa'));
  r.motivo = !P ? 'sin-datos' : P.danada.test(txt) ? 'danada' : a.cartas.some((c) => c.seguridad === 'baja') ? 'dudosa' : otra ? 'edicion' : a.por === 'lote' && P.ajeno.test(txt) ? 'ajeno' : '';
  if (a.por === 'carta') return { ...r, partes: Object.fromEntries(ids.map((id) => [id, r.eur])) };
  if (r.motivo) return r;
  const partes = reparteLote(r.eur, ids, P.pesos, a.n, ids.every(europea) ? P.tipos.eu : P.tipos.jp, P);
  if (!partes) return { ...r, motivo: 'precio' };
  const n = (a.n ?? 0) - ids.length;
  return { ...r, partes, resto: n > 0 ? { n, eur: Math.max(0, r.eur - Object.values(partes).reduce((s, x) => s + x, 0)) } : null };
}

/* ---------- datos escritos por el usuario o leídos por el agente ---------- */
export class Mal extends Error {}
const texto = (v, max) => {
  if (v == null) return '';
  if (typeof v !== 'string' && typeof v !== 'number') throw new Mal('Los datos enviados no son válidos.');
  return String(v).replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim().slice(0, max);
};
const deLista = (v, ok, msg) => { const t = texto(v, 40); if (t && !ok.includes(t)) throw new Mal(msg); return t; };
function datos(b) {
  const moneda = deLista(b.moneda, MONEDAS, 'La moneda no es válida.') || 'EUR'; let cents = null; const precio = texto(b.precio, 20);
  if (precio) {
    cents = Math.round((typeof b.precio === 'number' ? b.precio : leeImporte(precio)) * 100);
    if (!Number.isFinite(cents) || cents < 1 || cents > 1e9) throw new Mal('Escribe el precio con números, por ejemplo 12,50.');
    if (moneda === 'JPY' && cents % 100) throw new Mal('Los yenes van sin decimales.');
  }
  const por = deLista(b.por, ['carta', 'lote'], 'Elige si es una carta suelta o un lote.') || null; const total = texto(b.n, 10); let n = null;
  if (total && por !== 'carta') { n = Number(total); if (!Number.isInteger(n) || n < 1 || n > 5000) throw new Mal('El número de cartas tiene que ir de 1 a 5000.'); }
  return {
    titulo: sinDatosPersonales(texto(b.titulo, 300)).slice(0, 120), cents, moneda, por, n,
    edicion: deLista(b.edicion, Object.keys(V.EDICIONES), 'La edición no es válida.'), estado: deLista(b.estado, Object.keys(V.ESTADOS), 'El estado no es válido.'),
  };
}
const falta = (a) => [a.cents == null && 'el precio', !a.por && 'si es una carta suelta o un lote', !a.cartas.length && 'alguna carta'].filter(Boolean);
const faltaTexto = (f) => `Para confirmar falta ${new Intl.ListFormat('es').format(f)}.`;

function desdeFormulario(b, antes) {
  const a = { vendida: null, propuesta: null, cola: 1, aviso: '', ...antes, ...datos(b) }; const enlace = texto(b.enlace, 2000);
  if (enlace) {
    const e = leeEnlace(extrae({ texto: enlace }).url ?? enlace); if (e.error) throw new Mal(e.error);
    Object.assign(a, { web: e.web, url: e.url, clave: e.clave });
  } else Object.assign(a, { url: null, clave: null, web: deLista(b.web, ['Vinted', 'Wallapop'], 'La web no es válida.') });
  a.visto = texto(b.visto, 10) || hoy(); if (!fechaBuena(a.visto)) throw new Mal('La fecha no es válida.');
  a.situacion = deLista(b.situacion, ['abierto', 'vendido', 'retirado'], 'La situación no es válida.') || 'abierto';
  if (a.situacion !== antes?.situacion) a.vendida = a.situacion !== 'vendido' ? null : antes?.situacion === 'abierto' ? hoy() : 'sin fecha';
  const ids = [...new Set(texto(b.cartas, 8000).split(/\s+/).filter(Boolean))]; const tenia = new Map((antes?.cartas ?? []).map((c) => [c.id, c]));
  if (ids.length > TOPE.cartas) throw new Mal(`Como mucho ${TOPE.cartas} cartas por anuncio.`);
  if (ids.some((id) => !D.cardById.has(id))) throw new Mal('Alguna de esas cartas no está en el catálogo.');
  a.cartas = ids.map((id) => tenia.get(id) ?? { id, seguridad: 'alta', origen: 'mano' });
  if (a.n != null) a.n = Math.max(a.n, ids.length);
  a.confirmado = texto(b.confirmar, 1) === '1' ? 1 : 0;
  if (a.confirmado) { const f = falta(a); if (f.length) throw new Mal(faltaTexto(f)); a.propuesta = null; }
  return a;
}

/* ---------- capturas ---------- */
/** Tipo y medidas leídos del contenido, sin fiarse del nombre ni de lo que diga el navegador. */
export function tipoImagen(b) {
  if (b.length < 40) return null;
  if (b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) return b.toString('latin1', 12, 16) === 'IHDR' ? { ext: 'png', w: b.readUInt32BE(16), h: b.readUInt32BE(20) } : null;
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    const t = b.toString('latin1', 12, 16);
    if (t === 'VP8X') return { ext: 'webp', w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1 };
    if (t === 'VP8 ' && b.readUIntBE(23, 3) === 0x9d012a) return { ext: 'webp', w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    if (t === 'VP8L' && b[20] === 0x2f) { const x = b.readUInt32LE(21); return { ext: 'webp', w: (x & 0x3fff) + 1, h: ((x >>> 14) & 0x3fff) + 1 }; }
    return null;
  }
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < b.length;) { // salta los bloques del JPEG hasta el que lleva las medidas
    if (b[i] !== 0xff) return null;
    const m = b[i + 1]; if (m === 0xff) { i++; continue; }
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { ext: 'jpg', w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
    if (m === 0xda || m === 0xd9) return null;
    i += m === 0x01 || (m >= 0xd0 && m <= 0xd7) ? 2 : 2 + b.readUInt16BE(i + 2);
  }
  return null;
}
/** Un JPEG sin lo que haya apuntado la cámara (lugar, móvil, comentarios): solo la imagen y su perfil de color. */
export function sinDatosDeFoto(b) {
  const trozos = [b.subarray(0, 2)]; let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const m = b[i + 1]; if (m === 0xda) break; if (m === 0xff) { i++; continue; } const fin = i + 2 + b.readUInt16BE(i + 2);
    if (!((m >= 0xe1 && m <= 0xef && m !== 0xe2) || m === 0xfe)) trozos.push(b.subarray(i, fin)); i = fin;
  }
  return Buffer.concat([...trozos, b.subarray(i)]);
}
const archivo = (f) => path.join(CAPTURAS, String(f.user_id), `${f.id}.${f.ext}`);
const capturas = (id) => st.fotos.all(id);
function borraFotos(fotos) { for (const f of fotos) { fs.rmSync(archivo(f), { force: true, maxRetries: 3 }); st.quitaFoto.run(f.id); } }
/** Antes de borrar una cuenta: si un archivo no se deja borrar, falla y la cuenta sigue ahí para reintentarlo. */
export function borraTodo(uid) { fs.rmSync(path.join(CAPTURAS, String(uid)), { recursive: true, force: true, maxRetries: 3 }); }

/* ---------- salida hacia los precios ---------- */
const nota = (a) => (a.situacion !== 'vendido' ? '' : `${a.vendida === 'sin fecha' ? 'Vista ya vendida, al precio del anuncio.' : `Vendida ${a.vendida > a.visto ? `entre el ${a.visto} y el` : 'el'} ${a.vendida}, al último precio visto.`} Pudo negociarse.`);
/** Una línea por anuncio confirmado, en el formato de data/lecturas. Sin usuarios, sin textos del agente y sin los que no tienen enlace. */
export function lecturas() {
  const vistas = new Set(); const out = [];
  for (const f of st.exporta.all()) {
    const a = lee(f); if (vistas.has(a.clave) || falta(a).length) continue;
    vistas.add(a.clave); const de = (o) => a.cartas.some((c) => c.origen === o);
    out.push({
      w: a.web, url: a.clave, titulo: sinDatosPersonales(a.titulo).slice(0, 90), precio: a.precio, moneda: a.moneda, ...(a.moneda === 'EUR' ? { eur: a.precio } : a.moneda === 'JPY' ? { jpy: a.precio } : {}),
      por: a.por, n: a.por === 'lote' ? Math.max(a.n ?? 0, a.cartas.length) : null, cartas: a.cartas.map((c) => c.id).join(' '),
      tipo: a.situacion === 'vendido' ? 'venta' : 'oferta', vendida: a.situacion === 'vendido' ? a.vendida : null, visto: a.visto, edicion: a.edicion || '?', estado: V.ESTADOS[a.estado] ?? '', envio: null,
      seguridad: SEGURIDAD[Math.max(...a.cartas.map((c) => SEGURIDAD.indexOf(c.seguridad)))],
      prueba: [de('mano') && 'elegida a mano mirando el anuncio', de('agente') && 'reconocida en la captura y confirmada a mano'].filter(Boolean).join('; '), nota: nota(a), espejo_de: null,
    });
  }
  return out;
}
export function exporta() {
  const l = lecturas(); const s = l.length ? `[\n${l.map((x) => JSON.stringify(x)).join(',\n')}\n]\n` : '[]\n'; let antes = null;
  try { antes = fs.readFileSync(LECTURA, 'utf8'); } catch { if (!l.length) return 0; }
  if (antes !== s) atomicWriteFile(LECTURA, s);
  return l.length;
}
/** Tras cada cambio. Si el disco falla, el anuncio sigue guardado y se vuelve a escribir en el siguiente. */
export const publica = () => { try { exporta(); } catch (e) { console.error('[buzon] no se ha podido escribir la lectura:', e.message); } };

/* ---------- cola del agente (herramientas/buzon.mjs) ---------- */
const huella = (fotos) => createHash('sha256').update(fotos.map((f) => f.id).join()).digest('hex').slice(0, 10);
/** Anuncios con capturas por reconocer. El enlace no se da a propósito: el agente no tiene que abrirlo. */
export const pendientes = () => st.cola.all().map((f) => {
  const a = lee(f); const fotos = capturas(a.id);
  return {
    anuncio: a.id, huella: huella(fotos), imagenes: fotos.map(archivo),
    pistas: { web: a.web, titulo: a.titulo, precio: a.precio, moneda: a.moneda, por: a.por, n: a.n, edicion: a.edicion, estado: a.estado, visto: a.visto }, cartas_puestas_a_mano: a.cartas.map((c) => c.id),
  };
});
const soloClaves = (o, ok, donde) => {
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Mal(`${donde}: tiene que ser un objeto.`);
  const x = Object.keys(o).find((k) => !ok.includes(k)); if (x) throw new Mal(`${donde}: campo desconocido «${x}».`);
};
function propuesta(e) {
  soloClaves(e, ['anuncio', 'huella', 'cartas', 'datos', 'nota'], 'Propuesta');
  const a = Number.isInteger(e.anuncio) ? lee(st.porId.get(e.anuncio)) : null; if (!a) throw new Mal(`Anuncio ${e.anuncio}: no existe.`);
  const en = `Anuncio ${a.id}`;
  if (a.confirmado || a.situacion === 'retirado' || a.propuesta || !a.cola) throw new Mal(`${en}: ya no está en la cola.`);
  if (e.huella !== huella(capturas(a.id))) throw new Mal(`${en}: la huella no coincide. Las capturas han cambiado: vuelve a pedir la cola y míralas otra vez.`);
  if (!Array.isArray(e.cartas) || e.cartas.length > TOPE.cartas) throw new Mal(`${en}: «cartas» tiene que ser una lista, con ${TOPE.cartas} como mucho.`);
  const vistas = new Set();
  const cartas = e.cartas.map((c) => {
    soloClaves(c, ['id', 'seguridad', 'prueba'], `${en}, carta`);
    if (!D.cardById.has(c.id)) throw new Mal(`${en}: la carta «${c.id}» no está en el catálogo.`);
    if (vistas.has(c.id)) throw new Mal(`${en}: la carta ${c.id} está repetida.`);
    vistas.add(c.id);
    if (!SEGURIDAD.includes(c.seguridad)) throw new Mal(`${en}, ${c.id}: la seguridad es alta, media o baja.`);
    if (typeof c.prueba !== 'string' || c.prueba.trim().length < 5) throw new Mal(`${en}, ${c.id}: falta la prueba, qué se ve para saber que es esa.`);
    return { id: c.id, seguridad: c.seguridad, prueba: sinDatosPersonales(texto(c.prueba, 200)) };
  });
  const explica = sinDatosPersonales(texto(e.nota, 300)); if (!cartas.length && explica.length < 5) throw new Mal(`${en}: sin cartas hace falta una nota que diga por qué.`);
  let leido = {};
  if (e.datos !== undefined) {
    soloClaves(e.datos, ['titulo', 'precio', 'moneda', 'por', 'n', 'edicion', 'estado', 'situacion'], `${en}, datos`);
    if (e.datos.precio != null && typeof e.datos.precio !== 'number') throw new Mal(`${en}: el precio va como número.`);
    try { leido = { ...datos(e.datos), situacion: deLista(e.datos.situacion, ['abierto', 'vendido'], 'la situación es abierto o vendido.') }; } catch (x) { throw new Mal(`${en}: ${x.message}`); }
    if (leido.cents == null) delete leido.moneda;
    leido = Object.fromEntries(Object.entries(leido).filter(([, v]) => v !== null && v !== ''));
  }
  return { a, p: { cartas, datos: leido, nota: explica, creada: hoy() } };
}
/** Guarda propuestas del agente. O entran todas o ninguna; ninguna toca los precios. */
export function propon(lista) {
  const l = Array.isArray(lista) ? lista : [lista]; if (!l.length) throw new Mal('No hay ninguna propuesta.');
  return enBloque(() => l.map((e) => { // cada una se comprueba con las anteriores ya guardadas: un anuncio repetido no pasa
    const { a, p } = propuesta(e); if (p.cartas.length) a.propuesta = p; else Object.assign(a, { cola: 0, aviso: p.nota });
    guarda(a); return { anuncio: a.id, cartas: p.cartas.length };
  }));
}
/** Junta lo del usuario con lo leído por el agente. Donde los dos dicen algo, manda el usuario. */
function conPropuesta(a, elegidas) {
  if (!a.propuesta) return a;
  const { datos: d, cartas } = a.propuesta; const r = { ...a }; const tiene = new Set(a.cartas.map((c) => c.id));
  if (r.cents == null && d.cents != null) Object.assign(r, { cents: d.cents, precio: d.cents / 100, moneda: d.moneda });
  r.por ??= d.por ?? null; r.n = r.por === 'lote' ? r.n ?? d.n ?? null : null;
  for (const k of ['titulo', 'edicion', 'estado']) r[k] ||= d[k] ?? '';
  if (d.situacion === 'vendido' && r.situacion === 'abierto') Object.assign(r, { situacion: 'vendido', vendida: 'sin fecha' });
  // marcar a mano una dudosa es responder por ella
  r.cartas = [...a.cartas, ...cartas.filter((c) => !tiene.has(c.id) && elegidas(c)).map((c) => ({ id: c.id, seguridad: c.seguridad === 'baja' ? 'media' : c.seguridad, origen: 'agente' }))];
  if (r.n != null) r.n = Math.max(r.n, r.cartas.length);
  return r;
}

/* ---------- rutas ---------- */
const HECHO = { guardado: 'Guardado.', sigue: 'Apuntado: sigue a la venta.', vendido: 'Vendido, al último precio visto.', retirado: 'Retirado. No cuenta como venta.', abierto: 'Vuelve a estar a la venta.', confirmar: 'Confirmado.', descartar: 'Propuesta descartada.', cola: 'De vuelta en la cola.', sacar: 'Ya no cuenta en los precios.', borrar: 'Anuncio borrado.', captura: 'Captura borrada.' };
const hecho = (c) => { const k = c.q.get('hecho') ?? ''; return Object.hasOwn(HECHO, k) ? HECHO[k] : ''; };
const ACCION = {
  sigue: (a) => Object.assign(a, { situacion: 'abierto', vendida: null, visto: hoy() }),
  vendido: (a) => Object.assign(a, { vendida: a.situacion === 'vendido' ? a.vendida : hoy(), situacion: 'vendido' }),
  retirado: (a) => Object.assign(a, { situacion: 'retirado', vendida: null }),
  abierto: (a) => Object.assign(a, { situacion: 'abierto', vendida: null }),
  descartar: (a) => Object.assign(a, { propuesta: null, cola: 0, aviso: 'Descartaste lo que se había reconocido.' }),
  cola: (a) => Object.assign(a, { propuesta: null, cola: 1, aviso: '' }),
  sacar: (a) => Object.assign(a, { confirmado: 0 }),
  confirmar: (a, b) => {
    const r = conPropuesta(a, (c) => b[`c_${c.id}`] === '1'); const f = falta(r); if (f.length) throw new Mal(faltaTexto(f));
    Object.assign(a, r, { confirmado: 1, propuesta: null, aviso: '' });
  },
};
function lista(c, uid) {
  const fotos = Map.groupBy(st.fotosDe.all(uid), (f) => f.anuncio_id); const limite = iso(Date.now() - DIAS * 864e5); const que = c.q.get('hecho');
  const todos = st.todos.all(uid).map(lee).map((a) => ({ ...a, fotos: fotos.get(a.id) ?? [], falta: falta(a) }));
  return V.buzon(c, {
    todos, preguntar: todos.filter((a) => a.situacion === 'abierto' && a.visto <= limite).sort((a, b) => a.visto.localeCompare(b.visto)),
    hecho: hecho(c), deshacer: ['vendido', 'retirado'].includes(que) ? todos.find((a) => String(a.id) === c.q.get('id') && a.situacion === que) : null,
  });
}
function ficha(c, a, { error = '', code = 200 } = {}) {
  const r = a.propuesta && conPropuesta(a, (x) => x.seguridad !== 'baja');
  return V.ficha(c, { a, fotos: capturas(a.id), falta: falta(a), reparto: reparte(a), propuesto: r && { ...r, falta: falta(r), reparto: reparte(r) }, nota: nota(a), hecho: hecho(c), hoy: hoy(), error }, code);
}
/** El POST de «Compartir» lo recoge el service worker. Si llega hasta aquí puede venir de cualquier web: no se guarda nada. */
export async function compartirSinApp(c, kit) {
  kit.limit(`bs:${c.ip}`, 30, 6e5); let n = 0;
  for await (const x of c.req) { n += x.length; if (n > 60 * 1024 * 1024) throw new kit.Bad(413, 'El envío es demasiado grande.'); }
  return kit.redirect(c, '/buzon/nuevo?compartido=error');
}
/** Si pasa del tope se termina de leer sin guardarlo: cortar antes cierra la conexión y el aviso no llega. */
async function leeFoto(c, Bad) {
  const partes = []; let n = 0;
  for await (const x of c.req) { n += x.length; if (n <= TOPE.bytes) partes.push(x); else if (n > 6 * TOPE.bytes) break; }
  if (n > TOPE.bytes) throw new Bad(413, 'La captura pasa de 8 MB.');
  return Buffer.concat(partes);
}
async function sirveFoto(c, id, { Bad, secHeaders }) {
  const f = c.user && st.foto.get(id, c.user.id); let b = null; try { b = f && await fs.promises.readFile(archivo(f)); } catch { /* falta el archivo */ }
  if (!b) throw new Bad(404, 'Esta captura no existe.');
  c.res.writeHead(200, { ...secHeaders(), 'content-type': MIME[f.ext], 'content-length': b.length, 'cache-control': 'private, no-store', 'content-security-policy': "default-src 'none'; sandbox", 'cross-origin-resource-policy': 'same-origin' });
  c.res.end(c.req.method === 'HEAD' ? undefined : b);
}
const idsBuenas = (t) => [...new Set(texto(t, 8000).split(/\s+/))].filter((id) => D.cardById.has(id));

export async function atiende(c, p, kit) {
  const { Bad, body, json, redirect, limit } = kit; const u = c.user; const post = c.req.method === 'POST'; let m;
  if (!post && (m = /^\/buzon\/captura\/([0-9a-f]{32})$/.exec(p))) return sirveFoto(c, m[1], kit);
  if (!u) { if (post || p.startsWith('/api/')) throw new Bad(401, 'Entra en tu cuenta para usar el buzón.'); return V.sinCuenta(c); }
  const suyo = (id) => { const a = lee(st.uno.get(Number(id) || 0, u.id)); if (!a) throw new Bad(404, 'Este anuncio no existe.'); return a; };
  try {
    if (!post) {
      if (p === '/buzon') return lista(c, u.id);
      if (p === '/buzon/compartir') return redirect(c, '/buzon/nuevo');
      if (p === '/buzon/nuevo') return V.nuevo(c, { hoy: hoy(), carta: D.cardById.get(c.q.get('carta')) });
      if ((m = /^\/buzon\/(\d{1,12})$/.exec(p))) return ficha(c, suyo(m[1]));
      if (p === '/api/buzon/cartas') {
        limit(`bc:${u.id}`, 200, 6e4); const t = (c.q.get('q') ?? '').trim(); if (t.length < 2) return json(c, { n: 0, cartas: [] });
        const { found, cerca } = D.search(new URLSearchParams({ q: t, orden: 'set' })); return json(c, { n: found.length, cerca, cartas: found.slice(0, 12).map(V.resumen) });
      }
      throw new Bad(404, 'Esta página no existe.');
    }
    if (p === '/api/buzon' || p === '/buzon/guardar') { // la página usa la primera; la segunda es la del formulario sin JavaScript
      limit(`bg:${u.id}`, 80, 6e5); const b = await body(c.req, 20_000); const antes = b.id ? suyo(b.id) : null; const a = desdeFormulario(b, antes); const api = p === '/api/buzon';
      if (!antes && !a.url && !a.titulo && !(Number(b.capturas) > 0)) throw new Bad(422, 'Pon al menos el enlace, el título o una captura.');
      const repe = a.clave && st.porClave.get(u.id, a.clave);
      if (repe && repe.id !== antes?.id) return api ? json(c, { id: repe.id, error: 'Ya tenías guardado este anuncio.' }, 409) : redirect(c, `/buzon/${repe.id}`);
      if (!antes && st.ultimoDia.get(u.id).n >= TOPE.dia) throw new Bad(429, `Has llegado al máximo de ${TOPE.dia} anuncios al día.`);
      if (antes) guarda(a); else a.id = st.nuevo.get(u.id, ...valores(a)).id;
      publica(); return api ? json(c, { id: a.id }) : redirect(c, `/buzon/${a.id}?hecho=guardado`);
    }
    if (p === '/api/buzon/reparto') {
      limit(`br:${u.id}`, 200, 6e4); const b = await body(c.req, 20_000); const d = datos(b);
      const a = { ...d, precio: d.cents && d.cents / 100, cartas: idsBuenas(b.cartas).map((id) => ({ id })) };
      const r = reparte(a);
      return json(c, { partes: V.partes(a, r), resumen: V.resumenReparto(a, r) });
    }
    if (p === '/api/buzon/captura') {
      limit(`bf:${u.id}`, 150, 6e5); const id = suyo(c.q.get('anuncio')).id; const b = await leeFoto(c, Bad); const a = suyo(id); const t = tipoImagen(b); const g = st.peso.get(u.id);
      if (!t || !t.w || !t.h || t.w > TOPE.lado || t.h > TOPE.lado) throw new Bad(415, 'Eso no es una imagen PNG, JPG o WebP.');
      if (capturas(id).length >= TOPE.porAnuncio) throw new Bad(422, `Como mucho ${TOPE.porAnuncio} capturas por anuncio.`);
      if (g.n >= TOPE.porUsuario || g.b + b.length > TOPE.bytesUsuario) throw new Bad(422, 'Tu buzón está lleno. Borra capturas que ya no necesites.');
      const f = { id: randomBytes(16).toString('hex'), user_id: u.id, ext: t.ext };
      fs.mkdirSync(path.dirname(archivo(f)), { recursive: true }); fs.writeFileSync(archivo(f), b, { flag: 'wx', mode: 0o600 });
      try { st.ponFoto.run(f.id, id, u.id, t.ext, b.length, t.w, t.h); } catch (e) { fs.rmSync(archivo(f), { force: true }); throw e; }
      if (!a.confirmado) guarda({ ...a, propuesta: null, cola: 1, aviso: '' }); // con una captura nueva hay que volver a mirar
      return json(c, { id: f.id });
    }
    if (p === '/buzon/captura/borrar') {
      const f = st.foto.get(texto((await body(c.req, 2000)).id, 40), u.id); if (!f) throw new Bad(404, 'Esta captura no existe.');
      borraFotos([f]); return redirect(c, `/buzon/${f.anuncio_id}?hecho=captura`);
    }
    if (p === '/buzon/accion') {
      limit(`ba:${u.id}`, 200, 6e5); const b = await body(c.req, 40_000); const a = suyo(b.id); const que = texto(b.que, 20);
      if (que === 'borrar') { borraFotos(capturas(a.id)); st.borra.run(a.id, u.id); publica(); return redirect(c, '/buzon?hecho=borrar'); }
      if (!Object.hasOwn(ACCION, que)) throw new Bad(400, 'No se sabe qué hacer con eso.');
      try { ACCION[que](a, b); } catch (e) { if (e instanceof Mal) return ficha(c, suyo(b.id), { error: e.message, code: 422 }); throw e; }
      guarda(a); publica();
      return redirect(c, b.volver === 'lista' ? `/buzon?hecho=${que}&id=${a.id}` : `/buzon/${a.id}?hecho=${que}`);
    }
    throw new Bad(404, 'No existe.');
  } catch (e) { if (e instanceof Mal) throw new Bad(422, e.message); throw e; }
}
