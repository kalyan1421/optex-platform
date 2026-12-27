#!/usr/bin/env python3
"""Cut the shop's product photos out of their white background.

Reads  apps/web/public/products/<slug>/{front,angle}.webp
Writes apps/mobile/assets/branding/cut_<slug>_{front,angle}.webp
and the same for the sample products in public/seed (cut_seed_<name>.webp).

The white backdrop, the lenses, the soft shadow under the frame and the print
on the demo lenses become transparent. Run from apps/mobile with OpenCV:

    python3 tool/make_product_cutouts.py [preview.png]
"""
import pathlib
import sys

import cv2
import numpy as np

SRC = pathlib.Path('../web/public/products')
SEED = pathlib.Path('../web/public/seed')
OUT = pathlib.Path('assets/branding')
SIZE = 800  # drawn at most full width; keeps the app small


# Rims too pale to tell from a shadow.
LIGHT = ('inmater-2707', 'rhythm-blu-block', 'blue-clear-gradient', 'brown-clear-gradient',
         'giraffe', 'cyanide-7937')


def reach(mask, px, above=False):
    """Where [mask] is set within [px] pixels below, or above."""
    k = np.zeros((2 * px + 1, 1), np.uint8)
    if above:
        k[:px] = 1
    else:
        k[px + 1:] = 1
    return cv2.dilate(mask, k) > 0


def cut(path, view, light, tinted=False):
    img = cv2.resize(cv2.imread(str(path)), (1200, 1200), interpolation=cv2.INTER_CUBIC)
    paper = img[[3, 3, -4, -4], [3, -4, 3, -4]].min()
    img = img.astype(np.float32)
    if paper < 250:  # a grey studio backdrop: bring it up to white
        lit = cv2.morphologyEx(cv2.resize(img, (300, 300)), cv2.MORPH_CLOSE, np.ones((41, 41)))
        lit = cv2.resize(cv2.GaussianBlur(lit, (0, 0), 12), (1200, 1200))
        img = np.clip(img / lit * 258, 0, 255)
    dark = (255 - img).max(axis=2) / 255  # 0 on white, 1 on a full colour
    sat = img.max(axis=2) - img.min(axis=2)
    grey = cv2.GaussianBlur(img, (0, 0), 1).mean(axis=2)
    slope = np.hypot(cv2.Sobel(grey, cv2.CV_32F, 1, 0), cv2.Sobel(grey, cv2.CV_32F, 0, 1)) / 8

    # Backdrop: plain white, and the soft grey shadow that touches it.
    white = dark < 0.03
    shade = white | ((dark < 0.42) & (sat < 14) & (slope < 5))
    _, lab, st, _ = cv2.connectedComponentsWithStats(white.astype(np.uint8), connectivity=4)
    big = np.isin(lab, [i for i in range(1, len(st)) if st[i][4] > 400])
    if tinted:  # sunglasses: the lenses are part of the picture
        big = white & (lab == lab[0, 0])
    _, lab = cv2.connectedComponents((shade | big).astype(np.uint8), connectivity=4)
    ids = np.unique(lab[big])
    back = np.isin(lab, ids[ids > 0])

    # What is left: the frame, and specks and print, which do not touch it.
    solid = (~back).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(
        cv2.morphologyEx(solid, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8)), connectivity=8)
    largest = st[1:, 4].max()
    keep = np.isin(lab, [i for i in range(1, n) if st[i][4] > largest * 0.06])
    solid = (solid & keep).astype(np.uint8)

    # Right under a solid rim or arm tip the shadow is too dark and sharp to be
    # backdrop. It is grey, with the frame just above it and nothing below it.
    # It becomes a faint shadow instead of a pale line. A clear or silver rim
    # looks the same to this test, so there only the space beside it is cleaned.
    h, w = dark.shape
    strong = ((dark > 0.55) | (sat > 24)).astype(np.uint8)
    faint = (solid > 0) & (strong == 0) & (sat < 18)
    rim = faint & reach(strong, 28, above=True) & ~reach(strong, 130)
    tip = faint & reach(strong, 24, above=True) & ~reach(strong, 9)
    x, y = np.arange(w)[None, :] / w, np.arange(h)[:, None] / h
    if view == 'front':  # where the folded arms end, seen through the lenses
        tip &= (np.abs(np.abs(x - 0.5) - 0.225) < 0.105) & (y < 0.565)
    else:
        tip &= (x > 0.88) | (x > 0.45) & (y < 0.44)
    if tinted:
        tip &= False
        rim &= y > 0.63
    under = tip if light else rim | tip
    under = cv2.medianBlur(under.astype(np.uint8), 5) > 0
    solid[under] = 0
    n, lab, st, _ = cv2.connectedComponentsWithStats(solid, connectivity=8)
    specks = np.isin(lab, [i for i in range(1, n) if st[i][4] < 260])
    solid[specks] = 0
    under |= specks

    # Soft edge: the outer ring keeps the photo's own blend with white.
    inner = cv2.erode(solid, np.ones((3, 3), np.uint8))
    ring = cv2.dilate(solid, np.ones((3, 3), np.uint8)) - inner
    near = cv2.dilate(dark * inner, np.ones((5, 5), np.uint8))
    edge = np.clip(dark / np.maximum(near, 0.15), 0, 1)
    alpha = np.where(inner > 0, 1.0, np.where(ring > 0, edge, 0.0))
    alpha = np.where(under, dark * 0.5, alpha)
    a = np.maximum(alpha, 0.05)[..., None]
    rgb = np.where(alpha[..., None] < 1, np.clip((img - 255 * (1 - a)) / a, 0, 255), img)

    rgb[under] = 0

    pre = np.dstack([rgb * alpha[..., None], alpha * 255])
    pre = cv2.resize(pre, (SIZE, SIZE), interpolation=cv2.INTER_AREA)
    al = pre[..., 3:] / 255
    rgb = np.where(al > 0.004, pre[..., :3] / np.maximum(al, 0.004), 0)
    return np.dstack([np.clip(rgb, 0, 255), pre[..., 3]]).round().astype(np.uint8)


def main():
    sheet = []
    for folder in sorted(p for p in SRC.iterdir() if p.is_dir()):
        for view in ('front', 'angle'):
            out = cut(folder / f'{view}.webp', view, any(k in folder.name for k in LIGHT))
            cv2.imwrite(str(OUT / f'cut_{folder.name}_{view}.webp'), out,
                        [cv2.IMWRITE_WEBP_QUALITY, 86])
            sheet.append(out[170:630])
    for photo in sorted(SEED.glob('*.png')):
        out = cut(photo, 'front', photo.stem == 'classic_aviator', photo.stem == 'retro_round')
        cv2.imwrite(str(OUT / f'cut_seed_{photo.stem}.webp'), out, [cv2.IMWRITE_WEBP_QUALITY, 86])
        sheet += [out[170:630]] * 2
    if len(sys.argv) > 1:
        def on(im, bgr):
            a = im[..., 3:] / 255
            return im[..., :3] * a + np.array(bgr) * (1 - a)
        rows = [np.hstack([on(im, (123, 101, 101)) for im in sheet[i:i + 6]])
                for i in range(0, len(sheet), 6)]
        page = np.vstack(rows)
        cv2.imwrite(sys.argv[1], cv2.resize(page, None, fx=.42, fy=.42, interpolation=cv2.INTER_AREA))


if __name__ == '__main__':
    main()
