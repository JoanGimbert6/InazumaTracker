/**
 * Dónde se guardan las cuentas: en el archivo SQLite de siempre o, si hay TURSO_DATABASE_URL, en Turso (SQLite en la nube) por su API HTTP.
 * Las dos hacen lo mismo: `pide(sql, ...valores)` devuelve { filas, cambios } y `bloque([[sql, ...valores], ...])` hace todo o nada.
 */
export const local = (db) => {
  const hechas = new Map(); const prep = (sql) => hechas.get(sql) ?? (hechas.set(sql, db.prepare(sql)), hechas.get(sql));
  const uno = (sql, v) => { const s = prep(sql); if (s.columns().length) { const filas = s.all(...v); return { filas, cambios: filas.length }; } return { filas: [], cambios: Number(s.run(...v).changes) }; };
  return {
    pide: async (sql, ...v) => uno(sql, v),
    bloque: async (l) => { db.exec('BEGIN IMMEDIATE'); try { const r = l.map(([sql, ...v]) => uno(sql, v)); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } },
  };
};

const aTurso = (v) => (v == null ? { type: 'null' } : typeof v === 'number' ? (Number.isInteger(v) ? { type: 'integer', value: String(v) } : { type: 'float', value: v }) : typeof v === 'string' ? { type: 'text', value: v } : { type: 'blob', base64: Buffer.from(v).toString('base64') });
const deTurso = (v) => (v.type === 'null' ? null : v.type === 'integer' ? Number(v.value) : v.type === 'blob' ? Buffer.from(v.base64, 'base64') : v.value);
const orden = ([sql, ...v]) => ({ sql, args: v.map(aTurso), want_rows: true });
const leer = (r) => ({ filas: r.rows.map((f) => Object.fromEntries(f.map((v, i) => [r.cols[i].name, deTurso(v)]))), cambios: r.affected_row_count });

/** `esquema`: lo que hay que crear la primera vez. Se comprueba una vez por arranque, con la primera consulta. */
export function turso({ url, token, esquema = [], fetchImpl = fetch, espera = 8000 }) {
  const sitio = `${url.replace(/^libsql:/, 'https:').replace(/\/$/, '')}/v2/pipeline`;
  const manda = async (peticion) => {
    const r = await fetchImpl(sitio, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ requests: [peticion, { type: 'close' }] }), signal: AbortSignal.timeout(espera) });
    if (!r.ok) throw new Error(`La base de datos ha respondido ${r.status}`); // sin el cuerpo: no debe acabar en un registro
    const [x] = (await r.json()).results; if (x.type !== 'ok') throw new Error(x.error?.message ?? 'Error de la base de datos'); return x.response.result;
  };
  /** Todo dentro de una transacción: cada paso solo se hace si ha ido bien el anterior y, si no se llega al final, se deshace. */
  const enBloque = async (l) => {
    const steps = [['BEGIN IMMEDIATE'], ...l, ['COMMIT']].map((o, i) => ({ stmt: orden(o), ...(i ? { condition: { type: 'ok', step: i - 1 } } : {}) }));
    steps.push({ stmt: orden(['ROLLBACK']), condition: { type: 'and', conds: [{ type: 'ok', step: 0 }, { type: 'not', cond: { type: 'ok', step: steps.length - 1 } }] } });
    const r = await manda({ type: 'batch', batch: { steps } }); const mal = r.step_errors.slice(0, -1).find(Boolean); if (mal) throw new Error(mal.message);
    return r.step_results.slice(1, -2).map(leer);
  };
  let lista; const preparada = () => (lista ??= enBloque(esquema.map((x) => [x])).catch((e) => { lista = null; throw e; }));
  return {
    pide: async (sql, ...v) => { await preparada(); return leer(await manda({ type: 'execute', stmt: orden([sql, ...v]) })); },
    bloque: async (l) => { await preparada(); return enBloque(l); },
  };
}
