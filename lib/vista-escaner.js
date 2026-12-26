import { asset, h, page } from './views.js';

/* Página /escanear. Lo que se ve en cada momento lo decide data-estado (public/js/escaner.js y public/css/escaner.css). */
const foto = (cls) => h`<label class="btn ${cls} esc-subir"><input type="file" accept="image/*" capture="environment" data-foto>Usar una foto</label>`;

export const scanner = (c) => page(c, 200, {
  title: 'Escanear cartas', here: '/escanear', cls: 'is-escaner', css: ['/css/escaner.css'], js: ['/js/escaner.js'],
  desc: 'Apunta con la cámara al código de tus cartas de Inazuma Eleven y añádelas a tu colección.',
  cab: h`<h1>Escanea tus cartas</h1>`,
  main: h`<section class="escaner wrap" data-escaner data-estado="inicio" data-lector="${asset('/datos/lector.bin')}" data-marco="${asset('/datos/marco.bin')}" data-huella="${asset('/datos/huella.bin')}" data-huellas="${asset('/datos/huellas.bin')}">
<div class="esc-escena">
<video playsinline muted aria-label="Imagen de la cámara"></video><img class="esc-foto" alt="Tu foto" draggable="false" hidden>
<div class="esc-guia" aria-hidden="true"><span class="esc-ejemplo">IG-06 <b>025/068</b></span></div>
<div class="esc-portada"><p class="esc-intro">Encaja la carta en el marco. Se lee el código pequeño del borde de abajo.</p>
<div class="esc-act"><button type="button" class="btn btn-rayo" data-abrir>Abrir la cámara</button>${foto('btn-quiet')}</div></div>
<p class="esc-aviso" role="status" aria-live="polite"></p>
<div class="esc-mandos"><button type="button" data-luz aria-pressed="false" hidden>Luz</button><button type="button" data-otra hidden>Otra cámara</button><button type="button" data-cerrar>Cerrar cámara</button></div>
<div class="esc-ajuste"><label for="esc-zoom">Tamaño</label><input type="range" id="esc-zoom" min="0.5" max="4" step="0.01" value="1"><button type="button" class="btn btn-rayo" data-releer>Leer</button></div>
</div>
<div class="esc-lado"><div class="esc-hoja" data-hoja></div>
<div class="esc-mas"><button type="button" class="btn btn-quiet" data-mano>Buscar por código</button>
<label class="esc-seguido"><input type="checkbox" data-directo><span>Añadir sin preguntar cuando la lectura sea segura</span></label></div>
<section class="esc-sesion" data-sesion hidden aria-labelledby="esc-ses"><div class="esc-ses-cab"><h2 id="esc-ses">Añadidas ahora</h2><p data-total></p></div><ul></ul><a href="/coleccion">Ver mi colección</a></section>
<p class="esc-nota">La cámara en directo solo funciona si la página se abre con HTTPS o en este mismo ordenador (localhost). La foto funciona siempre. Las imágenes no salen de tu dispositivo.</p>
<noscript><p class="esc-nota">Para escanear hace falta JavaScript. Puedes <a href="/cartas">buscar la carta</a> y marcarla a mano.</p></noscript></div></section>`,
});
