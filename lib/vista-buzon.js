// HTML del buzón de anuncios. La lógica está en lib/buzon.js.
import * as D from './data.js';
import { aprox, chapa, codCarta, day, eur, field, foto, h, hueco, icon, label, opts, page, pl, rar, raw } from './views.js';

export const EDICIONES = { japonesa: 'Japonesa', espanola: 'Española', francesa: 'Francesa', italiana: 'Italiana', inglesa: 'Inglesa' };
export const ESTADOS = { NM: 'Como nueva', EX: 'Muy buena', GD: 'Jugada', PL: 'Dañada' };
const hoja = (c, code, o) => page(c, code, { here: '/coleccion', css: ['/css/buzon.css'], js: ['/js/buzon.js'], ...o });
const dinero = (n, moneda) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: moneda, currencyDisplay: 'narrowSymbol' }).format(n);
const nombre = (a) => a.titulo || (a.cartas.length ? D.cardById.get(a.cartas[0].id).name : 'Anuncio sin título');
const tipo = (a) => (a.por === 'lote' ? (a.n ? `lote de ${pl(a.n, 'carta', 'cartas')}` : 'lote') : a.por === 'carta' ? 'carta suelta' : '');
const situacion = (a) => (a.situacion === 'retirado' ? h`<span class="pk pk-h">retirado</span>` : chapa(a.situacion === 'vendido' ? 'v' : 'o'));
const precio = (a) => (a.precio == null ? h`<p class="price price-none"><span>Sin precio</span> ${situacion(a)}</p>` : h`<p class="price price-${a.situacion === 'vendido' ? 'v' : 'o'}"><b>${dinero(a.precio, a.moneda)}</b> ${situacion(a)}</p>`);
const meta = (a) => [a.web, tipo(a), `visto el ${day(a.visto)}`].filter(Boolean).join(', ');
/** Botón que manda una orden de un toque. Es un formulario, así que funciona sin JavaScript. */
const orden = (a, que, txt, cls = 'btn-quiet', extra = '') => h`<form method="post" action="/buzon/accion"><input type="hidden" name="id" value="${a.id}"><input type="hidden" name="que" value="${que}">${extra}<button class="btn ${cls}">${txt}</button></form>`;
const abrir = (a, cls = 'btn-quiet') => (a.url ? h`<a class="btn ${cls}" href="${a.url}" target="_blank" rel="nofollow noopener noreferrer">Abrir en ${a.web}</a>` : '');
const aviso = (t, extra = '') => (t ? h`<div class="note bz-aviso" role="status"><p>${t}</p>${extra}</div>` : '');
const captura = (f, i, n, { mini } = {}) => h`<img src="/buzon/captura/${f.id}" width="${f.w}" height="${f.h}" alt="${mini ? '' : `Captura ${i + 1} de ${n}`}" loading="lazy" decoding="async">`;

/* ---------- reparto: lo que sale siempre es una estimación ---------- */
const MOTIVO = {
  danada: 'Una carta dañada se enseña, pero no cuenta en el valor.', dudosa: 'Hay cartas dudosas, así que no cuenta en el valor.', edicion: 'Es de otra edición que la del catálogo, así que no cuenta en el valor.',
  ajeno: 'El lote lleva más cosas que cartas, así que no se reparte.', precio: 'El precio no encaja con estas cartas, así que no se reparte. Revisa el total del lote.', 'sin-datos': 'Ahora no se puede estimar el reparto.',
};
export const partes = (a, r) => Object.fromEntries(Object.entries(r.partes).map(([id, v]) => [id, `${a.por === 'lote' ? '~' : ''}${eur(v)}`]));
export const resumenReparto = (a, r) => [
  a.por === 'lote' && Object.keys(r.partes).length ? `Reparto estimado de ${eur(r.eur)}, según lo que vale cada carta.${r.resto ? ` Quedan ~${eur(r.resto.eur)} para ${r.resto.n === 1 ? 'la que falta' : `las ${r.resto.n} que faltan`} por identificar.` : ''}` : '',
  a.por === 'carta' && a.cartas.length > 1 && r.eur ? 'El precio cuenta para cada una de estas cartas.' : '', MOTIVO[r.motivo] ?? '',
].filter(Boolean).join(' ');

