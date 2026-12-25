"""Prepara un banco de lecturas para evalua.mjs, desde la raíz del proyecto.  python entrena/evalua.py entrena/tiras tb|ta salida.bin [repeticiones] [grupos.json]
Cada carta se mira limpia a varios tamaños y, con repeticiones, varias veces con pulso, desenfoque, brillos y compresión."""
import json, random, struct, sys, os
import cv2, numpy as np
import gen; from prepara import tiras

d, pre, sal = sys.argv[1:4]; rep = int(sys.argv[4]) if len(sys.argv) > 4 else 0
apaisada = {x['id']: x['img'][0][2] > x['img'][0][3] for x in json.load(open('data/app/cards.json', encoding='utf8'))}; prueba = {i for q in json.load(open(f'{d}/ta.json')) for i in q}
grupos = {i: g for g, l in enumerate(json.load(open(sys.argv[5]))) for i in l} if len(sys.argv) > 5 else {}
H = {'v': ['clasica', 'go', 'playca'], 'h': ['clasicaH', 'playcaS', 'playca']}; out = open(sal, 'wb'); n = 0
def mete(im, fam, land, id, caso, g, rng=None, esc=1.):
    global n; st = rng.getstate() if rng else None; zs = []
    for z in H['h' if land else 'v']:
        if rng: rng.setstate(st)
        a, h0, _, W = gen.zona(im, fam, land, rng, esc, z); a = gen.camara(a, rng) if rng else np.clip(a, 0, 255).astype(np.uint8); zs.append((z, a, h0, W))
    m = json.dumps(dict(id=id, caso=caso, g=g, z=[dict(zona=z, w=a.shape[1], h=a.shape[0], alto=h0, W=W) for z, a, h0, W in zs])).encode(); out.write(struct.pack('<I', len(m)) + m)
    for _, a, *_ in zs: out.write(np.ascontiguousarray(a).tobytes())
    n += 1
for id, t in tiras(d, pre):
    if pre == 'tb' and id in prueba: continue
    land = apaisada[id]; fam = gen.familia(id, land); g = grupos.get(id, 3 if pre == 'ta' else 0)
    for e in (1, .75, .6, .5): mete(t, fam, land, id, f'limpia {e}', g, None, e)
    rng = random.Random(id)
    for k in range(rep): mete(t.astype(np.float32), fam, land, id, 'camara', g, rng, rng.uniform(.5, 1.1))
    if rep and id not in grupos: continue
    if rep:  # la misma tira con el código borrado: aquí no hay nada que leer
        x = t.copy(); x[:, 300:] = cv2.GaussianBlur(x, (0, 0), 14)[:, 300:]; x[:, :300] = cv2.GaussianBlur(x, (0, 0), 14)[:, :300] if fam in ('go', 'playca') else x[:, :300]
        for k in range(2): mete(x.astype(np.float32), fam, land, 'nada', 'borrada', g, rng, rng.uniform(.5, 1.1))
print(n, 'lecturas', os.path.getsize(sal) >> 20, 'MB')
