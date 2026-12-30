# Cómo funciona por dentro

## Escanear cartas

`/escanear` abre la cámara (o una foto), encuentra la carta en la imagen, la compara por el dibujo con las conocidas y lee el código impreso en el borde de abajo. Solo la da por segura si lo dice el código; si solo la reconoce por el dibujo, pregunta. Todo se hace en el dispositivo, las imágenes no se envían. La cámara en directo pide HTTPS o localhost; la foto funciona siempre.

- `public/js/lector.js` encuentra el código y decide si la lectura es segura, `ojo.js` busca la carta y compara el dibujo, `red.js` calcula las redes (sus pesos, unos 750 KB, en `public/datos`) y `escaner.js` la página.
- Tras reconocer una carta se puede guardar esa misma foto como su imagen. `afina` (en `fotos.js`) propone las esquinas y la persona las confirma; si no se pide, no se guarda nada.
- Una carta solo se da por buena si sale segura en varias miradas. El umbral es `SEGURA`, en `lector.js`.

Cómo se entrena y se mide la red está en `entrena/README.md`.

## Actualizar precios

La app no entra sola en ninguna web. En segundo plano recalcula los precios con los datos que ya tiene (`pipeline/build_prices.py`, hace falta Python) en dos casos: cuando el mes en curso todavía no tiene medición y cuando hay lecturas nuevas en `data/lecturas/`, por ejemplo del buzón, en `data/vistos_eu.txt` o entre los precios que apunta la gente. Lo comprueba al arrancar y cada seis horas. El resultado se valida antes de sustituir nada: si faltan cartas, ventas o anuncios guardados, se quedan los precios de antes y el motivo se anota en `data/actualiza_estado.json`.

A mano: `npm run precios`, con las mismas comprobaciones, y reiniciar. Si cambian los precios de portada, `pipeline/build_art.py` vuelve a elegir las cartas de cada expansión.

Con la variable `PRECIOS_AUTO`:

- Sin poner: solo el recálculo local.
- `PRECIOS_AUTO=1`: además lee Mercari Japón con un programa cada siete días, y también al lanzar `npm run precios` (`pipeline/collect_mercari.py`, necesita `playwright` y Chrome). Está apagado porque no está claro que sus normas lo permitan.
- `PRECIOS_AUTO=0`: apaga también el recálculo en segundo plano.

`data/raw_mercari.jsonl` guarda lo que se recogió y no está en git. Sin ese archivo el recálculo se rechaza, para no perder esos anuncios.

### Qué precio se da

Una venta manda. Si no hay, vale el anuncio más barato, pero el mismo vendedor cuenta una vez: se le reconoce si lo dice la nota, si es la misma carta al mismo precio en dos webs o si los anuncios se publicaron casi seguidos. Si solo la vende uno y pide más del doble de lo comparable (otra edición europea, tarifa antigua de tienda, su rareza en su expansión), el valor es el del medio de todos esos datos y queda como orientativo, con la explicación en la ficha. Está en `modera`, en `pipeline/build_prices.py`.

`data/lecturas/estimaciones.json` guarda lo que un coleccionista sabe que vale una carta (`"tipo": "estimacion"`, con fecha y nota, sin nombres). Manda sobre los anuncios y cede ante cualquier venta. Sale como «estimado» y no cuenta como venta en ningún sitio.

Los nombres de las webs se limpian en `FUENTES` (`build_prices.py`) y su mercado está en `MARKETS` (`lib/data.js`).

### Repaso diario

`node herramientas/diario.mjs` vuelve a leer las tiendas que lo permiten en su `robots.txt` (hoy, hatatoy.shop y Card Shop Avalon) y los precios que la gente ha apuntado en la web. Recalcula, pasa las pruebas, guarda los datos en git y publica. Con `--sin-publicar` se queda en los datos. En Windows lo lanza cada día la tarea programada «InazumaTracker precios», y deja lo que ha hecho en `data/privado/diario.log`.

### Lecturas de buscador

`data/lecturas/busqueda.json` y `buscador.json` guardan precios vistos en resultados de un buscador, sin abrir el anuncio. `pipeline/busqueda.py prepara` escribe qué toca buscar cada día y `mete` comprueba lo encontrado: enlace al anuncio, precio copiado y carta del catálogo. Las cartas deducidas y los precios muy raros se anotan sin contar, y nunca llevan seguridad alta. Con `--si-toca` solo se hace una búsqueda al día, y una que se quedó a medias se retoma.