/** Lo que necesita la página para pintar una carta encontrada. */
export const resumen = (k) => ({ id: k.id, nombre: k.name, codigo: [label(k), rar(k)].filter(Boolean).join(', '), set: k.set, img: foto(k.img[0], 100) });
const carta = (id, valor = '', quitar = false) => { const k = D.cardById.get(id); return h`<li class="bz-carta" data-id="${id}">${hueco(k, 'fila')}<span class="bz-carta-txt"><b>${k.name}</b><span>${codCarta(k)}${rar(k) ? `, ${rar(k)}` : ''}</span></span><span class="bz-parte" data-parte>${valor}</span>${quitar ? h`<button type="button" class="ico" data-quitar aria-label="Quitar ${k.name}, ${label(k)}">${icon.equis}</button>` : ''}</li>`; };
const plantilla = h`<template data-fila><li class="bz-carta"><span class="scan"><img alt="" width="100" height="140" decoding="async" referrerpolicy="no-referrer"></span><span class="bz-carta-txt"><b></b><span></span></span><span class="bz-parte" data-parte></span><button type="button" class="ico" data-quitar>${icon.equis}</button></li></template>`;

/* ---------- formulario: el mismo para apuntar y para corregir ---------- */
function formulario(a, { hoy }) {
  const v = (x) => x ?? ''; const extra = a.edicion || a.estado || (a.id && a.situacion !== 'abierto');
  return h`<form class="bz-form" method="post" action="/buzon/guardar" data-buzon ${a.confirmado ? raw('data-confirmado') : ''}><input type="hidden" name="id" value="${v(a.id)}"><input type="hidden" name="cartas" value="${a.cartas.map((c) => c.id).join(' ')}">
<div class="bz-zona" data-zona><h2>${a.id ? 'Añadir capturas' : 'Capturas'}</h2><p class="why">La pantalla del anuncio y las fotos donde se lea el código de las cartas. Son privadas: las ves tú, y quien las reconoce en este servidor.</p>
<ul class="bz-fotos" data-fotos></ul>
<div class="bz-btns" data-con-js hidden><button type="button" class="btn btn-quiet" data-pegar hidden>Pegar</button><label class="btn btn-quiet"><input type="file" class="vh" data-elegir accept="image/png,image/jpeg,image/webp" multiple>Elegir capturas</label></div><p class="why bz-raton">También puedes arrastrarlas aquí o pegarlas con Ctrl + V.</p><noscript><p class="why">Para añadir capturas hace falta JavaScript.</p></noscript></div>
<div class="bz-campos">${field('z-enlace', 'Enlace del anuncio', h`<input id="z-enlace" name="enlace" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Pega aquí el enlace" value="${v(a.url)}">`)}
${field('z-titulo', 'Título', h`<input id="z-titulo" name="titulo" maxlength="120" autocomplete="off" value="${v(a.titulo)}">`)}
<div class="bz-dos">${field('z-precio', 'Precio', h`<input id="z-precio" name="precio" inputmode="decimal" autocomplete="off" value="${a.precio == null ? '' : a.moneda === 'JPY' ? a.precio : a.precio.toFixed(2).replace('.', ',')}">`)}${field('z-moneda', 'Moneda', h`<select id="z-moneda" name="moneda">${opts([['EUR', '€'], ['GBP', '£'], ['USD', '$'], ['JPY', '¥']], a.moneda)}</select>`)}</div>
<fieldset class="bz-por"><legend>El precio es por</legend><div><label><input type="radio" name="por" value="carta" ${a.por === 'carta' ? raw('checked') : ''}><span>Una carta</span></label><label><input type="radio" name="por" value="lote" ${a.por === 'lote' ? raw('checked') : ''}><span>Todo el lote</span></label></div></fieldset>
<div class="bz-n">${field('z-n', 'Cartas en total, contando las que no conozcas', h`<input id="z-n" name="n" inputmode="numeric" autocomplete="off" value="${v(a.n)}">`)}</div></div>
<div class="bz-cartas"><h2>Qué cartas son</h2><p class="why">Si no lo sabes, guárdalo solo con las capturas y se reconocen después.</p>
<div class="field" data-con-js hidden><label for="z-buscar">Buscar por código, nombre o jugador</label><input id="z-buscar" type="search" data-buscar autocomplete="off" placeholder="IG-15 043, Axel, 円堂"></div>
<p class="vh" role="status" data-buscar-estado></p><ul class="bz-lista bz-halladas" data-halladas></ul><ul class="bz-lista" data-elegidas>${a.cartas.map((c) => carta(c.id, '', true))}</ul><p class="why" data-reparto aria-live="polite"></p>${plantilla}</div>
<details class="bz-mas" ${extra ? raw('open') : ''}><summary>Edición, estado y fecha</summary><div class="bz-campos">
${field('z-ed', 'Idioma de la edición', h`<select id="z-ed" name="edicion">${opts([['', 'No lo sé'], ...Object.entries(EDICIONES)], a.edicion)}</select>`)}${field('z-es', 'Estado', h`<select id="z-es" name="estado">${opts([['', 'Sin indicar'], ...Object.entries(ESTADOS)], a.estado)}</select>`)}
${field('z-si', 'Situación', h`<select id="z-si" name="situacion">${opts([['abierto', 'A la venta'], ['vendido', 'Vendido'], ...(a.id ? [['retirado', 'Retirado']] : [])], a.situacion)}</select>`)}${field('z-vi', 'Lo viste el', h`<input id="z-vi" name="visto" type="date" min="2008-11-15" max="${hoy}" value="${a.visto}" required>`)}
${field('z-we', 'Web, si no tienes el enlace', h`<select id="z-we" name="web">${opts([['', 'Sin indicar'], ['Vinted', 'Vinted'], ['Wallapop', 'Wallapop']], a.web)}</select>`)}</div></details>
<div class="bz-pie"><p class="err" role="alert" data-error></p><div class="bz-btns">${a.confirmado ? h`<button class="btn" name="confirmar" value="1">Guardar cambios</button>` : h`<button class="btn" name="confirmar" value="" data-guardar>Guardar</button><button class="btn btn-bolt" name="confirmar" value="1" data-confirmar>Confirmar</button>`}</div></div></form>`;
}
const VACIO = { id: '', url: '', titulo: '', precio: null, moneda: 'EUR', por: '', n: null, edicion: '', estado: '', situacion: 'abierto', cartas: [], web: '', confirmado: 0 };
export const nuevo = (c, { hoy, carta: k }) => hoja(c, 200, { title: 'Añadir anuncio', main: h`<div class="wrap bz" data-compartido="${c.q.get('compartido') ?? ''}"><p class="bz-volver"><a href="/buzon">Buzón de anuncios</a></p><h1>Añadir anuncio</h1>
<div class="note bz-aviso" role="status" data-recibido hidden></div>${formulario({ ...VACIO, visto: hoy, cartas: k ? [{ id: k.id }] : [] }, { hoy })}</div>` });

/* ---------- lista ---------- */
const guia = (abierta) => h`<details class="bz-guia" ${abierta ? raw('open') : ''}><summary>Cómo se comparte</summary><dl><div><dt>Android</dt><dd>Con la app instalada, abre el anuncio en Vinted o Wallapop, toca Compartir y elige InazumaTracker. Las capturas se comparten igual desde la galería.</dd></div>
<div><dt>iPhone</dt><dd>En el anuncio, toca Compartir y Copiar enlace. Aquí, Añadir anuncio y Pegar. Las capturas se eligen de la galería.</dd></div>
<div><dt>Ordenador</dt><dd>Copia el enlace y pégalo en Añadir anuncio. Las capturas se pegan con Ctrl + V o se arrastran.</dd></div></dl></details>`;
const mini = (a) => h`<a class="bz-mini" href="/buzon/${a.id}" tabindex="-1" aria-hidden="true">${a.fotos.length ? captura(a.fotos[0], 0, 1, { mini: true }) : a.cartas.length ? hueco(D.cardById.get(a.cartas[0].id), 'ficha') : h`<img src="/img/dorso-ie.svg" width="630" height="880" alt="">`}</a>`;
const fila = (a, pie = '') => h`<li class="bz-item">${mini(a)}<div class="bz-item-txt"><h3><a href="/buzon/${a.id}">${nombre(a)}</a></h3>${precio(a)}<p class="bz-meta">${meta(a)}</p>${pie}</div></li>`;
const DE_LISTA = raw('<input type="hidden" name="volver" value="lista">');
const pregunta = (a) => h`<li class="bz-item bz-pregunta">${mini(a)}<div class="bz-item-txt"><h3><a href="/buzon/${a.id}">${nombre(a)}</a></h3>${precio(a)}<p class="bz-meta">${meta(a)}</p></div><div class="bz-resp">${a.url ? abrir(a) : h`<p class="why">No guardaste el enlace.</p>`}<div class="bz-tres" role="group" aria-label="¿Sigue a la venta ${nombre(a)}?">${orden(a, 'sigue', 'Sigue', 'btn-quiet', DE_LISTA)}${orden(a, 'vendido', 'Vendido', 'btn-quiet', DE_LISTA)}${orden(a, 'retirado', 'Retirado', 'btn-quiet', DE_LISTA)}</div></div></li>`;
const grupo = (titulo, lista, { pie = () => '', intro = '' } = {}) => (lista.length ? h`<section class="block"><h2>${titulo}</h2>${intro ? h`<p class="lead bz-intro">${intro}</p>` : ''}<ul class="bz-items">${lista.map((a) => fila(a, pie(a)))}</ul></section>` : '');

export function buzon(c, { todos, preguntar, hecho, deshacer }) {
  const fuera = new Set(preguntar.map((a) => a.id)); const g = Map.groupBy(todos.filter((a) => !fuera.has(a.id)), (a) => (a.situacion === 'retirado' ? 'retirado' : a.confirmado ? 'listo' : a.propuesta ? 'revisar' : a.cola && a.fotos.length ? 'cola' : 'medias')); const de = (k) => g.get(k) ?? [];
  return hoja(c, 200, { title: 'Buzón de anuncios', main: h`<div class="wrap bz"><div class="head head-top"><div><h1>Buzón de anuncios</h1><p class="lead">Comparte los anuncios que veas en Vinted y Wallapop para que cuenten en los precios. La app no entra en esas webs: solo sabe lo que tú le pasas.</p></div><a class="btn btn-bolt" href="/buzon/nuevo">Añadir anuncio</a></div>
${aviso(hecho, deshacer ? orden(deshacer, 'abierto', 'Deshacer', 'btn-quiet', DE_LISTA) : '')}<div class="note bz-aviso" role="status" data-pendiente hidden></div>
${preguntar.length ? h`<section class="block"><h2>¿Siguen a la venta?</h2><p class="lead bz-intro">Hace una semana o más que los viste. Ábrelos y di cómo están.</p><ul class="bz-items">${preguntar.map(pregunta)}</ul></section>` : ''}
${grupo('Por confirmar', de('revisar'), { intro: 'Ya hay cartas reconocidas. Hasta que las confirmes no cuentan.', pie: (a) => h`<p><a class="btn btn-bolt" href="/buzon/${a.id}">Revisar ${pl(a.propuesta.cartas.length, 'carta', 'cartas')}</a></p>` })}
${grupo('En cola', de('cola'), { intro: 'Esperan a que se reconozcan las cartas de las capturas.' })}
${grupo('Sin terminar', de('medias'), { pie: (a) => h`<p class="bz-meta">${a.falta.length ? `Falta ${new Intl.ListFormat('es').format(a.falta)}.` : 'Listo para confirmar.'}</p>` })}
${grupo('Confirmados', de('listo'), { pie: (a) => (a.clave ? '' : h`<p class="bz-meta">Sin enlace no cuenta en los precios.</p>`) })}
${grupo('Retirados', de('retirado'), { intro: 'No cuentan como venta ni como anuncio abierto.' })}
${todos.length ? '' : h`<div class="empty"><h2>Todavía no has compartido ninguno</h2><p>Con el enlace o una captura basta para empezar.</p></div>`}${guia(!todos.length)}</div>` });
}

/* ---------- ficha ---------- */
const NIVEL = { alta: 'Segura', media: 'Probable', baja: 'Dudosa' };
function propuesta(a, p) {
  const suyas = new Set(a.cartas.map((c) => c.id)); const v = partes(p, p.reparto); const d = a.propuesta.datos;
  const leido = [a.precio == null && d.cents != null && `precio de ${dinero(d.cents / 100, d.moneda)}`, !a.por && d.por && (d.por === 'lote' ? 'lote' : 'carta suelta'), a.n == null && d.n && p.por === 'lote' && `${d.n} cartas en total`, !a.edicion && d.edicion && `edición ${EDICIONES[d.edicion].toLowerCase()}`, !a.estado && d.estado && `estado «${ESTADOS[d.estado].toLowerCase()}»`, d.situacion === 'vendido' && a.situacion === 'abierto' && 'ya vendido'].filter(Boolean);
  const nuevas = a.propuesta.cartas.filter((c) => !suyas.has(c.id));
  return h`<section class="block bz-prop"><h2>¿Son estas cartas?</h2><p class="lead bz-intro">Se han reconocido en las capturas. Quita la marca de las que no sean.</p><form method="post" action="/buzon/accion" id="bz-confirma"><input type="hidden" name="id" value="${a.id}"><input type="hidden" name="que" value="confirmar">
<ul class="bz-lista">${nuevas.map((c) => { const k = D.cardById.get(c.id); return h`<li><label class="bz-carta bz-marca"><input type="checkbox" name="c_${c.id}" value="1" ${c.seguridad === 'baja' ? '' : raw('checked')}>${hueco(k, 'fila')}<span class="bz-carta-txt"><b>${k.name}</b><span>${codCarta(k)}${rar(k) ? `, ${rar(k)}` : ''}</span><span class="bz-prueba"><b>${NIVEL[c.seguridad]}:</b> ${c.prueba}</span></span><span class="bz-parte">${v[c.id] ?? ''}</span></label></li>`; })}</ul>
${leido.length ? h`<p>También se ha leído: ${new Intl.ListFormat('es').format(leido)}.</p>` : ''}${a.propuesta.nota ? h`<p class="why">Nota: ${a.propuesta.nota}</p>` : ''}<p class="why">${resumenReparto(p, p.reparto)}</p></form>
${p.falta.filter((x) => x !== 'alguna carta').length ? h`<p class="err">Antes falta ${new Intl.ListFormat('es').format(p.falta.filter((x) => x !== 'alguna carta'))}. <a href="#datos">Complétalo abajo</a> y guarda.</p>` : ''}
<div class="bz-btns"><button class="btn btn-bolt" form="bz-confirma">Confirmar</button>${orden(a, 'descartar', 'No son estas')}</div></section>`;
}
function estado(a, falta, r, fotos) {
  if (a.situacion === 'retirado') return 'Retirado: no cuenta como venta ni como anuncio abierto.';
  if (a.confirmado) return a.clave ? (r.motivo ? 'Confirmado.' : 'Confirmado. Cuenta en los precios desde la próxima actualización.') : 'Confirmado, pero sin enlace no puede contar en los precios. Añádelo abajo.';
  if (a.propuesta) return '';
  if (a.cola && fotos.length) return 'En cola: falta reconocer las cartas de las capturas. Si las sabes, ponlas tú abajo.';
  return [a.aviso, falta.length ? `Falta ${new Intl.ListFormat('es').format(falta)}.` : 'Está todo. Confírmalo para que cuente.'].filter(Boolean).join(' ');
}
export function ficha(c, { a, fotos, falta, reparto: r, propuesto, nota, hecho, hoy, error }, code = 200) {
  const v = partes(a, r); const res = resumenReparto(a, r); const txt = estado(a, falta, r, fotos);
  return hoja(c, code, { title: nombre(a), main: h`<div class="wrap bz"><p class="bz-volver"><a href="/buzon">Buzón de anuncios</a></p>${aviso(hecho)}
<div class="bz-cab"><h1>${nombre(a)}</h1>${precio(a)}<p class="bz-meta">${meta(a)}</p>${nota ? h`<p class="why">${nota}</p>` : ''}${txt ? h`<p class="bz-estado">${txt}</p>` : ''}${error ? h`<p class="err" role="alert">${error}</p>` : ''}
<div class="bz-btns">${!a.confirmado && !a.propuesta && !falta.length && a.situacion !== 'retirado' ? orden(a, 'confirmar', 'Confirmar', 'btn-bolt') : ''}${abrir(a)}${a.situacion === 'abierto' ? h`${orden(a, 'vendido', 'Vendido')}${orden(a, 'retirado', 'Retirado')}` : orden(a, 'abierto', 'Sigue a la venta')}</div></div>
${propuesto ? propuesta(a, propuesto) : ''}
${a.cartas.length ? h`<section class="block"><h2>${a.propuesta ? 'Las que pusiste tú' : 'Cartas'}</h2><ul class="bz-lista">${a.cartas.map((x) => h`${carta(x.id, a.propuesta ? '' : v[x.id])}`)}</ul>${res && !a.propuesta ? h`<p class="why bz-res">${a.por === 'lote' && Object.keys(v).length ? chapa('l') : ''} ${res}</p>` : ''}</section>` : ''}
${fotos.length ? h`<section class="block"><h2>Capturas</h2><ul class="bz-fotos">${fotos.map((f, i) => h`<li><a href="/buzon/captura/${f.id}" target="_blank">${captura(f, i, fotos.length)}</a><form method="post" action="/buzon/captura/borrar"><input type="hidden" name="id" value="${f.id}"><button class="link" aria-label="Borrar la captura ${i + 1}">Borrar</button></form></li>`)}</ul>${!a.confirmado && !a.cola ? orden(a, 'cola', 'Volver a pedir que las reconozcan') : ''}</section>` : ''}
<section class="block" id="datos"><details class="bz-editar" ${error || (falta.length && !fotos.length) || propuesto?.falta.length ? raw('open') : ''}><summary>Corregir o completar</summary>${formulario(a, { hoy })}</details></section>
<div class="bz-fin">${a.confirmado ? orden(a, 'sacar', 'Sacar de los precios') : ''}<details><summary>Borrar anuncio</summary><p class="why">Se borran el anuncio y sus capturas. No se puede deshacer.</p>${orden(a, 'borrar', 'Borrar', 'btn-danger')}</details></div></div>` });
}

export const sinCuenta = (c) => hoja(c, 200, { title: 'Buzón de anuncios', main: h`<div class="wrap narrow bz"><h1>Buzón de anuncios</h1><p class="lead">Hace falta una cuenta, porque los anuncios y las capturas que compartes son privados.</p>${c.q.get('compartido') ? h`<p class="note">Lo que has compartido se queda un día en este dispositivo. Cuando entres, lo encontrarás en el buzón.</p>` : ''}<p class="bz-btns"><a class="btn btn-bolt" href="/registro">Crear cuenta</a><a class="btn btn-quiet" href="/entrar">Entrar</a></p></div>` });
