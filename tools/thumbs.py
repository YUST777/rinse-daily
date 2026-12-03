# Renders the splash thumbnails: every job model dirty and spotless, through the game's
# own wash shader (?debug hook rinseThumb), into public/thumbs/<model>-{dirty,clean}.webp.
# Needs a build served at http://localhost:8766 (python3 -m http.server 8766 in dist/client).
import base64, io, os
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = os.path.join(os.path.dirname(__file__), "..")
OUT = os.path.join(ROOT, "public", "thumbs")
# One representative colour each (the splash can't recolour a bitmap to today's paint).
MODELS = {
    "dish_plate.glb": 0x2F6FD6, "dish_bowl.glb": 0xD94F3D, "dish_mug.glb": 0x2E9E6A, "toy_bear.glb": 0xFFFFFF,
    "car_sedan.glb": 0xC8302B, "car_suv.glb": 0x1F6FB2, "car_coupe.glb": 0xF2B705, "car_compact.glb": 0x20B2AA, "car_gt.glb": 0xE46A1F,
}
SIZE = 240  # shown at 120 CSS px, so 2x for phones

os.makedirs(OUT, exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", headless=True, args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    pg = b.new_page(viewport={"width": 1280, "height": 720})
    pg.goto("http://localhost:8766/game.html?debug")
    pg.wait_for_selector("#intro-go:not(.is-hidden)", timeout=120000)
    for model, paint in MODELS.items():
        shots = pg.evaluate("([m, c]) => window.rinseThumb(m, c)", [model, paint])
        for name, url in zip(("dirty", "clean"), shots):
            img = Image.open(io.BytesIO(base64.b64decode(url.split(",", 1)[1]))).convert("RGB").resize((SIZE, SIZE), Image.LANCZOS)
            path = os.path.join(OUT, f"{model[:-4]}-{name}.webp")
            img.save(path, "WEBP", quality=82, method=6)
        print(model, "ok")
    b.close()
