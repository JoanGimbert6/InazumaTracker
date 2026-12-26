"""Recorta y endereza cartas a partir de fotos, para las que no tienen escaneo.

    python -X utf8 pipeline/recorta_fotos.py [--raiz RUTA_DEL_PROYECTO]

Entrada:  data/album_frances.json (en git): las del álbum propio (pipeline/afina_album.py). Mandan sobre las siguientes
          data/fotos_manual.json (en git): de qué foto de anuncio sale cada carta y dónde están sus esquinas
Salida:   data/privado/escaneos/fotos/<id>-<cara>.png. Después, pipeline/prepara_escaneos.py las trata como un escaneo más.
No amplía: cada carta sale con los píxeles que tiene en la foto. Necesita Pillow y numpy.
"""
import argparse, json, pathlib

import numpy as np
from PIL import Image

from prepara_dorsos import AQUI, endereza


def main():
    p = argparse.ArgumentParser(); p.add_argument("--raiz", type=pathlib.Path, default=AQUI); o = p.parse_args()
    anuncios, album, sale = o.raiz / "data/privado/anuncios-2026-12-24/fotos", o.raiz / "data/privado/album-frances", o.raiz / "data/privado/escaneos/fotos"; sale.mkdir(parents=True, exist_ok=True)
    m = json.loads((o.raiz / "data/fotos_manual.json").read_text(encoding="utf8")); m.pop("_", None); n = 0; m |= json.loads((o.raiz / "data/album_frances.json").read_text(encoding="utf8"))
    for cid, caras in m.items():
        for i, (foto, q) in enumerate(caras):
            lado = lambda a, b: float(np.hypot(q[a][0] - q[b][0], q[a][1] - q[b][1]))
            ancho, alto = (lado(0, 1) + lado(2, 3)) / 2, (lado(1, 2) + lado(3, 0)) / 2
            w, h = (round(ancho), round(ancho * 63 / 88)) if ancho > alto else (round(ancho), round(ancho * 88 / 63))
            Image.fromarray(endereza(album / f"{foto}.jpg" if foto.startswith("IMG_") else anuncios / f"{foto}.webp", q, w, h).clip(0, 255).astype("uint8")).save(sale / f"{cid}-{i}.png"); n += 1
    print(n, "recortes de", len(m), "cartas en", sale)


if __name__ == "__main__":
    main()
