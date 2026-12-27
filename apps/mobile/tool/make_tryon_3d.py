#!/usr/bin/env python3
"""Builds the parts of the app's 3D try-on from the shop's own frame photos.

    python3 apps/mobile/tool/make_tryon_3d.py [--sizes products.json] [--debug DIR]

For each apps/web/public/products/<slug>/ it reads front.webp (front view on
white) and angle.webp (three-quarter view) and writes to
apps/mobile/assets/branding/ (a folder pubspec.yaml already bundles):

  tryon_<slug>.webp       the frame front alone. Arms folded behind the lenses, the
                    maker's print on the demo lenses and the photo's shadow
                    are gone; both lenses are clear.
  tryon_<slug>_arm.webp   the near arm of the angled photo, straightened: hinge at
                    the left, ear at the right.
  tryon_frames.json       lens outlines, hinge height and width in millimetres.

--sizes takes the API's product list; "Size 52[]18-140" in a description gives
lens and bridge width, so the frame is drawn at its real size. Without one the
width is DEFAULT_MM. Needs numpy and opencv-python.
"""
import argparse
import json
import re
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[3]
PRODUCTS = ROOT / 'apps/web/public/products'
OUT = ROOT / 'apps/mobile/assets/branding'
OUT_WIDTH = 800
DEFAULT_MM = 138.0
LO, HI = 10, 70  # ink below LO is background, above HI is solid frame


def ink_of(img):
    return 255 - img.min(axis=2).astype(np.int16)


def cut_alpha(img):
    """White background to alpha, with the white taken back out of the colour."""
    t = np.clip((ink_of(img) - LO) / (HI - LO), 0, 1)
    a = (t * t * (3 - 2 * t)).astype(np.float32)
    c = img.astype(np.float32)
    s = np.maximum(a, 1e-3)[..., None]
    return np.clip((c - (1 - s) * 255) / s, 0, 255), a


