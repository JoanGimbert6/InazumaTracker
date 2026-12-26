"""Convierte los escaneos de inazumaelevencartas.com en las imagenes que sirve la app.

    python -X utf8 pipeline/prepara_escaneos.py [--origen DIR] [--raiz RUTA_DEL_PROYECTO] [--solo SET ...]

Entrada:  data/privado/escaneos/<carpeta>/<archivo> (pipeline/baja_escaneos.py) y data/escaneos_manual.json
Salida:   data/escaneos/<id>-<cara>-<ancho>.webp (fuera de git) y data/app/escaneos.json (en git):
          {id: [[ancho, alto, tono, version], ...una por cara; null si esa cara no esta]}
  tono:    color medio (#rrggbb), para el hueco mientras carga
  Las ampliadas (pipeline/amplia.py) llevan un quinto dato: el lado corto que tenia el escaneo antes de ampliarlo
  version: hash del original y de como se ha preparado; cambia la direccion de la imagen si cambia el archivo
Con --raiz escribe en otra copia del proyecto. Lo que ya esta hecho no se repite. Necesita Pillow y numpy.
"""
import argparse, hashlib, json, os, pathlib, re, sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image, ImageOps

AQUI = pathlib.Path(__file__).parent.parent
ANCHOS = [160, 240, 320, 480, 640, 960]  # los mismos que en public/js/imagen.js
MAXIMO = 1400  # de ancho; mas no se nota en ninguna pantalla de la app
RECETA = "2"  # subirlo rehace todas las imagenes
anchos = lambda w: [a for a in ANCHOS if a < w * 0.9] + [w]
SETS = {"1-1 ESP": "FF", "y1": "S1"}


def numero(archivo: str):
    """(numero, letra) del nombre: '12.jpg', 'IG-02-001.jpg', '1a.jpg', 'P4-022 A.jpg', 'S1-3.jpg'."""
    m = re.search(r"(\d+)\s*([AaBb]?)\.\w+$", archivo)
    return (int(m[1]), m[2].lower()) if m else (None, "")


def asigna(origen: pathlib.Path, cards: list, manual: dict) -> tuple[dict, list]:
    """id del catalogo -> [archivo de cada cara, o None si esa cara no esta]. Y lo que sobra o no cuadra."""
    por_num = {(c["set"], int(c["num"])): c for c in cards if not c["var"] and c["num"].isdigit()}
    por_id = {c["id"]: c for c in cards}
    col = json.loads((origen / "colecciones.json").read_text(encoding="utf8"))
    caras, sobran = {}, []
    usados = {a for l in manual.get("cambia", {}).values() for a in l}
    for pagina in col.values():
        for c in pagina["cards"]:
            carpeta, nombre = c["src"].split("galeria/")[1].rsplit("/", 1)
            if carpeta == "1-2 ESP":
                continue
            if carpeta == "PromosGO":
                m = re.match(r"([APap]\d)-0*(\d+)\s*([AB]?)\.", nombre)
                s, n, letra = (f"IG-{m[1].upper()}", int(m[2]), m[3].lower()) if m else (None, None, "")
            else:
                s = SETS.get(carpeta) or (carpeta.upper() if carpeta[0] == "y" else carpeta)
                n, letra = numero(nombre)
            k = por_num.get((s, n))
            if not k:
                if f"{carpeta}/{nombre}" not in usados:
                    sobran.append([f"{carpeta}/{nombre}", "no hay una carta asi en el catalogo"])
                continue
            # de las cartas de dos caras con un solo archivo, la web tiene la B: lo dice el codigo impreso (2-4 01B/69)
            letra = letra or ("b" if len(k["img"]) == 2 else "a")
            caras.setdefault(k["id"], {})[letra] = f"{carpeta}/{nombre}"
    res = {i: [v.get("a"), v["b"]] if "b" in v else [v["a"]] for i, v in caras.items()}
    res.update({i: l for i, l in manual.get("cambia", {}).items() if i in por_id})
    for i, motivo in manual.get("fuera", {}).items():
        if i in res:
            sobran.append([", ".join(filter(None, res.pop(i))), f"{i}: {motivo}"])
    return res, sobran


