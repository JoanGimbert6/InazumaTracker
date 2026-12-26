"""Afina las esquinas de cartas fotografiadas dentro de un álbum.

    python -X utf8 pipeline/afina_album.py cartas.json [--fotos data/privado/album-frances] [--sale data/album_frances.json]

Entrada: una lista de {foto, id, esquinas, girada} con las esquinas aproximadas. El plástico de los bolsillos confunde a los bordes, así que
la carta se encaja por su diseño: los escaneos de la edición española (data/escaneos, FF y S1) tienen el mismo marco, etiquetas y letra pequeña.
De las apaisadas no hay escaneo: hacen de plantilla las de EXACTAS, bien recortadas desde el principio.
Primero con esos escaneos y después, en otra vuelta, también con las cartas de la misma edición que ya han encajado bien.
"""
import argparse, json, pathlib
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np

RAIZ = pathlib.Path(__file__).resolve().parent.parent
TAM = {False: (630, 880), True: (880, 630)}; MAR = 40  # carta a 10 px por mm, y margen alrededor de la zona recortada
EXACTAS = {"FI-023", "FI-024"}
SIFT = cv2.SIFT_create(1800, contrastThreshold=.02)


def rasgos(im):
    k, d = SIFT.detectAndCompute(cv2.createCLAHE(2.0, (8, 8)).apply(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)), None)
    d = np.sqrt(d / (d.sum(1, keepdims=True) + 1e-7)); return np.float32([x.pt for x in k]), d.astype(np.float32), np.float32([x.angle for x in k])


def zona(im, q, girada, mar=MAR):
    w, h = TAM[girada]; M = cv2.getPerspectiveTransform(np.float32([[mar, mar], [mar + w, mar], [mar + w, mar + h], [mar, mar + h]]), np.float32(q))
    return cv2.warpPerspective(im, M, (w + 2 * mar, h + 2 * mar), flags=cv2.WARP_INVERSE_MAP | cv2.INTER_AREA), M


def encaja(carta, refs, lejos, girada):
    """Homografía de la plantilla a la zona recortada, con los puntos que coinciden y caen cerca de donde deben."""
    p, d, an = carta; a, b, w = [], [], []
    for q, e, am in refs:
        s = d @ e.T
        # solo compiten los puntos que están más o menos en el mismo sitio de la carta y con el mismo giro
        cerca = (np.abs(p[:, None, 0] - MAR - q[None, :, 0]) < lejos) & (np.abs(p[:, None, 1] - MAR - q[None, :, 1]) < lejos) & (np.abs((an[:, None] - am[None] + 180) % 360 - 180) < 15)
        s = np.where(cerca, s, 0); i = s.argmax(1); v = s[np.arange(len(p)), i]; bien = (v > .86) & (s.argmax(0)[i] == np.arange(len(p)))
        a.append(q[i[bien]]); b.append(p[bien])
    if not a: return None, 0, 0
    a, b = np.concatenate(a), np.concatenate(b)
    if len(a) < 12: return None, 0, 0
    M, m = cv2.findHomography(a, b, cv2.USAC_MAGSAC, 3.0, maxIters=5000, confidence=.999)
    if M is None: return None, 0, 0
    x = a[m.ravel() > 0]; w, h = TAM[girada]; reja = len({(int(u / w * 4), int(v / h * 5)) for u, v in x})
    return M, int(m.sum()), reja  # reja: en cuántas de las 20 casillas de la carta hay puntos


