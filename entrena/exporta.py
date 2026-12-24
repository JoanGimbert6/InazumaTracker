"""Pasa los pesos de PyTorch a data/lector.bin: convolución y normalización fundidas, 8 bits por peso."""
import json, struct, sys, numpy as np, torch
from red import Red
m = Red(); m.load_state_dict(torch.load(sys.argv[1])); m.eval(); cab, bin_, c = [], b'', None
def cierra():
    global c, bin_
    if c is None: return
    w, b = c['w'], c['b']; e = np.abs(w).reshape(len(w), -1).max(1) / 127 + 1e-12; q = np.clip(np.round(w / e[:, None, None, None]), -127, 127).astype(np.int8)
    cab.append({'t': 'conv', 'k': list(w.shape), 'p': c['p'], 'relu': c['relu'], 'esc': [float(f'{v:.6g}') for v in e], 'b': [float(f'{v:.6g}') for v in b]}); bin_ += q.tobytes(); c = None
for l in m.n:
    n = type(l).__name__
    if n == 'Conv2d': cierra(); c = {'w': l.weight.detach().numpy().copy(), 'b': l.bias.detach().numpy().copy(), 'p': list(l.padding) if not isinstance(l.padding, int) else [l.padding] * 2, 'relu': False}
    elif n == 'BatchNorm2d':
        g = (l.weight / torch.sqrt(l.running_var + l.eps)).detach().numpy(); c['w'] = c['w'] * g[:, None, None, None]; c['b'] = (c['b'] - l.running_mean.numpy()) * g + l.bias.detach().numpy()
    elif n == 'ReLU': c['relu'] = True
    elif n == 'MaxPool2d': cierra(); k = l.kernel_size; cab.append({'t': 'max', 'k': [k, k] if isinstance(k, int) else list(k)})
cierra(); h = json.dumps(cab, separators=(',', ':')).encode()
open(sys.argv[2], 'wb').write(struct.pack('<I', len(h)) + h + bin_); print(len(h) + len(bin_) + 4, 'bytes')
