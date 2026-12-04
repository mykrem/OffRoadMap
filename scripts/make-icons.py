"""Generate the PWA icons (pure Python, no dependencies).

Usage: python scripts/make-icons.py web/public/icons
"""
import math
import struct
import sys
import zlib
from pathlib import Path

BG = (27, 42, 30)
MOUNTAIN_BACK = (64, 92, 66)
MOUNTAIN = (217, 102, 26)
SNOW = (250, 246, 238)
TRACK = (250, 246, 238)


def png(path, w, h, pixels):
    raw = b''.join(b'\x00' + bytes(pixels[y * w * 4:(y + 1) * w * 4]) for y in range(h))

    def chunk(tag, data):
        c = struct.pack('>I', len(data)) + tag + data
        return c + struct.pack('>I', zlib.crc32(tag + data) & 0xFFFFFFFF)

    data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0))
    data += chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    Path(path).write_bytes(data)


def inside_triangle(px, py, a, b, c):
    def s(p1, p2, p3):
        return (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1])
    d1, d2, d3 = s((px, py), a, b), s((px, py), b, c), s((px, py), c, a)
    neg = d1 < 0 or d2 < 0 or d3 < 0
    pos = d1 > 0 or d2 > 0 or d3 > 0
    return not (neg and pos)


def track_dist(x, y):
    """Distance from (x, y) (0..1 coords) to a winding track curve."""
    best = 9.0
    for i in range(120):
        t = i / 119
        cx = 0.18 + 0.64 * t + 0.07 * math.sin(t * 9)
        cy = 0.92 - 0.2 * t + 0.035 * math.cos(t * 13)
        best = min(best, math.hypot(x - cx, y - cy))
    return best


def color_at(x, y, rounded, maskable):
    # x, y in 0..1
    if rounded and not maskable:
        r = 0.2
        dx = max(r - x, 0, x - (1 - r))
        dy = max(r - y, 0, y - (1 - r))
        if dx * dx + dy * dy > r * r:
            return None
    s = 0.8 if maskable else 1.0  # keep content in the safe zone for maskable icons
    u = (x - 0.5) / s + 0.5
    v = (y - 0.5) / s + 0.5
    col = BG
    if inside_triangle(u, v, (0.08, 0.78), (0.38, 0.34), (0.68, 0.78)):
        col = MOUNTAIN_BACK
    if inside_triangle(u, v, (0.3, 0.78), (0.62, 0.2), (0.94, 0.78)):
        col = MOUNTAIN
        if inside_triangle(u, v, (0.53, 0.36), (0.62, 0.2), (0.71, 0.36)):
            col = SNOW
    if v > 0.74:
        col = BG
    d = track_dist(u, v)
    if d < 0.026:
        col = TRACK
    return col


def render(size, rounded=True, maskable=False, ss=3):
    px = []
    for y in range(size):
        for x in range(size):
            acc = [0, 0, 0, 0]
            for sy in range(ss):
                for sx in range(ss):
                    c = color_at((x + (sx + 0.5) / ss) / size, (y + (sy + 0.5) / ss) / size, rounded, maskable)
                    if c is not None:
                        acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2]; acc[3] += 255
            n = ss * ss
            a = acc[3] / n
            if a:
                px += [round(acc[0] / (acc[3] / 255)), round(acc[1] / (acc[3] / 255)), round(acc[2] / (acc[3] / 255)), round(a)]
            else:
                px += [0, 0, 0, 0]
    return px


def main():
    out = Path(sys.argv[1] if len(sys.argv) > 1 else 'web/public/icons')
    out.mkdir(parents=True, exist_ok=True)
    png(out / 'icon-192.png', 192, 192, render(192))
    png(out / 'icon-512.png', 512, 512, render(512, ss=2))
    png(out / 'icon-512-maskable.png', 512, 512, render(512, rounded=False, maskable=True, ss=2))
    # iOS applies its own rounding: use a full-bleed square
    png(out / 'apple-touch-icon.png', 180, 180, render(180, rounded=False))
    print('icons written to', out)


if __name__ == '__main__':
    main()
