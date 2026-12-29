// Genera o amplía data/app/reto.json: lista ordenada y fija de ids para «La carta del día».
// Solo añade al final si se vuelve a ejecutar: nunca reordena ni quita los días ya fijados.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const RAIZ = path.join(import.meta.dirname, '..');
const JUEGAN = new Set(['Jugador', 'Titular', 'Reserva', 'Portero']);
const SEPARACION = 30;
const PRIMEROS = 14;
const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFKC').toLowerCase();
/** Valor determinista [0, 1) a partir de una cadena, para mezclar sin depender de Math.random. */
const semilla = (s) => createHash('sha256').update(`reto:${s}`).digest().readUInt32BE(0) / 0x100000000;
const especial = (c) => ({ LR: 3, XR: 3, DR: 3, VS: 3, '11R': 3, '★6': 3, SR: 2, '★5': 2, FR: 1, R: 1, '★4': 1 }[c.rar] ?? 0);

/** Cartas aptas para el reto diario: escaneo propio >= 600 px, de pie, jugador único, con pos y team, sin variante, y >= 2 cartas del jugador. */
export function elegibles(cards, escaneos) {
  const cuenta = new Map();
  for (const c of cards) {
    for (const parte of c.name.split(' / ')) {
      const k = fold(parte.trim());
      cuenta.set(k, (cuenta.get(k) ?? 0) + 1);
    }
  }
  return cards.filter((c) => {
    const e = escaneos[c.id]?.[0];
    if (!e || Math.min(e[0], e[1]) < 600 || e[1] <= e[0]) return false;
    if (!JUEGAN.has(c.type) || !c.pos || !c.team || c.name.includes('/') || c.var) return false;
    return (cuenta.get(fold(c.name)) ?? 0) >= 2;
  }).map((c) => ({ c, jug: fold(c.name), total: cuenta.get(fold(c.name)) ?? 0 }));
}

/** Construye o amplía la lista fija sin tocar nunca los elementos ya existentes. */
export function construyeLista(cards, escaneos, existentes = []) {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const lista = [...existentes];
  const usados = new Set(lista);
  const aptas = elegibles(cards, escaneos).filter((x) => !usados.has(x.c.id));
  if (!aptas.length) return lista;

  // Agrupa por jugador y ordena sus cartas de forma determinista (variando sets y priorizando cartas nítidas/especiales)
  const porJug = new Map();
  for (const x of aptas) {
    if (!porJug.has(x.jug)) porJug.set(x.jug, { jug: x.jug, total: x.total, cartas: [] });
    porJug.get(x.jug).cartas.push(x.c);
  }
  for (const g of porJug.values()) {
    g.cartas.sort((a, b) => especial(b) - especial(a) || semilla(a.id) - semilla(b.id));
  }

  const jugDe = (id) => { const c = byId.get(id); return c ? fold(c.name) : ''; };
  const reciente = (jug) => {
    for (let i = Math.max(0, lista.length - (SEPARACION - 1)); i < lista.length; i++) {
      if (jugDe(lista[i]) === jug) return true;
    }
    return false;
  };

  // Si la lista empieza vacía, los primeros 14 días salen de los 14 jugadores con más cartas en el catálogo
  if (!lista.length) {
    const top = [...porJug.values()]
      .sort((a, b) => b.total - a.total || b.cartas.length - a.cartas.length || a.jug.localeCompare(b.jug))
      .slice(0, PRIMEROS);
    // Los mezclamos de forma determinista entre sí para variar equipos y expansiones desde el primer día
    top.sort((a, b) => semilla(`top:${a.jug}`) - semilla(`top:${b.jug}`));
    for (const g of top) {
      const c = g.cartas.shift();
      lista.push(c.id);
      usados.add(c.id);
    }
  }

  // Rellena respetando siempre la separación mínima de 30 días entre cartas del mismo jugador.
  // Da prioridad a los jugadores con más cartas restantes para aprovechar al máximo el catálogo.
  const ultSet = () => byId.get(lista.at(-1))?.set ?? '';
  while (true) {
    const candidatos = [...porJug.values()].filter((g) => g.cartas.length > 0 && !reciente(g.jug));
    if (!candidatos.length) break;
    const prevSet = ultSet();
    candidatos.sort((a, b) => {
      // Cuantas más cartas le quedan al jugador, antes conviene colocarlo para no quedarse bloqueado al final
      const diff = b.cartas.length - a.cartas.length;
      if (diff) return diff;
      const da = a.cartas[0].set === prevSet ? 1 : 0, db = b.cartas[0].set === prevSet ? 1 : 0;
      if (da !== db) return da - db;
      return semilla(`${lista.length}:${a.jug}`) - semilla(`${lista.length}:${b.jug}`);
    });
    const elegido = candidatos[0];
    // Elige una carta que a ser posible no repita la expansión del día anterior
    const idx = elegido.cartas.findIndex((c) => c.set !== prevSet);
    const [carta] = elegido.cartas.splice(idx >= 0 ? idx : 0, 1);
    lista.push(carta.id);
    usados.add(carta.id);
  }

  return lista;
}

if (import.meta.main) {
  const destino = path.join(RAIZ, 'data', 'app', 'reto.json');
  const cards = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'app', 'cards.json'), 'utf8'));
  const escaneos = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'app', 'escaneos.json'), 'utf8'));
  const antes = fs.existsSync(destino) ? JSON.parse(fs.readFileSync(destino, 'utf8')) : [];
  const despues = construyeLista(cards, escaneos, antes);
  if (despues.length !== antes.length || !fs.existsSync(destino)) {
    fs.writeFileSync(destino, `${JSON.stringify(despues, null, 2)}\n`);
  }
  console.log(`data/app/reto.json: ${despues.length} cartas (${despues.length - antes.length} añadidas)`);
}
