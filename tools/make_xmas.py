# December jobs, modelled from primitives: 14 small table objects (played like the dish
# slot's objects) and Santa's sleigh (plays in the car slot). Same washable pipeline as
# make_items.py: join, scale, then make_assets.finish_washable (part ids, hidden faces,
# dirt unwrap, export). "Paint" materials take the day's glaze/paint colour in game.
# Run: blender -b --python tools/make_xmas.py -- models_raw [names...]
import bpy, bmesh, math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import make_assets as M
from mathutils import Vector, Matrix, Quaternion
from mathutils.bvhtree import BVHTree

OUT = sys.argv[sys.argv.index("--") + 1]
ONLY = sys.argv[sys.argv.index("--") + 2:]
SPAN = 0.28  # small items: longest side in metres, as make_items.py
SLEIGH_LEN = 4.0  # about a car


def lin(h):
    return tuple(((c / 255 + 0.055) / 1.055) ** 2.4 if c / 255 > 0.04045 else c / 255 / 12.92 for c in ((h >> 16) & 255, (h >> 8) & 255, h & 255))


def mt(name, h, rough=0.5, metal=0.0):
    return M.mat(name, lin(h), rough, metal)


def tag(o, material, part=0):
    o.data.materials.clear()
    o.data.materials.append(material)
    o["part"] = part
    return o


def active():
    return bpy.context.view_layer.objects.active


def sphere(r, loc, material, scale=(1, 1, 1), part=0, seg=24, rings=12, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=rings, radius=r, location=loc, rotation=rot)
    o = active()
    o.scale = scale
    return tag(o, material, part)


def torus(R, r, loc, material, rot=(0, 0, 0), part=0, maj=32, mn=10):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, location=loc, rotation=rot, major_segments=maj, minor_segments=mn)
    return tag(active(), material, part)


