"""Amplía los escaneos pequeños con Real-ESRGAN (modelo para dibujos animados) sin tocar la letra pequeña.

    python -X utf8 pipeline/amplia.py [--raiz RUTA_DEL_PROYECTO] [--solo SET ...]

Entrada:  los mismos escaneos que pipeline/prepara_escaneos.py; solo los de menos de 350 px de lado corto
Salida:   data/privado/escaneos/ampliadas/<id>-<cara>.png y su lista en ampliadas.json. Después, pipeline/prepara_escaneos.py
El dibujo sale del modelo. La letra pequeña no: el modelo se inventa los trazos, así que ahí va el original, solo más nítido.
Necesita Pillow, numpy, opencv y el programa en data/privado/realesrgan (github.com/xinntao/Real-ESRGAN, tarjeta gráfica con Vulkan).
"""
import argparse, json, os, pathlib, subprocess, tempfile
from concurrent.futures import ProcessPoolExecutor

import cv2
import numpy as np
from PIL import Image

from prepara_escaneos import AQUI, abre, deshaz_ampliacion, mapa_de, version

LIMITE, META, VECES = 350, 560, 3  # lado corto: por debajo de LIMITE se amplía, hasta META y como mucho VECES


def mezcla(o, m, serie_go, con_letra=True):
    """`o`: original (RGB). `m`: la del modelo. Devuelve la mezcla al tamaño que toca."""
    h, w = o.shape[:2]; f = min(META / min(w, h), VECES); W, H = round(w * f), round(h * f)
    m = cv2.resize(m, (W, H), interpolation=cv2.INTER_AREA).astype(np.float32)
    if not con_letra:
        return m.round().astype("uint8")
    lz = cv2.resize(o, (W, H), interpolation=cv2.INTER_LANCZOS4).astype(np.float32)
    lz = np.clip(lz + 0.7 * (lz - cv2.GaussianBlur(lz, (0, 0), f * 0.55)), 0, 255)
    gris = cv2.cvtColor(o, cv2.COLOR_RGB2GRAY).astype(np.float32)
    detalle = cv2.blur(np.minimum(np.abs(cv2.Laplacian(gris, cv2.CV_32F, ksize=1)), 60), (9, 5))
    k = cv2.dilate(np.clip((detalle - 15) / 12, 0, 1), np.ones((3, 5)))
    if h > w:  # de pie, la letra está siempre en los mismos sitios: arriba, en la caja de abajo y, en GO, a la izquierda
        zona = np.zeros((h, w), np.float32); zona[: round(h * 0.11)] = 1; zona[round(h * (0.66 if serie_go else 0.625)):] = 1
        if serie_go:
            zona[: round(h * 0.5), : round(w * 0.18)] = 1
        k = k * zona
    k = cv2.resize(cv2.GaussianBlur(k, (0, 0), 1.2), (W, H), interpolation=cv2.INTER_LINEAR)[..., None]
    return (lz * k + m * (1 - k)).clip(0, 255).round().astype("uint8")


def mira(t):
    """Deja el original en su tamaño real en la carpeta de entrada si es pequeño. Devuelve su lado corto."""
    origen, f, arreglo, carta, i, destino = t
    im = deshaz_ampliacion(abre(origen, f, arreglo, carta, i))
    if min(im.size) < LIMITE:
        im.save(destino)
    return min(im.size)


def termina(t):
    ent, sal, sale, k, go, letra = t
    lee = lambda d: np.asarray(Image.open(d / f"{k}.png").convert("RGB"))
    Image.fromarray(mezcla(lee(ent), lee(sal), go, letra)).save(sale / f"{k}.png")


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--raiz", type=pathlib.Path, default=AQUI); ap.add_argument("--solo", nargs="*")
    a = ap.parse_args(); origen = a.raiz / "data/privado/escaneos"; sale = origen / "ampliadas"; sale.mkdir(exist_ok=True)
    lista_f = sale / "ampliadas.json"; lista = json.loads(lista_f.read_text(encoding="utf8")) if lista_f.exists() else {}
    ficha, mapa, manual, _ = mapa_de(origen); pend = {}
    exe = a.raiz / "data/privado/realesrgan/realesrgan-ncnn-vulkan.exe"
    with tempfile.TemporaryDirectory() as t:
        ent, sal = pathlib.Path(t) / "e", pathlib.Path(t) / "s"; ent.mkdir(); sal.mkdir(); vivas = set()
        dudas = []
        for cid, archivos in mapa.items():
            for i, f in enumerate(archivos):
                if not f or not (origen / f).exists():
                    continue
                k, arreglo = f"{cid}-{i}", manual.get("arregla", {}).get(f, {}); v = version(origen, f, arreglo); vivas.add(k)
                if not (a.solo and ficha[cid]["set"] not in a.solo or lista.get(k, [0])[0] == v):
                    dudas.append((k, v, (origen, f, arreglo, ficha[cid], i, ent / f"{k}.png")))
        ex = ProcessPoolExecutor(max(1, (os.cpu_count() or 2) - 3))
        for (k, v, _), lado in zip(dudas, ex.map(mira, [d[2] for d in dudas], chunksize=8)):
            if lado < LIMITE:
                pend[k] = [v, lado, 1]
            else:
                lista[k] = [v, lado, 0]; (sale / f"{k}.png").unlink(missing_ok=True)
        print(len(pend), "por ampliar", flush=True)
        if pend:
            subprocess.run([str(exe), "-i", str(ent), "-o", str(sal), "-n", "realesrgan-x4plus-anime", "-f", "png"], check=True, stderr=subprocess.DEVNULL, cwd=exe.parent)
        conj = lambda k: ficha[k.rsplit("-", 1)[0]]["set"]
        list(ex.map(termina, [(ent, sal, sale, k, conj(k).startswith("IG"), conj(k) != "ELR" or k.startswith("ELR-05")) for k in pend], chunksize=8))
        ex.shutdown(); lista |= pend
    lista = {k: v for k, v in lista.items() if k in vivas}
    lista_f.write_text(json.dumps(lista, separators=(",", ":")), encoding="utf8")
    print(sum(v[2] for v in lista.values()), "ampliadas en total")


if __name__ == "__main__":
    main()
