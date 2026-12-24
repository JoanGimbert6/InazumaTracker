# InazumaTracker

Colección y precios de cartas de Inazuma Eleven TCG: 4.006 cartas en 80 sets (Inazuma Eleven, GO y Eleven Playca).

## Arrancar

Hace falta Node 24 o superior. No hay dependencias que instalar.

    npm start        # http://localhost:4311
    npm test

Variables opcionales: `PORT`, `HOST` (si no se indica, escucha en toda la red local para poder abrirla desde el móvil; usa `HOST=127.0.0.1` para limitarla a este equipo), `DB_PATH` (por defecto `data/inazumatracker.db`), `TRUST_PROXY=1` (si va detrás de un proxy inverso, para leer la IP y el esquema reales) y `NODE_ENV=production`, que marca la cookie como segura y activa HSTS (hace falta HTTPS).

## Actualizar precios

Hace falta Python con `playwright` y Chrome instalado.

    npm run precios

Lee Mercari Japón, junta esos anuncios con los de `data/vistos_eu.txt`, recalcula `data/app/prices.json` y guarda una foto del día en `data/historial/`. Reinicia la app para ver los precios nuevos. El gráfico de cada carta aparece cuando hay tres fechas distintas, así que conviene lanzarlo cada semana.

### eBay, Vinted y Wallapop

No hay recogida automática: sus normas no la permiten. `data/vistos_eu.txt` es una lista leída a mano el 24 de diciembre de 2026, una línea por anuncio (`web|id|precio|fecha de venta|título con el código`). Se pueden añadir líneas y volver a lanzar `build_prices.py`. Los precios por tipo de carta de Wallapop y Vinted están en `data/app/espana.json`. Para que eBay se actualice solo haría falta su API oficial, con claves propias.

## Cambiar los jugadores de una expansión

`data/arte_manual.json` tiene una línea por expansión con su color y tres jugadores; el segundo va en el centro. Después, `python -X utf8 pipeline/build_art.py` y reiniciar. Dentro del script se explica cómo se nombran los dibujos. Colores: azul, marino, rojo, granate, naranja, verde, cian, negro, amarillo y oro.

## Cómo está hecho

- `server.js`: rutas, sesiones y API. `lib/data.js`: catálogo, búsqueda y sumas. `lib/views.js`: HTML. `lib/db.js`: SQLite.
- `public/`: CSS, un script y la tipografía Archivo (licencia OFL).
- `pipeline/build_catalog.py` y `build_app_data.py`: catálogo a partir del wiki. `collect_mercari.py` y `build_prices.py`: precios. `build_art.py`: jugadores y cartas de cada expansión.

## Datos

- Catálogo: Inazuma Eleven Wiki (Fandom), texto CC BY-SA. Los escaneos y los dibujos de jugadores se cargan desde su servidor, no están copiados aquí.
- Suruga-ya, magi y Yahoo! tampoco permiten la recogida automática: la app enlaza a su búsqueda y deja apuntar ventas a mano.
- Las cartas y sus ilustraciones son de sus dueños (Level-5, Takara Tomy).
