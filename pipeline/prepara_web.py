"""Copia ligera de los escaneos para la version publicada (el plan gratuito de Vercel admite 100 MB por subida).

Entrada:  data/escaneos y sus indices, data/app/escaneos.json y data/app/dorsos.json
Salida:   data/web/carta/*.webp, data/web/escaneos.json, data/web/dorsos.json y data/web/lista.json
Guarda cada cara a dos tamanos: ANCHO y el mayor, con el lado corto limitado a TOPE. Solo rehace lo que ha cambiado.

    python -X utf8 pipeline/prepara_web.py
"""
import json
import pathlib
from concurrent.futures import ProcessPoolExecutor

from PIL import Image

RAIZ = pathlib.Path(__file__).resolve().parent.parent
ANCHO = 240  # el mismo que pone herramientas/publica.mjs en PROPIOS
TOPE = 440
CALIDAD = {"chica": 60, "grande": 60}


def medidas(w, h):
    f = min(1, TOPE / min(w, h))
    return round(w * f), round(h * f)


def anchos(w):
    return [a for a in (ANCHO,) if a < w * 0.9] + [w]


def hace(t):
    origen, destino, w, h = t
    if all(d.exists() and d.stat().st_mtime >= origen.stat().st_mtime for _, d in destino):
        return
    im = Image.open(origen).convert("RGB")
    for a, d in destino:
        if a == im.width:  # ya esta a su tamano: solo se recomprime si ahorra
            im.save(d, "WEBP", quality=66, method=6)
            if d.stat().st_size > origen.stat().st_size:
                d.write_bytes(origen.read_bytes())
            continue
        q = CALIDAD["chica" if a == ANCHO else "grande"]
        im.resize((a, round(h * a / w)), Image.LANCZOS).save(d, "WEBP", quality=q, method=6)


def main():
    app, esc, web = RAIZ / "data" / "app", RAIZ / "data" / "escaneos", RAIZ / "data" / "web"
    sale = web / "carta"
    sale.mkdir(parents=True, exist_ok=True)
    tareas, lista = [], []

    def cara(base, carpeta, w, h):
        origen = carpeta / f"{base}-{w}.webp"
        if not origen.exists():
            return None
        nw, nh = medidas(w, h)
        destino = [(a, sale / f"{base}-{a}.webp") for a in anchos(nw)]
        lista.extend(d.name for _, d in destino)
        tareas.append((origen, destino, nw, nh))
        return nw, nh

    indice = {}
    for cid, caras in json.loads((app / "escaneos.json").read_text("utf8")).items():
        nuevas = []
        for i, v in enumerate(caras):
            m = v and cara(f"{cid}-{i}", esc, v[0], v[1])
            nuevas.append([*m, *v[2:]] if m else None)
        if any(nuevas):
            indice[cid] = nuevas
    dorsos = json.loads((app / "dorsos.json").read_text("utf8"))
    for v in dorsos["tipos"].values():
        m = cara(v[0].split("/")[-1], esc / "dorsos", v[2], v[3])
        if m:
            v[2:4] = m

    with ProcessPoolExecutor() as p:
        list(p.map(hace, tareas, chunksize=16))
    for n, d in (("escaneos", indice), ("dorsos", dorsos), ("lista", sorted(lista))):
        (web / f"{n}.json").write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")), "utf8", newline="\n")
    print(f"{len(lista)} imagenes, {sum((sale / f).stat().st_size for f in lista) / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
