# Renders a quick 3/4 preview of a GLB: blender -b --python tools/preview.py -- in.glb out.png
import bpy, sys, math
from mathutils import Vector
a = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=a[0])
objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
lo = Vector([min(p[i] for p in pts) for i in range(3)]); hi = Vector([max(p[i] for p in pts) for i in range(3)])
c = (lo + hi) / 2; r = (hi - lo).length
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); bpy.context.scene.collection.objects.link(cam)
d = Vector((-0.8, -1.0, 0.55)).normalized() if len(a) < 3 else Vector([float(x) for x in a[2].split(",")]).normalized()
cam.location = c + d * r * 1.25
cam.rotation_euler = (c - cam.location).to_track_quat("-Z", "Y").to_euler()
bpy.context.scene.camera = cam
s = bpy.context.scene; s.render.engine = "BLENDER_WORKBENCH"
s.display.shading.light = "STUDIO"; s.display.shading.color_type = "MATERIAL"; s.display.shading.show_cavity = True
s.render.resolution_x, s.render.resolution_y = 640, 420; s.render.filepath = a[1]
bpy.ops.render.render(write_still=True)
