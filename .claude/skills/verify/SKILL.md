---
name: verify
description: Comprueba InazumaTracker en un Chrome de verdad (móvil y ordenador, consola, velocidad de las imágenes y escáner). Úsala después de cualquier cambio en páginas, estilos, imágenes, servidor o escáner, y siempre antes de decir que algo está terminado.
---

# Verificar InazumaTracker

    npm test
    node herramientas/verifica.mjs

Arranca su propio servidor con una base de datos temporal: no toca la colección ni la app que esté abierta en el 4311. Tarda un minuto. Sale con 1 y una lista si algo falla.

| Parte | Qué mira | `--solo` |
|---|---|---|
| Páginas | Inicio, cartas, expansión, ficha y escáner a 390 y 1440 px: errores de consola, imágenes rotas, desbordes | `paginas` |
| Imágenes | Móvil con 4G y sin caché: cada carta a la vista en menos de 500 ms (`-v` las enseña una a una) | `imagenes` |
| Escáner | 20 fotos simuladas subidas a `/escanear` (`--cartas 60` para más) | `escaner` |

## Reglas

1. Mide antes y después del cambio, y da los dos números. No digas «listo» si no lo has ejecutado.
2. Abre las capturas de la carpeta que imprime y míralas: el programa no ve si algo queda feo. Si has tocado una página que no está en la lista, añádela a `PAGINAS`.
3. Si falla algo que ya fallaba antes, dilo aparte. No subas los límites para que pase.
4. Una carta dada por buena siendo otra es el peor fallo del escáner: tiene que haber cero.

## Límites

- Las fotos son escaneos girados, con sombra y algo de desenfoque. Sirven para ver si algo empeora, no para prometer cómo irá con una cámara. Para eso está `entrena/banco.py` y las cartas reales.
- Sin `data/escaneos` (no está en git, por ejemplo en la nube) no se puede probar el escáner y las imágenes salen de la wiki. `ESCANEOS` apunta a otra carpeta y `CHROME` a otro navegador.

## Medida de referencia (26 de diciembre de 2026)

Escáner con 60 fotos: 17 a la primera, 41 pregunta y la correcta está, 2 sin encontrar (2-2-43 y 3-1-38, de escaneos de 136 px ampliados), 0 equivocadas. Imágenes: la portada entera por debajo de 500 ms; una de /cartas y dos de cada expansión francesa pasan por poco (hasta 543).
