"""Draws the app icon: a knobbly tyre and a B pressed into dirt. Usage: python tools/icon.py <Anton font file>
Needs numpy, pillow and opencv. Writes to web/public/."""
import math
import os
import sys
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'web', 'public')
N = 1024
rng = np.random.default_rng(11)
step = lambda a, b, v: (lambda t: t * t * (3 - 2 * t))(np.clip((v - a) / (b - a), 0, 1))
blur = lambda a, r: cv2.GaussianBlur(a, (0, 0), r)


def noise(cells, octaves=5):
    out, weight = np.zeros((N, N), np.float32), 0.5
    for _ in range(octaves):
        out += cv2.resize(rng.random((cells, cells), np.float32) - 0.5, (N, N), interpolation=cv2.INTER_CUBIC) * weight * 2
        cells, weight = cells * 2, weight * 0.55
    return out


ROUGH, FINE, TONE = noise(5), noise(40, 4), noise(7)
stones = np.zeros((N, N), np.float32)
yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
for _ in range(150):
    r, cx, cy, s = 6 + rng.random() ** 3 * 34, *rng.random(2) * N, 0.7 + rng.random() * 0.6
    d = 1 - ((xx - cx) ** 2 * s + (yy - cy) ** 2 / s) / r ** 2
    stones = np.maximum(stones, np.sqrt(np.clip(d, 0, 1)) * r)


def draw(size):
    """`size` is the tyre's outer radius as a share of the icon's width."""
    big, c, R = 2, N, size * N * 2
    tyre, letter = (Image.new('L', (N * big, N * big)) for _ in range(2))
    d = ImageDraw.Draw(tyre)
    ring = lambda r, v: d.ellipse((c - r, c - r, c + r, c + r), fill=v)
    knobs = 26
    for i in range(knobs):
        a, half = i / knobs * math.tau, 0.58 / knobs * math.tau / 2
        at = lambda r, t: (c + math.cos(t) * r, c + math.sin(t) * r)
        d.polygon([at(R * 0.8, a - half * 1.15), at(R * (1 if i % 2 else 0.97), a - half), at(R * (1 if i % 2 else 0.97), a + half), at(R * 0.8, a + half * 1.15)], fill=255)
    ring(R * 0.915, 255)
    ring(R * 0.735, 0)
    ring(R * 0.7, 255)  # rim
    ring(R * 0.665, 0)
    font = ImageFont.truetype(sys.argv[1], int(R * 1.16))
    ImageDraw.Draw(letter).text((c, c), 'B', font=font, fill=255, anchor='mm')
    box = letter.getbbox()  # centre the shape itself, not the font's line
    letter = Image.fromarray(np.roll(np.array(letter), (c - (box[1] + box[3]) // 2, c - (box[0] + box[2]) // 2), (0, 1)))
    tyre, letter = (np.array(m.resize((N, N), Image.LANCZOS), np.float32) / 255 for m in (tyre, letter))
    ink = np.maximum(tyre, letter)
    press, halo = blur(ink, 4), blur(ink, 20)
    calm = 1 - np.clip(halo * 2.5, 0, 1)
    high = (ROUGH * 60 + FINE * 15) * (1 - 0.75 * press) + np.minimum(stones, 22) * calm + halo * 10 - press * 26
    high = blur(high, 1.6)
    gy, gx = np.gradient(high)
    n = 1 / np.sqrt(gx ** 2 + gy ** 2 + 1)
    light = np.clip((gx * 0.45 + gy * 0.68 + 0.62) * n, 0, None)[..., None]
    tone, rock = (TONE + 0.5)[..., None], (step(4, 12, stones) * calm)[..., None]
    rgb = np.array([66, 44, 28]) + tone * np.array([46, 31, 21])
    rgb = (rgb + (np.array([120, 105, 92]) - rgb) * rock * 0.6) * (0.32 + light)
    face = 0.62 + light * 0.52
    grime = (1 - 0.35 * step(0.18, 0.5, FINE))[..., None]
    for mask, color in ((tyre, (255, 106, 19)), (letter, (252, 232, 200))):
        cover = step(0.35, 0.65, mask)[..., None] * grime
        rgb += (np.array(color) * face - rgb) * cover
    return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))


os.makedirs(OUT, exist_ok=True)
icon, safe = draw(0.45), draw(0.375)  # phones may crop the second one to a circle
corner = Image.new('L', (N * 2, N * 2))
ImageDraw.Draw(corner).rounded_rectangle((0, 0, N * 2 - 1, N * 2 - 1), N * 0.44, fill=255)
rounded = icon.convert('RGBA')
rounded.putalpha(corner.resize((N, N), Image.LANCZOS))
for name, image, px in (('icon-512', rounded, 512), ('icon-192', rounded, 192), ('favicon-48', rounded, 48), ('icon-maskable-512', safe, 512), ('apple-touch-icon', icon, 180)):
    image.resize((px, px), Image.LANCZOS).save(f'{OUT}/{name}.png', optimize=True)
