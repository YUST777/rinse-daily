# Renders the splash thumbnails: every job model dirty and spotless, through the game's
# own wash shader (?debug hook rinseThumb), into public/thumbs/<model>-{dirty,clean}.webp, plus a full game
# shot per car (public/thumbs/bay_<model>.webp) for the splash background.
# Needs a build served at http://localhost:8766 (python3 -m http.server 8766 in dist/client).
import base64, io, os
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = os.path.join(os.path.dirname(__file__), "..")
OUT = os.path.join(ROOT, "public", "thumbs")
# One representative colour each (the splash can't recolour a bitmap to today's paint).
MODELS = {
    "dish_plate.glb": 0x2F6FD6, "dish_bowl.glb": 0xD94F3D, "dish_mug.glb": 0x2E9E6A, "toy_bear.glb": 0xFFFFFF,
    "item_frying_pan.glb": 0xFFFFFF, "item_pot.glb": 0xFFFFFF, "item_tajine.glb": 0xFFFFFF, "item_barrel.glb": 0xFFFFFF, "item_cutting_board.glb": 0xFFFFFF, "item_knife_block.glb": 0xFFFFFF, "item_mortar.glb": 0xFFFFFF, "item_steamer.glb": 0xFFFFFF, "item_pepper_mill.glb": 0xFFFFFF, "item_cup_saucer.glb": 0xFFFFFF, "item_deep_plate.glb": 0xFFFFFF, "item_pizza_box.glb": 0xFFFFFF, "veg_watermelon.glb": 0xFFFFFF, "veg_pumpkin.glb": 0xFFFFFF, "veg_pineapple.glb": 0xFFFFFF,
    "car_sedan.glb": 0xC8302B, "car_suv.glb": 0x1F6FB2, "car_coupe.glb": 0xF2B705, "car_compact.glb": 0x20B2AA, "car_gt.glb": 0xE46A1F,
}
SIZE = 240  # shown at 120 CSS px, so 2x for phones

os.makedirs(OUT, exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", headless=True, args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    pg = b.new_page(viewport={"width": 1280, "height": 720})
    pg.goto("http://localhost:8766/game.html?debug")
    pg.wait_for_selector("#intro-go:not(.is-hidden)", timeout=120000)
    # Backdrops: one game shot per car (the splash shows today's car's), HUD hidden.
    pg.set_viewport_size({"width": 1280, "height": 800})
    pg.wait_for_timeout(1500)  # the resize handler and a few frames must run before the first shot
    pg.evaluate("document.querySelectorAll('.sheet, .hud, .vol-btn').forEach((e) => (e.style.display = 'none'))")
    for model, paint in MODELS.items():
        if os.environ.get("ONLY") == "items":  # new small items: thumbnails only
            break
        if not model.startswith("car_"):
            continue
        shots = pg.evaluate("([m, c]) => window.rinseBackdrop(m, c)", [model, paint])
        for suffix, url in zip(("", "-clean"), shots):
            img = Image.open(io.BytesIO(base64.b64decode(url.split(",", 1)[1]))).convert("RGB")
            img.save(os.path.join(OUT, f"bay_{model[:-4]}{suffix}.webp"), "WEBP", quality=72, method=6)
        print("backdrop", model, "ok")
    if os.environ.get("ONLY") == "bay":  # backdrops only, thumbnails unchanged
        b.close()
        raise SystemExit
    pg.set_viewport_size({"width": 1280, "height": 720})
    for model, paint in MODELS.items():
        if os.environ.get("ONLY") == "items" and not model.startswith(("item_", "veg_")):
            continue
        shots = pg.evaluate("([m, c]) => window.rinseThumb(m, c)", [model, paint])
        for name, url in zip(("dirty", "clean"), shots):
            img = Image.open(io.BytesIO(base64.b64decode(url.split(",", 1)[1]))).convert("RGB").resize((SIZE, SIZE), Image.LANCZOS)
            path = os.path.join(OUT, f"{model[:-4]}-{name}.webp")
            img.save(path, "WEBP", quality=82, method=6)
        print(model, "ok")
    b.close()
