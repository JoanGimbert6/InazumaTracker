# Entrenar el lector de códigos

Todo se lanza desde la raíz del proyecto. Hace falta Python con `torch`, `opencv-python`, `numpy` y `pillow`; con tarjeta gráfica tarda algo más de una hora. `gen.py` usa las letras de Windows (`C:/Windows/Fonts`).

`tiras/` tiene los recortes del borde de abajo de cartas reales: `tb` para entrenar y validar, `ta` solo para la medida final. `cajas.json` dice dónde está el código en cada tira de `tb` y qué pone. `prepara.py` se niega a seguir si alguna carta de `ta` se cuela en el entrenamiento.

El escáner usa tres redes. **Lector** lee el código impreso, **Marco** encuentra las cuatro esquinas de la carta y **Huella** resume su dibujo en 64 números para compararlo con el de las cartas conocidas. Los escaneos (`data/privado/escaneos`, con permiso de su autor) no van a git; de ellos solo sale `huellas.bin`, del que no se puede sacar la imagen.

Las cartas se reparten por carta en entrenamiento, validación y prueba (`escaneos.py`). Los umbrales (`SEGURA` y `DIBUJO`, en `public/js/lector.js`) se eligen con validación.

## Marco y Huella

    python entrena/escaneos.py data/privado/escaneos esc
    python entrena/ojo.py esc ojo1 45
    python entrena/exporta.py --ojo ojo1 esc public/datos        # marco.bin, huella.bin y huellas.bin

`escenas.py` monta cada escaneo en escenas de cámara. Si llegan escaneos de más series, basta con repetir la primera y la última línea: no hace falta volver a entrenar. Los pesos de ahora son cuatro entrenamientos seguidos (unas dos horas y media); el último, con fondos más difíciles, se promedió con el anterior (0,6 a 0,4) solo en Marco.

## Lector

    python entrena/prepara.py entrena/tiras entrena/tiras/cajas.json tb.npz modelo.pt
    python entrena/tirasnuevas.py data/privado/escaneos modelo.pt nuevas.npz
    python entrena/reune.py tb.npz tb_ids.json nuevas.npz modelo.pt letras.npz
    REDES=1 python entrena/entrena.py letras.npz salida 45 - modelo.pt
    python entrena/exporta.py salida/f0.pt public/datos/lector.bin

Sin ningún modelo previo se empieza con `prepara.py` sin el último argumento y `entrena.py` sin los dos últimos.

## Medir

    python entrena/banco.py data/privado/escaneos letras.npz banco prueba 3 6
    python entrena/banco_mide.py banco public/js public/datos salida.json [sin]

`banco.py` monta las escenas (móvil, webcam de 1280x720 y de 640x480) y `banco_mide.py` las pasa por el código de la app en Chrome. Con `sin`, quita de las conocidas la carta que toca. Los 59 códigos de siempre se miden con `evalua.py`, `evalua.mjs` y `umbral.mjs`, solo con el lector:

    python entrena/evalua.py entrena/tiras ta banco.bin
    node entrena/evalua.mjs banco.bin salida.json public/datos/lector.bin
    node entrena/umbral.mjs salida.json

Los `.pt` y `.npz` se guardan en `data/privado/lector`.

`tira.py` repite en Python los pasos de `public/js/lector.js`. Si cambia uno, tiene que cambiar el otro, y hay que volver a entrenar.