def abre(origen: pathlib.Path, archivo: str, arreglo: dict, carta: dict, cara: int) -> Image.Image:
    """La imagen derecha y recortada. Las apaisadas (porteros, tacticas) suelen venir de pie, con lo de arriba a la izquierda."""
    im = ImageOps.exif_transpose(Image.open(origen / archivo)).convert("RGB")
    w = carta["img"][cara][2:4] if cara < len(carta["img"]) else None
    gira = arreglo.get("gira", 270 if w and w[0] > w[1] * 1.15 and im.height > im.width * 1.15 else 0)
    if gira:
        im = im.rotate(gira, expand=gira % 90 == 0, resample=Image.Resampling.BICUBIC)
    if arreglo.get("recorta"):  # izquierda, arriba, derecha, abajo, en fraccion
        a, t, d, u = arreglo["recorta"]
        im = im.crop((round(im.width * a), round(im.height * t), round(im.width * (1 - d)), round(im.height * (1 - u))))
    return im


def deshaz_ampliacion(im: Image.Image) -> Image.Image:
    """Muchas son la imagen pequena de la wiki o la oficial (138 o 200 px) ampliada repitiendo pixeles. Se dejan en su
    tamano real: no se pierde nada, pesan mucho menos y la app sabe hasta donde puede agrandarlas."""
    a = np.asarray(im.convert("L"), dtype=np.float32)

    def original(eje):
        """Paso y arranque de la cuadricula de pixeles repetidos que mejor explica los saltos entre vecinos, y cuanto destaca."""
        d = np.abs(np.diff(a, axis=eje)).mean(1 - eje)
        N, suma = d.size + 1, d.sum()
        x = np.arange(N + 1)

        def nota(n, fase):
            c = (fase * N / n + x[: int(n) - 1] * (N / n)).astype(int)  # saltos entre c y c + 1
            c = c[c < N - 1]
            dentro = d[c].sum()
            return float((dentro / c.size) / ((suma - dentro) / (N - 1 - c.size) + 0.3))

        busca = lambda ns, fases: sorted(((nota(n, f), n, f) for n in ns for f in fases), reverse=True)
        gruesa = busca(np.arange(max(90, N // 9), N * 0.74), np.arange(0, 1, 0.125))[:4]
        r, n, f = max(busca(np.arange(n - 0.75, n + 1, 0.25), np.arange(0, 1, 0.125))[0] for _, n, _ in gruesa)
        mejor = (r, N / n, f * N / n)
        return mejor

    (ry, py, fy), (rx, px, fx) = original(0), original(1)
    if min(rx, ry) < 2.2 or abs(px / py - 1) > 0.04:
        return im

    def centros(N, paso, fase):  # el pixel del medio de cada repeticion
        c = np.arange(fase + 0.5 - paso / 2, N, paso)
        return c[c >= 0].astype(int)

    b = np.asarray(im)[centros(im.height, py, fy)][:, centros(im.width, px, fx)]
    return Image.fromarray(b)


def mapa_de(origen):
    """Todas las cartas por id, qué archivo lleva cada cara, los arreglos a mano y lo que sobra."""
    lee = lambda f: json.loads((AQUI / "data" / f).read_text(encoding="utf8"))
    cards, manual = lee("app/cards.json"), lee("escaneos_manual.json")
    album = lee("album_frances.json"); fotos = lee("fotos_manual.json") | album | lee("licencias_fotos.json"); fotos.pop("_", None)  # recortes de pipeline/recorta_fotos.py
    cambia = {i: [f"fotos/{i}-{k}.png" for k in range(len(l))] for i, l in fotos.items()}
    # la secreta y la normal llevan el mismo dibujo: si solo una tiene foto del álbum, vale para las dos (la ficha lo dice)
    for i in [c["id"] for c in cards if c["var"] == "secreta"]:
        base = i.removesuffix("-secreta")
        if (i in album) != (base in album):
            con, sin = (i, base) if i in album else (base, i)
            cambia[sin] = cambia[con]
    manual.setdefault("cambia", {}).update(cambia)
    return {c["id"]: c for c in cards}, *(lambda m: (m[0], manual, m[1]))(asigna(origen, cards, manual))


def prepara(tarea):
    origen, salida, carta, cara, archivo, arreglo, ampliada, ver = tarea
    cid = carta["id"]
    if ampliada:
        im = Image.open(origen / "ampliadas" / f"{cid}-{cara}.png").convert("RGB")
    else:
        im = deshaz_ampliacion(abre(origen, archivo, arreglo, carta, cara))
    if im.width > MAXIMO:
        im = im.resize((MAXIMO, round(im.height * MAXIMO / im.width)), Image.Resampling.LANCZOS)
    w, h = im.size
    r, g, bl = np.asarray(im.resize((8, 11), Image.Resampling.BOX), dtype=np.float32).reshape(-1, 3).mean(0)
    tono = "#" + "".join(f"{round(v):02x}" for v in (r, g, bl))
    pesos = {}
    for a in anchos(w):
        f = salida / f"{cid}-{cara}-{a}.webp"
        marca = salida / f"{cid}-{cara}-{a}.{ver}"  # nunca se escribe: solo da nombre a la version en el temporal
        q = im if a == w else im.resize((a, round(h * a / w)), Image.Resampling.LANCZOS)
        tmp = marca.with_name(marca.name + ".tmp")
        q.save(tmp, "WEBP", quality=76 if a <= 480 else 80, method=6)
        os.replace(tmp, f)
        pesos[a] = f.stat().st_size
    return cid, cara, [w, h, tono, ver] + ([ampliada] if ampliada else []), pesos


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
    ficha, mapa, manual, sobran = mapa_de(origen)
    set_de = {i: c["set"] for i, c in ficha.items()}
    cards = list(ficha.values())
    amp_f = origen / "ampliadas" / "ampliadas.json"
    ampliadas = json.loads(amp_f.read_text(encoding="utf8")) if amp_f.exists() else {}
    antes = json.loads(indice_f.read_text(encoding="utf8")) if indice_f.exists() else {}
    salida.mkdir(parents=True, exist_ok=True)
    hay = set(os.listdir(salida))
    indice, tareas, sin_bajar = {}, [], []
    for cid, archivos in mapa.items():
        if args.solo and set_de[cid] not in args.solo:
            if cid in antes:
                indice[cid] = antes[cid]
            continue
        if not all((origen / a).exists() for a in archivos if a):
            sin_bajar.append(cid)
            continue
        for i, a in enumerate(archivos):
            if not a:
                indice.setdefault(cid, {})[i] = None
                continue
            arreglo = manual.get("arregla", {}).get(a, {})
            v, ver = antes.get(cid, []), version(origen, a, arreglo)
            amp = ampliadas.get(f"{cid}-{i}", [0, 0, 0]); ampliada = amp[1] if amp[2] and amp[0] == ver else 0  # su lado corto de verdad
            if ampliada:
                ver = version(origen, f"ampliadas/{cid}-{i}.png", {})
            if len(v) > i and v[i] and v[i][3] == ver and all(f"{cid}-{i}-{x}.webp" in hay for x in anchos(v[i][0])):
                indice.setdefault(cid, {})[i] = v[i]
            else:
                tareas.append((origen, salida, ficha[cid], i, a, arreglo, ampliada, ver))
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
    vale = {f"{i}-{k}-{a}.webp" for i in orden for k, v in enumerate(indice[i]) if v for a in anchos(v[0])}
    viejos = [f for f in os.listdir(salida) if f not in vale and re.fullmatch(r"[\w-]+-\d-\d+\.(webp|\w+\.tmp)", f)]
    for f in viejos:
        (salida / f).unlink()
    mb = sum((salida / f).stat().st_size for f in vale) / 1e6
    print(f"{len(orden)} cartas, {len(vale)} archivos, {mb:.1f} MB en {salida}. Borrados {len(viejos)} que sobraban.")
    for a, motivo in sobran:
        print("  sin usar:", a, "-", motivo)


if __name__ == "__main__":
    sys.exit(main())
