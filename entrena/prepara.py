"""Junta las tiras reales etiquetadas en un npz para gen.py.  python prepara.py carpeta cajas.json salida.npz [modelo.pt]
Con un modelo ya entrenado separa mejor las letras de cada código, que luego se usan para inventar otros con la misma letra.
La carpeta tiene tb.json (ids por hoja), tb_N.jpg (hojas de 16 tiras) y ta.json: los ids de prueba, que nunca entran aquí."""
import json, sys, cv2, numpy as np
from PIL import Image
from tira import ALTO, candidatos, contraste, recorte
from gen import familia, zona

def tiras(d, pre):
    for p, q in enumerate(json.load(open(f'{d}/{pre}.json'))):
        I = np.asarray(Image.open(f'{d}/{pre}_{p}.jpg').convert('RGB')); k = I.shape[1] / 1300
        for n, i in enumerate(q): sx, sy = (n % 2) * 660 * k, (n // 2) * 121 * k; yield i, I[int(sy):int(sy + 118 * k), int(sx):int(sx + 640 * k)]

def alinea(p, y):  # p: log-prob [T, C]. En qué columna está cada letra de y (camino CTC más probable)
    e = [0] + [v for c in y for v in (c, 0)]; T, L = len(p), len(e); D = np.full((T, L), -1e9); de = np.zeros((T, L), int); D[0, 0], D[0, 1] = p[0, 0], p[0, e[1]]
    for t in range(1, T):
        for i in range(L):
            o = [(D[t - 1, i], i)] + ([(D[t - 1, i - 1], i - 1)] if i else []) + ([(D[t - 1, i - 2], i - 2)] if i > 1 and e[i] and e[i] != e[i - 2] else []); m = max(o); D[t, i], de[t, i] = m[0] + p[t, e[i]], m[1]
    i = L - 1 if D[-1, -1] > D[-1, -2] else L - 2; lp = D[-1, i]; q = [[] for _ in y]
    for t in range(T - 1, -1, -1):
        if i & 1: q[i >> 1].append(t)
        i = de[t, i]
    return lp, [float(np.mean(v)) if v else None for v in q]

def glifos(tira, fam, land, b, red):
    """una máscara de 32 de alto por letra, cortada a medio camino de las vecinas"""
    import torch; from red import ABC
    z, h0, A, _ = zona(tira, fam, land); f = ALTO / h0; d = contraste(z, h0, b['modo']); P = lambda x: (A @ [x, b['my'], 1])[:2] * f; (x0, y), (x1, _) = P(b['x0']), P(b['x1'])
    cerca = [r for r in candidatos(d, fam, 0) if abs(r['my'] - y) < 7 and r['x0'] < x1 and r['x1'] > x0]; h = float(np.median([r['h'] for r in cerca])) if cerca else 21.
    g, nw = recorte(d, dict(x0=x0, x1=x1, mx=(x0 + x1) / 2, my=min((r['my'] for r in cerca), key=lambda v: abs(v - y), default=y), pend=b['pend'], h=h)); x = np.zeros((32, (nw + 9) & ~1), np.float32); x[:, :nw] = g
    with torch.no_grad(): p = red(torch.from_numpy(x)[None, None])[:, 0].numpy()
    lp, c = alinea(p, [ABC.index(k) + 1 for k in b['t']])
    if lp < -4 or None in c: return []
    c = [2 * v + 1 for v in c]; av = float(np.median(np.diff(c))); m = [c[0] - av * .55] + [(u + v) / 2 for u, v in zip(c, c[1:])] + [c[-1] + av * .55]; o = []
    for k, u, v, q in zip(b['t'], m, m[1:], c):
        u, v = max(u, q - av * .75), min(v, q + av * .75); G = x[:, max(0, round(u)):max(0, round(v)) + 1].copy(); col = G[4:28].max(0) > .3
        if not col.any(): return []
        i = np.flatnonzero(col); G = G[:, max(0, i[0] - 1):i[-1] + 2]; G[:3] = G[-3:] = 0; o.append((k, G))
    return o

if __name__ == '__main__':
    d, cj, sal = sys.argv[1:4]; red = None
    if len(sys.argv) > 4: import torch; from red import Red; red = Red(); red.load_state_dict(torch.load(sys.argv[4], map_location='cpu')); red.eval()
    prueba = {i for q in json.load(open(f'{d}/ta.json')) for i in q}; C = {}
    for b in json.load(open(cj)): C.setdefault(b['id'], []).append(b)
    assert not prueba & set(C), 'hay cartas de prueba en el entrenamiento'
    t = dict(tiras(d, 'tb')); R, G, ids = [[], [], []], [{}, {}, {}], [[], [], []]; bien = 0
    for n, (i, bs) in enumerate(C.items()):
        g = n % 3; fam = familia(i, bs[0]['land']); land = bool(bs[0]['land']); R[g].append((t[i], fam, bs, land)); ids[g].append(i)
        for b in bs:
            q = glifos(t[i], fam, land, b, red) if red else []; bien += bool(q)
            for c, m in q: G[g].setdefault('playca' if fam == 'playca' else 'clasica', {}).setdefault(c, []).append(m)
    r = np.empty(3, object)
    for g in range(3): r[g] = R[g]
    np.savez(sal, reales=r, glifos=np.array(dict(enumerate(G)), object)); json.dump(ids, open(sal.replace('.npz', '_ids.json'), 'w'))
    print([len(x) for x in R], 'códigos separados en letras', bien, [{k: ''.join(sorted(v)) for k, v in g.items()} for g in G])
