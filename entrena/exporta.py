"""Pasa los pesos de PyTorch a public/datos/lector.bin: convolución y normalización fundidas, 8 bits por peso.
python exporta.py modelo.pt salida.bin [anchos]"""
import json, os, struct, sys, numpy as np, torch
from red import Red
p = os.path.join(os.path.dirname(sys.argv[1]), 'anchos.json'); m = Red(tuple(json.load(open(p)))) if os.path.exists(p) else Red()
m.load_state_dict(torch.load(sys.argv[1], map_location='cpu')); m.eval(); cab, bin_, c = [], b'', None
def cierra():
    global c, bin_
    if c is None: return
    w, b = c['w'], c['b']; e = np.abs(w).reshape(len(w), -1).max(1) / 127 + 1e-12; q = np.clip(np.round(w / e[:, None, None, None]), -127, 127).astype(np.int8)
    cab.append({'t': 'conv', 'k': list(w.shape), 'p': c['p'], 'relu': c['relu'], 'esc': [float(f'{v:.6g}') for v in e], 'b': [float(f'{v:.6g}') for v in b]}); bin_ += q.tobytes(); c = None
for l in m.n:
    n = type(l).__name__
    if n == 'Conv2d': cierra(); w = l.weight.detach().numpy().copy(); c = {'w': w, 'b': np.zeros(len(w)) if l.bias is None else l.bias.detach().numpy().copy(), 'p': list(l.padding), 'relu': False}
    elif n == 'BatchNorm2d':
        g = (l.weight / torch.sqrt(l.running_var + l.eps)).detach().numpy(); c['w'] = c['w'] * g[:, None, None, None]; c['b'] = (c['b'] - l.running_mean.numpy()) * g + l.bias.detach().numpy()
    elif n == 'ReLU': c['relu'] = True
    elif n == 'MaxPool2d': cierra(); k = l.kernel_size; cab.append({'t': 'max', 'k': [k, k] if isinstance(k, int) else list(k)})
cierra(); h = json.dumps(cab, separators=(',', ':')).encode()
open(sys.argv[2], 'wb').write(struct.pack('<I', len(h)) + h + bin_); print(len(h) + len(bin_) + 4, 'bytes')
