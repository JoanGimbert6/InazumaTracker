"""Convierte los escaneos de inazumaelevencartas.com en las imagenes que sirve la app.

    python -X utf8 pipeline/prepara_escaneos.py [--origen DIR] [--raiz RUTA_DEL_PROYECTO] [--solo SET ...]

Entrada:  data/privado/escaneos/<carpeta>/<archivo> (pipeline/baja_escaneos.py) y data/escaneos_manual.json
Salida:   data/escaneos/<id>-<cara>-<ancho>.webp (fuera de git) y data/app/escaneos.json (en git):
          {id: [[ancho, alto, tono, version], ...una por cara]}
  tono:    color medio, de 000 a 555, para el hueco mientras carga (public/css/tonos.css)
  version: hash del original y de como se ha preparado; cambia la direccion de la imagen si cambia el archivo
Con --raiz escribe en otra copia del proyecto. Lo que ya esta hecho no se repite. Necesita Pillow y numpy.
"""
import argparse, hashlib, json, os, pathlib, re, sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image, ImageOps

AQUI = pathlib.Path(__file__).parent.parent
ANCHOS = [160, 320, 480, 720]  # los mismos que en public/js/imagen.js
MAXIMO = 1400  # de ancho; mas no se nota en ninguna pantalla de la app
RECETA = "1"  # subirlo rehace todas las imagenes
SETS = {"1-1 ESP": "FF", "y1": "S1"}


def numero(archivo: str):
    """(numero, letra) del nombre: '12.jpg', 'IG-02-001.jpg', '1a.jpg', 'P4-022 A.jpg', 'S1-3.jpg'."""
    m = re.search(r"(\d+)\s*([AaBb]?)\.\w+$", archivo)
    return (int(m[1]), m[2].lower()) if m else (None, "")


def asigna(origen: pathlib.Path, cards: list, manual: dict) -> tuple[dict, list]:
    """id del catalogo -> archivos, uno por cara. Y lo que sobra o no cuadra."""
    por_num = {(c["set"], int(c["num"])): c for c in cards if not c["var"] and c["num"].isdigit()}
    por_id = {c["id"]: c for c in cards}
    col = json.loads((origen / "colecciones.json").read_text(encoding="utf8"))
    caras, sobran = {}, []
    for pagina in col.values():
        for c in pagina["cards"]:
            carpeta, nombre = c["src"].replace("../galeria/", "").rsplit("/", 1)
            if carpeta == "1-2 ESP":
                continue
            if carpeta == "PromosGO":
                m = re.match(r"([APap]\d)-0*(\d+)\s*([AB]?)\.", nombre)
                s, n, letra = (f"IG-{m[1].upper()}", int(m[2]), m[3].lower()) if m else (None, None, "")
            else:
                s = SETS.get(carpeta) or (carpeta.upper() if carpeta[0] == "y" else carpeta)
                n, letra = numero(nombre)
            k = por_num.get((s, n))
            # el catalogo distingue A4-003 de A4-003B
            if s and letra == "b" and f"{s}-{n:03}B" in por_id:
                k, letra = por_id[f"{s}-{n:03}B"], ""
            if not k:
                sobran.append([f"{carpeta}/{nombre}", "no hay una carta asi en el catalogo"])
                continue
            caras.setdefault(k["id"], {})[letra or "a"] = f"{carpeta}/{nombre}"
    res = {i: [v[x] for x in sorted(v)] for i, v in caras.items()}
    res.update({i: l for i, l in manual.get("cambia", {}).items() if i in por_id})
    for i, motivo in manual.get("fuera", {}).items():
        if i in res:
            sobran.append([", ".join(res.pop(i)), f"{i}: {motivo}"])
    return res, sobran


def deshaz_doble(im: Image.Image) -> Image.Image:
    """Muchas GO son la imagen oficial de 200 px con cada pixel repetido 2x2. Se deja en su tamano real, sin perder nada."""
    if im.width % 2 or im.height % 2:
        return im
    a = np.asarray(im.convert("L"), dtype=np.float32)
    for eje in (0, 1):
        d = np.abs(np.diff(a, axis=eje))
        dentro, entre = (d[::2], d[1::2]) if eje == 0 else (d[:, ::2], d[:, 1::2])
        if entre.mean() < 2.5 * dentro.mean():
            return im
    return im.reduce(2)


