# InazumaTracker

Tu colección de cartas de Inazuma Eleven TCG: qué tienes, qué te falta y cuánto vale.

**[inazumatracker.vercel.app](https://inazumatracker.vercel.app)**

![Portada de InazumaTracker](docs/portada.jpg)

- **Catálogo**: 4.564 cartas en 95 expansiones de Inazuma Eleven, GO, Eleven Playca, Eleven License y la edición europea. Se buscan por nombre español o japonés y por el código impreso.
- **Precios**: salen de ventas y anuncios reales. Cada ficha dice si la carta se ha vendido por ese precio, si es lo que pide un anuncio o si es una estimación, y enlaza a los suyos.
- **Escáner**: reconoce la carta con la cámara o con una foto. Compara el dibujo y lee el código impreso con tres redes pequeñas (unos 750 KB) que funcionan en el navegador: la imagen no sale del móvil.
- **Colección**: valor total, repes, expansiones completas y copia en CSV. Sin cuenta se guarda en el navegador; con cuenta, en todos tus aparatos.
- **Colecciones**: las de quien quiere enseñar la suya, por valor o por expansiones completas.

## Arrancar

Hace falta Node 24 o superior. No hay dependencias que instalar.

    npm start        # http://localhost:4311
    npm test

La base de datos es un archivo SQLite que se crea solo. Los escaneos no están en el repositorio, así que en local las cartas salen con las imágenes de la wiki y algunas no tienen.

| Variable | Para qué |
|---|---|
| `PORT`, `HOST` | Puerto (4311) y dirección. Sin `HOST` escucha en toda la red local, para abrirla desde el móvil |
| `DB_PATH` | Dónde está la base de datos (`data/inazumatracker.db`) |
| `NODE_ENV=production` | Cookie segura y HSTS. Necesita HTTPS |
| `TRUST_PROXY=1` | Detrás de un proxy inverso, para leer la IP y el esquema reales |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Guarda las cuentas en Turso en vez de en el archivo |
| `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET` | Enseña en la ficha los anuncios de eBay de ese momento |

## Qué hay en cada carpeta

| Carpeta | Contenido |
|---|---|
| `server.js`, `lib/` | Servidor, catálogo y precios, cuentas y HTML |
| `public/` | Estilos, scripts del navegador y pesos del escáner |
| `pipeline/` | Python: monta el catálogo y calcula los precios |
| `entrena/` | Entrenamiento y medida de las redes del escáner (PyTorch) |
| `data/` | Catálogo, lecturas de precios y su historial |
| `herramientas/` | Publicar, repaso diario de precios y prueba en Chrome |

El detalle está en [docs/desarrollo.md](docs/desarrollo.md), y el del escáner, en [entrena/README.md](entrena/README.md).

## Licencia

El código es [MIT](LICENSE). La licencia no cubre lo que no es nuestro: las imágenes de cartas, personajes y estadios (`docs/portada.jpg`, `public/img/campo-*`, `entrena/tiras`), los textos de la wiki que hay en `data/` (CC BY-SA) y las tipografías (OFL).

## Créditos

- Escaneos de [inazumaelevencartas.com](https://inazumaelevencartas.com), con permiso de su autor.
- Datos de las cartas y el resto de imágenes: [Inazuma Eleven Wiki](https://inazuma-eleven.fandom.com/wiki/Inazuma_Eleven_TCG), texto CC BY-SA.
- Tipografías Archivo, Exo 2 y Dela Gothic One, con licencia OFL.

Proyecto de aficionado, sin relación con Level-5 ni Takara Tomy. Las cartas, los personajes y los estadios son de sus dueños.
