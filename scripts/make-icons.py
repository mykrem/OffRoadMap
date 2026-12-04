"""Generate the logo (SVG) and PWA icons (PNG) - pure Python, no dependencies.

The mark: one continuous thin line - a mountain ridge that flows into a
winding dirt track, ending in a location dot.

Usage: python scripts/make-icons.py web/public
"""
import math
import struct
import sys
import zlib
from pathlib import Path

BG_TOP = (24, 36, 29)
BG_BOTTOM = (8, 13, 10)
LINE = (255, 122, 26)
STROKE = 20  # in 512 units

# One path, 512x512 design space. Absolute M / L / C commands only.
PATH = (
    'M 84 300 L 172 206 L 214 250 L 300 148 L 428 300 '
    'C 446 322 424 338 384 340 '
    'L 196 352 '
    'C 150 355 146 392 196 396 '
    'L 352 404'
)
DOT = (392, 406, 17)  # optional end dot (x, y, r); r=0 disables


def parse(path):
    toks = path.replace(',', ' ').split()
    pts, polys, i, cmd = [], [], 0, None
    cur = (0.0, 0.0)
    while i < len(toks):
        if toks[i] in 'MLC':
            cmd = toks[i]
            i += 1
        if cmd == 'M':
            if len(pts) > 1:
                polys.append(pts)
            cur = (float(toks[i]), float(toks[i + 1]))
            pts = [cur]
            i += 2
        elif cmd == 'L':
            cur = (float(toks[i]), float(toks[i + 1]))
            pts.append(cur)
            i += 2
        elif cmd == 'C':
            c1 = (float(toks[i]), float(toks[i + 1]))
            c2 = (float(toks[i + 2]), float(toks[i + 3]))
            p = (float(toks[i + 4]), float(toks[i + 5]))
            for k in range(1, 33):
                t = k / 32
                mt = 1 - t
                pts.append((
                    mt ** 3 * cur[0] + 3 * mt * mt * t * c1[0] + 3 * mt * t * t * c2[0] + t ** 3 * p[0],
                    mt ** 3 * cur[1] + 3 * mt * mt * t * c1[1] + 3 * mt * t * t * c2[1] + t ** 3 * p[1],
                ))
            cur = p
            i += 6
    if len(pts) > 1:
        polys.append(pts)
    return polys


def png(path, w, h, px):
    raw = b''.join(b'\x00' + bytes(px[y * w * 4:(y + 1) * w * 4]) for y in range(h))

    def chunk(tag, data):
        c = struct.pack('>I', len(data)) + tag + data
        return c + struct.pack('>I', zlib.crc32(tag + data) & 0xFFFFFFFF)

    data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0))
    data += chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    Path(path).write_bytes(data)


def render(size, rounded, scale):
    """scale: how much of the canvas the 512 design occupies (maskable = smaller)."""
    k = size / 512 * scale
    off = size * (1 - scale) / 2
    polys = [[(x * k + off, y * k + off) for x, y in p] for p in parse(PATH)]
    half = STROKE * k / 2
    dist = [[1e9] * size for _ in range(size)]
    for poly in polys:
        for (ax, ay), (bx, by) in zip(poly, poly[1:]):
            x0, x1 = int(max(0, min(ax, bx) - half - 2)), int(min(size - 1, max(ax, bx) + half + 2))
            y0, y1 = int(max(0, min(ay, by) - half - 2)), int(min(size - 1, max(ay, by) + half + 2))
            dx, dy = bx - ax, by - ay
            ll = dx * dx + dy * dy or 1e-9
            for y in range(y0, y1 + 1):
                row = dist[y]
                py = y + 0.5
                for x in range(x0, x1 + 1):
                    px = x + 0.5
                    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / ll))
                    d = math.hypot(px - ax - t * dx, py - ay - t * dy)
                    if d < row[x]:
                        row[x] = d
    dot = None
    if DOT[2]:
        dot = (DOT[0] * k + off, DOT[1] * k + off, DOT[2] * k)
    out = []
    radius = size * 0.225
    for y in range(size):
        v = y / (size - 1)
        bg = [BG_TOP[i] * (1 - v) + BG_BOTTOM[i] * v for i in range(3)]
        for x in range(size):
            a_line = max(0.0, min(1.0, half - dist[y][x] + 0.5))
            if dot:
                dd = math.hypot(x + 0.5 - dot[0], y + 0.5 - dot[1])
                a_line = max(a_line, max(0.0, min(1.0, dot[2] - dd + 0.5)))
            col = [bg[i] * (1 - a_line) + LINE[i] * a_line for i in range(3)]
            alpha = 1.0
            if rounded:
                cx = max(radius - (x + 0.5), 0, (x + 0.5) - (size - radius))
                cy = max(radius - (y + 0.5), 0, (y + 0.5) - (size - radius))
                if cx or cy:
                    alpha = max(0.0, min(1.0, radius - math.hypot(cx, cy) + 0.5))
            out += [round(col[0]), round(col[1]), round(col[2]), round(alpha * 255)]
    return out


def svg(bg=True):
    hexc = lambda c: '#%02x%02x%02x' % c
    parts = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">']
    if bg:
        parts.append(
            f'<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">'
            f'<stop offset="0" stop-color="{hexc(BG_TOP)}"/><stop offset="1" stop-color="{hexc(BG_BOTTOM)}"/>'
            f'</linearGradient></defs><rect width="512" height="512" rx="115" fill="url(#g)"/>'
        )
    parts.append(
        f'<path d="{PATH}" fill="none" stroke="{hexc(LINE)}" stroke-width="{STROKE}" '
        f'stroke-linecap="round" stroke-linejoin="round"/>'
    )
    if DOT[2]:
        parts.append(f'<circle cx="{DOT[0]}" cy="{DOT[1]}" r="{DOT[2]}" fill="{hexc(LINE)}"/>')
    parts.append('</svg>\n')
    return ''.join(parts)


def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else 'web/public')
    icons = root / 'icons'
    icons.mkdir(parents=True, exist_ok=True)
    (root / 'logo.svg').write_text(svg(), encoding='utf-8')
    (icons / 'favicon.svg').write_text(svg(), encoding='utf-8')
    png(icons / 'icon-192.png', 192, 192, render(192, True, 1.0))
    png(icons / 'icon-512.png', 512, 512, render(512, True, 1.0))
    png(icons / 'icon-512-maskable.png', 512, 512, render(512, False, 0.8))
    # iOS rounds the corners itself: full-bleed square
    png(icons / 'apple-touch-icon.png', 180, 180, render(180, False, 1.0))
    print('logo + icons written to', root)


if __name__ == '__main__':
    main()
