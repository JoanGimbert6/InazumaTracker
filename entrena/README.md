# Entrenar el lector de códigos

Todo se lanza desde la raíz del proyecto. Hace falta Python con `torch`, `opencv-python`, `numpy` y `pillow`; con tarjeta gráfica tarda algo más de una hora. `gen.py` usa las letras de Windows (`C:/Windows/Fonts`).

`tiras/` tiene los recortes del borde de abajo de cartas reales: `tb` para entrenar y validar, `ta` solo para la medida final. `cajas.json` dice dónde está el código en cada tira de `tb` y qué pone. `prepara.py` se niega a seguir si alguna carta de `ta` se cuela en el entrenamiento.

    python entrena/prepara.py entrena/tiras entrena/tiras/cajas.json reales.npz [modelo.pt]
    python entrena/entrena.py reales.npz modelo 45
    python entrena/entrena.py reales.npz modelo2 35 - modelo      # seguir desde otro
    python entrena/mezcla.py modelo modelo2 0.5 modelo3           # promedio de los dos
    python entrena/exporta.py modelo3/f3.pt public/datos/lector.bin

Se entrenan cuatro redes: `f0`, `f1` y `f2` dejan fuera un tercio de las cartas cada una y sirven para medir; `f3` las usa todas y es la que va a la app. Pasar un modelo ya entrenado a `prepara.py` separa mejor las letras de cada código, así que conviene entrenar dos veces.

Para medir con cartas que cada red no ha visto y elegir el umbral (`SEGURA`, en `public/js/lector.js`), se exportan las cuatro y:

    python entrena/evalua.py entrena/tiras tb banco.bin 8 reales_ids.json
    node entrena/evalua.mjs banco.bin salida.json f0.bin f1.bin f2.bin f3.bin
    node entrena/umbral.mjs salida.json

Los pesos de ahora son el promedio de un entrenamiento de 36 minutos y otro que lo sigue, de unos 75, con las letras separadas y más peso para las cartas GO. En validación, el primero leía mejor la serie original y el segundo las GO. Los `.pt` y `.npz` no están en git: se guardan en `data/privado/lector`.

Con `ta` en lugar de `tb`, sin repeticiones ni grupos y solo con `lector.bin`, sale la medida final. No hay que ajustar nada mirando `ta`.

`tira.py` repite en Python los pasos de `public/js/lector.js`. Si cambia uno, tiene que cambiar el otro, y hay que volver a entrenar.
