#!/usr/bin/env python3
"""Turn one colour image (e.g. from an image generator) into the three files the game
loads for a photo material: textures/NAME.jpg (colour, 1024), NAME_n.jpg (OpenGL normal
map, 1024) and NAME_r.jpg (greyscale roughness, 512). See js/textures.js, loadPhotos().

  python3 tools/texmaps.py ~/Downloads/brick.png brick
  python3 tools/texmaps.py raw.png checker --hp 6 --no-tile

What it does, in order:
  1. centre-crops to a square and resizes to 1024
  2. evens out large-scale lighting (--delight) so baked-in shading doesn't fight the game's lights
  3. makes it tile seamlessly (offset copy, cut in along the least visible path; skip
     with --no-tile if it already tiles or is a single face like crate)
  4. derives a height field from brightness, then the normal map from its slopes
  5. derives roughness (cavities rougher, raised faces smoother)
  6. if the material already exists, matches the old normal strength and roughness
     level/contrast so it looks the same in game, just with the new detail
  7. writes a 2x2 tiled preview (flat and lit) so you can check seams and relief

Needs numpy and Pillow.
"""
import argparse
import os
import sys
import tempfile

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
TEX_DIR = os.path.join(HERE, '..', 'textures')
SIZE, ROUGH_SIZE = 1024, 512


# ---------------------------------------------------------------- helpers
def blur(a, sigma):
    """Gaussian blur through the FFT, so it wraps around the edges like the tiled texture."""
    if sigma <= 0:
        return a
    h, w = a.shape[:2]
    fy, fx = np.fft.fftfreq(h)[:, None], np.fft.fftfreq(w)[None, :]
    k = np.exp(-2 * (np.pi * sigma) ** 2 * (fx ** 2 + fy ** 2))
    if a.ndim == 3:
        k = k[..., None]
        return np.real(np.fft.ifft2(np.fft.fft2(a, axes=(0, 1)) * k, axes=(0, 1)))
    return np.real(np.fft.ifft2(np.fft.fft2(a) * k))


def luma(rgb):
    return rgb[..., 0] * 0.2126 + rgb[..., 1] * 0.7152 + rgb[..., 2] * 0.0722


def zscore(a):
    return (a - a.mean()) / (a.std() + 1e-8)