### Evolución mensual

Cada archivo de `data/historial/` es una medición: `{ "carta": [valor, tipo, última lectura] }`, con tipo `v` vendida, `o` en venta o `l` estimado por lote. Las orientativas no se guardan. La ficha enseña un punto por mes, el de la última medición; con un solo punto no hay gráfica. Un mes sin lecturas nuevas repite el valor, en gris y con la fecha de la última lectura. Un mes con la app apagada queda como hueco y no se rellena. Si el tipo cambia, la línea se corta, porque pasar de anuncio a venta no es una subida.

### eBay, Vinted y Wallapop

No hay recogida automática: sus normas no la permiten. `data/vistos_eu.txt` es una lista leída a mano el 24 de diciembre de 2026, una línea por anuncio (`web|id|precio|fecha de venta|título con el código`). Se pueden añadir líneas y la app recalcula sola. Los precios por tipo de carta de Wallapop y Vinted están en `data/app/espana.json`. La API oficial de eBay tampoco vale para esto: su contrato prohíbe calcular precios con sus anuncios. Lo que hace la ficha es enseñar aparte lo que hay en ese momento (`lib/ebay.js`, `/parcial/ebay`), sin guardarlo ni contarlo. Necesita `EBAY_CLIENT_ID` y `EBAY_CLIENT_SECRET`; sin ellas el apartado no sale.

eBay no activa las claves de producción hasta tener una dirección donde avisar de cuentas borradas: es `/ebay/avisos`, con el código en `EBAY_AVISOS` (Vercel y `.env.local`). No guardamos datos de sus usuarios, así que solo contesta.

## Buzón de anuncios

En `/buzon` cada usuario guarda los anuncios de Vinted y Wallapop que comparte: enlace, precio, cartas y capturas. La app no abre esas webs, porque sus condiciones prohíben los bots. Lo que se confirma se escribe en `lecturas/buzon.json`, junto a la base de datos (por defecto `data/lecturas/buzon.json`), y entra en los precios la próxima vez que se calculan.

- Compartir desde Android necesita la app instalada, y para instalarla hace falta HTTPS. El service worker guarda el envío en el móvil y la página lo manda al guardar; el servidor no acepta nada que venga de fuera del sitio.
- Las capturas están en `data/buzon/`, fuera de git. Solo las sirve a su dueño y se borran con el anuncio o la cuenta. `BUZON_CAPTURAS` y `BUZON_LECTURA` cambian las dos rutas.
- Las capturas sin reconocer esperan en una cola: `node herramientas/buzon.mjs pendientes`. Cómo procesarla está en `herramientas/BUZON_AGENTE.md`.
- El reparto de los lotes es el de `build_prices.py`, que deja sus pesos en `data/app/reparto.json`. `test/reparto_casos.json` comprueba que las dos cuentas coinciden.

## Qué cartas representan a cada expansión

`elenco` (en `lib/data.js`) elige hasta cinco por expansión: primero la rareza más alta (LR, XR, DR, VS y 11R; luego SR), y dentro de ella la de más valor en ventas o anuncios, sin contar estimaciones. Si el escaneo es pequeño se enseña a su tamaño. En las expansiones sin rarezas en el catálogo manda el valor. Para poner otra por delante de las de su rareza, añade `"cartas": ["IG-08-005"]` a su línea de `data/arte_manual.json` y reinicia; solo cuenta si es especial.

## Imágenes

Los escaneos vienen del servidor de Fandom. Toda imagen de carta pasa por `foto()`, `juego()`, `talla()` y `scan()`, en `lib/views.js`; en el navegador, solo `src()` de `escaner.js` monta la dirección por su cuenta, a partir de `/api/cartas.json`. `SITIO` dice cuánto mide una carta en cada sitio, y de ahí salen `sizes` y `srcset`. En pantallas de 3x se pide como en 2x. Las cartas de las expansiones, y las de Cartas menos las cuatro primeras, llevan `data-src`: `app.js` las pide al acercarse, seis a la vez y primero lo que se ve. Sin JavaScript esas no se ven. No se guardan en el service worker: son respuestas opacas y Chrome las cuenta como varios MB cada una.

## La carta en 3D

