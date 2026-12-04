# Cuts the icon sheets (brand/src/sheet_*.webp, white background, made in ChatGPT image gen)
# into transparent square icons: brand/icons/<name>.png (128 px: Reddit flair emoji size)
# and public/icons/<name>.webp (96 px, shipped with the game).
# Run: python3 tools/cut_icons.py
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SHEETS = {
    'flair': (4, 2, ['drop', 'streak', 'sponge', 'washer', 'sparkle', 'trophy', 'stopwatch', 'coin']),
    'garden': (4, 2, ['sprout', 'sunflower', 'tulip', 'tomato', 'watering_can', 'seed_packet', 'basket', 'garden_bed']),
    'ui': (4, 3, ['soap', 'rinse', 'blast', 'pressure', 'nozzle', 'gear', 'leaderboard', 'medals', 'overtime', 'car', 'dish', 'jobs']),
}


def knock_out_background(rgb: np.ndarray) -> np.ndarray:
    """Alpha: 0 for near-white pixels joined to the border, soft edge next to the outline."""
    h, w, _ = rgb.shape
    light = rgb.min(axis=2) > 200  # paper white and its anti-aliased fringe
    bg = np.zeros((h, w), bool)
    q = deque((y, x) for y in range(h) for x in (0, w - 1)) + deque((y, x) for x in range(w) for y in (0, h - 1))
    while q:
        y, x = q.popleft()
        if bg[y, x] or not light[y, x]:
            continue
        bg[y, x] = True
        if y > 0: q.append((y - 1, x))
        if y < h - 1: q.append((y + 1, x))
        if x > 0: q.append((y, x - 1))
        if x < w - 1: q.append((y, x + 1))
    alpha = np.full((h, w), 255, np.uint8)
    # Fringe pixels (background-joined but not pure white) keep partial alpha: smooth edges.
    whiteness = (rgb.min(axis=2).astype(float) - 200) / 55  # 0 at 200, 1 at 255
    alpha[bg] = (255 * (1 - np.clip(whiteness[bg], 0, 1))).astype(np.uint8)
    return alpha


def main():
    (ROOT / 'brand/icons').mkdir(parents=True, exist_ok=True)
    (ROOT / 'public/icons').mkdir(parents=True, exist_ok=True)
    for sheet, (cols, rows, names) in SHEETS.items():
        im = Image.open(ROOT / f'brand/src/sheet_{sheet}.webp').convert('RGBA')
        rgb = np.asarray(im)[..., :3]
        own = np.asarray(im)[..., 3]
        # Sheets saved with transparency keep it; white-background ones get it knocked out.
        alpha = own if (own < 128).mean() > 0.2 else knock_out_background(rgb)
        h, w = alpha.shape
        cw, ch = w / cols, h / rows
        for i, name in enumerate(names):
            c, r = i % cols, i // cols
            x0, y0, x1, y1 = int(c * cw), int(r * ch), int((c + 1) * cw), int((r + 1) * ch)
            a = alpha[y0:y1, x0:x1]
            ys, xs = np.nonzero(a > 24)
            if not len(xs):
                raise SystemExit(f'{sheet}/{name}: empty cell')
            bx0, bx1, by0, by1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
            side = int(max(bx1 - bx0, by1 - by0) * 1.06)  # a little air around the outline
            cx, cy = (bx0 + bx1) // 2, (by0 + by1) // 2
            rgba = np.dstack([rgb[y0:y1, x0:x1], a])
            out = Image.new('RGBA', (side, side), (0, 0, 0, 0))
            crop = Image.fromarray(rgba[by0:by1, bx0:bx1], 'RGBA')
            out.paste(crop, (side // 2 - (cx - bx0), side // 2 - (cy - by0)))
            out.resize((128, 128), Image.LANCZOS).save(ROOT / f'brand/icons/{name}.png', optimize=True)
            out.resize((96, 96), Image.LANCZOS).save(ROOT / f'public/icons/{name}.webp', quality=90, method=6)
            print(f'{name}: {side}px source')


if __name__ == '__main__':
    main()
