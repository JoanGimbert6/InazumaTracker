"""Prepara los fondos de los estadios: public/img/campo-0.webp a campo-7.webp y sus miniaturas (campo-0-s.webp).

    python -X utf8 pipeline/prepara_estadios.py [--origen data/privado/estadios]

Son imágenes del anime y de los juegos (Level-5), guardadas en data/privado/estadios, fuera de git. Aquí solo se quitan los rótulos y logos
de encima y se amplían a 2560 px con Real-ESRGAN (el mismo programa que pipeline/amplia.py). El orden y los nombres están en public/js/estadio.js. Necesita Pillow, numpy y OpenCV.
"""
import argparse, pathlib, subprocess, tempfile

import cv2
import numpy as np
from PIL import Image

ANCHO = 2560
RAIZ = pathlib.Path(__file__).resolve().parent.parent
# archivo, cuánto se recorta por cada lado (izquierda, arriba, derecha, abajo) y zonas con letras que quitar, en fracción de la imagen
ESTADIOS = [
    ("raimon.jpg", (0, 0, 0, 0), []), ("ribera.jpg", (0, 0, 0, .075), []), ("royal.jpg", (0, 0, 0, 0), [(.375, .74, .625, .925)]),
    ("mundial.jpg", (0, 0, 0, .045), [(.935, .88, .995, .98)]), ("raimon-go2.jpg", (0, .06, 0, .0), []), ("victory-road.jpg", (0, 0, 0, 0), []),
    ("torres.jpg", (0, 0, 0, 0), []), ("celesta.jpg", (0, 0, 0, 0), []),
]


def sin_letras(a, zonas):
    h, w = a.shape[:2]; m = np.zeros((h, w), np.uint8)
    for x0, y0, x1, y1 in zonas:
        s = (slice(int(y0 * h), int(y1 * h)), slice(int(x0 * w), int(x1 * w))); z = a[s].min(2)
        m[s] = cv2.dilate(((z > 205) * 255).astype(np.uint8), np.ones((3, 3), np.uint8), iterations=max(3, w // 200)) if (x1 - x0) > .12 else 255
    return cv2.inpaint(a, m, 7, cv2.INPAINT_TELEA) if m.any() else a


def amplia(im):
    """Cuatro veces más grande, con el modelo para dibujos."""
    exe = RAIZ / "data/privado/realesrgan/realesrgan-ncnn-vulkan.exe"
    with tempfile.TemporaryDirectory() as t:
        e, s = pathlib.Path(t) / "e.png", pathlib.Path(t) / "s.png"; im.save(e)
        subprocess.run([str(exe), "-i", str(e), "-o", str(s), "-n", "realesrgan-x4plus-anime"], check=True, stderr=subprocess.DEVNULL, cwd=exe.parent)
        return Image.open(s).convert("RGB")


def main():
    p = argparse.ArgumentParser(); p.add_argument("--origen", type=pathlib.Path, default=RAIZ / "data/privado/estadios"); p.add_argument("--solo", type=int, nargs="*"); o = p.parse_args()
    for n, (f, (l, t, r, b), zonas) in enumerate(ESTADIOS):
        if o.solo and n not in o.solo: continue
        a = sin_letras(np.asarray(Image.open(o.origen / f).convert("RGB"))[:, :, ::-1].copy(), zonas); h, w = a.shape[:2]
        im = Image.fromarray(a[int(t * h):h - int(b * h), int(l * w):w - int(r * w), ::-1])
        g = amplia(im); g = g.resize((ANCHO, round(g.height * ANCHO / g.width)), Image.LANCZOS)
        for sufijo, i, q in (("", g, 80), ("-s", im.resize((320, 180), Image.LANCZOS), 76)):
            s = RAIZ / f"public/img/campo-{n}{sufijo}.webp"; i.save(s, "WEBP", quality=q, method=6); print(s.name, i.size, f"{s.stat().st_size / 1000:.0f} KB")


if __name__ == "__main__":
    main()