`public/js/carta3d.js` da vida a cualquier `.c3d` de la página y exporta `carta3d({ src, w, h, rar, alt, ... })` para crear una desde código. Arrastrar en horizontal la gira, un toque la amplía, y con teclado: flechas, espacio (dar la vuelta), Inicio (enderezar), Intro (ampliar) y Escape (cerrar). Solo brillan las rarezas altas. El tamaño es siempre el mismo por formato (vertical o apaisada), tenga los píxeles que tenga el escaneo; si es pequeño, al ampliar se avisa y se ofrece usar una foto propia. Los dorsos (`public/img/dorso-*.svg`) son dibujos propios. `/js/app.js` se carga sin `?v=` para que quien lo importe use la misma copia.

## Fotos propias

En la ficha, «Usar mi foto» sustituye el escaneo por una foto recortada del usuario. Se guarda en IndexedDB, solo en ese navegador. `public/js/fotos.js` exporta `guardaFoto(id, canvas o blob)`, `fotoDe(id)`, `quitaFoto(id)`, `endereza(foto, esquinas)` y `recorta(archivo, { esquinas })`; cualquier elemento con `data-foto="id"` la enseña.

## Color, logo y movimiento

- Colores en `public/css/tokens.css`: azul de noche de partido, amarillo de rayo y rojo, con una tinta casi negra para los contornos. Sobre rojo y amarillo el texto va en tinta, porque el blanco no llega a contraste AA. Los errores llevan una señal, y subir o bajar se dice con flecha, signo y palabra.
- La cara de la app está en `public/css/estadio.css`: el estadio de fondo, el menú de franjas inclinadas de la portada, el panel con marco, los títulos en Exo 2 con contorno y el logo en Dela Gothic One. Cada expansión lleva el color del atributo de su carta principal.
- El estadio sube con la colección (`public/js/estadio.js`): 1 punto por carta distinta y 50 por expansión completa. Los fondos son imágenes de Level-5 y se cargan de la wiki, como muchas cartas; los que no tienen buena versión allí, y el respaldo por si falla, los prepara `pipeline/prepara_estadios.py` desde `data/privado/estadios`.
- El logo es `docs/logo/campo-partido.svg`: una carta en dos mitades y un rayo que se parte con ellas.
- Lo que se mueve usa `transform` y `opacity`, y se queda quieto con `prefers-reduced-motion`. Entre la lista y la ficha la carta viaja con View Transitions (`public/js/vt.js`); donde no existen, la página cambia sin más.

## Cómo está hecho

- `server.js`: rutas, sesiones y API. `lib/data.js`: catálogo, búsqueda y sumas. `lib/views.js`: HTML. `lib/db.js`: SQLite.
- `public/`: CSS, scripts, dorsos y la tipografía Archivo (licencia OFL).
- `pipeline/build_catalog.py` y `build_app_data.py`: catálogo a partir del wiki. `collect_mercari.py` y `build_prices.py`: precios. `build_art.py`: color y cartas de cada expansión. Los nombres de las expansiones se cambian en `build_app_data.py`; los anteriores van en `ANTES`, para que se sigan encontrando. El tipo que la wiki no da (Inicial, Reserva o Portero) está leído de la carta en `data/tipos_leidos.tsv`; el de las francesas, en su lista.

## Escaneos de las cartas