def clean_edge(img, colour, alpha, near):
    """At an outline a pixel is part frame, part white paper. Its share of frame
    is its ink against the strongest ink beside it, which leaves no pale rim."""
    ink = ink_of(img).astype(np.float32)
    ref = cv2.dilate(ink, np.ones((5, 5), np.uint8))
    a = np.clip(ink / np.maximum(ref * .92, 30), 0, 1)
    c = img.astype(np.float32)
    s = np.maximum(a, .05)[..., None]
    fixed = np.clip((c - (1 - s) * 255) / s, 0, 255)
    paper = cv2.dilate(((ink < LO + 6) & near).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    return np.where(paper[..., None], fixed, colour), np.where(paper, a * (alpha > 0), alpha)


def lens_hull(ink, seed, box):
    """The clear opening around `seed`: what white can reach, made convex, so
    the arm and the print that stick into it are inside too."""
    x0, y0, x1, y1 = box
    best = None
    for limit in (12, 16, 22, 30, 40, 55):
        free = (ink <= limit).astype(np.uint8)
        free = cv2.erode(free, np.ones((3, 3), np.uint8))
        _, labels, stats, _ = cv2.connectedComponentsWithStats(free, connectivity=4)
        r = 25
        patch = labels[seed[1] - r:seed[1] + r, seed[0] - r:seed[0] + r]
        ids = [i for i in np.unique(patch) if i]
        if not ids:
            continue
        i = max(ids, key=lambda k: (patch == k).sum())
        x, y, w, h, area = stats[i]
        if x <= x0 or y <= y0 or x + w >= x1 or y + h >= y1 or w > (x1 - x0) * .55:
            continue  # leaked out through the rim
        if best is None or area > best[0]:
            best = (area, labels == i)
    if best is None:
        return None
    ys, xs = np.nonzero(best[1])
    hull = cv2.convexHull(np.stack([xs, ys], 1).astype(np.int32))
    m = np.zeros(ink.shape, np.uint8)
    cv2.fillPoly(m, [hull], 1)
    return cv2.dilate(m, np.ones((3, 3), np.uint8))


def reach(solid, x, start, step, box):
    """The last solid row met going up or down from `start` without a gap."""
    y, gap, last = start, 0, start
    while box[1] <= y <= box[3] and gap < 7:
        if solid[y, x]:
            last, gap = y, 0
        else:
            gap += 1
        y += step
    return last


def without_bumps(rows, width):
    """The top edge of the frame, with the arms that poke out above it taken
    off. They show as a sudden step; a frame's own corners are gradual."""
    rows = rows.astype(np.float32)
    if np.abs(rows[4:] - rows[:-4]).max() < 13:
        return rows
    k = np.ones((1, width), np.uint8)
    pad = np.pad(rows, width, mode='constant', constant_values=rows.max())[None]
    flat = cv2.erode(cv2.dilate(pad, k), k)[0, width:-width]
    return np.where(flat - rows > 5, flat, rows)


def front(img):
    ink = ink_of(img)
    ys, xs = np.nonzero(ink > 25)
    box = (xs.min(), ys.min(), xs.max(), ys.max())
    cw, ch = box[2] - box[0], box[3] - box[1]
    lenses = []
    for fx in (.25, .75):
        for fy in (.62, .5, .72, .42):
            m = lens_hull(ink, (int(box[0] + cw * fx), int(box[1] + ch * fy)), box)
            if m is not None and m.sum() > cw * ch * .12:
                lenses.append(m)
                break
    if len(lenses) != 2:
        return None
    colour, alpha = cut_alpha(img)
    keep = np.zeros(ink.shape, np.float32)
    solid = ink > 40
    spans = [np.nonzero(m.any(0))[0] for m in lenses]
    for side, (lens, xs) in enumerate(zip(lenses, spans)):
        n = len(xs)
        cols = np.arange(box[0], xs[-1] + 1) if side == 0 else np.arange(xs[0], box[2] + 1)
        near = np.clip(cols, xs[0] + 2, xs[-1] - 2)
        first = np.array([np.nonzero(lens[:, x])[0][0] for x in near])
        final = np.array([np.nonzero(lens[:, x])[0][-1] for x in near])
        # Beside the lens the search starts level with its upper corner.
        corner = int(np.nonzero(lens.any(1))[0][0] + ch * .1)
        up = np.array([reach(solid, x, f if xs[0] <= x <= xs[-1] else corner, -1, box) for x, f in zip(cols, first)])
        up = without_bumps(up, int(cw * .1))
        down = np.array([reach(solid, x, f if xs[0] <= x <= xs[-1] else corner, 1, box) for x, f in zip(cols, final)])
        # One odd column is a seam, not a shape.
        up, down = (cv2.medianBlur(v.astype(np.float32)[None], 5)[0] for v in (up, down))
        # Under the middle of a lens the rim is even; more is the shadow.
        mid = (cols > xs[0] + n * .2) & (cols < xs[-1] - n * .2)
        cap = np.median((down - final)[mid]) * 1.3 + 3
        down = np.where(mid, np.minimum(down, final + cap), down)
        # The rim ends where its ink drops by half; what follows is shadow.
        for i in np.nonzero((cols >= xs[0]) & (cols <= xs[-1]))[0]:
            run = ink[int(final[i]):int(down[i]) + 1, cols[i]]
            if len(run) > 3:
                down[i] = final[i] + np.nonzero(run >= np.percentile(run, 90) * .7)[0][-1] - 3
        for x, t, b in zip(cols, up, down):
            keep[max(0, int(t) - 2):int(b) + 3, x] = 1
    a, b = spans[0][-1] + 1, spans[1][0]
    keep[box[1]:box[3], a:b] = 1
    # A frame is the same on both sides: what one side lost, the other shows.
    c = spans[0][0] + spans[1][-1]
    flip = np.zeros_like(keep)
    cols = np.arange(max(0, c - keep.shape[1] + 1), min(keep.shape[1], c + 1))
    flip[:, cols] = keep[:, c - cols]
    keep = np.maximum(keep, flip)
    # Clear plastic can break a column's search: close the hairline gaps.
    keep = cv2.morphologyEx(keep, cv2.MORPH_CLOSE, np.ones((1, 25), np.uint8))
    keep = cv2.GaussianBlur(keep, (0, 0), .8)
    clear = np.clip(cv2.GaussianBlur(np.maximum(*lenses).astype(np.float32), (0, 0), 1.0), 0, 1)
    outside = np.maximum(*lenses) > 0
    outside |= cv2.erode((keep < .5).astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    colour, alpha = clean_edge(img, colour, alpha, outside | (ink < LO))
    out = alpha * keep * (1 - clear)
    return colour, out, lenses, alpha * keep * clear


def arm(img):
    """The near (right-hand) arm of the three-quarter photo as a strip."""
    # The arm is solid: its pale parts are metal, not background, so only the
    # outline is cut and the photo's own colours stay.
    _, alpha = cut_alpha(img)
    solid = alpha > .12
    ys, xs = np.nonzero(alpha > .3)
    x1 = xs.max()
    # Going left from the tip, the arm is one thin run; the front begins where
    # the column suddenly reaches far below it.
    runs = {}
    for x in range(x1, xs.min(), -1):
        col = np.nonzero(solid[:, x])[0]
        if len(col):
            runs[x] = (col[0], col[-1])
    cols = sorted(runs, reverse=True)
    w = xs.max() - xs.min()
    start = None
    for x in cols:
        if x1 - x > w * .1 and runs[x][1] - runs[x][0] > w * .16:
            start = x
            break
    if start is None:
        return None
    a = start + int(w * .015)
    # Leave the bent tip off: it goes behind the ear.
    b = x1 - int(w * .055)
    use = [x for x in range(a, b) if x in runs]
    top = np.poly1d(np.polyfit(use, [runs[x][0] for x in use], 3))
    bot = np.poly1d(np.polyfit(use, [runs[x][1] for x in use], 3))
    W, H = 320, 40
    u = np.linspace(use[0], use[-1], W, dtype=np.float32)
    t, d = top(u) - 1, bot(u) + 1
    mx = np.repeat(u[None], H, 0)
    my = (t[None] + (d - t)[None] * np.linspace(0, 1, H)[:, None]).astype(np.float32)
    rgb = cv2.remap(img.astype(np.float32), mx, my, cv2.INTER_LINEAR)
    v = np.arange(H)[:, None]
    al = np.repeat(np.clip(np.minimum(v, H - 1 - v) / 3, 0, 1), W, 1).astype(np.float32)
    # Rows that caught background at the edge take the colour just inside.
    for r in (3, 2, 1, 0):
        rgb[r], rgb[H - 1 - r] = rgb[r + 1], rgb[H - 2 - r]
    # Background the strip caught round a hinge: near-white, reaching an edge.
    pale = (ink_of(rgb.clip(0, 255).astype(np.uint8)) < 22).astype(np.uint8)
    _, lab = cv2.connectedComponents(pale, connectivity=4)
    edge = np.unique(np.r_[lab[0], lab[-1], lab[:, 0]])
    gone = np.isin(lab, edge[edge > 0]).astype(np.uint8)
    al *= 1 - cv2.GaussianBlur(cv2.dilate(gone, np.ones((3, 3), np.uint8)).astype(np.float32), (3, 3), 0)
    return np.dstack([rgb, al * 255]).clip(0, 255).astype(np.uint8)


def outline(mask, n=40):
    c = max(cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0], key=len)[:, 0].astype(float)
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(c, axis=0).T))]
    at = np.linspace(0, d[-1], n, endpoint=False)
    return np.stack([np.interp(at, d, c[:, 0]), np.interp(at, d, c[:, 1])], 1)


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--sizes')
    p.add_argument('--debug')
    args = p.parse_args()
    sizes = {}
    if args.sizes:
        d = json.loads(Path(args.sizes).read_text())
        for x in d.get('items') or d.get('data') or []:
            m = re.search(r'(\d\d)\s*\D{1,2}\s*(\d\d)(?:-(\d{3}))?', (x.get('description') or '').split('Size')[-1]) if 'Size' in (x.get('description') or '') else None
            if m:
                sizes[x['slug']] = (int(m[1]), int(m[2]))
    OUT.mkdir(parents=True, exist_ok=True)
    result, sheets = {}, []
    for f in sorted(PRODUCTS.glob('*/front.webp')):
        slug = f.parent.name
        got = front(cv2.imread(str(f)))
        if got is None:
            print('NO LENS  ', slug)
            continue
        colour, alpha, lenses, _ = got
        ys, xs = np.nonzero(alpha > .06)
        x0, x1, y0, y1 = xs.min() - 3, xs.max() + 4, ys.min() - 3, ys.max() + 4
        w, h = x1 - x0, y1 - y0
        out_h = round(h / w * OUT_WIDTH)
        pre = np.dstack([colour * alpha[..., None], alpha * 255])[y0:y1, x0:x1]
        pre = cv2.resize(pre, (OUT_WIDTH, out_h), interpolation=cv2.INTER_AREA)
        al = np.maximum(pre[..., 3:] / 255, 1e-3)
        rgba = np.dstack([pre[..., :3] / al, pre[..., 3]]).clip(0, 255).astype(np.uint8)
        cv2.imwrite(str(OUT / f'tryon_{slug}.webp'), rgba, [cv2.IMWRITE_WEBP_QUALITY, 88])
        spans = [np.nonzero(m.any(0))[0] for m in lenses]
        lens_px = np.mean([s[-1] - s[0] for s in spans])
        bridge_px = spans[1][0] - spans[0][-1]
        mm = DEFAULT_MM
        if slug in sizes:
            mm = w * sum(sizes[slug]) / (lens_px + bridge_px)
        polys = [[[round((q[0] - x0) / w, 4), round((q[1] - y0) / h, 4)] for q in outline(m)] for m in lenses]
        side = alpha[y0:y1, x1 - 14:x1 - 4]
        yy = np.nonzero(side.max(1) > .5)[0]
        hinge = [round(float(yy.min()) / h, 4), round(float(yy.max()) / h, 4)] if len(yy) else [.1, .3]
        strip = arm(cv2.imread(str(f.with_name('angle.webp')))) if f.with_name('angle.webp').exists() else None
        if strip is not None:
            cv2.imwrite(str(OUT / f'tryon_{slug}_arm.webp'), strip, [cv2.IMWRITE_WEBP_QUALITY, 88])
        result[slug] = dict(aspect=round(h / w, 4), widthMm=round(float(mm), 1), sized=slug in sizes,
                            hinge=hinge, arm=strip is not None, lenses=polys)
        print(f'{mm:6.1f} mm {"size" if slug in sizes else "    "} hinge {hinge} arm {strip is not None} {slug}')
        if args.debug:
            bg = np.full((230, 420, 3), (120, 160, 205), np.float32)
            s = cv2.resize(rgba, (400, round(400 * h / w)), interpolation=cv2.INTER_AREA).astype(np.float32)[:170]
            A = s[..., 3:] / 255
            bg[5:5 + len(s), 10:410] = s[..., :3] * A + bg[5:5 + len(s), 10:410] * (1 - A)
            if strip is not None:
                A = strip[..., 3:].astype(np.float32) / 255
                bg[185:225, 50:370] = strip[..., :3] * A + bg[185:225, 50:370] * (1 - A)
            for poly in polys:
                cv2.polylines(bg, [np.int32([[10 + q[0] * 400, 5 + q[1] * 400 * h / w] for q in poly])], True, (0, 0, 255), 1)
            cv2.putText(bg, str(len(sheets)), (3, 180), 0, .6, (0, 0, 0), 2)
            sheets.append(bg.astype(np.uint8))
    (OUT / 'tryon_frames.json').write_text(json.dumps(result, separators=(',', ':')) + '\n')
    if args.debug:
        while len(sheets) % 5:
            sheets.append(np.zeros_like(sheets[0]))
        cv2.imwrite(str(Path(args.debug) / 'tryon3d.png'), np.vstack([np.hstack(sheets[i:i + 5]) for i in range(0, len(sheets), 5)]))


if __name__ == '__main__':
    main()