def prepara(tarea):
    origen, salida, cid, cara, archivo, arreglo = tarea
    b = (origen / archivo).read_bytes()
    ver = hashlib.sha1(b + json.dumps([RECETA, arreglo], sort_keys=True).encode()).hexdigest()[:8]
    im = ImageOps.exif_transpose(Image.open(origen / archivo)).convert("RGB")
    if arreglo.get("gira"):
        im = im.rotate(arreglo["gira"], expand=arreglo["gira"] % 90 == 0, resample=Image.Resampling.BICUBIC)
    if arreglo.get("recorta"):  # izquierda, arriba, derecha, abajo, en fraccion
        a, t, d, u = arreglo["recorta"]
        im = im.crop((round(im.width * a), round(im.height * t), round(im.width * (1 - d)), round(im.height * (1 - u))))
    im = deshaz_doble(im)
    if im.width > MAXIMO:
        im = im.resize((MAXIMO, round(im.height * MAXIMO / im.width)), Image.Resampling.LANCZOS)
    w, h = im.size
    r, g, bl = np.asarray(im.resize((8, 11), Image.Resampling.BOX), dtype=np.float32).reshape(-1, 3).mean(0)
    tono = "".join(str(min(5, max(0, round((v - 20) / 45)))) for v in (r, g, bl))
    pesos = {}
    for a in [x for x in ANCHOS if x < w] + [w]:
        f = salida / f"{cid}-{cara}-{a}.webp"
        marca = salida / f"{cid}-{cara}-{a}.{ver}"  # nunca se escribe: solo da nombre a la version en el temporal
        q = im if a == w else im.resize((a, round(h * a / w)), Image.Resampling.LANCZOS)
        tmp = marca.with_name(marca.name + ".tmp")
        q.save(tmp, "WEBP", quality=82 if a < 720 else 84, method=5)
        os.replace(tmp, f)
        pesos[a] = f.stat().st_size
    return cid, cara, [w, h, tono, ver], pesos


def version(origen, archivo, arreglo):
    return hashlib.sha1((origen / archivo).read_bytes() + json.dumps([RECETA, arreglo], sort_keys=True).encode()).hexdigest()[:8]


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--raiz", default=str(AQUI), help="copia del proyecto donde escribir")
    ap.add_argument("--origen", default=None, help="carpeta con los escaneos bajados (por defecto, la de --raiz)")
    ap.add_argument("--solo", nargs="*", default=None, help="solo estas expansiones")
    args = ap.parse_args()
    raiz = pathlib.Path(args.raiz)
    origen = pathlib.Path(args.origen) if args.origen else raiz / "data" / "privado" / "escaneos"
    salida, indice_f = raiz / "data" / "escaneos", raiz / "data" / "app" / "escaneos.json"
    cards = json.loads((AQUI / "data/app/cards.json").read_text(encoding="utf8"))
    manual = json.loads((AQUI / "data/escaneos_manual.json").read_text(encoding="utf8"))
    set_de = {c["id"]: c["set"] for c in cards}
    mapa, sobran = asigna(origen, cards, manual)
    antes = json.loads(indice_f.read_text(encoding="utf8")) if indice_f.exists() else {}
    salida.mkdir(parents=True, exist_ok=True)
    hay = set(os.listdir(salida))
    indice, tareas, sin_bajar = {}, [], []
    for cid, archivos in mapa.items():
        if args.solo and set_de[cid] not in args.solo:
            if cid in antes:
                indice[cid] = antes[cid]
            continue
        if not all((origen / a).exists() for a in archivos):
            sin_bajar.append(cid)
            continue
        for i, a in enumerate(archivos):
            arreglo = manual.get("arregla", {}).get(a, {})
            v = antes.get(cid, [])
            if len(v) > i and v[i][3] == version(origen, a, arreglo) and all(f"{cid}-{i}-{x}.webp" in hay for x in [x for x in ANCHOS if x < v[i][0]] + [v[i][0]]):
                indice.setdefault(cid, {})[i] = v[i]
            else:
                tareas.append((origen, salida, cid, i, a, arreglo))
    print(f"{len(mapa)} cartas con escaneo; {len(tareas)} imagenes por preparar; {len(sin_bajar)} sin bajar", flush=True)
    with ProcessPoolExecutor(max_workers=max(1, (os.cpu_count() or 2) - 2)) as ex:
        for n, (cid, cara, v, _) in enumerate(ex.map(prepara, tareas, chunksize=4), 1):
            indice.setdefault(cid, {})[cara] = v
            if n % 500 == 0:
                print(n, flush=True)
    indice = {i: (v if isinstance(v, list) else [v[k] for k in sorted(v)]) for i, v in indice.items()}
    orden = [c["id"] for c in cards if c["id"] in indice]
    txt = "{\n" + ",\n".join(f"{json.dumps(i)}:{json.dumps(indice[i], separators=(',', ':'))}" for i in orden) + "\n}\n"
    tmp = indice_f.with_name("escaneos.json.tmp")
    tmp.write_text(txt, encoding="utf8", newline="\n")
    os.replace(tmp, indice_f)
    # lo que ya no esta en el indice sobra en el disco
    vale = {f"{i}-{k}-{a}.webp" for i in orden for k, (w, *_) in enumerate(indice[i]) for a in [x for x in ANCHOS if x < w] + [w]}
    viejos = [f for f in os.listdir(salida) if f not in vale and re.fullmatch(r"[\w-]+-\d-\d+\.(webp|\w+\.tmp)", f)]
    for f in viejos:
        (salida / f).unlink()
    mb = sum((salida / f).stat().st_size for f in vale) / 1e6
    print(f"{len(orden)} cartas, {len(vale)} archivos, {mb:.1f} MB en {salida}. Borrados {len(viejos)} que sobraban.")
    for a, motivo in sobran:
        print("  sin usar:", a, "-", motivo)


if __name__ == "__main__":
    sys.exit(main())
