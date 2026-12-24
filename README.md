# InazumaTracker

Colección y precios de cartas de Inazuma Eleven TCG: 4.006 cartas en 80 sets (Inazuma Eleven, GO y Eleven Playca).

## Arrancar

Hace falta Node 24 o superior. No hay dependencias que instalar.

    npm start        # http://localhost:4311
    npm test

Variables opcionales: `PORT`, `HOST` (si no se indica, escucha en toda la red local para poder abrirla desde el móvil; usa `HOST=127.0.0.1` para limitarla a este equipo), `DB_PATH` (por defecto `data/inazumatracker.db`), `TRUST_PROXY=1` (si va detrás de un proxy inverso, para leer la IP y el esquema reales) y `NODE_ENV=production`, que marca la cookie como segura y activa HSTS (hace falta HTTPS).

## Escanear cartas

`/escanear` abre la cámara (o una foto), busca el código impreso en el borde de abajo y lo compara con los códigos del catálogo. Todo se hace en el dispositivo, las imágenes no se envían. La cámara en directo pide HTTPS o localhost; la foto funciona siempre.

- `public/js/lector.js` encuentra el código y decide si la lectura es segura, `red.js` es la red que lee las letras (pesos en `public/datos/lector.bin`, 92 KB) y `escaner.js` la página.
- Una carta solo se da por buena si sale segura en varias miradas. El umbral es `SEGURA`, en `lector.js`.

Para volver a entrenar la red, en `entrena/` (Python con PyTorch y OpenCV): `prepara.py` junta las tiras reales etiquetadas, `entrena.py` entrena, `exporta.py` escribe los pesos y `evalua.py`, `evalua.mjs` y `umbral.mjs` miden. `tira.py` repite en Python los pasos de `lector.js`: si cambia uno, hay que cambiar el otro.

## Actualizar precios

Hace falta Python con `playwright` y Chrome instalado.

    npm run precios

Lee Mercari Japón, junta esos anuncios con los de `data/vistos_eu.txt`, recalcula `data/app/prices.json` y guarda una foto del día en `data/historial/`. Reinicia la app para ver los precios nuevos. El gráfico de cada carta aparece cuando hay tres fechas distintas, así que conviene lanzarlo cada semana.

### eBay, Vinted y Wallapop

No hay recogida automática: sus normas no la permiten. `data/vistos_eu.txt` es una lista leída a mano el 24 de diciembre de 2026, una línea por anuncio (`web|id|precio|fecha de venta|título con el código`). Se pueden añadir líneas y volver a lanzar `build_prices.py`. Los precios por tipo de carta de Wallapop y Vinted están en `data/app/espana.json`. Para que eBay se actualice solo haría falta su API oficial, con claves propias.

## Cambiar las cartas de un cartel

Cada expansión enseña tres cartas suyas sobre su color. Para elegirlas, pon `"cartas": ["IG-08-005", ...]` en su línea de `data/arte_manual.json`, lanza `python -X utf8 pipeline/build_art.py` y reinicia. La primera va en el centro. Si faltan, se completa con las de más valor. Colores: azul, marino, rojo, granate, naranja, verde, cian, negro, amarillo y oro.

## La carta en 3D

`public/js/carta3d.js` da vida a cualquier `.c3d` de la página y exporta `carta3d({ src, w, h, rar, alt, ... })` para crear una desde código. Arrastrar en horizontal la gira, un toque la amplía, y con teclado: flechas, espacio (dar la vuelta), Inicio (enderezar), Intro (ampliar) y Escape (cerrar). Solo brillan las rarezas altas. Los dorsos (`public/img/dorso-*.svg`) son dibujos propios. `/js/app.js` se carga sin `?v=` para que quien lo importe use la misma copia.

## Cómo está hecho

- `server.js`: rutas, sesiones y API. `lib/data.js`: catálogo, búsqueda y sumas. `lib/views.js`: HTML. `lib/db.js`: SQLite.
- `public/`: CSS, scripts, dorsos y la tipografía Archivo (licencia OFL).
- `pipeline/build_catalog.py` y `build_app_data.py`: catálogo a partir del wiki. `collect_mercari.py` y `build_prices.py`: precios. `build_art.py`: color y cartas de cada expansión.

## Datos

- Catálogo: Inazuma Eleven Wiki (Fandom), texto CC BY-SA. Los escaneos se cargan desde su servidor, no están copiados aquí.
- Suruga-ya, magi y Yahoo! tampoco permiten la recogida automática: la app enlaza a su búsqueda y deja apuntar ventas a mano.
- Las cartas y sus ilustraciones son de sus dueños (Level-5, Takara Tomy).
