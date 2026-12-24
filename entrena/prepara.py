"""Junta las tiras reales etiquetadas en un npz para gen.py.  python prepara.py carpeta cajas.json salida.npz
La carpeta tiene tb.json (ids por hoja), tb_N.jpg (hojas de 16 tiras) y ta.json: los ids de prueba, que nunca entran aquí."""
import json, sys, cv2, numpy as np
from PIL import Image
from tira import ALTO, contraste
from gen import familia, zona

def tiras(d, pre):
    for p, q in enumerate(json.load(open(f'{d}/{pre}.json'))):
        I = np.asarray(Image.open(f'{d}/{pre}_{p}.jpg').convert('RGB')); k = I.shape[1] / 1300
        for n, i in enumerate(q): sx, sy = (n % 2) * 660 * k, (n // 2) * 121 * k; yield i, I[int(sy):int(sy + 118 * k), int(sx):int(sx + 640 * k)]

def glifos(tira, fam, land, b):  # una máscara de 32 de alto por letra, si se separan bien
    z, h0, A, _ = zona(tira, fam, land); f = ALTO / h0; d = contraste(z, h0, b['modo']); P = lambda x: (A @ [x, b['my'], 1])[:2] * f
    (x0, y), (x1, _) = P(b['x0']), P(b['x1']); x0, x1, y = int(x0) - 4, int(x1) + 5, round(y); q = d[y - 16:y + 16, x0:x1]
    if q.shape[0] != 32: return []
    for corte in np.arange(.3, .96, .05):
        for hueco in (0, 1, 2):  # columnas con esa cantidad de tinta o menos separan letras
            o, a = [], None
            for i, v in enumerate(list((q[5:27] > corte).sum(0) > hueco) + [False]):
                if v and a is None: a = i
                if not v and a is not None: o.append((a, i)); a = None
            o = [c for c in o if c[1] - c[0] > 1]; an = [v - u for u, v in o]
            if len(o) == len(b['t']) and max(an) < 17 and all(w > 6 for w, c in zip(an, b['t']) if c not in '1I-/'):
                return [(c, q[:, max(0, u - 1):v + 1].astype(np.float32)) for c, (u, v) in zip(b['t'], o)]
    return []

if __name__ == '__main__':
    d, cj, sal = sys.argv[1:4]; prueba = {i for q in json.load(open(f'{d}/ta.json')) for i in q}; C = {}
    for b in json.load(open(cj)): C.setdefault(b['id'], []).append(b)
    assert not prueba & set(C), 'hay cartas de prueba en el entrenamiento'
    t = dict(tiras(d, 'tb')); R, G, ids = [[], [], []], [{}, {}, {}], [[], [], []]; bien = 0
    for n, (i, bs) in enumerate(C.items()):
        g = n % 3; fam = familia(i, bs[0]['land']); land = bool(bs[0]['land']); R[g].append((t[i], fam, bs, land)); ids[g].append(i)
        for b in bs:
            q = glifos(t[i], fam, land, b); bien += bool(q)
            for c, m in q: G[g].setdefault(fam.replace('H', ''), {}).setdefault(c, []).append(m)
    r = np.empty(3, object)
    for g in range(3): r[g] = R[g]
    np.savez(sal, reales=r, glifos=np.array(dict(enumerate(G)), object)); json.dump(ids, open(sal.replace('.npz', '_ids.json'), 'w'))
    print([len(x) for x in R], 'códigos separados en letras', bien, [{k: ''.join(sorted(v)) for k, v in g.items()} for g in G])
