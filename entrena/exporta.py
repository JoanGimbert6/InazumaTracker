"""Pasa los pesos de PyTorch a public/datos: convolución y normalización fundidas, 8 bits por peso.
python entrena/exporta.py modelo.pt public/datos/lector.bin
python entrena/exporta.py --ojo carpeta escaneos public/datos   (marco.bin, huella.bin y huellas.bin)"""
import json, os, struct, sys, numpy as np, torch

def vuelca(capas, sal):
    cab, bin_, c = [], b'', None
    def cierra():
        nonlocal c, bin_
        if c is None: return
        w, b = c['w'], c['b']; e = np.abs(w).reshape(len(w), -1).max(1) / 127 + 1e-12; q = np.clip(np.round(w / e[:, None, None, None]), -127, 127).astype(np.int8)
        cab.append({'t': 'conv', 'k': list(w.shape), 'p': c['p'], **({'s': c['s']} if c['s'] > 1 else {}), 'relu': c['relu'], 'esc': [float(f'{v:.6g}') for v in e], 'b': [float(f'{v:.6g}') for v in b]}); bin_ += q.tobytes(); c = None
    for l in capas:
        n = type(l).__name__
        if n == 'Conv2d': cierra(); w = l.weight.detach().numpy().copy(); c = {'w': w, 'b': np.zeros(len(w)) if l.bias is None else l.bias.detach().numpy().copy(), 'p': list(l.padding), 's': l.stride[0], 'relu': False}
        elif n == 'BatchNorm2d':
            g = (l.weight / torch.sqrt(l.running_var + l.eps)).detach().numpy(); c['w'] = c['w'] * g[:, None, None, None]; c['b'] = (c['b'] - l.running_mean.numpy()) * g + l.bias.detach().numpy()
        elif n == 'ReLU': c['relu'] = True
        elif n == 'MaxPool2d': cierra(); k = l.kernel_size; cab.append({'t': 'max', 'k': [k, k] if isinstance(k, int) else list(k)})
    cierra(); h = json.dumps(cab, separators=(',', ':')).encode(); open(sal, 'wb').write(struct.pack('<I', len(h)) + h + bin_); print(sal, len(h) + len(bin_) + 4, 'bytes')

def gemelas(X, L):
    """cartas con el mismo dibujo: reediciones (R1, R2, barajas...) y parejas casi iguales. El dibujo no puede distinguirlas y hay que preguntar"""
    import cv2; C = {c['id']: c['name'] for c in json.load(open('data/app/cards.json', encoding='utf8'))}
    def f(x):  # solo formas: sin color ni luz, y sin el marco
        g = cv2.resize(cv2.GaussianBlur(cv2.cvtColor(x, cv2.COLOR_RGB2GRAY).astype(np.float32), (0, 0), 1.5), (100, 140), interpolation=cv2.INTER_AREA); m = cv2.GaussianBlur(g, (0, 0), 4); g = cv2.resize(((g - m) / (np.sqrt(cv2.GaussianBlur((g - m) ** 2, (0, 0), 4)) + 4))[4:88, 4:-4], (46, 42), interpolation=cv2.INTER_AREA); g -= g.mean(); return (g / np.linalg.norm(g)).ravel()
    V = np.stack([f(np.asarray(X[i])) for i in range(len(L))]); S = V @ V.T; n = [set(C[x['id']].split(' / ')) for x in L]; o = []
    for i, x in enumerate(L):
        j = [int(k) for k in np.argsort(-S[i]) if k != i and (S[i, k] > .6 or S[i, k] > .42 and n[i] & n[k])][:4]; o.append(list(dict.fromkeys(x['claves'] + [c for k in j for c in L[k]['claves']])))
    return o

def ojo(d, esc, sal):
    """las dos redes y la huella de cada escaneo, en 8 bits"""
    import cv2, torch.nn.functional as F; from ojo import AH, HH, redes
    ma, hu = redes(); ma.load_state_dict(torch.load(f'{d}/marco.pt', map_location='cpu')); hu.load_state_dict(torch.load(f'{d}/huella.pt', map_location='cpu')); ma.eval(); hu.eval(); vuelca(ma, f'{sal}/marco.bin'); vuelca(hu, f'{sal}/huella.bin')
    X, L = np.load(esc + '.npy', mmap_mode='r'), json.load(open(esc + '.json')); a = torch.from_numpy(np.stack([cv2.resize(X[i], (AH, HH), interpolation=cv2.INTER_AREA) for i in range(len(L))])).permute(0, 3, 1, 2).contiguous().float() / 255 - .5
    with torch.no_grad(): e = torch.cat([F.normalize(hu(b)[:, :, 0, 0]) for b in a.split(128)]).numpy()
    G = gemelas(X, L); print(sum(len(g) > len(x['claves']) for g, x in zip(G, L)), 'con otra del mismo dibujo'); q = np.clip(np.round(e * 127 / np.abs(e).max(1, keepdims=True)), -127, 127).astype(np.int8); h = json.dumps({'d': e.shape[1], 'c': [' '.join(g) for g in G]}, separators=(',', ':')).encode()
    open(f'{sal}/huellas.bin', 'wb').write(struct.pack('<I', len(h)) + h + q.tobytes()); print('huellas.bin', len(h) + q.size + 4, 'bytes', len(L), 'cartas')

if __name__ == '__main__':
    if sys.argv[1] == '--ojo': ojo(*sys.argv[2:5])
    else:
        from red import Red
        p = os.path.join(os.path.dirname(sys.argv[1]), 'anchos.json'); m = Red(tuple(json.load(open(p)))) if os.path.exists(p) else Red(); m.load_state_dict(torch.load(sys.argv[1], map_location='cpu')); m.eval(); vuelca(m.n, sys.argv[2])