def cone(r1, r2, depth, loc, material, part=0, verts=24, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    return tag(active(), material, part)


def cyl(r, z0, z1, material, x=0.0, y=0.0, part=0, verts=24, bevel=0.0):
    return M.cyl("c", r, z1 - z0, Vector((x, y, (z0 + z1) / 2)), "z", material, part, verts, bevel)


def bx(x0, x1, y0, y1, z0, z1, material, part=0, bevel=0.01):
    return M.box("b", x0, x1, y0, y1, z0, z1, material, part, bevel)


def tube(pts, r, material, part=0, res=4, resu=12):
    o = M.tube("t", [Vector(p) for p in pts], r, material, res)
    o.data.resolution_u = resu
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.convert(target="MESH")
    o = active()
    o["part"] = part
    return o


def prism(x0, x1, tri, material, part=0):
    """Triangle tri = [(y, z)] * 3 extruded along x from x0 to x1 (a roof gable)."""
    bm = bmesh.new()
    a = [bm.verts.new((x0, y, z)) for y, z in tri]
    b = [bm.verts.new((x1, y, z)) for y, z in tri]
    bm.faces.new(a)
    bm.faces.new(b[::-1])
    for i in range(3):
        j = (i + 1) % 3
        bm.faces.new((a[i], b[i], b[j], a[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return M.obj_from_bm("p", bm, material, part)


def star(R, r, thick, loc, material, part=0, axis="y"):
    """Five-point star, flat, facing -y (or up for axis z)."""
    bm = bmesh.new()
    pts = []
    for i in range(10):
        a = math.pi / 2 + i * math.pi / 5
        rr = R if i % 2 == 0 else r
        pts.append((math.cos(a) * rr, math.sin(a) * rr))
    if axis == "y":
        f = [bm.verts.new((x, -thick / 2, z)) for x, z in pts]
        g = [bm.verts.new((x, thick / 2, z)) for x, z in pts]
    else:
        f = [bm.verts.new((x, y, thick)) for x, y in pts]
        g = [bm.verts.new((x, y, 0)) for x, y in pts]
    bm.faces.new(f)
    bm.faces.new(g[::-1])
    for i in range(10):
        j = (i + 1) % 10
        bm.faces.new((f[i], g[i], g[j], f[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.translate(bm, vec=Vector(loc), verts=bm.verts)
    return M.obj_from_bm("s", bm, material, part)


def bow(x, y, z, material, s=1.0, part=0):
    sphere(0.1 * s, (x - 0.09 * s, y, z), material, (1.0, 0.45, 0.6), part, rot=(0, 0.4, 0))
    sphere(0.1 * s, (x + 0.09 * s, y, z), material, (1.0, 0.45, 0.6), part, rot=(0, -0.4, 0))
    sphere(0.04 * s, (x, y, z), material, part=part)


def finish(name, parts, size=SPAN, smooth=40, dec=1.0):
    objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    j = M.join(objs, name)
    if dec < 1:  # heavy builds: collapse to a download-friendly count (materials kept)
        m = j.modifiers.new("dec", "DECIMATE")
        m.ratio = dec
        bpy.context.view_layer.objects.active = j
        bpy.ops.object.modifier_apply(modifier=m.name)
    bb = [j.matrix_world @ Vector(c) for c in j.bound_box]
    lo = Vector((min(v.x for v in bb), min(v.y for v in bb), min(v.z for v in bb)))
    hi = Vector((max(v.x for v in bb), max(v.y for v in bb), max(v.z for v in bb)))
    s = size / max(hi - lo)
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
    M.finish_washable(j, parts, os.path.join(OUT, name + ".glb"), smooth_angle=smooth)


# Shared palette (sRGB hex).
def glow(name, h, strength=2.0):
    m = mt(name, h, 0.4)
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Emission Color"].default_value = (*lin(h), 1)
    b.inputs["Emission Strength"].default_value = strength
    return m


def blob(elems, material, res=0.025, flat=1.0, part=0):
    """Metaball shape (soft cookie, sock, sack) converted to a mesh; flat squashes z."""
    mb = bpy.data.metaballs.new("blob")
    mb.resolution = mb.render_resolution = res
    mb.threshold = 0.6
    o = bpy.data.objects.new("blob", mb)
    bpy.context.scene.collection.objects.link(o)
    for co, r in elems:
        e = mb.elements.new()
        e.co = co
        e.radius = r
        e.stiffness = 2.0
    o.data.materials.append(material)
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.convert(target="MESH")
    m = active()
    for x in [x for x in bpy.context.scene.objects if x.type == "META"]:
        bpy.data.objects.remove(x)
    m.scale = (1, 1, flat)
    bpy.ops.object.select_all(action="DESELECT")
    m.select_set(True)
    bpy.context.view_layer.objects.active = m
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bpy.ops.object.shade_smooth()
    m["part"] = part
    return m


def chain(p0, p1, r0, r1, step=0.05):
    p0, p1 = Vector(p0), Vector(p1)
    n = max(2, int((p1 - p0).length / step) + 1)
    return [(p0.lerp(p1, i / (n - 1)), r0 + (r1 - r0) * i / (n - 1)) for i in range(n)]


def top_z(o, x, y):
    """Height of o's top surface above (x, y): icing sits on the cookie, not in the air."""
    t = BVHTree.FromObject(o, bpy.context.evaluated_depsgraph_get())
    hit = t.ray_cast(Vector((x, y, 10)), Vector((0, 0, -1)))[0]
    return hit.z if hit else 0.0


def orient(o, normal, spin=0.0, at=(0, 0, 0)):
    o.rotation_mode = "QUATERNION"
    o.rotation_quaternion = Vector(normal).normalized().to_track_quat("Z", "Y") @ Quaternion((0, 0, 1), spin)
    o.location = at
    return o


def snowflake(at, normal, size, material, part=0):
    """Six-armed flake lying on a surface: three crossed bars with little V tips."""
    for k in range(3):
        b = bx(-size, size, -size * 0.09, size * 0.09, 0, size * 0.08, material, part, bevel=0.0)
        orient(b, normal, k * math.pi / 3, at)
        for sgn in (-1, 1):
            for v in (-1, 1):
                t = bx(0, size * 0.38, -size * 0.06, size * 0.06, 0, size * 0.08, material, part, bevel=0.0)
                t.data.transform(Matrix.Rotation(v * math.radians(50), 4, "Z"))
                t.data.transform(Matrix.Translation((sgn * size * 0.6, 0, 0)) @ Matrix.Rotation(0 if sgn > 0 else math.pi, 4, "Z"))
                orient(t, normal, k * math.pi / 3, at)


def leaf(at, size, yaw, material, tilt=0.0, part=0):
    """Holly / needle leaf: a pointed flattened ellipsoid."""
    return sphere(size, at, material, (1.0, 0.36, 0.08), part, seg=8, rings=4, rot=(tilt, 0, yaw))


def stripes(o, a, b, test):
    """Recolour faces of o: a where test(c) == 1, b where test(c) == 2."""
    M.recolor_faces(o, a, lambda c, n: test(c) == 1)
    M.recolor_faces(o, b, lambda c, n: test(c) == 2)


def cane_test(k=7.0):
    def t(c):
        v = ((c.x + c.y) * k + c.z * k * 1.4) % 1.0
        return 1 if v < 0.36 else 2 if 0.44 < v < 0.54 else 0
    return t


def side(pts, y0, y1, material, part=0, bevel=0.03):
    """Side profile [(x, z)] extruded across y (sleigh body)."""
    bm = bmesh.new()
    vs = [bm.verts.new((x, y0, z)) for x, z in pts]
    f = bm.faces.new(vs)
    ext = bmesh.ops.extrude_face_region(bm, geom=[f])
    for v in [e for e in ext["geom"] if isinstance(e, bmesh.types.BMVert)]:
        v.co.y = y1
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=3, profile=0.5, affect="EDGES", clamp_overlap=True)
    return M.obj_from_bm("side", bm, material, part)


def spiral(c, r0, r1, turns, start, y, n=24, flip=1):
    """Points of a flat scroll in the x-z plane at depth y (gold trim)."""
    out = []
    for i in range(n):
        k = i / (n - 1)
        a = start + flip * k * turns * math.tau
        r = r0 + (r1 - r0) * k
        out.append((c[0] + math.cos(a) * r, y, c[1] + math.sin(a) * r))
    return out


# Shared palette (sRGB hex).
GINGER, ICING, RED, GREEN, GOLD = 0xB06A34, 0xFBF6EE, 0xD42A2A, 0x2E9E4A, 0xE6B33E
SNOW, COAL, ORANGE, PINE, WOOD, CHOC = 0xF4F8FB, 0x1C1C1F, 0xF08A24, 0x1F6B35, 0x7A4A26, 0x5A3420


def gingerbread_house():
    g, ic, red, grn, choc, snow = mt("Ginger", GINGER, 0.75), mt("Icing", ICING, 0.55), mt("Candy", RED, 0.3), mt("Mint", GREEN, 0.3), mt("Choc", CHOC, 0.6), mt("Snow", SNOW, 0.85)
    win, gold, yel, blu = glow("WindowGlow", 0xFFD36B, 1.5), mt("Gold", GOLD, 0.3, 1.0), mt("Lemon", 0xF5C842, 0.3), mt("Berry", 0x3A8FE0, 0.3)
    bx(-0.7, 0.7, -0.6, 0.6, 0, 0.07, snow, bevel=0.035)
    for x in (-0.55, -0.3, 0.35, 0.58):
        sphere(0.09, (x, -0.52, 0.07), snow, (1.4, 1, 0.45), seg=14, rings=7)
    bx(-0.5, 0.5, -0.4, 0.4, 0.07, 0.62, g, bevel=0.02)
    prism(-0.5, 0.5, [(-0.4, 0.62), (0.4, 0.62), (0, 0.95)], g)
    th = math.atan2(0.33, 0.4)
    L = 0.66
    for sgn in (1, -1):
        o = bx(-0.62, 0.62, 0 if sgn > 0 else -L, L if sgn > 0 else 0, -0.05, 0.05, ic, bevel=0.035)
        o.rotation_euler = (-th * sgn, 0, 0)
        o.location = (0, 0, 0.99)
        ey, ez = sgn * L * math.cos(th), 0.99 - L * math.sin(th)
        for i in range(12):  # icing drips under the eave
            x = -0.57 + i * 0.104
            sphere(0.032, (x, ey, ez - 0.04 - 0.03 * (i % 3)), ic, (1, 1, 1.7), seg=10, rings=6)
        for i in range(7):  # gumdrops along the eave
            x = -0.5 + i * 0.165
            sphere(0.042, (x, ey * 0.93, ez + 0.06), [red, grn, yel, blu, red, yel, grn][i], (1, 1, 0.8), seg=12, rings=6)
    for i in range(6):  # ridge gumdrops
        sphere(0.045, (-0.45 + i * 0.18, 0, 1.06), [red, yel, grn, red, blu, yel][i], (1, 1, 0.85), seg=12, rings=6)
    bx(0.2, 0.36, 0.08, 0.24, 0.8, 1.22, red, bevel=0.012)  # chimney
    sphere(0.11, (0.28, 0.16, 1.23), snow, (1.1, 1.1, 0.45), seg=14, rings=7)
    # Door: chocolate with an arched top, a candy-cane frame and a gold knob.
    bx(-0.12, 0.12, -0.425, -0.39, 0.07, 0.33, choc, bevel=0.006)
    M.cyl("doortop", 0.12, 0.035, Vector((0, -0.408, 0.33)), "y", choc, 0, 24)
    arch = [(-0.15, -0.43, 0.07), (-0.15, -0.43, 0.33)] + [(math.cos(a) * 0.15, -0.43, 0.33 + math.sin(a) * 0.15) for a in (math.radians(d) for d in (150, 120, 90, 60, 30))] + [(0.15, -0.43, 0.33), (0.15, -0.43, 0.07)]
    fr = tube(arch, 0.022, ic, res=3)
    M.recolor_faces(fr, red, lambda c, n: int((c.x + c.z) * 22) % 2 == 0)
    sphere(0.018, (0.07, -0.435, 0.22), gold, seg=10, rings=5)
    # Windows: warm glow, icing frame and cross.
    for x, y, fx in ((-0.31, -0.405, False), (0.31, -0.405, False), (-0.505, 0.0, True), (0.505, 0.0, True)):
        if fx:
            bx(x - 0.012, x + 0.012, -0.09, 0.09, 0.3, 0.47, win, bevel=0.0)
            for z in (0.3, 0.47):
                bx(x - 0.02, x + 0.02, -0.11, 0.11, z - 0.018, z + 0.018, ic, bevel=0.008)
            for yy in (-0.1, 0.0, 0.1):
                bx(x - 0.02, x + 0.02, yy - 0.016, yy + 0.016, 0.3, 0.47, ic, bevel=0.006)
        else:
            bx(x - 0.09, x + 0.09, y - 0.012, y + 0.012, 0.3, 0.47, win, bevel=0.0)
            for z in (0.3, 0.385, 0.47):
                bx(x - 0.11, x + 0.11, y - 0.02, y + 0.02, z - 0.016, z + 0.016, ic, bevel=0.008)
            for xx in (x - 0.1, x, x + 0.1):
                bx(xx - 0.016, xx + 0.016, y - 0.02, y + 0.02, 0.3, 0.47, ic, bevel=0.006)
    # Wreath on the gable.
    torus(0.07, 0.024, (0, -0.42, 0.76), grn, rot=(math.pi / 2, 0, 0), maj=24, mn=8)
    for a in range(0, 360, 60):
        t = math.radians(a)
        sphere(0.014, (math.cos(t) * 0.07, -0.445, 0.76 + math.sin(t) * 0.07), red, seg=8, rings=4)
    bow(0, -0.445, 0.69, red, 0.35)
    for x in (-0.5, 0.5):  # icing piping up the corners
        tube([(x, -0.4, 0.07), (x, -0.4, 0.62)], 0.02, ic, res=3)
    finish("obj_gingerbread_house", ["Gingerbread House"], dec=0.6)


def candy_cane():
    w, r, gr = mt("CaneWhite", 0xFBFBF8, 0.2), mt("Candy", RED, 0.2), mt("Mint", GREEN, 0.2)
    pts = [(-0.6, 0, 0.08), (-0.2, 0, 0.08), (0.2, 0, 0.08)] + [(0.2 + math.cos(math.radians(a)) * 0.17, 0.17 + math.sin(math.radians(a)) * 0.17, 0.08) for a in (-45, 0, 45, 90, 135, 170)]
    o = tube(pts, 0.08, w, res=5, resu=40)
    stripes(o, r, gr, cane_test(6.0))
    finish("obj_candy_cane", ["Candy Cane"])


def snow_globe():
    wood, dome, gold, snow = mt("Wood", 0x8A5530, 0.45), mt("Dome", 0xE8F6FF, 0.05), mt("Gold", GOLD, 0.25, 1.0), mt("Snow", SNOW, 0.85)
    red, pine, win, roof = mt("CabinRed", 0xC0352B, 0.5), mt("Pine", PINE, 0.7), glow("WindowGlow", 0xFFD36B, 1.5), mt("RoofSnow", SNOW, 0.8)
    M.lathe("base", [(0, 0), (0.47, 0), (0.49, 0.03), (0.47, 0.06), (0.43, 0.08), (0.41, 0.2), (0.43, 0.22), (0.43, 0.25), (0.37, 0.28), (0, 0.28)], wood, steps=56)
    torus(0.43, 0.012, (0, 0, 0.215), gold, maj=56, mn=6)
    p = bx(-0.13, 0.13, -0.022, 0.022, -0.05, 0.05, gold, bevel=0.01)
    p.rotation_euler = (math.radians(-8), 0, 0)
    p.location = (0, -0.42, 0.14)
    sphere(0.33, (0, 0, 0.28), snow, (1, 1, 0.3), seg=28, rings=10)
    sphere(0.37, (0, 0, 0.6), dome, seg=40, rings=20)
    for z0, r, h in ((0.33, 0.1, 0.16), (0.42, 0.075, 0.13), (0.5, 0.05, 0.11)):
        cone(r, 0, h, (-0.14, 0.05, z0 + h / 2), pine, verts=14)
        sphere(r * 0.6, (-0.14, 0.05, z0 + h * 0.55), snow, (1, 1, 0.35), seg=10, rings=5)
    bx(0.0, 0.18, -0.12, 0.04, 0.32, 0.44, red, bevel=0.008)
    prism(0.0, 0.18, [(-0.14, 0.44), (0.06, 0.44), (-0.04, 0.53)], roof)
    bx(0.05, 0.11, -0.125, -0.115, 0.36, 0.41, win, bevel=0.0)
    bx(0.12, 0.16, 0.0, 0.03, 0.5, 0.57, red, bevel=0.004)  # chimney
    import random
    rnd = random.Random(3)
    for _ in range(18):
        a, rr, z = rnd.uniform(0, math.tau), rnd.uniform(0.05, 0.28), rnd.uniform(0.45, 0.85)
        sphere(0.012, (math.cos(a) * rr, math.sin(a) * rr, z), snow, seg=6, rings=3)
    finish("obj_snow_globe", ["Snow Globe"])


def ornament():
    paint, gold, frost = mt("Paint", 0xC0392B, 0.2), mt("Gold", GOLD, 0.45, 1.0), mt("Frost", 0xFFFFFF, 0.5)
    c = Vector((0, 0, 0.42))
    sphere(0.4, c, paint, seg=40, rings=20)
    for dz in (0.2, -0.2):
        torus(math.sqrt(0.4 ** 2 - dz ** 2) + 0.004, 0.028, c + Vector((0, 0, dz)), gold, maj=56, mn=8)
    for i in range(8):
        a = i * math.tau / 8
        n = Vector((math.cos(a), math.sin(a), 0))
        snowflake(c + n * 0.402, n, 0.085, frost)
    for i in range(8):  # small dots between
        a = (i + 0.5) * math.tau / 8
        for dz in (0.27, -0.27):
            n = Vector((math.cos(a) * 0.74, math.sin(a) * 0.74, dz / 0.4)).normalized()
            sphere(0.016, c + n * 0.4, frost, seg=8, rings=4)
    cyl(0.1, 0.79, 0.9, gold, verts=12)
    cone(0.13, 0.1, 0.05, (0, 0, 0.8), gold, verts=24)
    torus(0.1, 0.012, (0, 0, 0.88), gold, maj=24, mn=6)
    torus(0.065, 0.016, (0, 0, 0.96), gold, rot=(math.pi / 2, 0, 0), maj=20, mn=6)
    finish("obj_ornament", ["Ornament"])


def gift_box():
    paint, gold, dot = mt("Paint", 0x2E9E4A, 0.45), mt("Ribbon", GOLD, 0.3, 0.7), mt("Dots", 0xFFFFFF, 0.5)
    bx(-0.4, 0.4, -0.4, 0.4, 0, 0.5, paint, bevel=0.01)
    bx(-0.43, 0.43, -0.43, 0.43, 0.48, 0.62, paint, bevel=0.012)
    bx(-0.07, 0.07, -0.44, 0.44, 0, 0.635, gold, bevel=0.005)
    bx(-0.44, 0.44, -0.07, 0.07, 0, 0.635, gold, bevel=0.005)
    for u in (-0.3, -0.17, 0.17, 0.3):
        for z in (0.08, 0.22, 0.36):
            uu = u + (0.065 if round(z * 100) == 22 else 0)
            if abs(uu) < 0.1:
                continue
            for n, at in (((0, -1, 0), (uu, -0.402, z)), ((1, 0, 0), (0.402, uu, z)), ((-1, 0, 0), (-0.402, uu, z)), ((0, 1, 0), (uu, 0.402, z))):
                orient(sphere(0.03, (0, 0, 0), dot, (1, 1, 0.25), seg=10, rings=5), n, 0, at)
    for u in (-0.3, -0.18, 0.18, 0.3):
        for v in (-0.3, -0.18, 0.18, 0.3):
            if (abs(u) < 0.2) != (abs(v) < 0.2):
                sphere(0.028, (u, v, 0.622), dot, (1, 1, 0.25), seg=10, rings=5)
    for sgn in (-1, 1):  # bow loops and tails
        t = torus(0.13, 0.045, (sgn * 0.14, 0, 0.73), gold, rot=(math.pi / 2, sgn * 0.45, 0), maj=28, mn=8)
        t.scale = (1, 1.4, 0.75)
        tl = bx(-0.045, 0.045, -0.01, 0.01, -0.18, 0, gold, bevel=0.004)
        tl.rotation_euler = (0.5, 0, sgn * 0.5)
        tl.location = (sgn * 0.05, -0.08, 0.66)
    sphere(0.06, (0, 0, 0.68), gold, (1, 1, 0.85), seg=14, rings=7)
    finish("obj_gift_box", ["Gift Box"])


def gingerbread_man():
    g, ic, red, grn, choc = mt("Ginger", 0xC07A3E, 0.75), mt("Icing", ICING, 0.5), mt("Candy", RED, 0.3), mt("Mint", GREEN, 0.3), mt("Choc", CHOC, 0.5)
    E = [((0, 0.44, 0), 0.24)] + chain((0, 0.22, 0), (0, -0.08, 0), 0.24, 0.23)
    E += chain((-0.44, 0.17, 0), (0.44, 0.17, 0), 0.12, 0.12)
    for s in (-1, 1):
        E += chain((0.07 * s, -0.1, 0), (0.25 * s, -0.47, 0), 0.14, 0.13)
    body = blob(E, g, res=0.03, flat=0.42)
    zt = lambda x, y: top_z(body, x, y) + 0.004
    for s in (-1, 1):
        x0 = 0.36 * s
        tube([(x0 + 0.02 * ((-1) ** i), 0.09 + i * 0.04, zt(x0, 0.09 + i * 0.04)) for i in range(5)], 0.013, ic, res=2)
        xs, ys = 0.21 * s, -0.36
        tube([(xs - 0.07 * s + i * 0.035 * s, ys + 0.02 * ((-1) ** i), zt(xs - 0.07 * s + i * 0.035 * s, ys)) for i in range(5)], 0.013, ic, res=2)
        sphere(0.024, (0.07 * s, 0.49, zt(0.07 * s, 0.49)), ic, (1, 1, 0.6), seg=10, rings=5)
        sphere(0.013, (0.07 * s, 0.488, zt(0.07 * s, 0.49) + 0.012), choc, seg=8, rings=4)
    smile = [(math.cos(a) * 0.09, 0.42 + math.sin(a) * 0.09, 0) for a in (math.radians(d) for d in (200, 230, 270, 310, 340))]
    tube([(x, y, zt(x, y)) for x, y, _ in smile], 0.012, ic, res=2)
    for i, m in enumerate((red, grn, ic)):
        y = 0.16 - i * 0.12
        sphere(0.04, (0, y, zt(0, y)), m, (1, 1, 0.7), seg=14, rings=7)
    finish("obj_gingerbread_man", ["Gingerbread Man"], dec=0.5)


def stocking():
    red, wht, grn = mt("KnitRed", 0xC8262E, 0.9), mt("CuffFur", 0xFBFBF8, 0.95), mt("KnitGreen", 0x2E8B47, 0.9)
    E = chain((0, 0.8, 0), (0, 0.12, 0), 0.2, 0.2) + chain((0, 0.06, 0), (0.3, -0.06, 0), 0.2, 0.18) + [((0.36, -0.06, 0), 0.18), ((-0.05, 0.02, 0), 0.19)]
    o = blob(E, red, res=0.025, flat=0.55)
    o.location.z = 0.0
    M.recolor_faces(o, grn, lambda c, n: c.x > 0.27 or (c.x < -0.07 and c.y < 0.1))
    # Knit ribs: thin darker rings would cost a lot; alternate face bands read as knit instead.
    rib = mt("KnitRed2", 0xB01F27, 0.95)
    M.recolor_faces(o, rib, lambda c, n: c.y > 0.2 and int(c.y * 28) % 2 == 0 and c.x > -0.15)
    cu = M.cyl("cuff", 0.25, 0.26, Vector((0, 0.86, 0)), "y", wht, 0, 32, 0.06)
    cu.scale = (1, 1, 0.6)
    for i in range(10):  # fluffy lumps on the cuff
        a = i * math.tau / 10
        sphere(0.06, (math.cos(a) * 0.24, 0.86 + (0.08 if i % 2 else -0.08), math.sin(a) * 0.15), wht, seg=10, rings=5)
    torus(0.07, 0.02, (0.17, 1.0, 0.0), red, rot=(0, math.pi / 2, 0), maj=16, mn=6)
    finish("obj_stocking", ["Stocking"])


def snowman():
    snow, coal, org, red, wood, pink = mt("Snow", SNOW, 0.85), mt("Coal", COAL, 0.7), mt("Carrot", ORANGE, 0.5), mt("ScarfFur", 0xD42A2A, 0.9), mt("Twig", 0x5B3A22, 0.8), mt("Cheek", 0xF6A5A5, 0.8)
    sphere(0.31, (0, 0, 0.29), snow, seg=32, rings=16)
    sphere(0.23, (0, 0, 0.72), snow, seg=32, rings=16)
    sphere(0.17, (0, 0, 1.04), snow, seg=28, rings=14)
    cyl(0.21, 1.16, 1.19, coal, verts=32, bevel=0.008)
    cyl(0.13, 1.17, 1.42, coal, verts=28, bevel=0.01)
    cyl(0.134, 1.2, 1.25, red, verts=28)
    cone(0.04, 0.0, 0.2, (0, -0.26, 1.03), org, rot=(math.pi / 2, 0, 0), verts=12)
    for x in (-0.06, 0.06):
        sphere(0.024, (x, -0.15, 1.1), coal, seg=10, rings=5)
        sphere(0.035, (x * 1.6, -0.135, 1.02), pink, (1, 0.4, 0.7), seg=10, rings=5)
    for a in (-40, -20, 0, 20, 40):  # coal smile
        t = math.radians(a)
        sphere(0.014, (math.sin(t) * 0.08, -0.16 + abs(math.sin(t)) * 0.01, 0.98 - math.cos(t) * 0.02 + 0.02), coal, seg=8, rings=4)
    for z in (0.62, 0.74, 0.86):
        y = -math.sqrt(max(0.0, 0.23 ** 2 - (z - 0.72) ** 2))
        sphere(0.024, (0, y - 0.005, z), coal, seg=10, rings=5)
    sphere(0.026, (0, -0.3, 0.34), coal, seg=10, rings=5)
    torus(0.16, 0.05, (0, 0, 0.9), red, maj=28, mn=10)
    tail = bx(-0.05, 0.05, -0.025, 0.025, -0.3, 0, red, bevel=0.02)
    tail.rotation_euler = (0.25, 0.15, 0)
    tail.location = (0.08, -0.17, 0.9)
    for i in range(4):
        cyl(0.008, 0.0, 0.05, red, x=0.045 - i * 0.03, y=-0.23, verts=6).location = (0.12 - i * 0.025 + 0.0, -0.245, 0.59)
    for s in (-1, 1):
        tube([(0.2 * s, 0, 0.75), (0.34 * s, 0, 0.84), (0.5 * s, 0, 0.98)], 0.018, wood, res=2)
        tube([(0.42 * s, 0, 0.91), (0.47 * s, 0, 1.03)], 0.012, wood, res=2)
        tube([(0.5 * s, 0, 0.98), (0.58 * s, 0, 1.02)], 0.011, wood, res=2)
    finish("obj_snowman", ["Snowman"])


def bell():
    gold, dark, grn, red = mt("Gold", GOLD, 0.25, 1.0), mt("Slot", 0x2A1E0C, 0.6), mt("Holly", 0x2A7A3B, 0.45), mt("Berry", RED, 0.3)
    c = Vector((0, 0, 0.38))
    sphere(0.37, c, gold, seg=40, rings=20)
    torus(0.372, 0.022, c, gold, maj=56, mn=8)
    M.cyl("hole", 0.065, 0.06, c + Vector((0, -0.335, -0.12)), "y", dark, 0, 20)
    for k in range(4):  # slot running down from the hole, following the curve
        t = math.radians(-28 - k * 11)
        sphere(0.03, c + Vector((0, math.cos(t) * -0.36, math.sin(t) * 0.36)), dark, (0.8, 0.5, 1.2), seg=10, rings=5, rot=(t, 0, 0))
    cyl(0.07, 0.72, 0.79, gold, verts=20, bevel=0.01)
    torus(0.085, 0.028, (0, 0, 0.88), gold, rot=(math.pi / 2, 0, 0), maj=24, mn=8)
    for yaw, x in ((0.4, -0.16), (-0.4, 0.16), (1.57, 0.0)):
        leaf((x, -0.1 if x else 0.05, 0.72), 0.14, yaw, grn, tilt=0.3)
    for x, y in ((-0.03, -0.17), (0.05, -0.16), (0.0, -0.1)):
        sphere(0.042, (x, y, 0.74), red, seg=12, rings=6)
    bow(0, -0.2, 0.68, red, 0.75)
    finish("obj_bell", ["Sleigh Bell"])


def cocoa_mug():
    red, wht, cocoa, cream = mt("MugCeramic", 0xC8302B, 0.3), mt("MugWhite", 0xFBF8F2, 0.4), mt("Cocoa", 0x4A2A18, 0.3), mt("Cream", 0xFFFCF4, 0.9)
    o = M.lathe("mug", [(0, 0), (0.3, 0), (0.33, 0.03), (0.33, 0.12), (0.33, 0.16), (0.33, 0.5), (0.33, 0.54), (0.33, 0.72), (0.3, 0.72), (0.3, 0.64), (0, 0.64)], red, steps=56)
    M.recolor_faces(o, cocoa, lambda c, n: n.z > 0.9 and c.z > 0.6)
    M.recolor_faces(o, wht, lambda c, n: c.xy.length > 0.31 and (0.12 < c.z < 0.16 or 0.5 < c.z < 0.54))
    for i in range(7):
        a = math.radians(-90 + (i - 3) * 30)
        n = Vector((math.cos(a), math.sin(a), 0))
        if n.x > 0.75:
            continue  # behind the handle
        snowflake(n * 0.332 + Vector((0, 0, 0.33)), n, 0.075, wht)
    torus(0.15, 0.045, (0.39, 0, 0.38), red, rot=(math.pi / 2, 0, 0), maj=28, mn=10)
    torus(0.16, 0.075, (0, 0, 0.68), cream, maj=28, mn=10)
    torus(0.1, 0.065, (0.01, 0, 0.77), cream, maj=24, mn=10)
    sphere(0.06, (0.02, 0, 0.84), cream, (1, 1, 1.2), seg=14, rings=7)
    for i in range(6):
        a = i * math.tau / 6 + 0.3
        o2 = cyl(0.04, 0.66, 0.72, wht, x=math.cos(a) * 0.23, y=math.sin(a) * 0.23, verts=12, bevel=0.012)
    cc = tube([(-0.2, 0.1, 0.5), (-0.25, 0.1, 0.85), (-0.28, 0.1, 1.0), (-0.36, 0.1, 1.06), (-0.43, 0.1, 1.0), (-0.44, 0.1, 0.92)], 0.035, mt("CaneWhite", 0xFBFBF8, 0.2), res=4, resu=30)
    stripes(cc, mt("Candy", RED, 0.2), mt("Mint", GREEN, 0.2), cane_test(9.0))
    finish("obj_cocoa_mug", ["Cocoa Mug"])


def xmas_tree():
    pine, wood, gold, snow, pot = mt("Pine", PINE, 0.75), mt("Wood", WOOD, 0.6), mt("Gold", GOLD, 0.3, 1.0), mt("Snow", SNOW, 0.85), mt("Pot", RED, 0.4)
    balls = [mt("Candy", RED, 0.2), mt("Gold", GOLD, 0.3, 1.0), mt("BallBlue", 0x2F6FD6, 0.2)]
    bulbs = [glow("BulbW", 0xFFE7A0, 2.5), glow("BulbR", 0xFF5A4E, 2.5), glow("BulbG", 0x6CF08A, 2.5)]
    M.lathe("pot", [(0, 0), (0.2, 0), (0.24, 0.18), (0.25, 0.2), (0.22, 0.2), (0, 0.2)], pot, steps=32)
    torus(0.225, 0.02, (0, 0, 0.12), gold, maj=32, mn=6)
    cyl(0.07, 0.2, 0.3, wood, verts=12)
    levels = [(0.26, 0.47, 0.36), (0.48, 0.4, 0.32), (0.68, 0.31, 0.28), (0.86, 0.21, 0.24)]  # base z, radius, height
    import random
    rnd = random.Random(7)
    k = 0
    for z0, r, h in levels:
        cone(r, 0, h, (0, 0, z0 + h / 2), pine, verts=12)
        for i in range(8):  # snowy branch tips round the rim
            a = i * math.tau / 8 + z0 * 4
            sphere(0.05, (math.cos(a) * r * 0.92, math.sin(a) * r * 0.92, z0 + 0.02), snow, (1.3, 1.3, 0.45), seg=10, rings=5)
        for i in range(5):
            a = i * math.tau / 5 + z0 * 7 + 0.3
            u = rnd.uniform(0.06, 0.16)
            rr = r * (1 - u / h) + 0.02
            sphere(0.035, (math.cos(a) * rr, math.sin(a) * rr, z0 + u), balls[k % 3], seg=12, rings=6)
            k += 1
    for i in range(36):  # string of lights spiralling up
        t = i / 35
        z = 0.3 + t * 0.75
        lv = next(l for l in reversed(levels) if l[0] <= z) if z >= levels[0][0] else levels[0]
        z0, r, h = lv
        rr = max(0.04, r * (1 - min(1.0, (z - z0) / h)) + 0.015)
        a = t * math.tau * 3.5
        sphere(0.016, (math.cos(a) * rr, math.sin(a) * rr, z), bulbs[i % 3], seg=8, rings=4)
    star(0.11, 0.045, 0.04, (0, 0, 1.18), gold)
    finish("obj_xmas_tree", ["Christmas Tree"])


def nutcracker():
    red, blk, wht, skin, gold, grn, hair = mt("Coat", 0xC8262E, 0.45), mt("Black", COAL, 0.35), mt("Pants", 0xF4F2EC, 0.5), mt("Skin", 0xF2C9A0, 0.6), mt("Gold", GOLD, 0.3, 1.0), mt("Base", 0x2E8B47, 0.45), mt("Beard", 0xFFFFFF, 0.9)
    cyl(0.22, 0, 0.07, grn, verts=32, bevel=0.015)
    torus(0.22, 0.012, (0, 0, 0.07), gold, maj=40, mn=6)
    for s in (-1, 1):
        cyl(0.075, 0.07, 0.24, blk, x=0.075 * s, verts=20, bevel=0.01)
        torus(0.076, 0.01, (0.075 * s, 0, 0.24), gold, maj=20, mn=6)
        cyl(0.064, 0.24, 0.47, wht, x=0.075 * s, verts=20)
        cyl(0.05, 0.52, 0.75, red, x=0.2 * s, verts=16, bevel=0.01)
        torus(0.05, 0.012, (0.2 * s, 0, 0.55), gold, maj=16, mn=6)
        sphere(0.07, (0.18 * s, 0, 0.76), gold, (1.1, 1, 0.5), seg=14, rings=7)
        for i in range(4):
            cyl(0.008, 0.69, 0.74, gold, x=(0.14 + i * 0.025) * s, y=-0.04, verts=6)
        sphere(0.05, (0.2 * s, 0, 0.5), wht, seg=12, rings=6)
        sphere(0.02, (0.045 * s, -0.11, 0.92), blk, seg=8, rings=4)
        sphere(0.045, (0.05 * s, -0.11, 0.86), blk, (1.2, 0.5, 0.45), seg=12, rings=6, rot=(0, 0.3 * s, 0))
        sphere(0.05, (0.11 * s, 0, 0.93), hair, (0.6, 1, 1.2), seg=12, rings=6)
    cyl(0.16, 0.45, 0.78, red, verts=28, bevel=0.015)
    cyl(0.163, 0.5, 0.54, blk, verts=28)
    bx(-0.03, 0.03, -0.17, -0.155, 0.5, 0.54, gold, bevel=0.003)
    for z in (0.59, 0.65, 0.71):
        sphere(0.016, (0, -0.16, z), gold, seg=8, rings=4)
    cb = bx(-0.02, 0.02, -0.005, 0.005, -0.18, 0.18, wht, bevel=0.003)
    cb.rotation_euler = (0, math.radians(40), 0)
    cb.location = (0, -0.163, 0.64)
    cyl(0.12, 0.78, 1.0, skin, verts=24)
    sphere(0.1, (0, -0.06, 0.82), hair, (1, 0.7, 0.9), seg=16, rings=8)
    sphere(0.028, (0, -0.125, 0.89), skin, seg=10, rings=5)
    cyl(0.13, 1.0, 1.28, blk, verts=24, bevel=0.01)
    cyl(0.134, 1.0, 1.05, gold, verts=24)
    cyl(0.134, 1.24, 1.27, gold, verts=24)
    bx(-0.03, 0.03, -0.14, -0.125, 1.08, 1.18, gold, bevel=0.004)
    finish("obj_nutcracker", ["Nutcracker"])


def wreath():
    dark, grn, lite, red, brn, gold = mt("PineDark", 0x174F2A, 0.8), mt("Pine", PINE, 0.7), mt("PineLite", 0x2F8A45, 0.7), mt("Berry", RED, 0.3), mt("Cone", 0x6B4226, 0.85), mt("Gold", GOLD, 0.3, 1.0)
    bow_m = mt("Velvet", 0xC8202A, 0.6)
    torus(0.4, 0.11, (0, 0, 0.1), dark, maj=40, mn=10)
    import random
    rnd = random.Random(5)
    for i in range(110):  # layered needle sprigs
        a = rnd.uniform(0, math.tau)
        rr = 0.4 + rnd.uniform(-0.11, 0.11)
        z = 0.1 + math.sqrt(max(0.0, 0.12 ** 2 - (rr - 0.4) ** 2)) * 0.9
        leaf((math.cos(a) * rr, math.sin(a) * rr, z), rnd.uniform(0.08, 0.11), a + rnd.uniform(0.8, 2.3), rnd.choice((grn, lite, dark)), tilt=rnd.uniform(-0.4, 0.4))
    for a in range(20, 360, 72):
        t = math.radians(a)
        p = Vector((math.cos(t) * 0.42, math.sin(t) * 0.42, 0.22))
        sphere(0.06, p, brn, (1, 0.75, 0.75), seg=12, rings=6, rot=(0, 0, t))
        for k in range(3):
            torus(0.045 - k * 0.012, 0.012, p + Vector((0, 0, 0.02 + k * 0.02)), brn, maj=10, mn=4)
    for a in range(50, 360, 72):
        t = math.radians(a)
        for d in (0, 0.05, -0.05):
            sphere(0.03, (math.cos(t + d) * (0.36 + abs(d)), math.sin(t + d) * (0.36 + abs(d)), 0.23), red, seg=10, rings=5)
        sphere(0.04, (math.cos(t + 0.3) * 0.47, math.sin(t + 0.3) * 0.47, 0.2), gold, seg=12, rings=6)
    bow(0, -0.5, 0.2, bow_m, 1.6)
    for sgn in (-1, 1):
        tl = bx(-0.04, 0.04, -0.012, 0.012, -0.2, 0, bow_m, bevel=0.006)
        tl.rotation_euler = (math.radians(70), 0, sgn * 0.5)
        tl.location = (sgn * 0.05, -0.53, 0.17)
    finish("obj_wreath", ["Wreath"], dec=0.5)


def lantern():
    blk, dome, gold, wax, grn, red = mt("Iron", 0x22262B, 0.4, 0.7), mt("Dome", 0xFFF1C8, 0.05), mt("Gold", GOLD, 0.3, 1.0), mt("Wax", 0xFFF6E2, 0.6), mt("Pine", PINE, 0.7), mt("Velvet", 0xC8202A, 0.6)
    flame = glow("Flame", 0xFFB23A, 6.0)
    cyl(0.27, 0, 0.08, blk, verts=6, bevel=0.012)
    cyl(0.22, 0.08, 0.62, dome, verts=6)
    for i in range(6):
        a = i * math.tau / 6
        cyl(0.018, 0.08, 0.62, blk, x=math.cos(a) * 0.225, y=math.sin(a) * 0.225, verts=8)
    cyl(0.27, 0.62, 0.68, blk, verts=6, bevel=0.012)
    cone(0.27, 0.06, 0.2, (0, 0, 0.78), blk, verts=6)
    cyl(0.06, 0.88, 0.93, blk, verts=12)
    torus(0.08, 0.02, (0, 0, 1.02), blk, rot=(math.pi / 2, 0, 0), maj=20, mn=6)
    cyl(0.075, 0.08, 0.32, wax, verts=16, bevel=0.01)
    sphere(0.03, (0, 0, 0.37), flame, (1, 1, 1.8), seg=10, rings=6)
    for yaw in (0.3, 2.0, 3.6, 5.0):
        leaf((math.cos(yaw) * 0.1, math.sin(yaw) * 0.1, 0.9), 0.11, yaw, grn, tilt=0.25)
    bow(0, -0.12, 0.92, red, 0.6)
    finish("obj_lantern", ["Lantern"])


SLEIGH_PARTS = ["Body", "Seat", "Runners", "Trim", "Sack"]


def sleigh():
    B, S, R, T, K = range(5)
    red, grn, gold, brn = mt("SleighRed", 0xB81E25, 0.3), mt("Velvet", 0x1F6B3A, 0.85), mt("Gold", GOLD, 0.25, 1.0), mt("SackFur", 0x8A5A32, 0.95)
    gifts = [(mt("GiftA", 0x2F6FD6, 0.5), mt("Ribbon", GOLD, 0.3, 0.7)), (mt("GiftB", 0xC8262E, 0.5), mt("Ribbon", GOLD, 0.3, 0.7)), (mt("GiftC", 0x2E8B47, 0.5), mt("RibbonR", 0xD42A2A, 0.4))]
    prof = [(-1.62, 0.42), (1.0, 0.42), (1.42, 0.55), (1.72, 0.82), (1.8, 1.1), (1.72, 1.32), (1.56, 1.38), (1.44, 1.28), (1.5, 1.14), (1.38, 1.0),
            (1.0, 0.95), (-0.5, 0.95), (-1.05, 1.02), (-1.3, 1.3), (-1.42, 1.62), (-1.6, 1.68), (-1.72, 1.5), (-1.7, 0.9)]
    side(prof, -0.74, 0.74, red, B, bevel=0.06)
    # Gold trim: edge line along the top and scrolls on each side.
    for s in (-1, 1):
        y = 0.755 * s
        tube([(x, y, z) for x, z in prof[10:16]], 0.035, gold, T, res=3)
        tube([(x, y, z) for x, z in prof[1:8]], 0.035, gold, T, res=3)
        tube([(-1.5, y, 0.5), (0.9, y, 0.5)], 0.03, gold, T, res=3)
        tube(spiral((0.15, 0.72), 0.2, 0.05, 1.3, math.pi, y), 0.03, gold, T, res=3)
        tube(spiral((-0.65, 0.72), 0.17, 0.04, 1.2, 0.0, y, flip=-1), 0.03, gold, T, res=3)
        tube(spiral((0.95, 0.72), 0.14, 0.04, 1.1, 0.0, y, flip=-1), 0.028, gold, T, res=3)
        tube(spiral((1.6, 1.15), 0.12, 0.03, 1.2, 0.5, y), 0.025, gold, T, res=3)
        # Runners: long gold rails curling up at the front, struts to the body.
        rp = [(-1.85, 0.08), (-1.2, 0.06), (1.3, 0.06), (1.75, 0.15), (1.98, 0.42)] + [(1.86 + math.cos(a) * 0.13, 0.45 + math.sin(a) * 0.13) for a in (0.0, 1.2, 2.4, 3.6)]
        tube([(x, 0.62 * s, z) for x, z in rp], 0.055, gold, R, res=4)
        tube([(-1.85, 0.62 * s, 0.08), (-1.98, 0.62 * s, 0.16), (-1.95, 0.62 * s, 0.26)], 0.05, gold, R, res=4)
        for x in (-1.2, -0.2, 0.8):
            cyl(0.045, 0.06, 0.45, gold, x=x, y=0.62 * s, part=R, verts=12)
    # Seat: padded bench and tufted back.
    bx(-1.32, -0.25, -0.64, 0.64, 0.95, 1.13, grn, S, bevel=0.07)
    bx(-1.36, -1.18, -0.64, 0.64, 1.05, 1.55, grn, S, bevel=0.07)
    for y in (-0.4, 0.0, 0.4):
        for z in (1.2, 1.4):
            sphere(0.025, (-1.175, y, z), gold, part=S, seg=8, rings=4)
    for s in (-1, 1):
        sphere(0.12, (-0.9, 0.62 * s, 1.18), grn, (2.4, 0.9, 0.9), S)  # armrest rolls
    # Sack of presents at the front.
    blob([((0.6, 0, 1.25), 0.55), ((0.62, 0.05, 1.55), 0.42), ((0.6, 0, 1.78), 0.2)], brn, res=0.09, part=K)
    torus(0.13, 0.045, (0.6, 0, 1.78), gold, part=K)
    for i, (x, y, z, sz, rot) in enumerate(((0.5, 0.15, 1.98, 0.17, 0.3), (0.72, -0.14, 1.93, 0.14, -0.5), (0.4, -0.12, 1.9, 0.12, 0.9))):
        box_m, rib = gifts[i]
        for o in (bx(x - sz, x + sz, y - sz, y + sz, z - sz, z + sz, box_m, K, bevel=0.015),
                  bx(x - sz * 0.2, x + sz * 0.2, y - sz - 0.005, y + sz + 0.005, z - sz - 0.005, z + sz + 0.005, rib, K, bevel=0.0),
                  bx(x - sz - 0.005, x + sz + 0.005, y - sz * 0.2, y + sz * 0.2, z - sz - 0.005, z + sz + 0.005, rib, K, bevel=0.0)):
            o.data.transform(Matrix.Translation((x, y, z)) @ Matrix.Rotation(rot, 4, "Z") @ Matrix.Rotation(0.15, 4, "Y") @ Matrix.Translation((-x, -y, -z)))
    finish("car_sleigh", SLEIGH_PARTS, size=SLEIGH_LEN, smooth=35, dec=0.45)


BUILDS = [gingerbread_house, candy_cane, snow_globe, ornament, gift_box, gingerbread_man, stocking, snowman,
          bell, cocoa_mug, xmas_tree, nutcracker, wreath, lantern, sleigh]
os.makedirs(OUT, exist_ok=True)
for f in BUILDS:
    if ONLY and f.__name__ not in ONLY:
        continue
    M.reset()
    f()
