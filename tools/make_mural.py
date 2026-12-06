# Town Square mural: 48x48 pixel art hidden under the plaza's mud (public/plaza/mural.png).
# Row 0 is the far side of the square (top of the picture as the camera sees it).
from PIL import Image, ImageDraw
import math, random
N = 48
im = Image.new('RGB', (N, N)); d = ImageDraw.Draw(im); random.seed(7)
P = lambda x, y, c: 0 <= x < N and 0 <= y < N and im.putpixel((x, y), c)
# night sky, banded
for y in range(N):
    t = y / 30
    d.line([(0, y), (N, y)], fill=(int(22 + 40 * t), int(34 + 50 * t), int(84 + 60 * t)))
# moon
for y in range(N):
    for x in range(N):
        r = math.hypot(x - 37, y - 9)
        if r < 6: P(x, y, (255, 236, 170) if math.hypot(x - 35, y - 8) > 2.2 or r > 4 else (246, 222, 150))
        elif r < 7.2: P(x, y, (78, 96, 150))
# stars
for x, y in [(4, 3), (11, 7), (18, 2), (25, 6), (29, 13), (8, 14), (44, 18), (21, 11), (2, 19), (14, 17), (46, 3)]:
    P(x, y, (255, 255, 230))
# sleigh across the moon: reindeer + red sleigh
deer = (120, 72, 40)
for k, ox in enumerate([16, 22]):
    for dx, dy in [(0, 0), (1, 0), (2, 0), (3, 0), (0, 1), (3, 1), (4, -1), (5, -2), (4, -2), (4, -3), (6, -3)]:
        P(ox + dx, 16 + dy, deer)
P(25 + 3, 14, (230, 40, 40))  # red nose on the lead
for x in range(27, 34): P(x, 16, (200, 30, 36)); P(x, 15, (200, 30, 36))
for x in range(28, 33): P(x, 14, (200, 30, 36))
P(30, 13, (240, 240, 240)); P(31, 12, (220, 40, 40)); P(31, 13, (220, 40, 40))  # santa
for x in range(26, 35): P(x, 17, (240, 200, 70))  # runner
for x in range(10, 27, 2): P(x, 16, (240, 200, 70))  # reins
# snowy hills
for x in range(N):
    h1 = 31 + 3 * math.sin(x / 7 + 1)
    h2 = 36 + 2 * math.sin(x / 5 + 3)
    for y in range(N):
        if y > h2: P(x, y, (236, 242, 250) if (x + y) % 9 else (210, 224, 240))
        elif y > h1: P(x, y, (196, 214, 236))
# house with lit windows
for y in range(30, 40):
    for x in range(5, 15): P(x, y, (176, 72, 52))
for i in range(7):
    for x in range(4 + i, 16 - i): P(x, 29 - i, (245, 248, 252))
for x, y in [(7, 32), (8, 32), (7, 33), (8, 33), (11, 32), (12, 32), (11, 33), (12, 33)]: P(x, y, (255, 214, 110))
for y in range(35, 40): P(9, y, (90, 52, 30)); P(10, y, (90, 52, 30))
# big tree
for i in range(16):
    w = 1 + i // 2 + (i % 5 == 4)
    for x in range(30 - w, 31 + w): P(x, 25 + i, (34, 130, 62) if (x + i) % 4 else (26, 104, 50))
for y in range(41, 44): P(29, y, (100, 60, 30)); P(30, y, (100, 60, 30)); P(31, y, (100, 60, 30))
for x, y, c in [(30, 24, (255, 220, 60)), (29, 23, (255, 220, 60)), (31, 23, (255, 220, 60)), (30, 22, (255, 220, 60)),
                (28, 29, (230, 50, 50)), (32, 31, (80, 150, 255)), (27, 34, (255, 200, 60)), (33, 35, (230, 50, 50)),
                (29, 37, (80, 150, 255)), (25, 39, (230, 50, 50)), (35, 39, (255, 200, 60)), (31, 39, (240, 120, 200))]:
    P(x, y, c)
# snowman
for cx, cy, r in [(41, 41, 3.6), (41, 35.5, 2.6)]:
    for y in range(N):
        for x in range(N):
            if math.hypot(x - cx, y - cy) < r: P(x, y, (250, 252, 255))
P(40, 35, (30, 30, 40)); P(42, 35, (30, 30, 40)); P(41, 36, (240, 130, 40))
for x in range(39, 44): P(x, 38, (210, 40, 40))
for x in range(39, 44): P(x, 32, (30, 30, 40))
for x in range(40, 43): P(x, 31, (30, 30, 40)); P(x, 30, (30, 30, 40))
# gifts
for ox, c, rb in [(18, (60, 120, 220), (255, 220, 80)), (22, (220, 60, 140), (255, 255, 255))]:
    for y in range(40, 44):
        for x in range(ox, ox + 3): P(x, y, c)
    for y in range(40, 44): P(ox + 1, y, rb)
    P(ox, 39, rb); P(ox + 2, 39, rb)
im.save('public/plaza/mural.png', optimize=True)
im.resize((N * 8, N * 8), Image.NEAREST).save('/tmp/claude-1000/s/452365963759/scratchpad/mural_big.png')
