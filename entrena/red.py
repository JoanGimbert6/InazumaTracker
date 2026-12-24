"""Red pequeña que lee un renglón: entra 1x32xW, sale una letra por columna (CTC)."""
import torch.nn as nn
ABC = '0123456789-/IGSEPRYFTABD'
class Red(nn.Module):
    def __init__(s, c=(16, 32, 48, 72, 72)):
        super().__init__(); a, b, d, e, f = c
        def cv(i, o, k, p): return [nn.Conv2d(i, o, k, padding=p, bias=False), nn.BatchNorm2d(o), nn.ReLU()]
        s.n = nn.Sequential(*cv(1, a, 3, 1), nn.MaxPool2d(2), *cv(a, b, 3, 1), nn.MaxPool2d((2, 1)), *cv(b, d, 3, 1), nn.MaxPool2d((2, 1)),
                            *cv(d, e, (4, 3), (0, 1)), nn.Dropout(.1), *cv(e, f, (1, 5), (0, 2)), nn.Conv2d(f, len(ABC) + 1, 1))
    def forward(s, x): return s.n(x)[:, :, 0].permute(2, 0, 1).float().log_softmax(2)
