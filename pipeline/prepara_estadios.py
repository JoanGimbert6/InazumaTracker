"""Prepara los fondos de los estadios: public/img/campo-0.webp a campo-7.webp y sus miniaturas (campo-0-s.webp).

    python -X utf8 pipeline/prepara_estadios.py [--origen data/privado/estadios]

Son imágenes del anime y de los juegos (Level-5), guardadas en data/privado/estadios, fuera de git. Aquí solo se quitan los rótulos y logos
de encima y se llevan a 1600 px. El orden y los nombres están en public/js/estadio.js. Necesita Pillow, numpy y OpenCV.
"""
import argparse, pathlib

import cv2
import numpy as np
from PIL import Image, ImageFilter

RAIZ = pathlib.Path(__file__).resolve().parent.parent
# archivo, cuánto se recorta por cada lado (izquierda, arriba, derecha, abajo) y zonas con letras que quitar, en fracción de la imagen
ESTADIOS = [
    ("raimon.jpg", (0, 0, 0, 0), []), ("ribera.jpg", (0, 0, 0, .075), []), ("royal.jpg", (0, 0, 0, 0), [(.375, .74, .625, .925)]),
    ("mundial.jpg", (0, 0, 0, .045), [(.935, .88, .995, .98)]), ("raimon-go2.jpg", (0, .06, 0, .0), []), ("ciclon.jpg", (0, 0, 0, 0), [(.225, .76, .765, .93), (.86, .07, .96, .13)]),
    ("torres.jpg", (0, 0, 0, 0), []), ("celesta.jpg", (0, 0, 0, 0), []),
]


def sin_letras(a, zonas):
    h, w = a.shape[:2]; m = np.zeros((h, w), np.uint8)
    for x0, y0, x1, y1 in zonas:
        s = (slice(int(y0 * h), int(y1 * h)), slice(int(x0 * w), int(x1 * w))); z = a[s].min(2)
        m[s] = cv2.dilate(((z > 205) * 255).astype(np.uint8), np.ones((3, 3), np.uint8), iterations=max(3, w // 200)) if (x1 - x0) > .12 else 255
    return cv2.inpaint(a, m, 7, cv2.INPAINT_TELEA) if m.any() else a


def main():
    p = argparse.ArgumentParser(); p.add_argument("--origen", type=pathlib.Path, default=RAIZ / "data/privado/estadios"); o = p.parse_args()
    for n, (f, (l, t, r, b), zonas) in enumerate(ESTADIOS):
        a = sin_letras(np.asarray(Image.open(o.origen / f).convert("RGB"))[:, :, ::-1].copy(), zonas); h, w = a.shape[:2]
        im = Image.fromarray(a[int(t * h):h - int(b * h), int(l * w):w - int(r * w), ::-1]); k = 1600 / im.width
        g = im.resize((1600, round(im.height * k)), Image.LANCZOS)
        if k > 1.2: g = g.filter(ImageFilter.UnsharpMask(2.2, 70, 2))
        for sufijo, i, q in (("", g, 78), ("-s", im.resize((320, 180), Image.LANCZOS), 76)):
            s = RAIZ / f"public/img/campo-{n}{sufijo}.webp"; i.save(s, "WEBP", quality=q, method=6); print(s.name, i.size, f"{s.stat().st_size / 1000:.0f} KB")


if __name__ == "__main__":
    main()