def main():
    p = argparse.ArgumentParser(); p.add_argument("cartas", type=pathlib.Path); p.add_argument("--fotos", type=pathlib.Path, default=RAIZ / "data/privado/album-frances"); p.add_argument("--base", type=pathlib.Path, help="esquinas ya buenas: no se tocan y sirven de plantilla"); p.add_argument("--sale", type=pathlib.Path, default=RAIZ / "data/album_frances.json"); o = p.parse_args()
    cartas = json.loads(o.cartas.read_text("utf8")); refs = {False: [], True: []}
    for f in sorted((RAIZ / "data/escaneos").glob("FF-*-0-1000.webp")) + sorted((RAIZ / "data/escaneos").glob("FF-*-0-1400.webp")):
        im = cv2.imread(str(f)); g = im.shape[1] > im.shape[0]
        if g or int(f.name[3:6]) % 9 == 1: refs[g].append(rasgos(cv2.resize(im, TAM[g], interpolation=cv2.INTER_AREA)))
    print({("apaisadas" if k else "de pie"): len(v) for k, v in refs.items()}, "plantillas", flush=True)
    fotos = {}
    for c in cartas:
        if c["foto"] not in fotos: fotos = {c["foto"]: cv2.imread(str(o.fotos / f"{c['foto']}.jpg"))}
        c["g"] = bool(c.get("girada")); z, c["M"] = zona(fotos[c["foto"]], c["esquinas"], c["g"]); c["ras"] = rasgos(z); c["n"] = 0
        if c["id"] in EXACTAS: refs[c["g"]].append((c["ras"][0] - MAR, *c["ras"][1:]))
    tec = {l.split("	")[0] for l in (RAIZ / "data/francesas.tsv").read_text("utf8").splitlines() if "	Supertécnica	" in l}
    clase = lambda c: (c["g"], c["id"] in tec); propias = {}; cv2.setNumThreads(1)

    base = json.loads(o.base.read_text("utf8")) if o.base else {}
    for c in cartas:
        if c["id"] in base:
            w, h = TAM[c["g"]]; c["fin"] = np.float32(base[c["id"]][0][1]); q = cv2.perspectiveTransform(c["fin"][None], np.linalg.inv(c["M"]))[0]
            c["H"] = cv2.getPerspectiveTransform(np.float32([[0, 0], [w, 0], [w, h], [0, h]]), q.astype(np.float32)); c["n"], c["reja"] = 1, 20

    def prueba(c):
        M, n, reja = encaja(c["ras"], propias.get(clase(c), []) + (refs[c["g"]] if vuelta < 2 or c["g"] else []), 60, c["g"])
        if M is None or n < 18 or reja < 8: return
        w, h = TAM[c["g"]]; q = cv2.perspectiveTransform(np.float32([[[0, 0], [w, 0], [w, h], [0, h]]]), M)[0]
        if np.abs(q - MAR - [[0, 0], [w, 0], [w, h], [0, h]]).max() > 70: return
        if reja * 1000 + n > c.get("reja", 0) * 1000 + c["n"]: c["n"], c["reja"], c["fin"], c["H"] = n, reja, cv2.perspectiveTransform(q[None], c["M"])[0], M

    for vuelta in range(6):
        # cada vuelta repasa las que no han encajado bien, con las mejores de su clase como plantilla
        with ThreadPoolExecutor(8) as p: list(p.map(prueba, [c for c in cartas if c.get("reja", 0) < 14]))
        for k in {clase(c) for c in cartas}:
            buenas = sorted((c for c in cartas if clase(c) == k and c["n"]), key=lambda c: -c["reja"] * 1000 - c["n"])[:16]
            propias[k] = [(cv2.perspectiveTransform(c["ras"][0][None], np.linalg.inv(c["H"]))[0].astype(np.float32), c["ras"][1], c["ras"][2]) for c in buenas]
        print(f"vuelta {vuelta + 1}: encajadas {sum(c['n'] > 0 for c in cartas)} de {len(cartas)}", flush=True)
    sin = [c["id"] for c in cartas if not c["n"]]; print("se quedan como estaban:", sin)
    sale = {c["id"]: [[c["foto"], [[round(float(x), 1), round(float(y), 1)] for x, y in (c["fin"] if c["n"] else c["esquinas"])]]] for c in cartas}
    o.sale.write_text("{\n" + ",\n".join(f" {json.dumps(k)}: {json.dumps(v)}" for k, v in sorted(sale.items())) + "\n}\n", "utf8", newline="\n"); print(len(sale), "cartas en", o.sale)


if __name__ == "__main__":
    main()
