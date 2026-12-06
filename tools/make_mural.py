# Town Square mural: 48x48 pixel art hidden under the plaza's mud (public/plaza/mural.png).
# Row 0 is the far side of the square (top of the picture as the camera sees it).
# Big bright shapes on warm sandstone, so even a few washed tiles read as part of something.
from PIL import Image
import math, random
N = 48
random.seed(7)
im = Image.new('RGB', (N, N))
P = lambda x, y, c: 0 <= x < N and 0 <= y < N and im.putpixel((x, y), c)
for y in range(N):
    for x in range(N):
        P(x, y, random.choice([(222, 204, 172), (214, 194, 160), (230, 214, 184)]))

def blit(rows, ox, oy, pal):
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch in pal: P(ox + x, oy + y, pal[ch])

heart = ['.rr...rr.', 'rrrr.rrrr', 'rWrrrrrrr', 'rrrrrrrrr', 'rrrrrrrrr', '.rrrrrrr.', '..rrrrr..', '...rrr...', '....r....']
blit([r.replace('.', ' ') for r in heart], 4, 4, {'r': (232, 64, 64), 'W': (255, 236, 236)})

smile = ['...yyyyy...', '.yyyyyyyyy.', '.yyyyyyyyy.', 'yyykyyykyyy', 'yyykyyykyyy', 'yyyyyyyyyyy', 'yykyyyyykyy', 'yyykkkkkyyy', '.yyyyyyyyy.', '.yyyyyyyyy.', '...yyyyy...']
blit(smile, 4, 30, {'y': (255, 204, 48), 'k': (92, 60, 30)})

# Christmas tree with a star, ornaments and a trunk.
for i in range(18):
    w = 1 + i // 2
    for x in range(34 - w, 35 + w): P(x, 6 + i, (60, 170, 80) if (x * 3 + i) % 7 else (44, 140, 64))
for y in range(24, 27):
    for x in range(33, 36): P(x, y, (130, 80, 40))
for x, y in [(34, 3), (33, 4), (34, 4), (35, 4), (32, 5), (36, 5), (34, 5)]: P(x, y, (255, 214, 40))
for x, y, c in [(34, 9, (232, 64, 64)), (32, 12, (80, 150, 255)), (36, 13, (255, 204, 48)), (30, 16, (232, 64, 64)),
                (35, 17, (255, 120, 200)), (38, 19, (80, 150, 255)), (31, 20, (255, 204, 48)), (34, 21, (232, 64, 64)), (28, 22, (255, 120, 200))]:
    P(x, y, c)

# Gifts under and beside the tree.
for ox, oy, c, rb in [(24, 22, (70, 130, 235), (255, 214, 40)), (40, 21, (240, 100, 170), (255, 255, 255)), (38, 26, (150, 90, 220), (255, 214, 40))]:
    for y in range(oy, oy + 5):
        for x in range(ox, ox + 5): P(x, y, c)
    for k in range(5): P(ox + 2, oy + k, rb); P(ox + k, oy + 2, rb)
    P(ox + 1, oy - 1, rb); P(ox + 3, oy - 1, rb)

# Snowman, bottom right.
for cx, cy, r in [(38, 41, 4.2), (38, 34.5, 3.0)]:
    for y in range(N):
        for x in range(N):
            if math.hypot(x - cx, y - cy) < r: P(x, y, (250, 252, 255))
P(37, 34, (40, 40, 50)); P(39, 34, (40, 40, 50)); P(38, 35, (255, 130, 30))
for x in range(35, 42): P(x, 37, (232, 64, 64))
for x in range(36, 41):
    for y in range(29, 32): P(x, y, (40, 40, 50))
for x in range(34, 43): P(x, 31, (40, 40, 50))

# Candy cane between the smiley and the snowman.
cane = [(22, 31), (23, 30), (24, 30), (25, 31), (25, 32)] + [(22, y) for y in range(32, 44)]
for x, y in cane: P(x, y, (232, 64, 64) if (x + y) % 3 == 0 else (255, 255, 255))

# A blue star top middle and confetti everywhere else.
for x, y in [(19, 5), (18, 6), (19, 6), (20, 6), (16, 7), (17, 7), (18, 7), (19, 7), (20, 7), (21, 7), (22, 7), (17, 8), (18, 8), (19, 8), (20, 8), (21, 8), (18, 9), (20, 9), (17, 10), (21, 10)]:
    P(x, y, (80, 150, 255))
conf = [(232, 64, 64), (255, 204, 48), (80, 150, 255), (60, 170, 80), (255, 120, 200), (150, 90, 220), (255, 150, 60)]
for _ in range(70):
    x, y = random.randrange(N), random.randrange(N)
    if im.getpixel((x, y))[0] in (222, 214, 230): P(x, y, random.choice(conf))
im.save('public/plaza/mural.png', optimize=True)
im.resize((N * 8, N * 8), Image.NEAREST).save('/tmp/claude-1000/s/452365963759/scratchpad/mural_big.png')
