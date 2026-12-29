// La carta del día (/reto): zoom determinista sin enseñar el nombre, sugerencias, envío al servidor y racha.
const KEY = 'inazumatracker:reto';
const MAX = 6;
/** Seis niveles de zoom: de ~18 % del ancho hasta ~83 % (dejando fuera la franja superior del nombre). */
const ESCALAS = [5.5, 3.8, 2.7, 2.0, 1.5, 1.2];
const Y_MIN = 0.16;
const SHARE_URL = 'https://inazumatracker.vercel.app/reto';

const $ = (s, el = document) => el.querySelector(s);
const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFKC').toLowerCase();
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const crea = (t, c, txt) => { const n = document.createElement(t); if (c) n.className = c; if (txt != null) n.textContent = txt; return n; };

const raiz = $('[data-reto]');
if (raiz) {
  const cfg = JSON.parse(raiz.dataset.reto);
  const marco = $('[data-reto-marco]', raiz);
  const escena = $('[data-reto-escena]', raiz);
  const marcador = $('[data-reto-marcador]', raiz);
  const cuenta = $('[data-reto-cuenta]', raiz);
  const form = $('[data-reto-form]', raiz);
  const input = $('[data-reto-input]', raiz);
  const sug = $('[data-reto-sug]', raiz);
  const btnEnviar = $('[data-reto-enviar]', raiz);
  const errEl = $('[data-reto-err]', raiz);
  const vivo = $('[data-reto-vivo]', raiz);
  const finEl = $('[data-reto-fin]', raiz);
  const pistasWrap = $('[data-reto-pistas-wrap]', raiz);
  const pistasEl = $('[data-reto-pistas]', raiz);
  const dichosWrap = $('[data-reto-dichos-wrap]', raiz);
  const dichosEl = $('[data-reto-dichos]', raiz);
  const statsEl = $('[data-reto-stats]', raiz);

  /* ---------- guardado local (solo sin cuenta; no toca inazumatracker:v1) ---------- */
  const leeLocal = () => {
    try {
      const o = JSON.parse(localStorage.getItem(KEY));
      return o && typeof o === 'object' && o.partidas && typeof o.partidas === 'object' ? o : { partidas: {} };
    } catch { return { partidas: {} }; }
  };
  const guardaLocal = (o) => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* sin permiso */ } };

  const diaAnterior = (d) => { const [a, m, x] = d.split('-').map(Number); return new Date(Date.UTC(a, m - 1, x - 1)).toISOString().slice(0, 10); };
  const diaSiguiente = (d) => { const [a, m, x] = d.split('-').map(Number); return new Date(Date.UTC(a, m - 1, x + 1)).toISOString().slice(0, 10); };
  function statsLocal(partidas, hoy) {
    const lista = Object.entries(partidas).map(([dia, p]) => ({ dia, ...p })).filter((p) => p.acierto || (p.dichos?.length ?? 0) >= MAX);
    const histograma = [0, 0, 0, 0, 0, 0], ganados = new Set();
    let perdidoHoy = false;
    for (const p of lista) {
      const n = p.dichos?.length ?? 0;
      if (p.acierto) { ganados.add(p.dia); if (n >= 1 && n <= MAX) histograma[n - 1]++; }
      else if (p.dia === hoy) perdidoHoy = true;
    }
    let racha = 0;
    if (!perdidoHoy) { let c = ganados.has(hoy) ? hoy : diaAnterior(hoy); while (ganados.has(c)) { racha++; c = diaAnterior(c); } }
    let mejor = 0, act = 0, prev = '';
    for (const d of [...ganados].sort()) { act = prev && diaSiguiente(prev) === d ? act + 1 : 1; if (act > mejor) mejor = act; prev = d; }
    return { jugadas: lista.length, ganadas: ganados.size, racha, mejor, histograma };
  }

  /* ---------- estado de hoy ---------- */
  let local = cfg.cuenta ? null : leeLocal();
  let estado = cfg.cuenta
    ? {
        dichos: cfg.estado?.dichos ?? [],
        pistas: cfg.estado?.pistas ?? [],
        acierto: Boolean(cfg.estado?.acierto),
        acabado: Boolean(cfg.estado?.acabado),
        carta: cfg.estado?.carta ?? null,
        stats: cfg.estado?.stats ?? null,
        global: cfg.estado?.global ?? null,
      }
    : (() => {
        const p = local.partidas[cfg.dia];
        const dichos = Array.isArray(p?.dichos) ? p.dichos : [];
        const pistas = Array.isArray(p?.pistas) ? p.pistas : [];
        const acierto = Boolean(p?.acierto);
        const acabado = acierto || dichos.length >= MAX;
        return { dichos, pistas, acierto, acabado, carta: acabado ? p?.carta ?? null : null, stats: statsLocal(local.partidas, cfg.dia), global: p?.global ?? null };
      })();

  /* ---------- zoom y encuadre ---------- */
  function aplicaZoom() {
    if (estado.acabado) {
      marco.classList.add('is-fin');
      escena.style.transform = 'scale(1) translate(0%, 0%)';
    } else {
      marco.classList.remove('is-fin');
      const nivel = clamp(estado.dichos.length, 0, ESCALAS.length - 1);
      const s = ESCALAS[nivel], w = 1 / s;
      const x0 = clamp(cfg.encuadre.cx - w / 2, 0, 1 - w);
      const y0 = clamp(cfg.encuadre.cy - w / 2, Y_MIN, 1 - w);
      escena.style.transform = `scale(${s}) translate(${(-x0 * 100).toFixed(3)}%, ${(-y0 * 100).toFixed(3)}%)`;
    }
    escena.classList.add('is-listo');
  }

  /* ---------- sugerencias de jugadores ---------- */
  let jugadores = [];
  const porAlias = new Map();
  let visibles = [], activo = -1;

  function cargaJugadores(lista) {
    jugadores = lista.map(([name, ...romajis]) => ({
      key: fold(name),
      name,
      romajis,
      claves: [fold(name), ...romajis.map(fold)],
    }));
    porAlias.clear();
    for (const j of jugadores) porAlias.set(j.key, j);
    for (const j of jugadores) for (const r of j.romajis) { const k = fold(r); if (!porAlias.has(k)) porAlias.set(k, j); }
  }

  fetch('/api/reto/jugadores')
    .then((r) => (r.ok ? r.json() : []))
    .then(cargaJugadores)
    .catch(() => {});

  const yaDicho = (j) => estado.dichos.some((d) => fold(d) === j.key);
  const cierraSug = () => { sug.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); activo = -1; };

  function filtra(texto) {
    const q = fold(texto.trim().replace(/\s+/g, ' '));
    if (!q || !jugadores.length) return [];
    const exacto = [], empieza = [], palabra = [], contiene = [];
    for (const j of jugadores) {
      if (j.claves.some((k) => k === q)) exacto.push(j);
      else if (j.claves.some((k) => k.startsWith(q))) empieza.push(j);
      else if (j.claves.some((k) => k.split(' ').some((w) => w.startsWith(q)))) palabra.push(j);
      else if (j.claves.some((k) => k.includes(q))) contiene.push(j);
    }
    return [...exacto, ...empieza, ...palabra, ...contiene].slice(0, 8);
  }

  function pintaSug() {
    visibles = filtra(input.value);
    if (!visibles.length) { cierraSug(); return; }
    sug.replaceChildren(...visibles.map((j, i) => {
      const li = crea('li', yaDicho(j) ? 'is-dicho' : '');
      li.id = `reto-op-${i}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', i === activo ? 'true' : 'false');
      li.dataset.i = String(i);
      li.append(crea('span', '', j.name));
      if (j.romajis.length) li.append(crea('small', '', j.romajis[0]));
      return li;
    }));
    sug.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }

  function marcaActivo(i) {
    activo = i;
    for (const li of sug.children) li.setAttribute('aria-selected', Number(li.dataset.i) === activo ? 'true' : 'false');
    if (activo >= 0 && sug.children[activo]) {
      input.setAttribute('aria-activedescendant', sug.children[activo].id);
      sug.children[activo].scrollIntoView({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  function elige(j) {
    input.value = j.name;
    cierraSug();
    ponError('');
    input.focus();
  }

  input.addEventListener('input', () => { ponError(''); activo = -1; pintaSug(); });
  input.addEventListener('focus', () => { if (input.value.trim()) pintaSug(); });
  input.addEventListener('keydown', (e) => {
    if (sug.hidden) {
      if (e.key === 'ArrowDown' && input.value.trim()) { pintaSug(); if (visibles.length) { e.preventDefault(); marcaActivo(0); } }
      return;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); marcaActivo((activo + 1) % visibles.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); marcaActivo(activo <= 0 ? visibles.length - 1 : activo - 1); }
    else if (e.key === 'Enter' && activo >= 0) { e.preventDefault(); elige(visibles[activo]); }
    else if (e.key === 'Escape') { e.preventDefault(); cierraSug(); }
  });
  // pointerdown antes que blur: funciona tanto con el dedo como con el ratón
  sug.addEventListener('pointerdown', (e) => {
    const li = e.target.closest('li[data-i]');
    if (!li) return;
    e.preventDefault();
    const j = visibles[Number(li.dataset.i)];
    if (j) elige(j);
  });
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.reto-campo')) cierraSug(); });

  /* ---------- pintado de la interfaz ---------- */
  const ponError = (msg) => { errEl.textContent = msg; errEl.hidden = !msg; };
  const anuncia = (msg) => { vivo.textContent = ''; requestAnimationFrame(() => { vivo.textContent = msg; }); };

  function pintaMarcador() {
    const n = estado.dichos.length;
    [...marcador.children].forEach((li, i) => {
      li.className = i < n ? (estado.acierto && i === n - 1 ? 'is-bien' : 'is-mal') : '';
    });
    cuenta.textContent = `${n}/${MAX}`; $('[data-reto-intro]', raiz).hidden = n > 0;
  }

  function pintaPistas() {
    pistasWrap.hidden = !estado.pistas.length;
    pistasEl.replaceChildren(...estado.pistas.map((p) => {
      const box = crea('div');
      box.append(crea('dt', '', p.etiqueta), crea('dd', '', p.valor));
      return box;
    }));
  }

  function pintaDichos() {
    dichosWrap.hidden = !estado.dichos.length;
    dichosEl.replaceChildren(...estado.dichos.map((nombre, i) => {
      const bien = estado.acierto && i === estado.dichos.length - 1;
      const li = crea('li', bien ? 'is-bien' : '');
      li.append(crea('span', 'reto-dichos-n', String(i + 1)), crea('span', '', nombre));
      return li;
    }));
  }

  /* ---------- compartir y cuenta atrás ---------- */
  function textoCompartir() {
    const n = estado.dichos.length;
    const cuadros = Array.from({ length: MAX }, (_, i) => (i >= n ? '⬛' : estado.acierto && i === n - 1 ? '🟨' : '🟥')).join('');
    return `InazumaTracker, carta del día n.º ${cfg.num}: ${estado.acierto ? n : 'X'}/${MAX}\n${cuadros}\n${SHARE_URL}`;
  }

  async function compartir(avisoEl) {
    const text = textoCompartir();
    if (navigator.share) {
      try { await navigator.share({ text }); return; } catch (e) { if (e?.name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(text);
      avisoEl.textContent = 'Resultado copiado al portapapeles.';
      avisoEl.hidden = false;
      anuncia('Resultado copiado al portapapeles.');
    } catch {
      avisoEl.textContent = 'No se ha podido copiar. Prueba de nuevo.';
      avisoEl.hidden = false;
    }
  }

  let relojTimer = 0;
  function arrancaReloj(el) {
    clearInterval(relojTimer);
    const fmt = (ms) => {
      const s = Math.max(0, Math.floor(ms / 1000));
      const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    };
    const pon = () => {
      const falta = cfg.hasta - Date.now();
      if (falta <= 0) {
        clearInterval(relojTimer);
        el.replaceChildren(document.createTextNode('Ya hay carta nueva '), (() => { const a = crea('a', 'link', 'Jugar la de hoy'); a.href = '/reto'; return a; })());
      } else {
        el.replaceChildren(document.createTextNode('Siguiente carta en '), crea('strong', '', fmt(falta)));
      }
    };
    pon();
    relojTimer = setInterval(pon, 1000);
  }

  function pintaStats() {
    const st = estado.stats;
    if (!st || !st.jugadas) { statsEl.hidden = true; return; }
    statsEl.hidden = false;
    const pct = Math.round((st.ganadas / st.jugadas) * 100);
    const dl = crea('dl', 'reto-cifras');
    for (const [cls, dt, dd] of [['is-racha', 'Racha', st.racha], ['', 'Mejor', st.mejor], ['', 'Jugadas', st.jugadas], ['', 'Aciertos', `${pct} %`]]) {
      const box = crea('div', cls);
      box.append(crea('dt', '', dt), crea('dd', '', String(dd)));
      dl.append(box);
    }
    const max = Math.max(1, ...st.histograma);
    const hist = crea('div', 'reto-hist');
    hist.setAttribute('aria-label', 'Distribución de intentos en los que has acertado');
    st.histograma.forEach((v, i) => {
      const esHoy = estado.acabado && estado.acierto && estado.dichos.length === i + 1;
      const fila = crea('div', `reto-hist-f${esHoy ? ' is-hoy' : ''}`);
      const pista = crea('span', 'reto-hist-pista');
      const barra = crea('span', 'reto-hist-barra');
      barra.style.width = v ? `${Math.max(8, Math.round((v / max) * 100))}%` : '0%';
      pista.append(barra);
      fila.append(crea('span', 'reto-hist-n', String(i + 1)), pista, crea('span', 'reto-hist-v', String(v)));
      hist.append(fila);
    });
    statsEl.replaceChildren(crea('h2', '', 'Tus números'), dl, hist);
  }

  function pintaFin() {
    if (!estado.acabado) { finEl.hidden = true; form.hidden = false; return; }
    form.hidden = true;
    finEl.hidden = false;
    finEl.classList.toggle('is-bien', estado.acierto);

    const k = estado.carta;
    const veredicto = crea('p', 'reto-veredicto', estado.acierto
      ? (estado.dichos.length === 1 ? 'Acertada a la primera' : `Acertada en ${estado.dichos.length} intentos`)
      : (k ? `Era ${k.name}` : 'Se acabaron los intentos'));
    const nodos = [veredicto];

    if (k) {
      const alias = crea('p', 'reto-alias');
      const cod = crea('span', 'cod', k.set);
      const nom = crea('b', '', k.name);
      alias.append(nom, cod, crea('span', '', `${k.num}${k.rarName ? `, ${k.rarName}` : ''}`));
      if (k.romaji && fold(k.romaji) !== fold(k.name)) alias.append(crea('span', '', k.romaji));
      nodos.push(alias);
    }

    const aviso = crea('p', 'why', '');
    aviso.hidden = true;
    aviso.setAttribute('role', 'status');

    const acciones = crea('div', 'reto-acciones');
    const btnShare = crea('button', 'btn btn-rayo', 'Compartir');
    btnShare.type = 'button';
    btnShare.addEventListener('click', () => compartir(aviso));
    acciones.append(btnShare);
    if (k?.url) {
      const link = crea('a', 'btn btn-bolt', 'Ver ficha de la carta');
      link.href = k.url;
      acciones.append(link);
    }
    nodos.push(acciones, aviso);

    if (estado.global && estado.global.jugados >= 3) {
      const { aciertos, jugados } = estado.global;
      nodos.push(crea('p', 'reto-global', `Hoy la han acertado ${aciertos} de ${jugados} ${jugados === 1 ? 'cuenta' : 'cuentas'}.`));
    }

    const reloj = crea('p', 'reto-reloj');
    nodos.push(reloj);
    finEl.replaceChildren(...nodos);
    arrancaReloj(reloj);
  }

  function pintaTodo() {
    aplicaZoom();
    pintaMarcador();
    pintaPistas();
    pintaDichos();
    pintaFin();
    pintaStats();
  }

  /* ---------- envío de intento ---------- */
  let enviando = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (enviando || estado.acabado) return;
    ponError('');
    const texto = input.value.trim().replace(/\s+/g, ' ');
    if (!texto) return;

    // Si ya tenemos el catálogo de jugadores, validamos en cliente sin gastar intento
    let nombre = texto;
    if (jugadores.length) {
      const j = porAlias.get(fold(texto));
      if (!j) {
        ponError('Ese jugador no está en el catálogo. Elige uno de las sugerencias.');
        anuncia('Ese jugador no está en el catálogo.');
        pintaSug();
        return;
      }
      if (yaDicho(j)) {
        ponError(`Ya has probado con ${j.name}.`);
        anuncia(`Ya has probado con ${j.name}.`);
        return;
      }
      nombre = j.name;
    }

    enviando = true;
    btnEnviar.disabled = true;
    cierraSug();
    try {
      const n = estado.dichos.length + 1;
      const r = await fetch('/api/reto', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ dia: cfg.dia, nombre, n }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        ponError(d.error || 'No se ha podido comprobar. Vuelve a intentarlo.');
        anuncia(d.error || 'Error al comprobar.');
        return;
      }
      estado.dichos.push(d.jugador);
      if (d.acabado) {
        estado.acierto = Boolean(d.acierto);
        estado.acabado = true;
        estado.carta = d.carta ?? null;
        if (Array.isArray(d.pistas)) estado.pistas = d.pistas;
        estado.global = d.global ?? null;
        if (cfg.cuenta) {
          estado.stats = d.stats ?? estado.stats;
        } else {
          local.partidas[cfg.dia] = { dichos: estado.dichos, pistas: estado.pistas, acierto: estado.acierto, carta: estado.carta, global: estado.global };
          guardaLocal(local);
          estado.stats = statsLocal(local.partidas, cfg.dia);
        }
        anuncia(estado.acierto ? `¡Correcto! Era ${d.carta?.name ?? d.jugador}.` : `Se acabaron los intentos. Era ${d.carta?.name ?? ''}.`);
      } else {
        if (d.pista) estado.pistas.push(d.pista);
        if (!cfg.cuenta) {
          local.partidas[cfg.dia] = { dichos: estado.dichos, pistas: estado.pistas, acierto: false, carta: null };
          guardaLocal(local);
        }
        anuncia(`Fallo ${estado.dichos.length} de ${MAX}. Pista: ${d.pista?.etiqueta} ${d.pista?.valor}.`);
      }
      input.value = '';
      pintaTodo();
      if (!estado.acabado) input.focus();
    } catch {
      ponError('No se ha podido conectar con el servidor.');
      anuncia('Error de conexión.');
    } finally {
      enviando = false;
      btnEnviar.disabled = false;
    }
  });

  pintaTodo();
}
