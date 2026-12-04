# Converts small Kenney objects (Furniture Kit + Survival Kit, CC0) into washable jobs.
# Survival Kit colours come from one palette texture; each face takes the swatch under its UV
# centre as a flat material, then the shared make_assets.py pipeline culls hidden faces,
# writes the part id and dirt unwrap, and exports.
# Run: blender -b --python tools/make_items.py -- models_raw <folder with furn/x and surv/x>
import bpy, bmesh, math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import make_assets as M
from mathutils import Vector

OUT = sys.argv[sys.argv.index("--") + 1]
SRC = sys.argv[sys.argv.index("--") + 2]  # folder holding the unzipped kits: furn/x, surv/x
FURN = "furn/x/Models/GLTF format/"  # Kenney Furniture Kit 2.0 (CC0): flat materials
SURV = "surv/x/Models/GLB format/"  # Kenney Survival Kit (CC0): one palette texture
# source file -> (output name, part name). One part each: the whole object.
ITEMS = {
    FURN + "toaster": ("obj_toaster", "Toaster"), FURN + "radio": ("obj_radio", "Radio"),
    FURN + "kitchenBlender": ("obj_blender", "Blender"), FURN + "kitchenCoffeeMachine": ("obj_coffee_machine", "Coffee Machine"),
    FURN + "kitchenMicrowave": ("obj_microwave", "Microwave"), FURN + "lampRoundTable": ("obj_lamp", "Lamp"),
    FURN + "trashcan": ("obj_trash_can", "Trash Can"), FURN + "pottedPlant": ("obj_plant_pot", "Plant Pot"),
    FURN + "televisionVintage": ("obj_tv", "Old TV"), FURN + "laptop": ("obj_laptop", "Laptop"),
    FURN + "speakerSmall": ("obj_speaker", "Speaker"), SURV + "chest": ("obj_chest", "Chest"),
    SURV + "box": ("obj_crate", "Crate"), SURV + "workbench-anvil": ("obj_anvil", "Anvil"),
    SURV + "barrel": ("obj_barrel", "Barrel"),
}
SPAN = 0.28  # longest side in metres: plate-sized, fits the dish close-up


def face_px(o, w, h):
    uv = o.data.uv_layers.active.data
    for poly in o.data.polygons:
        u = sum(uv[li].uv.x for li in poly.loop_indices) / poly.loop_total
        v = sum(uv[li].uv.y for li in poly.loop_indices) / poly.loop_total
        yield (min(h - 1, max(0, int(v % 1 * h))) * w + min(w - 1, max(0, int(u % 1 * w)))) * 4


def bake_palette(o):
    """Per face: the palette colour under the UV centre -> one flat material per colour.
    cull_hidden packs material + 16 * part, so the 12 commonest colours are kept and
    rarer ones snap to the nearest of those."""
    img = next((n.image for m in o.data.materials for n in m.node_tree.nodes if n.type == "TEX_IMAGE"), None)
    if img is None:  # flat-coloured kit: materials are already one colour each
        return len(o.data.materials)
    w, h = img.size
    px = img.pixels[:]
    face = [tuple(round(px[k + i], 3) for i in range(3)) for k in face_px(o, w, h)]  # sRGB-encoded
    count = {}
    for c in face:
        count[c] = count.get(c, 0) + 1
    keep = sorted(count, key=count.get, reverse=True)[:12]
    near = lambda c: min(keep, key=lambda k: sum((a - b) ** 2 for a, b in zip(c, k)))
    o.data.materials.clear()
    for c in keep:
        lin = tuple(((ch + 0.055) / 1.055) ** 2.4 if ch > 0.04045 else ch / 12.92 for ch in c)
        o.data.materials.append(M.mat("K%.3f_%.3f_%.3f" % lin, lin, 0.45))  # by colour: shared across sub-meshes
    for poly, c in zip(o.data.polygons, face):
        poly.material_index = keep.index(near(c))
    return len(keep)


for stem, (name, part) in ITEMS.items():
    M.reset()
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, stem + ".glb"))
    objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    for o in objs:
        o["part"] = 0
    j = M.join(objs, name)
    bake_palette(j)  # after the join: one colour budget for all sub-meshes
    for o in [o for o in bpy.context.scene.objects if o is not j]:
        bpy.data.objects.remove(o)
    # Scale to SPAN, sit on z = 0, centred on the origin.
    bb = [j.matrix_world @ Vector(c) for c in j.bound_box]
    lo = Vector((min(v.x for v in bb), min(v.y for v in bb), min(v.z for v in bb)))
    hi = Vector((max(v.x for v in bb), max(v.y for v in bb), max(v.z for v in bb)))
    s = SPAN / max(hi - lo)
    j.location = (-(lo.x + hi.x) / 2 * s, -(lo.y + hi.y) / 2 * s, -lo.z * s)
    j.scale = (s, s, s)
    bpy.ops.object.select_all(action="DESELECT")
    j.select_set(True)
    bpy.context.view_layer.objects.active = j
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.0005)
    bpy.ops.object.mode_set(mode="OBJECT")
    print(name, "materials", len(j.data.materials))
    M.finish_washable(j, [part], os.path.join(OUT, name + ".glb"), smooth_angle=40)
