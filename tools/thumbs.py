# Renders the splash thumbnails: every job model dirty and spotless, through the game's
# own wash shader (?debug hook rinseThumb), into public/thumbs/<model>-{dirty,clean}.webp, plus a full game
# shot per car (public/thumbs/bay_<model>.webp) for the splash background.
# Needs a tools build (npm run build:tools) served at http://localhost:8766 (python3 -m http.server 8766 in dist/client).
import base64, io, json, os, subprocess
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = os.path.join(os.path.dirname(__file__), "..")
OUT = os.path.join(ROOT, "public", "thumbs")
# One representative colour each (the splash can't recolour a bitmap to today's paint).
MODELS = {
    "dish_plate.glb": 0x2F6FD6, "dish_bowl.glb": 0xD94F3D, "dish_mug.glb": 0x2E9E6A, "toy_bear.glb": 0xFFFFFF,
    "obj_toaster.glb": 0xFFFFFF, "obj_radio.glb": 0xFFFFFF, "obj_blender.glb": 0xFFFFFF, "obj_coffee_machine.glb": 0xFFFFFF, "obj_microwave.glb": 0xFFFFFF, "obj_lamp.glb": 0xFFFFFF, "obj_trash_can.glb": 0xFFFFFF, "obj_plant_pot.glb": 0xFFFFFF, "obj_tv.glb": 0xFFFFFF, "obj_laptop.glb": 0xFFFFFF, "obj_speaker.glb": 0xFFFFFF, "obj_chest.glb": 0xFFFFFF, "obj_crate.glb": 0xFFFFFF, "obj_anvil.glb": 0xFFFFFF, "obj_barrel.glb": 0xFFFFFF,
    "car_sedan.glb": 0xC8302B, "car_suv.glb": 0x1F6FB2, "car_coupe.glb": 0xF2B705, "car_compact.glb": 0x20B2AA, "car_gt.glb": 0xE46A1F,
    # December (tools/make_xmas.py)
    **{f"obj_{k}.glb": 0xFFFFFF for k in ("gingerbread_house", "candy_cane", "snow_globe", "gingerbread_man", "stocking", "snowman", "bell", "cocoa_mug", "xmas_tree", "nutcracker", "wreath", "lantern")},
    "obj_ornament.glb": 0xD94F3D, "obj_gift_box.glb": 0x2E9E6A, "car_sleigh.glb": 0xB81E25,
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
    if os.environ.get("ONLY") == "day":
        # The splash shows each day's car and dish in that day's paint: every car in every
        # PAINTS colour (backdrop pair) and every dish in every GLAZES colour (clean thumb).
        # File names use daily.ts paintHex, so client and pictures agree to the digit.
        cols = json.loads(subprocess.check_output(["node", "--experimental-strip-types", "--no-warnings", "-e",
            "import('./src/shared/daily.ts').then(d=>{const f=(xs)=>xs.map(x=>[x,d.paintHex([(x>>16)&255,(x>>8)&255,x&255].map(c=>{c/=255;return c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4}))]);console.log(JSON.stringify({p:f(d.PAINTS),g:f(d.GLAZES)}))})"],
            cwd=ROOT))
        for model in [m for m in MODELS if m.startswith("car_")]:
            for paint, hexname in cols["p"]:
                shots = pg.evaluate("([m, c]) => window.rinseBackdrop(m, c)", [model, paint])
                for suffix, url in zip(("", "-clean"), shots):
                    img = Image.open(io.BytesIO(base64.b64decode(url.split(",", 1)[1]))).convert("RGB")
                    img.save(os.path.join(OUT, f"bay_{model[:-4]}-{hexname}{suffix}.webp"), "WEBP", quality=68, method=6)
            print("backdrops", model, "ok")
        pg.set_viewport_size({"width": 1280, "height": 720})
        for model in [m for m in MODELS if m.startswith("dish_")]:
            for paint, hexname in cols["g"]:
                url = pg.evaluate("([m, c]) => window.rinseThumb(m, c)", [model, paint])[1]
                img = Image.open(io.BytesIO(base64.b64decode(url.split(",", 1)[1]))).convert("RGB").resize((SIZE, SIZE), Image.LANCZOS)
                img.save(os.path.join(OUT, f"{model[:-4]}-{hexname}-clean.webp"), "WEBP", quality=82, method=6)
            print("dish", model, "ok")
        b.close()
        raise SystemExit
    if os.environ.get("ONLY") == "bay":  # backdrops only, thumbnails unchanged
        b.close()
        raise SystemExit
    pg.set_viewport_size({"width": 1280, "height": 720})
    for model, paint in MODELS.items():
        if os.environ.get("ONLY") == "items" and not model.startswith("obj_"):
            continue
        shots = pg.evaluate("([m, c]) => window.rinseThumb(m, c)", [model, paint])
        for name, url in zip(("dirty", "clean"), shots):
            img = Image.open(io.BytesIO(base64.b64decode(url.split(",", 1)[1]))).convert("RGB").resize((SIZE, SIZE), Image.LANCZOS)
            path = os.path.join(OUT, f"{model[:-4]}-{name}.webp")
            img.save(path, "WEBP", quality=82, method=6)
        print(model, "ok")
    b.close()
