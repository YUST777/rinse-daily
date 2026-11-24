# Packs the two low-poly packs (Lowpoly_Forest_Pack: trees + rocks; LowPoly_Environment_Pack:
# bushes, grass, plants, logs) into one GLB: one node per asset named "A_<file>",
# transforms applied, base on z = 0, so the client can instance them.
# Run: blender -b --python tools/make_forest.py -- vendor models_raw/nature.glb
import bpy, os, sys, glob
from mathutils import Vector

src, out = sys.argv[sys.argv.index("--") + 1:][:2]
KEEP = ["lowpoly_forest/Trees/OakTree1", "lowpoly_forest/Trees/OakTree2", "lowpoly_forest/Trees/OakTree3", "lowpoly_forest/Trees/SpruceTree1", "lowpoly_forest/Trees/SpruceTree2", "lowpoly_forest/Trees/SpruceTree3",
        "lowpoly_forest/Rocks/BigRock1", "lowpoly_forest/Rocks/BigRock2", "lowpoly_forest/Rocks/BigRock3", "lowpoly_forest/Rocks/Rock1", "lowpoly_forest/Rocks/Rock2", "lowpoly_forest/Rocks/Rock3", "lowpoly_forest/Rocks/Rock4", "lowpoly_forest/Rocks/Rock5", "lowpoly_forest/Rocks/Rock6"] + [
    f"lowpoly_environment/{n}" for n in ["Bush_1", "Bush_2", "Bush_3", "Grass_1", "Grass_2", "Plant_1", "Plant_2", "Plant_3",
                                         "Plant_4", "Plant_5", "Plant_6", "Log_1", "Log_2", "Log_3", "Stone_1"]]
bpy.ops.wm.read_factory_settings(use_empty=True)
for rel in KEEP:
    name = os.path.basename(rel)
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=os.path.join(src, rel + ".fbx"))
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    m = bpy.context.active_object
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in new:
        if o != m and o.name in bpy.data.objects:
            bpy.data.objects.remove(o)
    # Base centred on the origin, sitting on z = 0.
    pts = [Vector(v.co) for v in m.data.vertices]
    lo = Vector([min(p[i] for p in pts) for i in range(3)]); hi = Vector([max(p[i] for p in pts) for i in range(3)])
    m.data.transform(__import__("mathutils").Matrix.Translation(-Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))))
    m.name = "A_" + name
    # The FBX files carry no textures or UVs: each PNG is a colour swatch, so its
    # average colour becomes the material's flat base colour.
    for mat in m.data.materials:
        base = mat.name.split(".")[0]
        path = os.path.join(src, "lowpoly_forest", "TreesTexture", base + ".png") if base != "Rock" else os.path.join(src, "lowpoly_forest", "RockTexture", "rockTexture1.png")
        if not os.path.exists(path):
            continue
        img = bpy.data.images.load(path, check_existing=True)
        px = img.pixels[:]
        n = len(px) // 4
        avg = [sum(px[k::4]) / n for k in range(3)]  # Blender holds these as linear floats
        mat.use_nodes = True
        bsdf = next(nd for nd in mat.node_tree.nodes if nd.type == "BSDF_PRINCIPLED")
        for l in list(bsdf.inputs["Base Color"].links):
            mat.node_tree.links.remove(l)
        bsdf.inputs["Base Color"].default_value = (*avg, 1)
        bsdf.inputs["Roughness"].default_value = 0.9
        bsdf.inputs["Metallic"].default_value = 0.0
        mat.diffuse_color = (*avg, 1)
    print(m.name, "size %.2f x %.2f x %.2f" % tuple(hi - lo), len(m.data.polygons), "faces", [s.name for s in m.data.materials])
# FBX imports often come in with alpha 0 / alpha-clip: everything here is solid.
for mat in bpy.data.materials:
    mat.blend_method = "OPAQUE" if hasattr(mat, "blend_method") else None
    if hasattr(mat, "surface_render_method"):
        mat.surface_render_method = "DITHERED"
    if mat.use_nodes:
        b = next((nd for nd in mat.node_tree.nodes if nd.type == "BSDF_PRINCIPLED"), None)
        if b:
            for l in list(b.inputs["Alpha"].links):
                mat.node_tree.links.remove(l)
            b.inputs["Alpha"].default_value = 1.0
            if mat.name.startswith("Rock"):  # the swatch reads near-white under the bay lights
                b.inputs["Base Color"].default_value = (0.24, 0.24, 0.25, 1)
            if mat.name.startswith("Brown"):  # pure browns go orange under the game's colour grade
                b.inputs["Base Color"].default_value = (0.1, 0.06, 0.03, 1)
            # Leaf swatches wash out to pale lime in the sun: push them to a deeper, greener green.
            if mat.name.startswith("OakTreeLeaf"):
                b.inputs["Base Color"].default_value = (0.045, 0.25, 0.03, 1)
            if mat.name.startswith("SpruceTreeLeaf"):
                b.inputs["Base Color"].default_value = (0.02, 0.12, 0.03, 1)
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_image_format="AUTO")
print("written", os.path.getsize(out) // 1024, "KB")
