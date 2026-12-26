"""Recorta y endereza cartas a partir de fotos, para las que no tienen escaneo.

    python -X utf8 pipeline/recorta_fotos.py [--raiz RUTA_DEL_PROYECTO]

Entrada:  data/album_frances.json (en git): las del álbum propio (pipeline/afina_album.py). Mandan sobre las siguientes
          data/licencias_fotos.json (en git): las Eleven License sin código
          data/fotos_manual.json (en git): de qué foto de anuncio sale cada carta y dónde están sus esquinas
Salida:   data/privado/escaneos/fotos/<id>-<cara>.png. Después, pipeline/prepara_escaneos.py las trata como un escaneo más.
A las del álbum les quita el velo gris de la funda de plástico (solo luz, contraste y un poco de nitidez).
No amplía: cada carta sale con los píxeles que tiene en la foto. Necesita Pillow, numpy y opencv.
"""
import argparse, json, pathlib

import cv2
import numpy as np
from PIL import Image

from prepara_dorsos import AQUI, endereza


def quita_velo(a):
    """El plástico aclara lo negro y apaga lo blanco: se devuelve cada uno a su sitio, con tope para no quemar las cartas oscuras."""
    gris = np.array([0.299, 0.587, 0.114], np.float32); y = a @ gris; h, w = y.shape; dentro = y[h // 25 : -h // 25, w // 25 : -w // 25]
    negro, blanco = min(np.percentile(dentro, 1.5), 70) * 0.85, max(np.percentile(dentro, 98.5), 185)
    a = (a - negro) * min(245 / (blanco - negro), 1.6); y = (a @ gris)[..., None]; a = (y + (a - y) * 1.12).astype(np.float32)
    return a + 0.2 * (a - cv2.GaussianBlur(a, (0, 0), 1.6))


def main():
    p = argparse.ArgumentParser(); p.add_argument("--raiz", type=pathlib.Path, default=AQUI); o = p.parse_args()
    anuncios, sale = o.raiz / "data/privado/anuncios-2026-12-24/fotos", o.raiz / "data/privado/escaneos/fotos"; sale.mkdir(parents=True, exist_ok=True)
    m = json.loads((o.raiz / "data/fotos_manual.json").read_text(encoding="utf8")); m.pop("_", None); n = 0; m |= json.loads((o.raiz / "data/album_frances.json").read_text(encoding="utf8"))
    m |= json.loads((o.raiz / "data/licencias_fotos.json").read_text(encoding="utf8")); m.pop("_", None)
    for cid, caras in m.items():
        for i, (foto, q) in enumerate(caras):
            lado = lambda a, b: float(np.hypot(q[a][0] - q[b][0], q[a][1] - q[b][1]))
            ancho, alto = (lado(0, 1) + lado(2, 3)) / 2, (lado(1, 2) + lado(3, 0)) / 2
            carta = 54 / 86 if cid.startswith("EL") else 63 / 88
            w, h = (round(ancho), round(ancho * carta)) if ancho > alto else (round(ancho), round(ancho * 88 / 63))
            sitio = next((o.raiz / "data/privado" / d for pre, d in (("LIC_", "licencias"), ("IMG_", "album-frances")) if foto.startswith(pre)), None)
            a = endereza(sitio / f"{foto}.jpg" if sitio else anuncios / f"{foto}.webp", q, w, h)
            if foto.startswith("IMG_"):
                a = quita_velo(a)
            Image.fromarray(a.clip(0, 255).astype("uint8")).save(sale / f"{cid}-{i}.png"); n += 1
    print(n, "recortes de", len(m), "cartas en", sale)


if __name__ == "__main__":
    main()
