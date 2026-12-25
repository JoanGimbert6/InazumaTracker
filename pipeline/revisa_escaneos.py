"""Comprueba que cada escaneo es de la carta que dice: lee su codigo impreso y hace hojas de contacto para mirarlas.

    python -X utf8 pipeline/revisa_escaneos.py --origen data/privado/escaneos --salida DIR [--solo SET ...] [--sin-leer]

Deja en DIR una hoja por cada 24 cartas (la imagen, su codigo ampliado y lo que dice el catalogo) y lecturas-SET.json,
con lo que ha leido el lector del escaner (public/js/lector.js). Marco verde: el codigo leido es el de esa carta.
Rojo: se lee con seguridad el de otra. Gris: no se ha podido leer, hay que mirarla. Necesita Pillow, numpy y Node.
"""
import argparse, json, pathlib, subprocess, tempfile

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

import prepara_escaneos as P

# Donde va el codigo, igual que ZONAS en public/js/lector.js: x, y (desde abajo) y alto de letra, en anchos de carta
ZONAS = {"clasica": ((0.6, 1.02), (-0.03, 0.15), 0.0145), "go": ((0.45, 0.76), (-0.02, 0.13), 0.0125), "clasicaH": ((0.95, 1.43), (-0.03, 0.13), 0.0145)}
AJUSTES = [(1, 0, 0), (0.97, 0, 0), (1.03, 0, 0), (1, 0, 0.015), (1, 0, -0.015)]


def tira(im, zona, ajuste=(1, 0, 0), alto_letra=20):
    (x0, x1), (y0, y1), hl = ZONAS[zona]
    k, dx, dy = ajuste
    W0 = min(im.size)
    fx, fy = im.width * (1 - k) / 2 + dx * W0, im.height * (1 - k) / 2 + dy * W0
    fw, fh = im.width * k, im.height * k
    W = min(fw, fh)
    e = min(1, alto_letra / (hl * W)) if alto_letra else 1
    x, y, w, h = fx + x0 * W, fy + fh - y1 * W, (x1 - x0) * W, (y1 - y0) * W
    r = im.transform((max(1, round(w * e)), max(1, round(h * e))), Image.Transform.EXTENT, (x, y, x + w, y + h), Image.Resampling.BICUBIC) if e >= 1 else im.crop((round(x), round(y), round(x + w), round(y + h))).resize((max(1, round(w * e)), max(1, round(h * e))), Image.Resampling.LANCZOS)
    return r, hl * W * e, W * e


