#!/usr/bin/env python3
"""
Yılan Arenası görselleri: simge (512), kapak (1200x630), varsayılan avatar (256) ve başarım rozetleri (128).
Hepsi kodla çizilir; dış görsel yok. Pillow gerekir. Yazı tipi: DejaVu Sans (sistemde varsa).
Kullanım: python3 tools/make-images.py
"""
import math
import os
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'game', 'assets')
SS = 3  # süper örnekleme


def font(size, bold=True):
    for p in ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf' if bold else '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
              '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf']:
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def hexrgb(h, a=255):
    h = h.lstrip('#')
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(len(a)))


def background(w, h, c1='#0d1b1a', c2='#0a1020', glow=(16, 185, 129)):
    img = Image.new('RGBA', (w, h))
    px = img.load()
    a = hexrgb(c1); b = hexrgb(c2)
    for y in range(h):
        for x in range(0, w):
            t = (x / w * 0.6 + y / h * 0.4)
            px[x, y] = lerp(a, b, t)
    g = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(g)
    r = int(min(w, h) * 0.55)
    d.ellipse([w * 0.62 - r, h * 0.5 - r, w * 0.62 + r, h * 0.5 + r], fill=glow + (70,))
    g = g.filter(ImageFilter.GaussianBlur(min(w, h) * 0.18))
    img.alpha_composite(g)
    # nokta ızgara
    d = ImageDraw.Draw(img)
    step = max(12, min(w, h) // 18)
    for y in range(step, h, step):
        for x in range(step, w, step):
            d.ellipse([x - 1.2 * SS / 3, y - 1.2 * SS / 3, x + 1.2 * SS / 3, y + 1.2 * SS / 3], fill=(148, 163, 184, 38))
    return img


def snake(img, pts, radius, c1, c2, eye=True, shadow=True):
    """pts: baştan kuyruğa noktalar."""
    d = ImageDraw.Draw(img)
    n = len(pts)
    if shadow:
        sh = Image.new('RGBA', img.size, (0, 0, 0, 0))
        sd = ImageDraw.Draw(sh)
        for k in range(n - 1, -1, -1):
            x, y = pts[k]
            r = radius * (1 - k / n * 0.45)
            sd.ellipse([x - r, y - r + radius * 0.25, x + r, y + r + radius * 0.25], fill=(0, 0, 0, 120))
        sh = sh.filter(ImageFilter.GaussianBlur(radius * 0.4))
        img.alpha_composite(sh)
        d = ImageDraw.Draw(img)
    A = hexrgb(c1); B = hexrgb(c2)
    for k in range(n - 1, -1, -1):
        x, y = pts[k]
        t = k / max(1, n - 1)
        r = radius * (1 - t * 0.45)
        col = lerp(A, B, t * 0.85 + ((k // 3) % 2) * 0.08)
        d.ellipse([x - r, y - r, x + r, y + r], fill=col)
    # sırt parıltısı (ayrı katmanda, yarı saydam)
    hl = Image.new('RGBA', img.size, (0, 0, 0, 0))
    hd = ImageDraw.Draw(hl)
    for k in range(0, n):
        x, y = pts[k]
        t = k / max(1, n - 1)
        r = radius * (1 - t * 0.45) * 0.22
        hd.ellipse([x - r - radius * 0.15, y - r - radius * 0.32, x + r - radius * 0.15, y + r - radius * 0.32], fill=(255, 255, 255, 34))
    img.alpha_composite(hl)
    d = ImageDraw.Draw(img)
    hx, hy = pts[0]
    nx, ny = pts[min(3, n - 1)]
    ang = math.atan2(hy - ny, hx - nx)
    r = radius * 1.15
    d.ellipse([hx - r, hy - r, hx + r, hy + r], fill=A)
    if eye:
        for side in (-1, 1):
            ex = hx + math.cos(ang) * radius * 0.3 + math.cos(ang + math.pi / 2) * side * radius * 0.5
            ey = hy + math.sin(ang) * radius * 0.3 + math.sin(ang + math.pi / 2) * side * radius * 0.5
            er = radius * 0.32
            d.ellipse([ex - er, ey - er, ex + er, ey + er], fill=(248, 250, 252, 255))
            pr = radius * 0.17
            px_ = ex + math.cos(ang) * radius * 0.1
            py_ = ey + math.sin(ang) * radius * 0.1
            d.ellipse([px_ - pr, py_ - pr, px_ + pr, py_ + pr], fill=(15, 23, 42, 255))


def orb(img, x, y, r, hue_rgb):
    g = Image.new('RGBA', img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(g)
    d.ellipse([x - r * 2.4, y - r * 2.4, x + r * 2.4, y + r * 2.4], fill=hue_rgb + (90,))
    g = g.filter(ImageFilter.GaussianBlur(r))
    img.alpha_composite(g)
    d = ImageDraw.Draw(img)
    d.ellipse([x - r, y - r, x + r, y + r], fill=hue_rgb + (255,))
    d.ellipse([x - r * 0.55, y - r * 0.6, x - r * 0.05, y - r * 0.1], fill=(255, 255, 255, 170))


def star(d, x, y, r, rot, fill):
    pts = []
    for k in range(10):
        a = rot + k * math.pi / 5 - math.pi / 2
        rr = r if k % 2 == 0 else r * 0.45
        pts.append((x + math.cos(a) * rr, y + math.sin(a) * rr))
    d.polygon(pts, fill=fill)


def wave_points(x0, y0, length, step, amp, freq, phase=0.0):
    return [(x0 - k * step, y0 + math.sin(k * freq + phase) * amp) for k in range(length)]


def rounded_mask(size, radius):
    m = Image.new('L', size, 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, size[0] - 1, size[1] - 1], radius=radius, fill=255)
    return m


def save(img, name, size):
    out = img.resize(size, Image.LANCZOS)
    path = os.path.join(ROOT, name)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    out.save(path, optimize=True)
    print('yazıldı', name, size)


def make_icon():
    S = 512 * SS
    img = background(S, S)
    # S biçiminde kıvrılan yılan
    pts = []
    for k in range(70):
        t = k / 69
        a = 2.6 * math.pi * t
        x = S * 0.5 - math.cos(a * 0.9 + 0.5) * S * 0.25 * (1 - t * 0.3)
        y = S * 0.28 + t * S * 0.48
        pts.append((x, y))
    snake(img, pts, S * 0.075, '#34d399', '#0e7490')
    orb(img, S * 0.74, S * 0.22, S * 0.055, (244, 63, 94))
    img.putalpha(rounded_mask((S, S), int(S * 0.2)))
    save(img, 'icon.png', (512, 512))


def make_cover():
    W, H = 1200 * SS, 630 * SS
    img = background(W, H)
    d = ImageDraw.Draw(img)
    # arena çerçevesi ve duvarlar
    cell = 30 * SS
    for (x, y, w, h) in [(31, 9, 2, 3), (37, 2, 2, 2), (36, 17, 3, 1), (27, 1, 1, 2)]:
        for j in range(h):
            for i in range(w):
                px, py = x * cell, y * cell + j * cell
                d.rounded_rectangle([px + i * cell + 2 * SS, py + 2 * SS, px + (i + 1) * cell - 2 * SS, py + cell - 2 * SS], radius=7 * SS, fill=(51, 65, 85, 255))
    snake(img, wave_points(W * 0.98, H * 0.26, 34, 14 * SS, 30 * SS, 0.28, 2.0), 15 * SS, '#fb923c', '#dc2626')
    snake(img, wave_points(W * 0.86, H * 0.72, 46, 14 * SS, 40 * SS, 0.22, 0.4), 18 * SS, '#34d399', '#0ea5a4')
    snake(img, list(reversed(wave_points(W * 0.5, H * 0.9, 30, 14 * SS, 16 * SS, 0.3, 1.0))), 13 * SS, '#7dd3fc', '#2563eb')
    for (x, y, c) in [(0.93, 0.5, (244, 63, 94)), (0.6, 0.12, (167, 139, 250)), (0.95, 0.9, (52, 211, 153))]:
        orb(img, W * x, H * y, 11 * SS, c)
    d = ImageDraw.Draw(img)
    star(d, W * 0.7, H * 0.47, 20 * SS, 0.3, (253, 224, 71, 255))
    # başlık
    f1 = font(92 * SS); f2 = font(40 * SS, bold=False); f3 = font(26 * SS)
    d.text((70 * SS, 120 * SS), 'Yılan Arenası', font=f1, fill=(236, 253, 245, 255))
    d.text((74 * SS, 232 * SS), 'Snake Arena', font=f2, fill=(52, 211, 153, 255))
    tags = ['Çevrim içi · Online', 'Botlar · Bots', '15 seviye · levels']
    x = 74 * SS
    for tg in tags:
        tw = d.textlength(tg, font=f3)
        d.rounded_rectangle([x, 320 * SS, x + tw + 34 * SS, 370 * SS], radius=25 * SS, fill=(15, 23, 42, 220), outline=(52, 211, 153, 120), width=2 * SS)
        d.text((x + 17 * SS, 329 * SS), tg, font=f3, fill=(226, 232, 240, 255))
        x += tw + 50 * SS
    d.text((74 * SS, 450 * SS), 'CaYaGame', font=f3, fill=(148, 163, 184, 255))
    save(img.convert('RGB'), 'cover.png', (1200, 630))


def make_avatar():
    S = 256 * SS
    img = background(S, S, '#10231f', '#0b1220')
    pts = wave_points(S * 0.8, S * 0.55, 26, 13 * SS, 18 * SS, 0.35, 0.0)
    snake(img, pts, S * 0.085, '#34d399', '#0e7490')
    img.putalpha(rounded_mask((S, S), int(S * 0.22)))
    save(img, 'avatar.png', (256, 256))


ACH = {
    'first-food': ('#34d399', 'food'), 'classic-5': ('#60a5fa', 'flag5'), 'classic-15': ('#fbbf24', 'crown'), 'flawless': ('#f472b6', 'stars'),
    'long-50': ('#2dd4bf', 'snake'), 'long-100': ('#a78bfa', 'snakebig'), 'endless-1000': ('#818cf8', 'infinity'), 'daily-first': ('#fbbf24', 'cal'),
    'daily-streak-3': ('#fb923c', 'flame3'), 'daily-streak-7': ('#f43f5e', 'flame7'), 'arena-win': ('#22d3ee', 'trophy'), 'online-win': ('#34d399', 'globe'),
    'kills-10': ('#f87171', 'fang'), 'kills-50': ('#dc2626', 'fang2'), 'streak-3': ('#fde047', 'bolt3'), 'team-win': ('#93c5fd', 'team'),
    'power-all': ('#e879f9', 'powers'), 'gold-10': ('#facc15', 'coin'),
}


def make_badges():
    S = 128 * SS
    for aid, (col, glyph) in ACH.items():
        img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
        d = ImageDraw.Draw(img)
        C = hexrgb(col)
        d.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.24), fill=(15, 23, 42, 255))
        g = Image.new('RGBA', (S, S), (0, 0, 0, 0))
        ImageDraw.Draw(g).ellipse([S * 0.15, S * 0.15, S * 0.85, S * 0.85], fill=C[:3] + (90,))
        g = g.filter(ImageFilter.GaussianBlur(S * 0.12))
        img.alpha_composite(g)
        d = ImageDraw.Draw(img)
        d.rounded_rectangle([S * 0.04, S * 0.04, S * 0.96, S * 0.96], radius=int(S * 0.22), outline=C, width=int(S * 0.035))
        cx, cy = S / 2, S / 2
        u = S / 10
        fill = C
        white = (248, 250, 252, 255)
        if glyph in ('food',):
            orb(img, cx, cy, u * 2, C[:3]); d = ImageDraw.Draw(img)
        elif glyph in ('snake', 'snakebig'):
            snake(img, wave_points(cx + u * 2.9, cy, 18 if glyph == 'snake' else 22, u * (0.36 if glyph == 'snake' else 0.27), u * (0.9 if glyph == 'snake' else 1.4), 0.5), u * (0.62 if glyph == 'snake' else 0.72), col, '#0f766e', shadow=False)
        elif glyph == 'flag5':
            d.line([cx - u * 2, cy + u * 3, cx - u * 2, cy - u * 3], fill=white, width=int(u * 0.5))
            d.polygon([(cx - u * 2, cy - u * 3), (cx + u * 2.6, cy - u * 1.8), (cx - u * 2, cy - u * 0.4)], fill=fill)
            d.text((cx + u * 0.2, cy + u * 0.2), '5', font=font(int(u * 3.2)), fill=white)
        elif glyph == 'crown':
            d.polygon([(cx - u * 3, cy + u * 2), (cx - u * 3, cy - u * 1.5), (cx - u * 1.5, cy), (cx, cy - u * 2.6), (cx + u * 1.5, cy), (cx + u * 3, cy - u * 1.5), (cx + u * 3, cy + u * 2)], fill=fill)
            d.text((cx - u * 1.2, cy - u * 0.7), '15', font=font(int(u * 1.9)), fill=(15, 23, 42, 255))
        elif glyph == 'stars':
            for k, dx in enumerate((-2.4, 0, 2.4)):
                star(d, cx + dx * u, cy + (0.6 if k != 1 else -0.6) * u, u * 1.4, 0, fill)
        elif glyph == 'infinity':
            for side in (-1, 1):
                d.ellipse([cx + side * u * 1.5 - u * 1.6, cy - u * 1.3, cx + side * u * 1.5 + u * 1.6, cy + u * 1.3], outline=fill, width=int(u * 0.6))
        elif glyph == 'cal':
            d.rounded_rectangle([cx - u * 2.6, cy - u * 2.2, cx + u * 2.6, cy + u * 2.6], radius=int(u * 0.6), fill=white)
            d.rectangle([cx - u * 2.6, cy - u * 2.2, cx + u * 2.6, cy - u * 0.8], fill=fill)
            d.text((cx - u * 0.9, cy - u * 0.6), '1', font=font(int(u * 2.6)), fill=(15, 23, 42, 255))
        elif glyph.startswith('flame'):
            d.polygon([(cx, cy - u * 3.2), (cx + u * 2.2, cy), (cx + u * 1.8, cy + u * 2.4), (cx, cy + u * 3), (cx - u * 1.8, cy + u * 2.4), (cx - u * 2.2, cy)], fill=fill)
            d.text((cx - u * 0.75, cy - u * 0.6), glyph[-1], font=font(int(u * 2.6)), fill=white)
        elif glyph == 'trophy':
            d.rounded_rectangle([cx - u * 2, cy - u * 2.6, cx + u * 2, cy + u * 0.6], radius=int(u * 1.2), fill=fill)
            d.rectangle([cx - u * 0.5, cy + u * 0.6, cx + u * 0.5, cy + u * 2], fill=fill)
            d.rounded_rectangle([cx - u * 1.8, cy + u * 2, cx + u * 1.8, cy + u * 2.8], radius=int(u * 0.3), fill=fill)
            for side in (-1, 1):
                d.arc([cx + side * u * 2.6 - u * 1.2, cy - u * 2.2, cx + side * u * 2.6 + u * 1.2, cy - u * 0.2], 0, 360, fill=fill, width=int(u * 0.45))
        elif glyph == 'globe':
            d.ellipse([cx - u * 2.8, cy - u * 2.8, cx + u * 2.8, cy + u * 2.8], outline=fill, width=int(u * 0.45))
            d.ellipse([cx - u * 1.2, cy - u * 2.8, cx + u * 1.2, cy + u * 2.8], outline=fill, width=int(u * 0.35))
            d.line([cx - u * 2.8, cy, cx + u * 2.8, cy], fill=fill, width=int(u * 0.35))
        elif glyph in ('fang', 'fang2'):
            n = 1 if glyph == 'fang' else 2
            for k in range(n):
                ox = (k - (n - 1) / 2) * u * 2.4
                d.polygon([(cx + ox - u * 1.1, cy - u * 2.4), (cx + ox + u * 1.1, cy - u * 2.4), (cx + ox, cy + u * 2.8)], fill=white)
                d.polygon([(cx + ox - u * 1.1, cy - u * 2.4), (cx + ox + u * 1.1, cy - u * 2.4), (cx + ox, cy - u * 0.6)], fill=fill)
        elif glyph == 'bolt3':
            for k, dx in enumerate((-2.2, 0, 2.2)):
                x = cx + dx * u
                d.polygon([(x + u * 0.5, cy - u * 2.8), (x - u * 1.1, cy + u * 0.2), (x, cy + u * 0.2), (x - u * 0.5, cy + u * 2.8), (x + u * 1.1, cy - u * 0.4), (x, cy - u * 0.4)], fill=fill)
        elif glyph == 'team':
            for side, c in ((-1, (252, 165, 165, 255)), (1, (147, 197, 253, 255))):
                x = cx + side * u * 1.4
                d.ellipse([x - u * 1, cy - u * 2.4, x + u * 1, cy - u * 0.4], fill=c)
                d.rounded_rectangle([x - u * 1.6, cy, x + u * 1.6, cy + u * 2.6], radius=int(u * 1), fill=c)
        elif glyph == 'powers':
            cols = ['#facc15', '#38bdf8', '#e2e8f0', '#f472b6', '#a3e635']
            for k, cc in enumerate(cols):
                a = k / 5 * math.pi * 2 - math.pi / 2
                x = cx + math.cos(a) * u * 2.2; y = cy + math.sin(a) * u * 2.2
                d.ellipse([x - u * 0.9, y - u * 0.9, x + u * 0.9, y + u * 0.9], fill=hexrgb(cc))
        elif glyph == 'coin':
            d.ellipse([cx - u * 2.8, cy - u * 2.8, cx + u * 2.8, cy + u * 2.8], fill=fill)
            d.ellipse([cx - u * 2.1, cy - u * 2.1, cx + u * 2.1, cy + u * 2.1], outline=(161, 98, 7, 255), width=int(u * 0.3))
            star(d, cx, cy, u * 1.5, 0, (161, 98, 7, 255))
        save(img, os.path.join('ach', aid + '.png'), (128, 128))


if __name__ == '__main__':
    make_icon()
    make_cover()
    make_avatar()
    make_badges()