def square(img):
    w, h = img.size
    s = min(w, h)
    return img.crop(((w - s) // 2, (h - s) // 2, (w - s) // 2 + s, (h - s) // 2 + s))


def cheapest_path(cost, lo, hi):
    """Top-to-bottom path through cost[:, lo:hi] (moving at most one column a row) with
    the least total cost, ending in the column it started in so it wraps vertically."""
    band = cost[:, lo:hi]
    n, w = band.shape
    best = None
    for start in np.linspace(0, w - 1, 8).astype(int):
        acc = np.full(w, np.inf); acc[start] = band[0, start]
        back = np.zeros((n, w), np.int8)
        for y in range(1, n):
            l, r = np.r_[np.inf, acc[:-1]], np.r_[acc[1:], np.inf]
            stack = np.stack([l, acc, r])
            k = stack.argmin(axis=0)
            back[y] = k - 1
            acc = stack[k, np.arange(w)] + band[y]
        if best is None or acc[start] < best[0]:
            path = np.empty(n, int); path[-1] = start
            for y in range(n - 1, 0, -1):
                path[y - 1] = path[y] + back[y, path[y]]
            best = (acc[start], path)
    return best[1] + lo


def tile_axis(a, margin):
    """Make `a` tile left-to-right. A copy shifted by half the width tiles perfectly at
    the edges but has its seam in the middle; keep the copy near the edges and the
    original in the middle, switching over along the paths where they differ least."""
    n = a.shape[1]
    b = np.roll(a, n // 2, axis=1)
    cost = ((a - b) ** 2).sum(axis=-1)
    m, pad = int(n * margin), 6
    left, right = cheapest_path(cost, pad, m), cheapest_path(cost, n - m, n - pad)
    x = np.arange(n)[None, :]
    keep = ((x >= left[:, None]) & (x < right[:, None])).astype(np.float64)
    keep = np.clip(blur(keep, 1.5), 0, 1)[..., None]  # 2-3 px feather across the cut
    return a * keep + b * (1 - keep)


def repeats(img):
    """Image generators asked for 'seamless' often paint a 2x2 grid of near-copies.
    Returns how strongly the image matches itself shifted by half its width / height."""
    L = np.asarray(img.convert('L').resize((512, 512), Image.BILINEAR), np.float64)
    z = L - L.mean()
    F = np.fft.fft2(z)
    ac = np.real(np.fft.ifft2(F * np.conj(F)))
    ac /= ac[0, 0]
    return ac[0, 256], ac[256, 0]


def seam_ratio(a):
    """How much the colour jumps across the wrap-around edges compared with an average
    step between neighbouring pixels. About 1 means it already tiles."""
    inner = (np.abs(np.diff(a, axis=1)).mean() + np.abs(np.diff(a, axis=0)).mean()) / 2
    edge = (np.abs(a[:, 0] - a[:, -1]).mean() + np.abs(a[0] - a[-1]).mean()) / 2
    return edge / max(inner, 1e-6)


def make_tileable(a, margin):
    a = tile_axis(a, margin)
    return tile_axis(a.transpose(1, 0, 2), margin).transpose(1, 0, 2)


def normals(h, strength):
    """OpenGL convention (green = up), same maths as normalFromHeight() in js/textures.js."""
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5
    nx, ny = -dx * strength, dy * strength
    inv = 1 / np.sqrt(nx * nx + ny * ny + 1)
    return np.stack([nx * inv, ny * inv, inv], axis=-1)


def tilt(n):
    return np.hypot(n[..., 0], n[..., 1]).mean()


def strength_for(h, target):
    lo, hi = 0.0, 1.0
    while tilt(normals(h, hi)) < target and hi < 1e6:
        hi *= 2
    for _ in range(30):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if tilt(normals(h, mid)) < target else (lo, mid)
    return (lo + hi) / 2


def load_existing(name):
    """Stats of the material being replaced, or None."""
    n_path, r_path = os.path.join(TEX_DIR, name + '_n.jpg'), os.path.join(TEX_DIR, name + '_r.jpg')
    if not (os.path.exists(n_path) and os.path.exists(r_path)):
        return None
    n = np.asarray(Image.open(n_path).convert('RGB'), np.float64) / 255 * 2 - 1
    r = np.asarray(Image.open(r_path).convert('L'), np.float64) / 255
    return {'tilt': tilt(n), 'rmean': r.mean(), 'rsd': r.std()}


def save(a, path, mode='RGB', size=SIZE, quality=90):
    img = Image.fromarray(np.clip(a * 255 + 0.5, 0, 255).astype(np.uint8), mode)
    if img.size[0] != size:
        img = img.resize((size, size), Image.LANCZOS)
    img.save(path, quality=quality, optimize=True, progressive=True)


# ---------------------------------------------------------------- main
def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('input', help='colour image (png/jpg/webp, any size; square is best)')
    p.add_argument('name', help='material name, e.g. brick (writes textures/brick.jpg, _n, _r)')
    p.add_argument('--out', default=TEX_DIR, help='output folder (default: the game\'s textures/)')
    p.add_argument('--no-tile', action='store_true', help='skip the seam blend (image already tiles, or is a single face like crate)')
    p.add_argument('--force-tile', action='store_true', help='cut seams in even if the edges already seem to match')
    p.add_argument('--margin', type=float, default=0.2, help='how far in from each edge the seam cut may wander, as a fraction of the image (default 0.2)')
    p.add_argument('--delight', type=float, default=0.7, help='0..1, how much large-scale lighting to even out (default 0.7)')
    p.add_argument('--hp', type=float, default=64, help='largest feature size in px that counts as relief; smaller ignores big colour areas (default 64; try 6-12 for checker)')
    p.add_argument('--soften', type=float, default=1.0, help='blur the height by this many px before taking slopes, to hide pixel noise (default 1)')
    p.add_argument('--invert-height', action='store_true', help='treat dark as raised (e.g. dark tiles on pale mortar)')
    p.add_argument('--tilt', type=float, help='normal strength as mean tilt, 0.01 (flat) .. 0.5 (deep). Default: match the old map, else 0.2')
    p.add_argument('--rough-mean', type=float, help='mean roughness 0..1. Default: match the old map, else 0.75')
    p.add_argument('--rough-sd', type=float, help='roughness contrast. Default: match the old map, else 0.06')
    p.add_argument('--invert-rough', action='store_true', help='raised parts rougher instead of cavities')
    p.add_argument('--keep-repeats', action='store_true', help='use the whole image even if it is a 2x2 grid of copies (by default one quadrant is kept)')
    p.add_argument('--match-colour', action='store_true', help='scale the colour so its average matches the texture being replaced (keeps the game\'s tints right)')
    p.add_argument('--preview', help='preview image path (default: system temp folder)')
    a = p.parse_args()

    old = load_existing(a.name)
    tgt_tilt = a.tilt if a.tilt is not None else (old['tilt'] if old else 0.2)
    rmean = a.rough_mean if a.rough_mean is not None else (old['rmean'] if old else 0.75)
    rsd = a.rough_sd if a.rough_sd is not None else (old['rsd'] if old else 0.06)

    img = square(Image.open(a.input).convert('RGB'))
    rx, ry = repeats(img)
    # only when it repeats both ways: a one-way repeat (e.g. wood copied top to bottom)
    # just tiles twice along that axis, and cropping would throw away unique detail
    if min(rx, ry) > 0.3 and not a.keep_repeats:
        s = img.size[0] // 2
        quad = img.crop((0, 0, s, s))
        # the copies are rarely exact, so the quadrant only helps if it tiles on its own
        if seam_ratio(np.asarray(quad, np.float64)) < 1.6:
            img = quad
            print(f'image repeats itself (match {rx:.2f} across, {ry:.2f} down): using the top-left quadrant ({s}px)')
            if s < SIZE:
                print(f'  note: that is smaller than {SIZE}px, so it gets upscaled; a larger source would be sharper')
        else:
            print(f'image repeats itself (match {rx:.2f} across, {ry:.2f} down), but one copy does not tile on its own: using the whole image')
    img = img.resize((SIZE, SIZE), Image.LANCZOS)
    rgb = (np.asarray(img, np.float64) / 255) ** 2.2  # work in linear light

    if a.delight > 0:
        L = luma(rgb)
        low = blur(L, SIZE / 8)
        gain = (low.mean() / np.maximum(low, 1e-4)) ** a.delight
        rgb = np.clip(rgb * gain[..., None], 0, 1)
    if not a.no_tile:
        sr = seam_ratio(rgb ** (1 / 2.2))  # judge it as displayed, not in linear light
        if sr < 1.6 and not a.force_tile:
            print(f'  already tiles (edge jump {sr:.2f}x a normal pixel step): leaving the edges alone')
        else:
            rgb = make_tileable(rgb, a.margin)
            print(f'  seams cut in (edge jump was {sr:.2f}x a normal pixel step, now {seam_ratio(rgb ** (1 / 2.2)):.2f}x)')
    if a.match_colour:
        old_c = os.path.join(TEX_DIR, a.name + '.jpg')
        if os.path.exists(old_c):
            ref = (np.asarray(Image.open(old_c).convert('RGB'), np.float64) / 255) ** 2.2
            gain = ref.reshape(-1, 3).mean(0) / np.maximum(rgb.reshape(-1, 3).mean(0), 1e-4)
            rgb = np.clip(rgb * gain, 0, 1)
            print(f'  colour scaled by {np.round(gain, 2).tolist()} (linear RGB) to match the old {a.name}.jpg')
        else:
            print(f'  --match-colour: no old {a.name}.jpg to match, colour left as is')

    L = luma(rgb) ** (1 / 2.2)
    h = blur(L, a.soften) - blur(L, a.hp)
    if a.invert_height:
        h = -h
    s = strength_for(h, tgt_tilt)
    nrm = normals(h, s)

    r = zscore(h) * (1 if a.invert_rough else -1) * 0.7 + zscore(blur(L, 1)) * -0.3
    rough = np.clip(rmean + zscore(r) * rsd, 0, 1)

    os.makedirs(a.out, exist_ok=True)
    base = os.path.join(a.out, a.name)
    save(rgb ** (1 / 2.2), base + '.jpg', quality=82)
    save(nrm * 0.5 + 0.5, base + '_n.jpg', quality=86)
    save(rough, base + '_r.jpg', 'L', ROUGH_SIZE, quality=85)

    # preview: 2x2 tiles, flat colour on the left, lit from the top left on the right
    light = np.array([-0.5, 0.5, 0.7]); light /= np.linalg.norm(light)
    lit = np.clip(nrm @ light, 0, 1) * 0.85 + 0.15
    shaded = (rgb * lit[..., None]) ** (1 / 2.2)
    tile2 = lambda x: np.tile(x, (2, 2, 1))
    prev = np.concatenate([tile2(rgb ** (1 / 2.2)), tile2(shaded)], axis=1)
    pv = a.preview or os.path.join(tempfile.gettempdir(), f'texmaps_{a.name}_preview.jpg')
    Image.fromarray(np.clip(prev * 255, 0, 255).astype(np.uint8)).resize((2048, 1024), Image.LANCZOS).save(pv, quality=85)

    src = 'matched to old map' if old else 'defaults'
    print(f'wrote {base}.jpg, {a.name}_n.jpg, {a.name}_r.jpg')
    print(f'  normal tilt {tilt(nrm):.3f} (target {tgt_tilt:.3f}, {src if a.tilt is None else "--tilt"})')
    print(f'  roughness mean {rough.mean():.2f} sd {rough.std():.2f}')
    print(f'  preview {pv}')
    if not old:
        print(f'  new material: add {a.name!r} to PHOTOS in js/textures.js (and credit it in textures/CREDITS.md)')


if __name__ == '__main__':
    sys.exit(main())