def lee(trozos):
    """trozos: [(clave, imagen, zona)] -> {clave: lecturas}, con el lector de la app."""
    with tempfile.TemporaryDirectory() as d:
        d = pathlib.Path(d)
        meta, at = [], 0
        with open(d / "px.bin", "wb") as f:
            for clave, im, zona in trozos:
                for a in AJUSTES:
                    t, alto, W = tira(im, zona, a)
                    b = np.asarray(t.convert("RGBA")).tobytes()
                    f.write(b)
                    meta.append({"clave": clave, "zona": zona, "w": t.width, "h": t.height, "alto": alto, "W": W, "at": at})
                    at += len(b)
        (d / "meta.json").write_text(json.dumps(meta), encoding="utf8")
        subprocess.run(["node", str(pathlib.Path(__file__).with_name("revisa_escaneos.mjs")), str(d)], check=True)
        return json.loads((d / "sale.json").read_text(encoding="utf8"))


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--origen", required=True)
    ap.add_argument("--salida", required=True)
    ap.add_argument("--solo", nargs="*", default=None)
    ap.add_argument("--sin-leer", action="store_true")
    args = ap.parse_args()
    origen, salida = pathlib.Path(args.origen), pathlib.Path(args.salida)
    salida.mkdir(parents=True, exist_ok=True)
    cards = json.loads((P.AQUI / "data/app/cards.json").read_text(encoding="utf8"))
    manual = json.loads((P.AQUI / "data/escaneos_manual.json").read_text(encoding="utf8"))
    mapa, _ = P.asigna(origen, cards, {k: v for k, v in manual.items() if k != "fuera"})  # las descartadas tambien se ven
    sets = {s["code"]: s for s in json.loads((P.AQUI / "data/app/sets.json").read_text(encoding="utf8"))}
    ficha = {c["id"]: c for c in cards}
    lista = [(i, k, a) for i in [c["id"] for c in cards if c["id"] in mapa] for k, a in enumerate(mapa[i]) if a and (not args.solo or ficha[i]["set"] in args.solo) and (origen / a).exists()]
    F = lambda n, f="YuGothM.ttc": ImageFont.truetype("C:/Windows/Fonts/" + f, n)
    f1, f2 = F(17, "YuGothB.ttc"), F(14)
    abre = lambda i, k, a: P.abre(origen, a, manual["arregla"].get(a, {}), ficha[i], k)
    por_set = {}
    for t in lista:
        por_set.setdefault(ficha[t[0]]["set"], []).append(t)
    for s, l in por_set.items():
        previo = salida / f"lecturas-{s}.json"
        leido = json.loads(previo.read_text(encoding="utf8")) if previo.exists() else {}
        go = s.startswith("IG")
        ims = {(i, k): abre(i, k, a) for i, k, a in l}
        if not args.sin_leer:
            leido.update(lee([(f"{i}|{k}", im, "clasicaH" if im.width > im.height and not go else "go" if go else "clasica") for (i, k), im in ims.items() if P.deshaz_ampliacion(im).width >= 300]))  # con 200 px no se lee el codigo
        for n in range(0, len(l), 24):
            CW, CH = 300, 560
            hoja = Image.new("RGB", (CW * 8, CH * 3), "white")
            d = ImageDraw.Draw(hoja)
            for j, (i, k, a) in enumerate(l[n : n + 24]):
                x, y, c, im = (j % 8) * CW, (j // 8) * CH, ficha[i], ims[(i, k)]
                t = ImageOps.contain(im, (CW - 20, 380), Image.Resampling.LANCZOS)
                r = leido.get(f"{i}|{k}", {})
                col = "#0a0" if r.get("id") == i or i in r.get("ids", []) else "#d00" if r.get("segura") else "#999"
                d.rectangle([x + 4, y + 4, x + CW - 5, y + CH - 5], outline=col, width=5)
                hoja.paste(t, (x + (CW - t.width) // 2, y + 12))
                (zx, zy, _) = ZONAS["clasicaH" if im.width > im.height else "go" if go else "clasica"]
                W = min(im.size)
                z = im.crop((round(zx[0] * W), round(im.height - 0.1 * W), round(min(im.width, zx[1] * W)), im.height))
                z = ImageOps.contain(z.resize((z.width * 4, z.height * 4), Image.Resampling.BICUBIC), (CW - 20, 74))
                hoja.paste(z, (x + 10, y + 398))
                d.text((x + 10, y + 472), f"{i}{' cara ' + 'AB'[k] if k or len(mapa[i]) > 1 else ''}  {c['rar']}", fill="black", font=f1)
                d.text((x + 10, y + 496), c["jp"][:19] or "-", fill="black", font=f1)
                d.text((x + 10, y + 522), f"{c['name'][:20]} | {P.deshaz_ampliacion(im).width}px {r.get('texto', '')}"[:38], fill="#333", font=f2)
            hoja.save(salida / f"{s}-{n // 24 + 1:02}.jpg", quality=86)
        previo.write_text(json.dumps(leido, ensure_ascii=False, indent=0), encoding="utf8")
        v = [leido.get(f"{i}|{k}", {}) for i, k, _ in l]
        bien = sum(i in r.get("ids", []) for (i, _, _), r in zip(l, v))
        mal = [(i, r["ids"], r["lp"]) for (i, _, _), r in zip(l, v) if r.get("segura") and i not in r["ids"]]
        print(f"{s}: {len(l)} imagenes, codigo confirmado en {bien}, otro codigo en {len(mal)} {mal}", flush=True)


if __name__ == "__main__":
    main()
