"""Baja los escaneos de inazumaelevencartas.com, con permiso de su dueno, a data/privado/escaneos (fuera de git).

    python -X utf8 pipeline/baja_escaneos.py [--raiz RUTA_DEL_PROYECTO] [--max N]

Lee colecciones.json (la lista de cartas que publica la propia web) y guarda cada imagen con su carpeta y su nombre.
Es una web pequena: una peticion cada vez, un segundo o mas entre ellas, y se para si falla o va lenta. Se puede
cortar y volver a lanzar: lo que ya esta en disco no se pide otra vez. Solo usa la libreria estandar.
"""
import argparse, collections, json, os, pathlib, statistics, time, urllib.error, urllib.parse, urllib.request

WEB = "https://inazumaelevencartas.com/"
PAUSA = 1.1
# Traduccion de aficionados, no es una carta impresa
FUERA = {"galeria/1-2 ESP"}


def lista(dir_escaneos: pathlib.Path):
    col = json.loads((dir_escaneos / "colecciones.json").read_text(encoding="utf8"))
    for pagina in col.values():
        for c in pagina["cards"]:
            ruta = c["src"].replace("../", "")
            carpeta, _, nombre = ruta.rpartition("/")
            if carpeta in FUERA or not carpeta.startswith("galeria/") or ".." in ruta or "\\" in ruta:
                continue
            yield ruta, dir_escaneos / carpeta.removeprefix("galeria/") / nombre


def es_imagen(b: bytes) -> bool:
    return b[:3] == b"\xff\xd8\xff" or b[:8] == b"\x89PNG\r\n\x1a\n" or (b[:4] == b"RIFF" and b[8:12] == b"WEBP")


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--raiz", default=str(pathlib.Path(__file__).parent.parent), help="carpeta del proyecto donde guardar")
    ap.add_argument("--max", type=int, default=0, help="para tras N descargas")
    args = ap.parse_args()
    base = pathlib.Path(args.raiz) / "data" / "privado" / "escaneos"
    todo = list(lista(base))
    pend = [(r, d) for r, d in todo if not d.exists()]
    print(f"{len(todo)} imagenes, faltan {len(pend)}", flush=True)
    tiempos, faltan, fallos, n = collections.deque(maxlen=10), [], 0, 0
    for ruta, destino in pend:
        if args.max and n >= args.max:
            break
        t0 = time.monotonic()
        try:
            with urllib.request.urlopen(WEB + urllib.parse.quote(ruta), timeout=30) as r:
                b = r.read()
            if not es_imagen(b):
                raise ValueError("no es una imagen")
            destino.parent.mkdir(parents=True, exist_ok=True)
            tmp = destino.with_name(destino.name + ".tmp")
            tmp.write_bytes(b)
            os.replace(tmp, destino)
            n += 1
        except urllib.error.HTTPError as e:
            if e.code != 404:
                raise SystemExit(f"PARO: {ruta} ha dado {e.code}. Vuelve a lanzarlo mas tarde.")
            faltan.append(ruta)
        except (OSError, ValueError) as e:
            fallos += 1
            print(f"fallo en {ruta}: {e}", flush=True)
            if fallos >= 3:
                raise SystemExit("PARO: tres fallos.")
            time.sleep(30)
        tiempos.append(time.monotonic() - t0)
        if len(tiempos) == 10 and statistics.median(tiempos) > 6:
            raise SystemExit("PARO: la web va lenta.")
        if n % 100 == 0 and n:
            print(f"{n} bajadas, {statistics.median(tiempos):.2f} s de media", flush=True)
        time.sleep(PAUSA)
    print(f"Bajadas {n}. No existen: {faltan or 'ninguna'}")


if __name__ == "__main__":
    main()
