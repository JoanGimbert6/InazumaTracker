"""Junta las tiras de siempre (tb) y las nuevas en un npz para gen.py: grupo 0, cartas de validación; grupo 1, de entrenamiento. Las de prueba no entran.
python entrena/reune.py viejas.npz viejas_ids.json nuevas.npz modelo.pt salida.npz"""
import json, sys, numpy as np, torch
from escaneos import lista
from prepara import glifos
from red import Red
v, vi, n, mod, sal = sys.argv[1:6]; import hashlib
C = {c['id']: c for c in json.load(open('data/app/cards.json', encoding='utf8'))}; ta = {i for q in json.load(open('entrena/tiras/ta.json')) for i in q}; tc = {(C[i]['set'], C[i]['num']) for i in ta}
def parte(i):  # el mismo reparto que escaneos.py, por la carta y no por la variante
    m = min((c for c in C.values() if (c['set'], c['num']) == (C[i]['set'], C[i]['num'])), key=lambda c: len(c['id']))['id']; h = int(hashlib.md5(m.encode()).hexdigest(), 16) % 10
    return 'prueba' if h == 0 or (C[i]['set'], C[i]['num']) in tc else 'val' if h == 1 else 'entrena'
torch.set_num_threads(1); red = Red(); red.load_state_dict(torch.load(mod, map_location='cpu')); red.eval(); R = [[], [], []]; G = [{}, {}, {}]; z = np.load(v, allow_pickle=True)['reales']; ids = json.load(open(vi))
todo = [(t, f, b, l, i, parte(i)) for g in range(3) for (t, f, b, l), i in zip(z[g], ids[g])] + [tuple(x[:6]) for x in np.load(n, allow_pickle=True)['tiras']]; k = 0
for t, fam, bs, land, i, p in todo:
    if p == 'prueba': continue
    g = 0 if p == 'val' else 1; R[g].append((t, fam, bs, land))
    for b in bs:
        q = glifos(t, fam, land, b, red); k += bool(q)
        for c, m in q: G[g].setdefault('playca' if fam[:6] == 'playca' else 'clasica', {}).setdefault(c, []).append(m)
for g in G:  # en la letra de Playca la S es un 2 visto en un espejo, y no hay ninguna de muestra
    if 'playca' in g and 'S' not in g['playca'] and '2' in g['playca']: g['playca']['S'] = [m[:, ::-1].copy() for m in g['playca']['2']]
r = np.empty(3, object); r[:] = R; np.savez(sal, reales=r, glifos=np.array(dict(enumerate(G)), object)); import collections
print([len(x) for x in R], 'códigos con letras', k, collections.Counter(x[1] for x in R[1]), {c: len(v) for c, v in sorted(G[1]['clasica'].items())}, {c: len(v) for c, v in sorted(G[1].get('playca', {}).items())})