Casi tres de cada cuatro cartas usan escaneos de [inazumaelevencartas.com](https://inazumaelevencartas.com), con permiso de su autor. Las demás salen de la wiki. Las imágenes están en `data/escaneos` (unos 500 MB, fuera de git) y su índice en `data/app/escaneos.json`. Sin la carpeta, la app funciona igual con la wiki. Hacen falta Pillow y numpy:

    python -X utf8 pipeline/baja_escaneos.py        # lo que falte, a una petición por segundo
    python -X utf8 pipeline/prepara_escaneos.py     # solo rehace lo que ha cambiado
    python -X utf8 pipeline/revisa_escaneos.py --origen data/privado/escaneos --salida hojas

`--raiz` prepara los de otra copia del proyecto. El servidor los nota en un minuto, sin reiniciar. Los arreglos a mano van en `data/escaneos_manual.json`: `fuera` (se queda la wiki), `cambia` (otro archivo para esa carta) y `arregla` (girar o recortar). Cobertura y dudas, en `docs/escaneos.md`. Qué imagen toca lo decide `lib/imagenes.js`, y las direcciones se escriben solo en `public/js/imagen.js`.

Las imágenes de la wiki se piden con el referer normal de la web. Con `no-referrer`, su protección contesta 403 a muchas peticiones de Chrome (medido el 27-12-2026: 18 de 40 en una ventana normal y 40 de 40 sin ventana; con referer, ninguna). Solo el reintento prueba sin él (`politica` en `public/js/imagen.js`). Si aun así no llega, el hueco enseña nombre y código, y `herramientas/verifica.mjs` falla.

## Versión pública

En https://inazumatracker.vercel.app, sin buzón (`SIN_CUENTAS=1`). Si el proyecto de Vercel tiene `TURSO_DATABASE_URL` y `TURSO_AUTH_TOKEN` hay cuentas, guardadas en Turso (SQLite en la nube, `lib/motor.js`); si no, la colección se queda en el navegador de cada uno. Quien no entra en ninguna cuenta también la tiene ahí, y en `/coleccion` puede guardarla, recuperarla o bajarla en CSV (`public/js/copia.js`). El perfil (`/perfil`, `public/js/perfil.js`) también vive ahí: nombre, foto y una copia para pasar la colección a otro aparato. Las páginas llevan `noindex`. Sirve los mismos escaneos y tamaños que en local, pero están en otro proyecto de Vercel, `inazumatracker-fotos`: la web los pide por `/img/carta/` y Vercel los trae de allí. Solo se vuelven a publicar las fotos si cambia alguna: se suben las nuevas y el resto se copia de lo ya publicado, comprobando la huella de todas. Subir a GitHub no cambia la web; para publicar lo nuevo:

    node herramientas/publica.mjs                # publica las fotos nuevas, si las hay, y monta .vercel/subida
    npx vercel deploy .vercel/subida --prod      # sin --prod crea una previsualización
    node herramientas/verifica.mjs --url https://inazumatracker.vercel.app

## Colecciones de otros

`/colecciones` ordena las colecciones por valor o por expansiones completas (`resumenLista` y `ordenaColecciones`, en `lib/data.js`). Cada cuenta elige en su perfil quién ve la suya, y se guarda en `users.public`: 0, solo su dueño (así empiezan todas); 1, quien tenga el enlace `/u/nombre`; 2, además sale en la lista. Nunca se enseña lo pagado, el estado, las notas ni el correo. Las sumas se guardan un minuto; quién sale se mira en cada visita.

## La carta del día

`/reto` enseña cada día un trozo ampliado de la misma carta para todo el mundo (cambia a medianoche en `Europe/Madrid`, con el n.º 1 el 2026-12-29) y da 6 intentos para adivinar el jugador por su nombre europeo o japonés romanizado.

- La lista fija está en `data/app/reto.json` y se amplía con `node herramientas/reto.mjs`, que solo añade al final sin reordenar ni quitar. Elige cartas con escaneo propio de al menos 600 px, de pie, de un solo jugador y sin repetir jugador en menos de 30 días.
- `lib/reto.js` lleva la fecha, las pistas (posición, atributo o tipo, equipo, expansión y primera letra), el encuadre determinista sin enseñar la franja superior del nombre y la entrega de `/reto/foto?d=<día>`, que lee de `data/escaneos` en local o reenvía desde `FOTOS` (`public/js/imagen.js`) en la versión publicada, sin poner el id de la carta en ninguna cabecera.
- `POST /api/reto` corrige en el servidor y solo revela la carta al acertar o tras el sexto fallo. Con cuenta se guarda en la tabla `retos` (una transacción atómica impide colar más de 6 intentos o repetir jugador); sin cuenta, en `localStorage` bajo `inazumatracker:reto`. El service worker no guarda en caché `/reto` ni `/reto/foto`.

## Datos

- Catálogo: Inazuma Eleven Wiki (Fandom), texto CC BY-SA. Los escaneos se cargan desde su servidor, no están copiados aquí.
- Suruga-ya, magi y Yahoo! tampoco permiten la recogida automática: la app enlaza a su búsqueda y deja apuntar ventas a mano.
- Las cartas y sus ilustraciones son de sus dueños (Level-5, Takara Tomy).

- Lo que solo salió en francés (UTC, FI, GC y el mazo S2) está en `data/francesas.tsv` y lo añade `pipeline/build_francesas.py`. Las imágenes salen de fotos: las del álbum propio (`data/album_frances.json`, encajadas con `pipeline/afina_album.py`) y, donde no llega, las de anuncios (`data/fotos_manual.json`). `pipeline/recorta_fotos.py` las endereza y después se ejecuta `prepara_escaneos.py`. El escáner todavía no lee sus códigos.
