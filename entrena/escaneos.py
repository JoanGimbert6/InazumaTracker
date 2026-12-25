"""Lista de escaneos de data/privado/escaneos con su carta del catálogo y su reparto.
python entrena/escaneos.py carpeta salida: guarda todos a 300x420 en salida.npy (para leerlos rápido) y salida.json"""
import hashlib, json, os, re, sys
import numpy as np

def lista(d):
    col = json.load(open(f'{d}/colecciones.json', encoding='utf8')); por = {}
    for c in json.load(open('data/app/cards.json', encoding='utf8')): por.setdefault((c['set'], c['num'].lstrip('0') or '0'), []).append(c)
    ta = {i for q in json.load(open('entrena/tiras/ta.json')) for i in q}; o = []
    for k, v in col.items():
        # la página 1-1 enseña la edición española, que lleva impreso FF 015/100, y la y1, la S1
        if 'ESP' in k: continue  # 1-2 ESP es una traducción, no una carta impresa
        for c in v['cards']:
            f = c['src'].split('galeria/')[1]; b = f.split('/')[-1][:-4]; go = re.fullmatch(r'IG-0?(\d\d)\.html', k); n = b.split('-')[-1]
            if k == 'PromosGO.html':
                t = re.match(r'([AP]\d)\D*(\d+)\s*([AB]?)', c['label'])
                if not t: continue
                s, n = f'IG-{t[1]}', t[2] + t[3]
            else: s = f'IG-{go[1]}' if go else 'S1' if k == 'y1.html' else 'FF' if k == '1-1.html' else k[:-5].upper() if k[0] == 'y' else k[:-5]
            x = por.get((s, re.sub(r'\D', '', n).lstrip('0')))
            if not x: continue
            m = min(x, key=lambda c: len(c['id'])); h = int(hashlib.md5(m['id'].encode()).hexdigest(), 16) % 10; prueba = any(c['id'] in ta for c in x)
            gem = {'FF': '1-1', 'S1': 'Y1'}.get(s)  # la edición española repite dibujo y número de la japonesa
            o.append(dict(f=f, claves=[f"{s}|{m['num']}"] + [f"{gem}|{c['num']}" for c in por.get((gem, re.sub(r'\D', '', n).lstrip('0')), [])[:1]], id=m['id'], ids=[c['id'] for c in x], set=s, num=m['num'], cara='b' if n[-1:].lower() == 'b' else 'a', land=m['img'][0][2] > m['img'][0][3], parte='prueba' if h == 0 or prueba else 'val' if h == 1 else 'entrena'))
    return o

if __name__ == '__main__':
    from PIL import Image
    d, sal = sys.argv[1:3]; L = [x for x in lista(d) if os.path.exists(f'{d}/{x["f"]}')]; X = np.lib.format.open_memmap(sal + '.npy', 'w+', np.uint8, (len(L), 420, 300, 3)); ok = []
    for x in L:
        try: im = Image.open(f'{d}/{x["f"]}').convert('RGB')
        except Exception: continue
        x['w'], x['h'] = im.size
        if im.width > im.height: im = im.rotate(90, expand=True)  # las apaisadas se guardan de pie, con la parte de arriba a la izquierda
        X[len(ok)] = np.asarray(im.resize((300, 420), Image.LANCZOS)); ok.append(x)
    json.dump(ok, open(sal + '.json', 'w')); print(len(ok), 'escaneos')
