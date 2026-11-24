# Packs Lowpoly_Forest_Pack (trees + rocks, FBX) into one GLB: one node per asset
# named "A_<file>", transforms applied, so the client can instance them.
# Run: blender -b --python tools/make_forest.py -- vendor/lowpoly_forest models_raw/nature.glb
import bpy, os, sys, glob
from mathutils import Vector

src, out = sys.argv[sys.argv.index("--") + 1:][:2]
KEEP = ["Trees/OakTree1", "Trees/OakTree2", "Trees/OakTree3", "Trees/SpruceTree1", "Trees/SpruceTree2", "Trees/SpruceTree3",
        "Rocks/BigRock1", "Rocks/BigRock2", "Rocks/BigRock3", "Rocks/Rock1", "Rocks/Rock2", "Rocks/Rock3", "Rocks/Rock4", "Rocks/Rock5", "Rocks/Rock6"]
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
        path = os.path.join(src, "TreesTexture", base + ".png") if base != "Rock" else os.path.join(src, "RockTexture", "rockTexture1.png")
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
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_image_format="AUTO")
print("written", os.path.getsize(out) // 1024, "KB")
