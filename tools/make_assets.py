# Builds every Rinse model from scratch in Blender: washable cars (with real
# separate doors and panels), dishes, the wash bay, and the gloved hands + gun.
# Run: blender -b --python tools/make_assets.py -- public/models
#
# Washable models carry, per face:
#   COLOR_0.r = (part + 0.5) / 16  -> which part the face belongs to
#   TEXCOORD_1                      -> unique unwrap for the dirt mask
# and the node's extras.parts lists the part names in id order.
# Faces nobody can see (under the car, inside overlaps) are deleted, so every
# dirty texel is reachable and 100% is always possible.
import bpy, bmesh, math, os, sys
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

OUT = sys.argv[sys.argv.index("--") + 1]
os.makedirs(OUT, exist_ok=True)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def mat(name, color, rough=0.5, metal=0.0):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    m.diffuse_color = (*color, 1)  # workbench previews
    return m


def obj_from_bm(name, bm, material, part):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    me.materials.append(material)
    o["part"] = part
    return o


def box(name, x0, x1, y0, y1, z0, z1, material, part=0, bevel=0.02, seg=2):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((x0 if v.co.x < 0 else x1, y0 if v.co.y < 0 else y1, z0 if v.co.z < 0 else z1))
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=seg, profile=0.5, affect="EDGES")
    return obj_from_bm(name, bm, material, part)


def cyl(name, r, depth, loc, axis, material, part=0, verts=28, bevel=0.0, r2=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=verts, radius1=r, radius2=r if r2 is None else r2, depth=depth)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=[e for e in bm.edges if len(e.link_faces) == 2 and abs(e.link_faces[0].normal.dot(e.link_faces[1].normal)) < 0.5], offset=bevel, segments=2, profile=0.5, affect="EDGES")
    rot = {"x": Matrix.Rotation(math.pi / 2, 4, "Y"), "y": Matrix.Rotation(math.pi / 2, 4, "X"), "z": Matrix.Identity(4)}[axis]
    bmesh.ops.transform(bm, matrix=Matrix.Translation(loc) @ rot, verts=bm.verts)
    return obj_from_bm(name, bm, material, part)


def lathe(name, profile, material, part=0, steps=96):
    """profile: list of (radius, z) from the axis outward; spun around Z."""
    bm = bmesh.new()
    vs = [bm.verts.new((r, 0, z)) for r, z in profile]
    edges = [bm.edges.new((vs[i], vs[i + 1])) for i in range(len(vs) - 1)]
    bmesh.ops.spin(bm, geom=vs + edges, axis=(0, 0, 1), cent=(0, 0, 0), steps=steps, angle=math.tau, use_duplicate=False)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(name, bm, material, part)


def recolor_faces(o, material, test):
    """Gives faces whose centre passes test(center, normal) another material."""
    if material.name not in o.data.materials:
        o.data.materials.append(material)
    idx = list(o.data.materials).index(material)
    for p in o.data.polygons:
        if test(Vector(p.center), Vector(p.normal)):
            p.material_index = idx


def set_part_faces(o, test_part):
    """Per-face part override: test_part(center, normal) -> part id or None."""
    o["face_parts"] = [(-1 if (pp := test_part(Vector(p.center), Vector(p.normal))) is None else pp) for p in o.data.polygons]


def join(objs, name):
    # Bake each object's part into a face attribute before joining loses it.
    for o in objs:
        if "part" in o.data.attributes:
            continue  # the builder already tagged every face
        a = o.data.attributes.new("part", "INT", "FACE")
        fp = o.get("face_parts")
        for i, d in enumerate(a.data):
            d.value = fp[i] if fp and fp[i] >= 0 else o["part"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    j = bpy.context.active_object
    j.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return j


HIDDEN = 15  # part id for faces no camera can reach: never dirty, never counted


def cull_hidden(o, ground=True):
    """Marks faces no outside camera can see as HIDDEN, so every dirty texel is reachable."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    pl = bm.faces.layers.int.get("part")
    # Test small faces, not big ones: a door panel can hide the centre of a body
    # side whose fenders are still in plain view.
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    for _ in range(6):
        long = [e for e in bm.edges if e.calc_length() > 0.12]
        if not long:
            break
        bmesh.ops.subdivide_edges(bm, edges=long, cuts=1, use_grid_fill=False)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bm.faces.ensure_lookup_table()
    tree = BVHTree.FromBMesh(bm)
    n_dirs = 96
    golden = math.pi * (3 - math.sqrt(5))
    dirs = []
    for i in range(n_dirs):
        z = 1 - 2 * (i + 0.5) / n_dirs
        r = math.sqrt(1 - z * z)
        dirs.append(Vector((math.cos(golden * i) * r, math.sin(golden * i) * r, z)))
    hidden = 0
    for f in bm.faces:
        n = f.normal
        seen = False
        # Centre and each corner (pulled in a little): a face counts if any of them sees out.
        c0 = f.calc_center_median()
        for c in [c0] + [v.co.lerp(c0, 0.2) for v in f.verts]:
            for d in dirs:
                if d.dot(n) < 0.1 or (ground and d.z < -0.02):
                    continue
                if tree.ray_cast(c + n * 0.002, d, 50.0)[0] is None:
                    seen = True
                    break
            if seen:
                break
        # Undersides you'd have to lie on the ground to see don't count either.
        if not seen or n.z < -0.35:
            f[pl] = HIDDEN
            hidden += 1
    # Merge the test triangles back into flat faces, per material and part.
    for f in bm.faces:
        f.material_index = f.material_index + 16 * f[pl]
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(1.5), verts=bm.verts[:], edges=bm.edges[:], delimit={"MATERIAL"})
    for f in bm.faces:
        f[pl] = f.material_index // 16
        f.material_index = f.material_index % 16
    bm.to_mesh(o.data)
    bm.free()
    return hidden


def finish_washable(o, parts, out_file, smooth_angle=35):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    culled = cull_hidden(o)
    bpy.ops.object.shade_auto_smooth(angle=math.radians(smooth_angle))
    for m in list(o.modifiers):  # some Blender versions add a Smooth by Angle modifier
        bpy.ops.object.modifier_apply(modifier=m.name)
    # Part id -> vertex color (exact in float: (id + .5) / 16).
    col = o.data.color_attributes.new("PartID", "FLOAT_COLOR", "CORNER")
    pa = o.data.attributes["part"]
    for poly in o.data.polygons:
        v = (pa.data[poly.index].value + 0.5) / 16
        for li in poly.loop_indices:
            col.data[li].color = (v, 0, 0, 1)
    o.data.color_attributes.active_color = col
    o.data.attributes.remove(o.data.attributes["part"])
    # UV0 is unused by our flat materials but keeps the mask unwrap on TEXCOORD_1.
    while o.data.uv_layers:  # curves and booleans can leave their own layers behind
        o.data.uv_layers.remove(o.data.uv_layers[0])
    o.data.uv_layers.new(name="UVMap")
    mask = o.data.uv_layers.new(name="MaskUV")
    o.data.uv_layers.active = mask
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.006)
    bpy.ops.object.mode_set(mode="OBJECT")
    o.data.uv_layers.active = o.data.uv_layers["UVMap"]
    o["parts"] = ",".join(parts)
    col = o.data.color_attributes["PartID"]  # edit mode invalidated the old reference
    used = sorted({round(c.color[0] * 16 - 0.5) for c in col.data})
    print(f"{os.path.basename(out_file)}: faces={len(o.data.polygons)} hidden={culled} parts={[parts[u] if 0 <= u < len(parts) else u for u in used]}")
    export(out_file, vcol=True)


def export(out_file, vcol=False):
    kw = dict(filepath=out_file, export_format="GLB", use_selection=True, export_extras=True, export_yup=True)
    if vcol:
        kw.update(export_vertex_color="NAME", export_vertex_color_name="PartID", export_all_vertex_colors=False)
    else:
        kw.update(export_vertex_color="NONE")
    bpy.ops.object.select_all(action="DESELECT")
    for o in bpy.context.scene.objects:
        o.select_set(True)
    bpy.ops.export_scene.gltf(**kw)


# ---------------------------------------------------------------- cars

CAR_PARTS = ["Hood", "Roof", "Front", "Back", "Left Front Door", "Left Rear Door", "Right Front Door",
             "Right Rear Door", "Left Side", "Right Side", "Wheels", "Windows"]
P = {n: i for i, n in enumerate(CAR_PARTS)}


def glass_panel(name, corners, inside, glass, shrink=(0.84, 0.78), out=0.014, thick=0.012):
    """A beveled pane floating just proud of a cabin face (separate glass, per the asset guide).
    corners: 4 points of the face in order; inside: a point inside the cabin (to orient it)."""
    c = sum(corners, Vector()) / 4
    n = (corners[1] - corners[0]).cross(corners[3] - corners[0]).normalized()
    if n.dot(c - inside) < 0:
        n = -n
    u = (corners[3] - corners[0]).normalized()  # along the face (horizontal-ish)
    pts = []
    for p in corners:
        d = p - c
        du = d.dot(u)
        pts.append(c + u * du * shrink[0] + (d - u * du) * shrink[1] + n * out)
    bm = bmesh.new()
    front = [bm.verts.new(p) for p in pts]
    back = [bm.verts.new(p - n * thick) for p in pts]
    bm.faces.new(front)
    bm.faces.new(list(reversed(back)))
    for k in range(4):
        bm.faces.new([front[k], back[k], back[(k + 1) % 4], front[(k + 1) % 4]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.006, segments=2, profile=0.5, affect="EDGES")
    return obj_from_bm(name, bm, glass, P["Windows"])


def cabin_segment(name, x0, x1, zb, zt, hw, rake_f, rake_b, paint, glass, front_glass, back_glass):
    """A rounded cabin slice (soft bevels catch the wet sheen) plus glass panes on its sides,
    and on the front/back if asked. Returns [shell, *panes]."""
    bm = bmesh.new()
    v = {}
    pos = {}
    for xi, x in enumerate((x0, x1)):
        for yi, y in enumerate((-hw, hw)):
            for zi, z in enumerate((zb, zt)):
                xx = x + (rake_f if (xi == 0 and zi == 1) else 0) - (rake_b if (xi == 1 and zi == 1) else 0)
                yy = y * (0.9 if zi == 1 else 1)  # tumblehome: roof a bit narrower
                pos[xi, yi, zi] = Vector((xx, yy, zt if zi else zb))
                v[xi, yi, zi] = bm.verts.new(pos[xi, yi, zi])
    F = lambda *k: bm.faces.new([v[i] for i in k])
    F((0, 0, 0), (1, 0, 0), (1, 1, 0), (0, 1, 0))
    F((0, 0, 1), (0, 1, 1), (1, 1, 1), (1, 0, 1))
    F((0, 0, 0), (0, 0, 1), (1, 0, 1), (1, 0, 0))
    F((0, 1, 0), (1, 1, 0), (1, 1, 1), (0, 1, 1))
    F((0, 0, 0), (0, 1, 0), (0, 1, 1), (0, 0, 1))
    F((1, 0, 0), (1, 0, 1), (1, 1, 1), (1, 1, 0))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.07, segments=4, profile=0.5, affect="EDGES")
    shell = obj_from_bm(name, bm, paint, P["Roof"])
    inside = sum(pos.values(), Vector()) / 8
    q = lambda *k: [pos[i] for i in k]
    panes = [
        glass_panel(name + "GlassL", q((0, 0, 0), (0, 0, 1), (1, 0, 1), (1, 0, 0)), inside, glass),
        glass_panel(name + "GlassR", q((0, 1, 0), (0, 1, 1), (1, 1, 1), (1, 1, 0)), inside, glass),
    ]
    if front_glass:
        panes.append(glass_panel(name + "Windshield", q((0, 0, 0), (0, 0, 1), (0, 1, 1), (0, 1, 0)), inside, glass, shrink=(0.82, 0.86)))
    if back_glass:
        panes.append(glass_panel(name + "RearGlass", q((1, 0, 0), (1, 0, 1), (1, 1, 1), (1, 1, 0)), inside, glass, shrink=(0.8, 0.8)))
    return [shell, *panes]


def wheel(name, x, y, sgn, R, rubber, chrome):
    """Lathe-turned tyre with a rounded shoulder, a spoked rim and a hub cap."""
    w = 0.26
    ri = R * 0.64
    prof = [(ri, -w / 2), (R - 0.05, -w / 2), (R - 0.012, -w / 2 + 0.025), (R, -w / 2 + 0.07),
            (R, w / 2 - 0.07), (R - 0.012, w / 2 - 0.025), (R - 0.05, w / 2), (ri, w / 2)]
    tyre = lathe(name + "Tyre", prof, rubber, P["Wheels"], steps=48)
    rim = cyl(name + "Rim", ri + 0.01, w * 0.86, Vector((0, 0, 0)), "z", chrome, P["Wheels"], verts=40, bevel=0.015)
    parts = [tyre, rim]
    face = sgn * w * 0.43  # outer face of the rim
    for k in range(5):
        a = k * math.tau / 5
        sp = box(name + "Spoke", -0.025, 0.025, ri * 0.25, ri * 0.92, -0.02, 0.02, chrome, P["Wheels"], bevel=0.01)
        sp.data.transform(Matrix.Translation((0, 0, face)) @ Matrix.Rotation(a, 4, "Z"))
        parts.append(sp)
    parts.append(cyl(name + "Cap", ri * 0.3, 0.04, Vector((0, 0, face + sgn * 0.02)), "z", chrome, P["Wheels"], verts=24, bevel=0.012))
    # Spin the axle (local Z) onto the car's Y axis and put it in place.
    m = Matrix.Translation((x, y, R)) @ Matrix.Rotation(math.pi / 2, 4, "X")
    for o in parts:
        o.data.transform(m)
    return parts


def smooth01(a, b, x):
    t = 0.0 if b == a else max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def rr_loop(x0, x1, hw, r, fy, side_t, nc=6):
    """Rounded-rectangle plan loop. Returns [(x, y, tag)]; tag says which edge of
    the plan a point sits on: ('F', i) front, ('R', j) right, ('B', i) back,
    ('L', j) left, ('CF',) / ('CB',) corners. side_t: fractions along the straight sides."""
    yi = hw - r
    out = []
    for i, f in enumerate(fy):
        out.append((x0, -yi + 2 * yi * f, ("F", i)))
    for k in range(1, nc):
        a = math.radians(180 - 90 * k / nc)
        out.append((x0 + r + r * math.cos(a), yi + r * math.sin(a), ("CF",)))
    for j, t in enumerate(side_t):
        out.append((x0 + r + (x1 - x0 - 2 * r) * t, hw, ("R", j)))
    for k in range(1, nc):
        a = math.radians(90 - 90 * k / nc)
        out.append((x1 - r + r * math.cos(a), yi + r * math.sin(a), ("CB",)))
    for i, f in enumerate(fy):
        out.append((x1, yi - 2 * yi * f, ("B", i)))
    for k in range(1, nc):
        a = math.radians(-90 * k / nc)
        out.append((x1 - r + r * math.cos(a), -yi + r * math.sin(a), ("CB",)))
    for j in range(len(side_t) - 1, -1, -1):
        out.append((x0 + r + (x1 - x0 - 2 * r) * side_t[j], -hw, ("L", j)))
    for k in range(1, nc):
        a = math.radians(-90 - 90 * k / nc)
        out.append((x0 + r + r * math.cos(a), -yi + r * math.sin(a), ("CF",)))
    return out


def stack(bm, rings, part_of, cap_top=True, cap_bot=True):
    """Lofts closed rings (same point count, tagged as rr_loop) into a shell.
    rings: [(points[(x, y, z)], tags, row)]; part_of(kind, info) -> part id for each new face,
    kind 'side' (info: tags a, b, row) or 'top'/'bot' (info: x centre).
    Returns {face: (kind, info)} so callers can pick regions afterwards."""
    pl = bm.faces.layers.int.get("part") or bm.faces.layers.int.new("part")
    vs = [[bm.verts.new(p) for p in pts] for pts, _, _ in rings]
    meta = {}
    n = len(vs[0])
    tags = rings[0][1]
    for s in range(len(vs) - 1):
        for k in range(n):
            k2 = (k + 1) % n
            f = bm.faces.new((vs[s][k], vs[s][k2], vs[s + 1][k2], vs[s + 1][k]))
            info = (tags[k], tags[k2], rings[s][2])
            f[pl] = part_of("side", info)
            meta[f] = ("side", info)

    def cap(ring, kind):
        R = {t[1]: i for i, t in enumerate(tags) if t[0] == "R"}
        L = {t[1]: i for i, t in enumerate(tags) if t[0] == "L"}
        js = sorted(R)
        for j in range(len(js) - 1):
            q = [ring[R[js[j]]], ring[R[js[j + 1]]], ring[L[js[j + 1]]], ring[L[js[j]]]]
            f = bm.faces.new(q if kind == "top" else list(reversed(q)))
            xc = sum((v.co.x for v in q)) / 4
            f[pl] = part_of(kind, xc)
            meta[f] = (kind, xc)
        # Front and back ends: the U of corner + front points between the side strips.
        iR0, iL0, iRn, iLn = R[js[0]], L[js[0]], R[js[-1]], L[js[-1]]
        front = [ring[i % n] for i in range(iL0, iL0 + n) if True]
        # walk from L0 forward (indices increase, wrapping) to R0
        u = []
        i = iL0
        while True:
            u.append(ring[i])
            if i == iR0:
                break
            i = (i + 1) % n
        back = []
        i = iRn
        while True:
            back.append(ring[i])
            if i == iLn:
                break
            i = (i + 1) % n
        for poly in (u, back):
            f = bm.faces.new(poly if kind == "top" else list(reversed(poly)))
            xc = sum((v.co.x for v in poly)) / len(poly)
            f[pl] = part_of(kind, xc)
            meta[f] = (kind, xc)

    if cap_top:
        cap(vs[-1], "top")
    if cap_bot:
        cap(vs[0], "bot")
    return meta


def inset_regions(bm, faces, thickness, depth, ring_mat=None, ring_part=None):
    """Insets a face region (a door, a window): a soft groove or frame round its edge."""
    if not faces:
        return
    res = bmesh.ops.inset_region(bm, faces=list(faces), thickness=thickness, depth=depth, use_even_offset=True)
    pl = bm.faces.layers.int.get("part")
    for f in res["faces"]:
        if ring_mat is not None:
            f.material_index = ring_mat
        if ring_part is not None:
            f[pl] = ring_part


def regions(faces):
    """Splits a face set into edge-connected islands."""
    faces = set(faces)
    out = []
    while faces:
        seed = faces.pop()
        isl = {seed}
        todo = [seed]
        while todo:
            f = todo.pop()
            for e in f.edges:
                for g in e.link_faces:
                    if g in faces:
                        faces.remove(g)
                        isl.add(g)
                        todo.append(g)
        out.append(isl)
    return out


def subsurf_apply(o, levels=1):
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    m = o.modifiers.new("sub", "SUBSURF")
    m.levels = levels
    m.boundary_smooth = "PRESERVE_CORNERS"
    bpy.ops.object.modifier_apply(modifier=m.name)


def cut(o, cutter, part):
    """Exact boolean difference; faces the cutter makes get `part` and the cutter's material."""
    a = cutter.data.attributes.new("part", "INT", "FACE")
    for d in a.data:
        d.value = part
    m = o.modifiers.new("cut", "BOOLEAN")
    m.object = cutter
    m.operation = "DIFFERENCE"
    m.solver = "EXACT"
    m.material_mode = "TRANSFER"
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    n0 = len(o.data.polygons)
    bpy.ops.object.modifier_apply(modifier=m.name)
    print("cut", cutter.name, n0, "->", len(o.data.polygons))
    bpy.data.objects.remove(cutter)


CUT_SIDE = 14  # temporary part for boolean faces: resolved to Left/Right Side by position


def build_car(kind, paint_rgb=(0.85, 0.2, 0.15)):
    """Lofted, subdivided body: a stack of rounded plan slices for the lower body, another
    for the cabin (raked pillars, tumblehome), glass recessed in rubber seals, door and
    hood panels pressed in as real seams, a wrap-round bumper strip, cut wheel arches."""
    reset()
    paint = mat("Paint", paint_rgb, 0.3)
    trim = mat("Trim", (0.035, 0.037, 0.04), 0.55)
    glass = mat("Glass", (0.05, 0.08, 0.1), 0.05)
    rubber = mat("Rubber", (0.02, 0.02, 0.022), 0.85)
    chrome = mat("Chrome", (0.8, 0.8, 0.82), 0.2, 1.0)
    lamp = mat("Lamp", (0.9, 0.88, 0.75), 0.15)
    tail = mat("TailLamp", (0.55, 0.04, 0.03), 0.2)
    MI = {"paint": 0, "trim": 1, "glass": 2}

    spec = {
        "hatch": dict(L=4.1, W=1.82, R=0.36, belt=0.98, cab=(-0.55, 1.93), top=1.56, rf=0.62, rb=0.28, cr=0.42, drop=0.14,
                      win=[0, 0.06, 0.47, 0.53, 0.93, 1], rear_doors=True, bed=False),
        "van": dict(L=4.7, W=1.9, R=0.37, belt=1.05, cab=(-1.3, 2.33), top=2.02, rf=0.45, rb=0.06, cr=0.34, drop=0.12,
                    win=[0, 0.05, 0.3, 0.34, 0.63, 0.67, 0.96, 1], rear_doors=True, bed=False),
        "pickup": dict(L=5.0, W=1.9, R=0.42, belt=1.1, cab=(-0.75, 0.8), top=1.86, rf=0.5, rb=0.06, cr=0.3, drop=0.12,
                       win=[0, 0.07, 0.93, 1], rear_doors=False, bed=True),
    }[kind]
    L, W, R, belt = spec["L"], spec["W"], spec["R"], spec["belt"]
    hw = W / 2
    zb = R * 0.7
    cab0, cab1 = spec["cab"]
    top = spec["top"]
    cr = spec["cr"]
    wx = (-L / 2 + R + 0.45, L / 2 - R - 0.45)
    x0b, x1b = -L / 2, L / 2

    # Doors (absolute x) and the side sample fractions that land on their edges.
    fx0 = max(cab0 + 0.05, wx[0] + R + 0.14)
    if spec["rear_doors"]:
        # Rear door runs to the arch; the two doors split the gap between arches.
        rx1 = min(cab1 - 0.12, wx[1] - R - 0.02)
        mid = (fx0 + rx1) / 2 + 0.05
        doors = [("Front Door", fx0, mid - 0.015), ("Rear Door", mid + 0.015, rx1)]
    else:
        doors = [("Front Door", fx0, min(cab1 - 0.06, wx[1] - R - 0.14))]
    span = (x1b - x0b - 2 * cr)
    tx = lambda x: (x - (x0b + cr)) / span
    cuts = sorted({0.0, 1.0, *[tx(d[1]) for d in doors], *[tx(d[2]) for d in doors], tx(cab0 - 0.05), tx(cab1)})
    side_t = []
    for a, b in zip(cuts, cuts[1:]):
        k = max(1, int((b - a) * span / 0.28))
        side_t += [a + (b - a) * i / k for i in range(k)]
    side_t.append(1.0)
    side_t = [t for t in side_t if 0 <= t <= 1]
    fy = [0, 0.2, 0.4, 0.6, 0.8, 1]
    dz0, dz1 = zb + 0.16, belt - 0.07

    def drop(x, z):  # hood falls toward the nose; only the upper body bends
        return spec["drop"] * smooth01(cab0, x0b + 0.1, x) * smooth01(belt - 0.35, belt, z)

    bm = bmesh.new()
    pl = bm.faces.layers.int.new("part")

    def ring(x0, x1, w, r, z, inset, row, fyy=fy, st=side_t, droop=True, nc=6):
        pts = rr_loop(x0 + inset, x1 - inset, w - inset, max(0.04, r - inset), fyy, st, nc)
        return ([(x, y, z - (drop(x, z) if droop else 0.0)) for x, y, _ in pts], [t for _, _, t in pts], row)

    def door_of(a, b, row, sgn):
        if row != "door":
            return None
        t = min(a[1], b[1])
        for dname, d0, d1 in doors:
            if tx(d0) - 1e-6 <= side_t[t] and side_t[t + 1] <= tx(d1) + 1e-6:
                return P[f"{'Left' if sgn < 0 else 'Right'} {dname}"]
        return None

    def lower_part(kind_, info):
        if kind_ == "top":
            return P["Hood"] if info < cab0 else P["Back"]
        if kind_ == "bot":
            return P["Left Side"]
        a, b, row = info
        ka, kb = a[0], b[0]
        if "F" in (ka, kb) or "CF" in (ka, kb):
            return P["Front"]
        if "B" in (ka, kb) or "CB" in (ka, kb):
            return P["Back"]
        sgn = 1 if ka == "R" else -1
        return door_of(a, b, row, sgn) or P["Right Side" if sgn > 0 else "Left Side"]

    zl = [(zb, 0.08, "rock"), (zb + 0.035, 0.03, "rock"), (zb + 0.1, 0.006, "rock"), (dz0, 0.0, "door"),
          ((dz0 + dz1) / 2, -0.012, "door"), (dz1, 0.0, "up"), (belt - 0.03, 0.012, "up"), (belt, 0.055, "up")]
    meta = stack(bm, [ring(x0b, x1b, hw, cr, z, ins, row) for z, ins, row in zl], lower_part)
    # Doors: press each panel in with a groove round its edge.
    for part in [P[f"{s} {d[0]}"] for s in ("Left", "Right") for d in doors]:
        inset_regions(bm, [f for f in meta if f.is_valid and f[pl] == part], 0.018, -0.016)
    # Hood panel.
    inset_regions(bm, [f for f, (k, i) in meta.items() if f.is_valid and k == "top" and isinstance(i, float) and x0b + cr * 0.7 < i < cab0 - 0.04], 0.022, -0.014)

    # Bumper strip wrapped round the lower body.
    def band_part(kind_, info):
        if kind_ != "side":
            return P["Left Side"]
        a, b, _ = info
        if "F" in (a[0], b[0]) or "CF" in (a[0], b[0]):
            return P["Front"]
        if "B" in (a[0], b[0]) or "CB" in (a[0], b[0]):
            return P["Back"]
        return P["Right Side" if a[0] == "R" else "Left Side"]

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    lower = obj_from_bm("Body", bm, paint, P["Left Side"])
    for m in (trim, glass):
        lower.data.materials.append(m)

    bm = bmesh.new()
    pl = bm.faces.layers.int.new("part")
    bz = [(zb - 0.03, -0.0, "b"), (zb + 0.0, -0.035, "b"), (zb + 0.17, -0.035, "b"), (zb + 0.2, 0.0, "b")]
    stack(bm, [ring(x0b, x1b, hw, cr, z, ins, row, droop=False) for z, ins, row in bz], band_part)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    band = obj_from_bm("Bumper", bm, trim, P["Front"])

    bm = bmesh.new()
    pl = bm.faces.layers.int.new("part")

    # Cabin: slices up the greenhouse; x ends rake back, sides lean in.
    def cring(z, inset, row):
        t = max(0.0, min(1.0, (z - belt) / (top - belt)))
        x0 = cab0 + spec["rf"] * t
        x1 = cab1 - spec["rb"] * t
        w = hw - 0.07 - 0.1 * t
        return ring(x0, x1, w, cr * 0.75, z, inset, row, fyy=[0, 0.08, 0.5, 0.92, 1],
                    st=[(v) for v in spec["win"]], droop=False, nc=5)

    g0, g1 = belt + 0.09, top - 0.13
    cz = [(belt - 0.1, 0.0, "base"), (belt + 0.0, 0.0, "base"), (g0, 0.0, "glass"), (g1, 0.0, "pillar"),
          (top - 0.035, 0.012, "pillar"), (top - 0.008, 0.045, "pillar"), (top, 0.085, "pillar")]
    win = spec["win"]

    def cab_part(kind_, info):
        if kind_ != "side":
            return P["Roof"]
        a, b, row = info
        if row != "glass":
            return P["Roof"]
        ka, kb = a[0], b[0]
        if ka == kb == "F" and 0 < min(a[1], b[1]) < 3 or ka == kb == "B" and 0 < min(a[1], b[1]) < 3:
            return P["Windows"]
        if ka == kb and ka in ("R", "L"):
            j = min(a[1], b[1])
            if j % 2 == 1:  # odd gaps in `win` are glass, even ones pillars
                return P["Windows"]
        return P["Roof"]

    cmeta = stack(bm, [cring(z, ins, row) for z, ins, row in cz], cab_part, cap_bot=False)
    glass_faces = [f for f in cmeta if f.is_valid and f[pl] == P["Windows"]]
    for f in glass_faces:
        f.material_index = MI["glass"]
    for isl in regions(glass_faces):
        inset_regions(bm, isl, 0.03, -0.014, ring_mat=MI["trim"], ring_part=P["Roof"])
    # Crease every edge where glass, seal and paint meet: subdivision keeps the
    # window outlines crisp instead of melting them into soft blobs.
    cr_layer = bm.edges.layers.float.get("crease_edge") or bm.edges.layers.float.new("crease_edge")
    for e in bm.edges:
        if len(e.link_faces) == 2 and e.link_faces[0].material_index != e.link_faces[1].material_index:
            e[cr_layer] = 1.0
    # ...and their corners, or the creased loops still round off into ovals.
    vc_layer = bm.verts.layers.float.get("crease_vert") or bm.verts.layers.float.new("crease_vert")
    for v in bm.verts:
        if sum(1 for e in v.link_edges if e[cr_layer] > 0) >= 2 and len({f.material_index for f in v.link_faces}) >= 2:
            v[vc_layer] = 1.0

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    cabin = obj_from_bm("Cabin", bm, paint, P["Roof"])
    for m in (trim, glass):
        cabin.data.materials.append(m)
    for o in (lower, band, cabin):
        subsurf_apply(o, 2)

    # Wheel arches through the closed body and bumper; the pickup's bed is scooped out.
    for o in (lower, band):
        for x in wx:
            cut(o, cyl("Arch", R + 0.08, W + 0.6, Vector((x, 0, R)), "y", trim, 0, verts=48), CUT_SIDE)
    if spec["bed"]:
        cut(lower, box("BedCut", cab1 + 0.12, x1b - 0.09, -hw + 0.08, hw - 0.08, zb + 0.24, belt + 0.5, trim, 0, bevel=0.03, seg=3), P["Back"])
    for o in (lower, band):
        pa = o.data.attributes["part"]
        for poly in o.data.polygons:
            if pa.data[poly.index].value == CUT_SIDE:
                pa.data[poly.index].value = HIDDEN  # wheel-well insides: dark, never dirty
    objs = [lower, band, cabin]

    # Lamps, grille, mirrors, handles: small proud pieces on the flat front/back/sides.
    xf = x0b + 0.006
    xr = x1b - 0.006
    lz0, lz1 = belt - 0.27 - spec["drop"] * 0.6, belt - 0.1 - spec["drop"] * 0.9
    for sgn in (-1, 1):
        y0, y1 = sorted((sgn * 0.42, sgn * (hw - cr * 0.85)))
        objs.append(box("Headlamp", xf - 0.03, xf + 0.04, y0, y1, lz0, lz1, lamp, P["Front"], bevel=0.035, seg=3))
        objs.append(box("TailLamp", xr - 0.04, xr + 0.03, y0, y1, belt - 0.3, belt - 0.1, tail, P["Back"], bevel=0.035, seg=3))
        # Mirror on a stalk at the A-pillar.
        my = sgn * (hw - 0.05)
        objs.append(box(f"MirrorArm", cab0 + 0.12, cab0 + 0.2, *sorted((my, my + sgn * 0.12)), belt - 0.02, belt + 0.02, trim, P[f"{'Left' if sgn < 0 else 'Right'} Front Door"], bevel=0.015))
        objs.append(box(f"Mirror", cab0 + 0.08, cab0 + 0.24, *sorted((my + sgn * 0.08, my + sgn * 0.2)), belt - 0.04, belt + 0.1, paint, P[f"{'Left' if sgn < 0 else 'Right'} Front Door"], bevel=0.04, seg=3))
        for dname, d0, d1 in doors:
            # Flush pull in the door's own paint: part of the panel, cleaned with it.
            hx = d1 - 0.26
            hy0, hy1 = sorted((sgn * (hw - 0.004), sgn * (hw + 0.012)))
            objs.append(box("Handle", hx, hx + 0.16, hy0, hy1, dz1 - 0.15, dz1 - 0.115, paint, P[f"{'Left' if sgn < 0 else 'Right'} {dname}"], bevel=0.012, seg=3))
    objs.append(box("Grille", xf - 0.025, xf + 0.04, -0.36, 0.36, zb + 0.25, lz1 - 0.02, trim, P["Front"], bevel=0.03, seg=3))
    for k in range(4):
        z = zb + 0.29 + k * (lz1 - zb - 0.33) / 3.5
        objs.append(box("GrilleBar", xf - 0.035, xf - 0.015, -0.33, 0.33, z, z + 0.022, chrome, P["Front"], bevel=0.008))
    if spec["bed"]:
        objs.append(box("TailgateHandle", xr - 0.005, xr + 0.02, -0.16, 0.16, belt - 0.12, belt - 0.07, trim, P["Back"], bevel=0.01))

    for x in wx:
        for sgn in (-1, 1):
            objs.extend(wheel("Wheel", x, sgn * (hw - 0.14), -sgn, R, rubber, chrome))

    car = join(objs, "Car")
    finish_washable(car, CAR_PARTS, os.path.join(OUT, f"car_{kind}.glb"))



# Cars come from the Realistic Car Pack (vendor/realistic_cars): imported,
# turned to our axes (nose to -X, Z up, wheels on 0), recoloured into our
# materials, and split into washable parts by where each face sits.
PACK_CARS = {  # kind: (fbx name, rear door (B-pillar x, door end x) or None for two doors)
    # The glass runs unbroken under painted pillars, so the B-pillar lines come from the pane breaks.
    "sedan": ("NormalCar1", (0.18, 0.76)),
    "compact": ("NormalCar2", None),
    "suv": ("SUV", (0.17, 0.76)),
    "coupe": ("SportsCar", None),
    "gt": ("SportsCar2", None),
}
PACK_PAINT = {"Blue", "LightBlue", "White", "Orange", "DarkOrange"}  # the pack's body colours


def build_pack_car(kind):
    reset()
    fbx, rear = PACK_CARS[kind]
    bpy.ops.import_scene.fbx(filepath=os.path.join(os.path.dirname(__file__), "..", "vendor", "realistic_cars", fbx + ".fbx"))
    paint = mat("Paint", (0.85, 0.2, 0.15), 0.3)  # recoloured daily
    trim = mat("Trim", (0.035, 0.037, 0.04), 0.55)
    chrome = mat("Chrome", (0.8, 0.8, 0.82), 0.2, 1.0)
    rubber = mat("Rubber", (0.02, 0.02, 0.022), 0.85)
    ours = {"Windows": mat("Glass", (0.05, 0.08, 0.1), 0.05), "Black": trim, "Grey": trim,
            "Headlights": mat("Lamp", (0.9, 0.88, 0.75), 0.15), "TailLights": mat("TailLamp", (0.55, 0.04, 0.03), 0.2)}
    objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # Pack: nose to -Y. Ours: nose to -X, so turn -90 degrees about Z and size it.
    mn = Vector((1e9,) * 3)
    mx = -mn
    for o in objs:
        for v in o.data.vertices:
            mn = Vector(map(min, mn, v.co))
            mx = Vector(map(max, mx, v.co))
    centre = Vector(((mn.x + mx.x) / 2, (mn.y + mx.y) / 2, mn.z))
    turn = Matrix.Rotation(-math.pi / 2, 4, "Z") @ Matrix.Translation(-centre)  # already in metres
    for o in objs:
        o.data.transform(turn)
        o.data.update()
        wheel = "wheel" in o.name.lower()
        for i, m in enumerate(o.data.materials):
            if wheel:
                o.data.materials[i] = rubber if m.name == "Black" else chrome
            else:
                o.data.materials[i] = paint if m.name in PACK_PAINT else ours.get(m.name, chrome)
    body = next(o for o in objs if "wheel" not in o.name.lower())
    wheels = [o for o in objs if o is not body]
    wx = sorted({round(sum((o.matrix_world @ v.co).x for v in o.data.vertices) / len(o.data.vertices), 2) for o in wheels})
    R = max(v.co.z for o in wheels for v in o.data.vertices) / 2
    for o in wheels:
        o["part"] = P["Wheels"]

    # Side windows give the door lines: the B-pillar sits in the gap between windows.
    me = body.data
    glass_i = [i for i, m in enumerate(me.materials) if m.name == "Glass"]
    side_glass = sorted((min(me.vertices[v].co.x for v in p.vertices), max(me.vertices[v].co.x for v in p.vertices))
                        for p in me.polygons if p.material_index in glass_i and abs(p.normal.y) > 0.6 and p.center.y < 0)
    runs = []
    for a, b in side_glass:  # merge overlapping panes into window runs
        if runs and a < runs[-1][1] + 0.005:
            runs[-1][1] = max(runs[-1][1], b)
        else:
            runs.append([a, b])
    d0 = wx[0] + R * 1.12
    d_end = wx[-1] - R * 1.12
    if rear:
        doors = [("Front Door", d0, rear[0]), ("Rear Door", rear[0], min(d_end, rear[1]))]
    else:
        doors = [("Front Door", d0, min(d_end, runs[0][1] + 0.06))]
    windshield = [p for p in me.polygons if p.material_index in glass_i and p.normal.x < -0.3 and p.center.x < 0]
    hood_end = min(p.center.x for p in windshield) if windshield else 0
    rear_glass = [p for p in me.polygons if p.material_index in glass_i and p.normal.x > 0.3 and p.center.x > hood_end + 0.6]
    roof_end = max(p.center.x for p in rear_glass) if rear_glass else max(v.co.x for v in me.vertices) - 0.15
    sill = R * 1.0
    print(kind, "wheels", wx, "R", round(R, 2), "windows", [[round(a, 2), round(b, 2)] for a, b in runs], "doors", [(n, round(a, 2), round(b, 2)) for n, a, b in doors])

    # Cut real edges at the door lines so faces end where the doors do.
    bm = bmesh.new()
    bm.from_mesh(me)
    for x in sorted({x for _, a, b in doors for x in (a, b)}):
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(x, 0, 0), plane_no=(1, 0, 0))
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, sill), plane_no=(0, 0, 1))
    pl = bm.faces.layers.int.new("part")
    for f in bm.faces:
        c, n = f.calc_center_median(), f.normal
        side = "Left" if c.y < 0 else "Right"
        if f.material_index in glass_i:
            part = "Windows"
        elif n.z > 0.55:
            part = "Hood" if c.x < hood_end else ("Back" if c.x > roof_end + 0.05 else "Roof")
        elif n.x < -0.55:
            part = "Front"
        elif n.x > 0.55:
            part = "Back"
        else:
            part = f"{side} Side"
            for dn, a, b in doors:
                if a < c.x < b and c.z > sill:
                    part = f"{side} {dn}"
        f[pl] = P[part]
    bm.to_mesh(me)
    bm.free()
    body["part"] = 0

    car = join(objs, "Car")
    finish_washable(car, CAR_PARTS, os.path.join(OUT, f"car_{kind}.glb"))


# ---------------------------------------------------------------- dishes

def build_dish(kind):
    reset()
    glaze = mat("Ceramic", (0.92, 0.91, 0.88), 0.18)
    band = mat("Paint", (0.15, 0.45, 0.8), 0.2)  # recoloured daily like car paint
    if kind == "plate":
        parts = ["Plate"]
        prof = [(0.0, 0.012), (0.085, 0.012), (0.1, 0.018), (0.13, 0.03), (0.135, 0.033), (0.138, 0.03),
                (0.133, 0.022), (0.1, 0.008), (0.07, 0.0), (0.0, 0.0)]
        o = lathe("Plate", prof, glaze, 0)
        recolor_faces(o, band, lambda c, n: 0.118 < c.xy.length < 0.14)
        objs = [o]
    elif kind == "bowl":
        parts = ["Inside", "Outside"]
        prof = [(0.0, 0.012), (0.04, 0.012), (0.07, 0.025), (0.095, 0.05), (0.108, 0.08), (0.112, 0.085),
                (0.117, 0.083), (0.112, 0.05), (0.09, 0.02), (0.05, 0.0), (0.0, 0.0)]
        o = lathe("Bowl", prof, glaze, 0)
        set_part_faces(o, lambda c, n: 0 if (n.z > 0.2 and c.xy.length < 0.108) or (n.xy.dot(c.xy) < 0) else 1)
        recolor_faces(o, band, lambda c, n: c.z > 0.068 and n.xy.dot(c.xy) > 0)
        objs = [o]
    else:  # mug
        parts = ["Inside", "Outside", "Handle"]
        prof = [(0.0, 0.012), (0.042, 0.012), (0.044, 0.105), (0.048, 0.11), (0.052, 0.105),
                (0.052, 0.01), (0.045, 0.0), (0.0, 0.0)]
        o = lathe("Mug", prof, glaze, 1)
        set_part_faces(o, lambda c, n: 0 if (c.xy.length < 0.046 and c.z < 0.107) else 1)
        recolor_faces(o, band, lambda c, n: 0.04 < c.z < 0.06 and c.xy.length > 0.05)
        bm = bmesh.new()
        bmesh.ops.create_circle(bm, segments=12, radius=0.009)
        # Sweep a small circle along a C-shaped path for the handle.
        path = [Vector((0.05 + 0.03 * math.sin(a), 0, 0.058 + 0.032 * math.cos(a))) for a in [i * math.pi / 10 for i in range(11)]]
        bm.free()
        curve = bpy.data.curves.new("HandlePath", "CURVE")
        curve.dimensions = "3D"
        sp = curve.splines.new("POLY")
        sp.points.add(len(path) - 1)
        for i, p in enumerate(path):
            sp.points[i].co = (*p, 1)
        curve.bevel_depth = 0.009
        curve.bevel_resolution = 3
        h = bpy.data.objects.new("Handle", curve)
        bpy.context.scene.collection.objects.link(h)
        bpy.context.view_layer.objects.active = h
        h.select_set(True)
        bpy.ops.object.convert(target="MESH")
        h = bpy.context.active_object
        h.data.materials.append(glaze)
        h["part"] = 2
        objs = [o, h]
    d = join(objs, kind.capitalize())
    finish_washable(d, parts, os.path.join(OUT, f"dish_{kind}.glb"), smooth_angle=60)



def build_bear():
    """A sitting teddy bear (~0.33 m), the second job of the shift. Built like a
    sculpt, not a pile of balls: block out with ellipsoids, union them into one skin
    with a voxel remesh (a sampled signed-distance field), relax the joins with a
    volume-preserving Laplacian smooth so limbs grow out of the body, then paint the
    cream muzzle / belly / paw pads / inner ears onto that skin by nearest shape.
    Eyes and nose are separate glossy beads and the bow tie is its own fabric, as on
    a real teddy."""
    reset()
    fur = mat("Fur", (0.42, 0.24, 0.11), 0.95)
    cream = mat("Cream", (0.8, 0.64, 0.44), 0.95)
    black = mat("Trim", (0.02, 0.018, 0.016), 0.25)
    bow = mat("Paint", (0.8, 0.15, 0.15), 0.6)  # recoloured daily
    parts = ["Head", "Body", "Arms", "Legs"]
    H, B, A, L = range(4)

    def ell_matrix(c, r, rot=(0, 0, 0)):
        return Matrix.Translation(c) @ Matrix.Rotation(rot[2], 4, "Z") @ Matrix.Rotation(rot[1], 4, "Y") @ Matrix.Rotation(rot[0], 4, "X") @ Matrix.Diagonal((*r, 1))

    def blob(name, m, material, part, seg=20):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=seg // 2, radius=1.0)
        bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
        return obj_from_bm(name, bm, material, part)

    # name, centre, radii, rotation, cream?, part
    shapes = [
        ("Body", (0, 0, 0.105), (0.085, 0.075, 0.1), (0, 0, 0), False, B),
        ("Belly", (0, -0.045, 0.1), (0.058, 0.04, 0.068), (0, 0, 0), True, B),
        ("Head", (0, -0.01, 0.245), (0.076, 0.069, 0.07), (0, 0, 0), False, H),
        ("Muzzle", (0, -0.066, 0.228), (0.036, 0.03, 0.028), (0, 0, 0), True, H),
    ]
    for sx in (-1, 1):
        shapes += [
            ("Ear", (sx * 0.056, -0.004, 0.303), (0.028, 0.016, 0.028), (0, 0, 0), False, H),
            ("EarIn", (sx * 0.056, -0.016, 0.301), (0.016, 0.008, 0.016), (0, 0, 0), True, H),
            ("Arm", (sx * 0.083, -0.028, 0.135), (0.031, 0.031, 0.066), (0.5, sx * -0.3, 0), False, A),
            ("Leg", (sx * 0.05, -0.063, 0.042), (0.038, 0.066, 0.038), (0, 0, 0), False, L),
            ("Pad", (sx * 0.05, -0.122, 0.044), (0.027, 0.012, 0.027), (0, 0, 0), True, L),
        ]
    mats = [ell_matrix(Vector(c), r, rot) for _, c, r, rot, _, _ in shapes]
    skin = join([blob(n, m, fur, 0) for (n, *_), m in zip(shapes, mats)], "BearSkin")
    # SDF union: voxel remesh fuses every shell into one closed surface.
    skin.data.remesh_voxel_size = 0.0045
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = skin
    skin.select_set(True)
    bpy.ops.object.voxel_remesh()
    # Relax the creases into soft fillets without shrinking the bear.
    sm = skin.modifiers.new("relax", "LAPLACIANSMOOTH")
    sm.iterations = 32
    sm.lambda_factor = 0.8
    sm.use_volume_preserve = True
    bpy.ops.object.modifier_apply(modifier=sm.name)
    dec = skin.modifiers.new("dec", "DECIMATE")
    dec.ratio = min(1.0, 2400 / max(1, len(skin.data.polygons)))
    bpy.ops.object.modifier_apply(modifier=dec.name)
    while skin.data.materials:
        skin.data.materials.pop()
    skin.data.materials.append(fur)
    skin.data.materials.append(cream)
    # Paint + tag each face by the shape it sits closest to (normalised ellipsoid distance).
    inv = [m.inverted() for m in mats]
    mw = skin.matrix_world
    fparts = []
    for poly in skin.data.polygons:
        c = mw @ poly.center
        k = min(range(len(shapes)), key=lambda i: (inv[i] @ c).length - (0.15 if shapes[i][4] else 0.0))
        poly.material_index = 1 if shapes[k][4] else 0
        fparts.append(shapes[k][5])
    if "part" in skin.data.attributes:  # left by the blockout join; the per-face tags below replace it
        skin.data.attributes.remove(skin.data.attributes["part"])
    skin["part"] = B
    skin["face_parts"] = fparts
    objs = [skin]
    beads = [("Nose", (0, -0.095, 0.238), (0.012, 0.008, 0.009), (0, 0, 0))]
    for sx in (-1, 1):
        beads.append(("Eye", (sx * 0.027, -0.072, 0.258), (0.009, 0.007, 0.01), (0, 0, 0)))
        objs.append(blob("Bow", ell_matrix(Vector((sx * 0.025, -0.064, 0.183)), (0.025, 0.012, 0.016), (0, sx * 0.25, 0)), bow, B, seg=16))
    objs.append(blob("Knot", ell_matrix(Vector((0, -0.072, 0.183)), (0.011, 0.01, 0.011)), bow, B, seg=12))
    objs += [blob(n, ell_matrix(Vector(c), r, rot), black, H, seg=12) for n, c, r, rot in beads]
    bear = join(objs, "Bear")
    finish_washable(bear, parts, os.path.join(OUT, "toy_bear.glb"), smooth_angle=80)

# ---------------------------------------------------------------- wash bay (not washable)

_BLOBS = 0
CANOPY_RES = 0.13  # metaball step for tree canopies (the far-off world uses a coarser one)


def blob(name, material, elems, res=0.08, threshold=0.6):
    """Metaball cluster (canopy, bush): soft lumpy forms instead of faceted spheres."""
    global _BLOBS
    _BLOBS += 1
    name = f"{name}x{_BLOBS}"  # metaballs sharing a base name fuse into one family
    mb = bpy.data.metaballs.new(name)
    mb.resolution = mb.render_resolution = res
    mb.threshold = threshold
    o = bpy.data.objects.new(name, mb)
    bpy.context.scene.collection.objects.link(o)
    for co, rad in elems:
        e = mb.elements.new()
        e.co = co
        e.radius = rad
        e.stiffness = 2.0
    o.data.materials.append(material)
    return o


def convert_metas(ratio=0.5):
    """Metaballs -> smooth meshes (decimated). Returns the new mesh objects."""
    out = []
    for nm in [o.name for o in bpy.context.scene.objects if o.type == "META"]:
        o = bpy.data.objects.get(nm)
        if o is None or o.type != "META":
            continue
        bpy.ops.object.select_all(action="DESELECT")
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        bpy.ops.object.convert(target="MESH")
        m = bpy.context.active_object
        if ratio < 1:
            d = m.modifiers.new("dec", "DECIMATE")
            d.ratio = ratio
            bpy.ops.object.modifier_apply(modifier=d.name)
        for p in m.data.polygons:
            p.use_smooth = True
        m["soft"] = 1
        out.append(m)
    for o in [o for o in bpy.context.scene.objects if o.type == "META"]:
        bpy.data.objects.remove(o)
    return out


def soft_tree(rnd, x, y, sc, trunk_m, leaf_mats):
    """Tapered trunk, two branches and a lumpy canopy."""
    out = [cyl("Trunk", 0.17 * sc, 2.3 * sc, Vector((x, y, 1.15 * sc)), "z", trunk_m, verts=14, r2=0.1 * sc)]
    for k in range(2):
        a = rnd.uniform(0, math.tau)
        b = cyl("Branch", 0.07 * sc, 1.0 * sc, Vector((0, 0, 0.5 * sc)), "z", trunk_m, verts=8, r2=0.035 * sc)
        b.data.transform(Matrix.Rotation(0.7, 4, "X"))
        b.data.transform(Matrix.Rotation(a, 4, "Z"))
        b.data.transform(Matrix.Translation((x, y, (1.5 + 0.3 * k) * sc)))
        out.append(b)
    c = Vector((x, y, 2.9 * sc))
    el = [(c, 1.15 * sc)]
    for k in range(rnd.randint(6, 9)):
        th, ph = rnd.uniform(0, math.tau), rnd.uniform(-0.5, 1.1)
        d = Vector((math.cos(th) * math.cos(ph), math.sin(th) * math.cos(ph), math.sin(ph) * 0.75))
        el.append((c + d * rnd.uniform(0.75, 1.05) * sc, rnd.uniform(0.55, 0.85) * sc))
    out.append(blob("Canopy", rnd.choice(leaf_mats), el, res=CANOPY_RES * sc))
    return out


def bush(rnd, x0, x1, y, h, m, depth=1.0):
    """Lumpy hedge run from x0 to x1."""
    el = []
    x = x0
    while x <= x1:
        el.append((Vector((x, y + rnd.uniform(-0.1, 0.1), h * 0.55)), rnd.uniform(0.6, 0.8) * depth))
        el.append((Vector((x + 0.3, y + rnd.uniform(-0.15, 0.15), h * 0.85)), rnd.uniform(0.4, 0.55) * depth))
        x += 0.75
    return blob("Bush", m, el, res=0.11)


# ---------------------------------------------------------------- wash bay
def build_bay():
    reset()
    slab = mat("Concrete", (0.55, 0.54, 0.51), 0.7)
    slab2 = mat("ConcreteDark", (0.42, 0.41, 0.39), 0.75)
    brand = mat("Brand", (0.02, 0.32, 0.42), 0.45)
    hivis = mat("HiVis", (1.0, 0.68, 0.02), 0.45)
    steel = mat("Steel", (0.55, 0.57, 0.6), 0.35, 0.8)
    wall = mat("Wall", (0.82, 0.8, 0.74), 0.85)
    wood = mat("Wood", (0.45, 0.27, 0.13), 0.7)
    hedge = mat("Hedge", (0.12, 0.32, 0.1), 0.95)
    trunk = mat("Trunk", (0.3, 0.19, 0.1), 0.9)
    leaf = mat("Leaf", (0.2, 0.5, 0.16), 0.9)
    grate = mat("Grate", (0.06, 0.06, 0.065), 0.5, 0.6)
    white = mat("Sink", (0.9, 0.9, 0.9), 0.25)
    rubber = mat("Hose", (0.05, 0.05, 0.05), 0.6)

    # Concrete slabs with real joints between them.
    for i in range(-3, 3):
        for j in range(-2, 3):
            m = slab if (i + j) % 2 else slab2
            box("Slab", i * 2 + 0.015, i * 2 + 1.985, j * 2 - 1 + 0.015, j * 2 + 0.985, -0.06, 0.0, m, bevel=0.012, seg=1)
    # Drain channel with grate bars across the front of the bay.
    box("Drain", -5.2, 5.2, 2.92, 3.08, -0.02, 0.003, grate, bevel=0)
    for k in range(-52, 53):
        box("Bar", k * 0.1 - 0.012, k * 0.1 + 0.012, 2.93, 3.07, 0.0, 0.006, steel, bevel=0)
    # Yellow bay lines.
    for x in (-3.6, 3.6):
        box("Line", x - 0.06, x + 0.06, -4.4, 2.5, 0.0, 0.004, hivis, bevel=0)

    # Back wall and canopy on four posts, with the brand band.
    box("BackWall", -6.2, 6.2, -5.4, -5.1, 0.0, 3.4, wall, bevel=0.03)
    for k in range(-12, 13):
        box("Rib", k * 0.5 - 0.04, k * 0.5 + 0.04, -5.12, -5.05, 0.1, 3.3, wall, bevel=0.01)
    box("WallStripe", -6.2, 6.2, -5.06, -5.03, 1.0, 1.25, brand, bevel=0)
    for x, y in ((-6.0, -5.0), (6.0, -5.0), (-6.0, 2.6), (6.0, 2.6)):
        box("Post", x - 0.12, x + 0.12, y - 0.12, y + 0.12, 0.0, 4.0, steel, bevel=0.03)
        box("PostFoot", x - 0.2, x + 0.2, y - 0.2, y + 0.2, 0.0, 0.25, hivis, bevel=0.03)
    box("Roof", -6.6, 6.6, -5.6, 3.1, 4.0, 4.18, wall, bevel=0.04)
    box("Fascia", -6.65, 6.65, 3.05, 3.15, 3.65, 4.2, brand, bevel=0.02)
    bpy.ops.object.text_add(location=(0, 3.16, 3.73), rotation=(math.pi / 2, 0, 0))
    t = bpy.context.active_object
    t.data.body = "RINSE"
    t.data.align_x = "CENTER"
    t.data.size = 0.42
    t.data.extrude = 0.02
    bpy.ops.object.convert(target="MESH")
    t = bpy.context.active_object
    t.data.materials.append(hivis)
    t.rotation_euler = (math.pi / 2, 0, math.pi)  # face out of the bay toward the camera side
    t.location = (0, 3.18, 3.73)

    # Hose reel on the wall.
    cyl("Reel", 0.35, 0.12, Vector((4.2, -4.95, 1.4)), "y", hivis, verts=32, bevel=0.02)
    cyl("ReelHose", 0.27, 0.16, Vector((4.2, -4.92, 1.4)), "y", rubber, verts=32)
    cyl("ReelHub", 0.08, 0.2, Vector((4.2, -4.9, 1.4)), "y", steel, verts=16)

    # Dish station: plank table, steel sink with a gooseneck tap, a drying rack,
    # soap and a sponge. The dishes sit at x -5.55 / -5.2 on the planks (z 0.88).
    tx, ty = -5.0, 0.2
    wood2 = mat("WoodLight", (0.58, 0.38, 0.2), 0.65)
    for k in range(7):
        y0 = ty - 0.45 + k * 0.13
        box("Plank", tx - 0.85, tx + 0.85, y0 + 0.004, y0 + 0.126, 0.82, 0.88, wood if k % 2 else wood2, bevel=0.008, seg=2)
    for dx in (-0.75, 0.75):
        for dy in (-0.38, 0.38):
            box("Leg", tx + dx - 0.045, tx + dx + 0.045, ty + dy - 0.045, ty + dy + 0.045, 0.0, 0.82, wood, bevel=0.012)
        box("Brace", tx + dx - 0.03, tx + dx + 0.03, ty - 0.38, ty + 0.38, 0.2, 0.27, wood, bevel=0.01)
    box("Apron", tx - 0.78, tx + 0.78, ty - 0.42, ty - 0.38, 0.7, 0.82, wood, bevel=0.01)
    box("Apron", tx - 0.78, tx + 0.78, ty + 0.38, ty + 0.42, 0.7, 0.82, wood, bevel=0.01)
    basin = box("Sink", tx + 0.2, tx + 0.78, ty - 0.33, ty + 0.33, 0.86, 1.02, steel, bevel=0.025, seg=3)
    hole = box("SinkHole", tx + 0.25, tx + 0.73, ty - 0.28, ty + 0.28, 0.9, 1.2, steel, bevel=0.03, seg=3)
    mm = basin.modifiers.new("hole", "BOOLEAN")
    mm.object = hole
    mm.operation = "DIFFERENCE"
    mm.solver = "EXACT"
    bpy.context.view_layer.objects.active = basin
    bpy.ops.object.modifier_apply(modifier=mm.name)
    bpy.data.objects.remove(hole)
    box("SinkWater", tx + 0.26, tx + 0.72, ty - 0.27, ty + 0.27, 0.9, 0.93, mat("SinkWater", (0.45, 0.65, 0.75), 0.05), bevel=0.0)
    tube("Tap", [(tx + 0.74, ty, 1.0), (tx + 0.74, ty, 1.3), (tx + 0.6, ty, 1.36), (tx + 0.5, ty, 1.24)], 0.016, steel)
    for dy in (-0.09, 0.09):
        cyl("TapKnob", 0.03, 0.04, Vector((tx + 0.74, ty + dy, 1.06)), "z", hivis, verts=12, bevel=0.008)
    # Soap bottle and sponge.
    lathe("Soap", [(0.0, 0.88), (0.05, 0.88), (0.055, 0.9), (0.055, 1.05), (0.03, 1.1), (0.012, 1.12), (0.012, 1.16), (0.0, 1.16)],
          mat("SoapBottle", (0.2, 0.75, 0.9), 0.2), steps=32).location = (tx + 0.8, ty - 0.4, 0)  # far corner, out of the dish view
    box("Sponge", tx + 0.1, tx + 0.22, ty + 0.12, ty + 0.2, 0.88, 0.92, mat("SpongeY", (1.0, 0.85, 0.25), 0.9), bevel=0.01)
    box("SpongeG", tx + 0.1, tx + 0.22, ty + 0.12, ty + 0.2, 0.92, 0.935, mat("SpongeG", (0.15, 0.55, 0.25), 0.9), bevel=0.005)

    # Bucket and cones on the pad.
    cyl("Bucket", 0.17, 0.32, Vector((-3.0, -3.8, 0.16)), "z", hivis, verts=24, r2=0.2)
    for x, y in ((3.0, 2.2), (-3.1, 2.3)):
        cyl("Cone", 0.18, 0.5, Vector((x, y, 0.25)), "z", mat("Cone", (1.0, 0.3, 0.05), 0.5), verts=20, r2=0.03)

    # Garden around: hedges, fence, a few chunky trees.
    rnd = __import__("random").Random(3)
    # Hedges and trees now come from the nature kit, scattered in the client (scenery.ts).
    for y in range(-8, 12, 2):
        for sx in (-13, 13):
            box("Fence", sx - 0.04, sx + 0.04, y - 1.0, y + 0.95, 0.0, 1.3, wood, bevel=0.01)
            box("FenceRail", sx - 0.06, sx + 0.06, y - 1.0, y + 1.0, 0.95, 1.05, wood, bevel=0.01)
    leaf2 = mat("Leaf2", (0.28, 0.55, 0.2), 0.9)
    for x, y, s in ((-9, -6.5, 1.0), (9.5, -6.8, 1.2), (-10.5, 6, 0.9), (10, 7.5, 1.1), (0, -11, 1.3)):
        pass

    for o in list(bpy.context.scene.objects):
        if o.type == "CURVE":
            bpy.ops.object.select_all(action="DESELECT")
            bpy.context.view_layer.objects.active = o
            o.select_set(True)
            bpy.ops.object.convert(target="MESH")
    convert_metas(0.5)
    for o in bpy.context.scene.objects:
        if o.type == "MESH" and not o.get("soft"):
            bpy.ops.object.select_all(action="DESELECT")
            bpy.context.view_layer.objects.active = o
            o.select_set(True)
            bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35))
    # ~200 small objects would be ~200 draw calls: join them into two meshes, one that
    # casts shadows and one that doesn't (the canopy would shade the whole bay; lines,
    # text and drains are flat). three.js still draws one call per material.
    groups = {"Cast": [], "NoCast": []}
    for o in bpy.context.scene.objects:
        if o.type == "MESH":
            flat = any(k in o.name for k in ("Roof", "Fascia", "Text", "Slab", "Drain", "Bar", "Line"))
            groups["NoCast" if flat else "Cast"].append(o)
    for name, objs in groups.items():
        if not objs:
            continue
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.join()
        bpy.context.active_object.name = name
    export(os.path.join(OUT, "bay.glb"))
    print("bay.glb written", [o.name for o in bpy.context.scene.objects])


# ---------------------------------------------------------------- neighbourhood (not washable)

# ---------------------------------------------------------------- vendored CC0 / CC-BY assets (see CREDITS.md)

VENDOR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "vendor")
_TEMPLATES = {}


def vendor_glb(rel, prep=None):
    """Imports vendor/<rel> once as a hidden template mesh (joined, transforms applied)."""
    if rel in _TEMPLATES:
        return _TEMPLATES[rel]
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(VENDOR, rel))
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    t = bpy.context.active_object
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in new:
        if o != t and o.name in bpy.data.objects:
            bpy.data.objects.remove(o)
    for c in list(t.users_collection):
        c.objects.unlink(t)  # template stays out of the scene (and the export)
    if prep:
        prep(t)
    _TEMPLATES[rel] = t
    return t


def place(t, x, y, rot, s):
    o = t.copy()
    o.data = t.data.copy()
    bpy.context.scene.collection.objects.link(o)
    o.matrix_world = Matrix.Translation((x, y, 0)) @ Matrix.Rotation(rot, 4, "Z") @ Matrix.Scale(s, 4)
    o["soft"] = 1  # keep the asset's own shading
    return o


def tile_mat(name, stem, size=512):
    """Poly Haven texture set (diffuse + GL normal) as a tiling material."""
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    d = nt.nodes.new("ShaderNodeTexImage")
    d.image = bpy.data.images.load(os.path.join(VENDOR, "polyhaven", f"{stem}_diff_1k.jpg"))
    d.image.scale(size, size)
    nt.links.new(d.outputs["Color"], b.inputs["Base Color"])
    n = nt.nodes.new("ShaderNodeTexImage")
    n.image = bpy.data.images.load(os.path.join(VENDOR, "polyhaven", f"{stem}_nor_gl_1k.jpg"))
    n.image.colorspace_settings.name = "Non-Color"
    n.image.scale(size, size)
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(n.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    b.inputs["Roughness"].default_value = 0.8
    m.diffuse_color = (0.6, 0.3, 0.2, 1)
    return m


def retile_roof(t, m, tile, scale):
    """Kenney roofs are the green swatch of its colour atlas: swap those faces to a real
    tile texture, UVs projected on each roof plane (rows run along the ridge)."""
    img = None
    for mm in t.data.materials:
        for nd in (mm.node_tree.nodes if mm and mm.use_nodes else []):
            if nd.type == "TEX_IMAGE" and nd.image:
                img = nd.image
    if img is None:
        return
    W, H = img.size
    px = img.pixels[:]
    t.data.materials.append(m)
    mi = len(t.data.materials) - 1
    uv = t.data.uv_layers.active.data
    zmax = max(v.co.z for v in t.data.vertices)
    Z = Vector((0, 0, 1))
    for p in t.data.polygons:
        if p.normal.z < 0.2 or p.center.z < zmax * 0.35:
            continue
        u = sum(uv[l].uv.x for l in p.loop_indices) / p.loop_total
        v = sum(uv[l].uv.y for l in p.loop_indices) / p.loop_total
        i = (min(H - 1, int((v % 1) * H)) * W + min(W - 1, int((u % 1) * W))) * 4
        r, g, b = px[i], px[i + 1], px[i + 2]
        if not (g > r * 1.15 and g > b * 1.15):
            continue
        p.material_index = mi
        n = Vector(p.normal)
        e1 = n.cross(Z)
        e1 = e1.normalized() if e1.length > 1e-4 else Vector((1, 0, 0))
        e2 = n.cross(e1).normalized()
        for l in p.loop_indices:
            co = t.data.vertices[t.data.loops[l].vertex_index].co * scale
            uv[l].uv = (co.dot(e1) / tile, co.dot(e2) / tile)


# One theme for the street: Kenney's house blocks recoloured into Rinse's palette
# (soft pastel walls, warm or slate roofs) instead of its green-and-white default.
HOUSE_THEMES = [
    ((244, 232, 214), (196, 98, 72)),   # cream / terracotta
    ((214, 232, 226), (74, 96, 120)),   # mint / slate
    ((246, 214, 196), (122, 150, 112)), # peach / sage
    ((222, 230, 244), (160, 86, 82)),   # powder blue / brick
]
K_ROOF = (97, 203, 139)
K_WALLS = [(255, 255, 255), (253, 228, 199)]


_THEMED = {}  # palette variant -> recoloured material, shared by every house using it


def theme_kenney(t, variant):
    import numpy as np
    variant %= len(HOUSE_THEMES)
    wall, roof = HOUSE_THEMES[variant]
    src = next(m for m in t.data.materials if m and m.use_nodes)
    node = next(n for n in src.node_tree.nodes if n.type == "TEX_IMAGE" and n.image)
    img = node.image
    W, H = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4)
    out = px.copy()

    def swap(old, new):
        hit = np.all(np.abs(px[:, :3] - np.array(old) / 255.0) < 0.02, axis=1)
        out[hit, :3] = np.array(new) / 255.0

    if variant in _THEMED:
        themed = _THEMED[variant]
    else:
        swap(K_ROOF, roof)
        for w in K_WALLS:
            swap(w, wall)
        themed = None
    # A brand-new image (not a copy of the file-backed one): the exporter would
    # otherwise re-read the original PNG from disk and drop the recolour.
    if themed is None:
        themed_img = bpy.data.images.new(f"houses_{variant}", W, H, alpha=True)
        themed_img.pixels[:] = out.ravel()
        themed_img.file_format = "PNG"
        themed_img.pack()
        themed = src.copy()
        themed.name = f"House_{variant}"
        next(n for n in themed.node_tree.nodes if n.type == "TEX_IMAGE").image = themed_img
        _THEMED[variant] = themed
    # Low green bits are yard bushes, not roof: they keep the plant-green atlas.
    t.data.materials.clear()
    t.data.materials.append(themed)
    t.data.materials.append(src)
    uv = t.data.uv_layers.active.data
    zmax = max(v.co.z for v in t.data.vertices)
    g = np.array(K_ROOF) / 255.0
    for p in t.data.polygons:
        p.material_index = 0
        if p.center.z > zmax * 0.35:
            continue
        u = sum(uv[l].uv.x for l in p.loop_indices) / p.loop_total
        v = sum(uv[l].uv.y for l in p.loop_indices) / p.loop_total
        i = min(H - 1, int((v % 1) * H)) * W + min(W - 1, int((u % 1) * W))
        if np.all(np.abs(px[i, :3] - g) < 0.02):
            p.material_index = 1


def build_world():
    """The street around the wash bay: road, pavements, houses, trees, lamps and
    hills on the horizon, so the background is a place instead of empty lawn."""
    reset()
    asphalt = mat("Asphalt", (0.09, 0.095, 0.1), 0.85)
    paving = mat("Paving", (0.62, 0.6, 0.56), 0.8)
    paint_line = mat("RoadLine", (0.95, 0.93, 0.85), 0.6)
    trim = mat("HouseTrim", (0.95, 0.94, 0.9), 0.6)
    glass = mat("HouseGlass", (0.18, 0.32, 0.42), 0.08)
    door_c = mat("Door", (0.18, 0.3, 0.45), 0.5)
    shutter = mat("Shutter", (0.16, 0.36, 0.3), 0.6)
    trunk = mat("Bark", (0.32, 0.21, 0.12), 0.9)
    leaves = [mat("Leaf1", (0.2, 0.48, 0.16), 0.85), mat("Leaf2", (0.28, 0.55, 0.2), 0.85), mat("Leaf3", (0.16, 0.4, 0.18), 0.85)]
    hill = [mat("Hill1", (0.32, 0.55, 0.24), 1.0), mat("Hill2", (0.26, 0.48, 0.22), 1.0)]
    metal = mat("LampPost", (0.2, 0.22, 0.24), 0.4, 0.7)
    bulb = mat("Bulb", (1.0, 0.95, 0.8), 0.3)
    walls = [mat(f"Wall{i}", c, 0.85) for i, c in enumerate([(0.93, 0.86, 0.72), (0.72, 0.86, 0.8), (0.95, 0.74, 0.62), (0.7, 0.8, 0.92), (0.96, 0.92, 0.84)])]
    roofs = [mat(f"Roof{i}", c, 0.7) for i, c in enumerate([(0.62, 0.26, 0.18), (0.25, 0.3, 0.36), (0.45, 0.2, 0.2), (0.3, 0.38, 0.3)])]
    rnd = __import__("random").Random(7)
    objs = []

    def roof_prism(x0, x1, y0, y1, z0, h, m):
        """Gable roof along X with a small overhang."""
        bm = bmesh.new()
        ym = (y0 + y1) / 2
        a = [bm.verts.new((x, y, z)) for (x, y, z) in [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)]]
        r0 = bm.verts.new((x0, ym, z0 + h))
        r1 = bm.verts.new((x1, ym, z0 + h))
        bm.faces.new([a[0], a[1], r1, r0])
        bm.faces.new([a[2], a[3], r0, r1])
        bm.faces.new([a[0], r0, a[3]])
        bm.faces.new([a[1], a[2], r1])
        bm.faces.new([a[3], a[2], a[1], a[0]])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.04, segments=2, profile=0.5, affect="EDGES")
        return obj_from_bm("Roof", bm, m, 0)

    def house(cx, cy, face, w, d, h):
        """A two-storey house facing +Y (face=1) or -Y (face=-1)."""
        wall = rnd.choice(walls)
        rm = rnd.choice(roofs)
        x0, x1, y0, y1 = cx - w / 2, cx + w / 2, cy - d / 2, cy + d / 2
        out = [box("House", x0, x1, y0, y1, 0, h, wall, bevel=0.06, seg=2)]
        out.append(box("Plinth", x0 - 0.05, x1 + 0.05, y0 - 0.05, y1 + 0.05, 0, 0.35, trim, bevel=0.03))
        out.append(roof_prism(x0 - 0.35, x1 + 0.35, y0 - 0.4, y1 + 0.4, h, d * 0.42, rm))
        yf = y1 if face > 0 else y0
        s = face
        # Door, porch roof and step on the front.
        out.append(box("Door", cx - 0.5, cx + 0.5, *sorted((yf, yf + s * 0.06)), 0.25, 2.3, door_c, bevel=0.03))
        out.append(box("Porch", cx - 0.9, cx + 0.9, *sorted((yf, yf + s * 0.9)), 2.5, 2.62, trim, bevel=0.04))
        out.append(box("Step", cx - 0.8, cx + 0.8, *sorted((yf, yf + s * 0.7)), 0, 0.22, trim, bevel=0.03))
        # Windows with white frames, two floors.
        for wx in (x0 + w * 0.22, x1 - w * 0.22):
            for wz in (1.2, h - 1.6):
                if abs(wx - cx) < 0.9 and wz < 2.5:
                    continue
                out.append(box("Frame", wx - 0.62, wx + 0.62, *sorted((yf, yf + s * 0.07)), wz - 0.12, wz + 1.32, trim, bevel=0.02))
                out.append(box("Window", wx - 0.5, wx + 0.5, *sorted((yf, yf + s * 0.1)), wz, wz + 1.2, glass, bevel=0.015))
                # Muntins (a cross of glazing bars), a sill and shutters.
                out.append(box("Muntin", wx - 0.02, wx + 0.02, *sorted((yf, yf + s * 0.12)), wz, wz + 1.2, trim, bevel=0.0))
                out.append(box("Muntin", wx - 0.5, wx + 0.5, *sorted((yf, yf + s * 0.12)), wz + 0.58, wz + 0.62, trim, bevel=0.0))
                out.append(box("Sill", wx - 0.7, wx + 0.7, *sorted((yf, yf + s * 0.16)), wz - 0.16, wz - 0.08, trim, bevel=0.015))
                for sx in (-1, 1):
                    out.append(box("Shutter", wx + sx * 0.66 - 0.2, wx + sx * 0.66 + 0.2, *sorted((yf, yf + s * 0.05)), wz - 0.05, wz + 1.25, shutter, bevel=0))
        # Gutter along the eaves and a picket fence round the front garden.
        out.append(cyl("Gutter", 0.07, w + 0.7, Vector((cx, yf + s * 0.42, h - 0.02)), "x", trim, verts=10))
        fy_ = yf + s * 3.2
        for k in range(int(w / 0.22)):
            px = x0 + 0.1 + k * 0.22
            if abs(px - cx) < 0.6:
                continue  # gate gap at the path
            out.append(box("Picket", px - 0.04, px + 0.04, fy_ - 0.02, fy_ + 0.02, 0, 0.85, trim, bevel=0))
        out.append(box("FenceRail", x0, x1, fy_ - 0.03, fy_ + 0.03, 0.55, 0.62, trim, bevel=0.01))
        out.append(box("Path", cx - 0.5, cx + 0.5, *sorted((yf, fy_)), 0, 0.03, mat("Path", (0.7, 0.66, 0.6), 0.85), bevel=0.01))
        out.append(box("Chimney", x1 - 1.4, x1 - 0.8, cy - 0.3, cy + 0.3, h, h + d * 0.42 + 0.6, rnd.choice(roofs), bevel=0.03))
        return out

    def tree(x, y, sc):
        global CANOPY_RES
        CANOPY_RES = 0.2
        return soft_tree(rnd, x, y, sc, trunk, leaves)

    def lamp(x, y):
        return [cyl("Pole", 0.07, 4.2, Vector((x, y, 2.1)), "z", metal, verts=12),
                box("Arm", x - 0.05, x + 0.05, y - 0.9, y + 0.05, 4.1, 4.2, metal, bevel=0.02),
                box("Head", x - 0.2, x + 0.2, y - 1.15, y - 0.7, 3.95, 4.15, metal, bevel=0.04),
                box("Bulb", x - 0.15, x + 0.15, y - 1.1, y - 0.75, 3.92, 3.96, bulb, bevel=0.0)]

    # Street in front of the bay (Blender +Y), with pavements and dashes.
    objs.append(box("Road", -70, 70, 12, 19, -0.05, 0.0, asphalt, bevel=0))
    objs.append(box("PavementNear", -70, 70, 10.5, 12, -0.05, 0.12, paving, bevel=0.03))
    objs.append(box("PavementFar", -70, 70, 19, 20.5, -0.05, 0.12, paving, bevel=0.03))
    for k in range(-34, 35):
        objs.append(box("Dash", k * 4 - 1, k * 4 + 1, 15.4, 15.6, 0.0, 0.005, paint_line, bevel=0))
    for x in range(-60, 61, 15):
        objs.extend(lamp(x, 11.2))
    # Houses across the street, behind the bay and down both sides.
    # Houses: Kenney City Kit Suburban (CC0) blocks, recoloured to the Rinse palette
    # (theme_kenney). Kenney fronts face -Y; scale 6.5 = ~8 m wide.
    KS = 6.5
    kinds = [f"kenney_suburban/Models/GLB format/building-type-{c}.glb" for c in "abcdefghijklmnopqrstu"]

    def kenney_house(x, y, face):
        k = rnd.choice(kinds)
        t = vendor_glb(k, lambda t, v=len(_TEMPLATES): theme_kenney(t, v))
        return place(t, x, y, 0.0 if face < 0 else math.pi, KS)

    for x in range(-48, 49, 12):
        objs.append(kenney_house(x + rnd.uniform(-1, 1), 26.5, -1))
    for x in (-40, -28, -16, 16, 28, 40):
        objs.append(kenney_house(x, -17, 1))
    for y in (-6, 4):
        for sx in (-22, 22):
            objs.append(kenney_house(sx, y, 1 if y < 0 else -1))
    # Trees between the houses and along the street.
    for k in range(40):
        a = rnd.uniform(0, math.tau)
        r = rnd.uniform(16, 40)
        x, y = math.cos(a) * r, math.sin(a) * r
        if 10 < y < 21 or (abs(x) < 14 and -10 < y < 10):
            continue  # keep the road and the lot clear
        pass  # trees: nature kit, scattered in the client
    for x in range(-56, 57, 10):
        pass
    # Rolling hills close the horizon.
    for k in range(14):
        a = k / 14 * math.tau + rnd.uniform(-0.1, 0.1)
        r = rnd.uniform(75, 95)
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=12, radius=1)
        sx, sz = rnd.uniform(25, 40), rnd.uniform(8, 16)
        bmesh.ops.scale(bm, vec=Vector((sx, sx * 0.7, sz)), verts=bm.verts)
        bmesh.ops.translate(bm, vec=Vector((math.cos(a) * r, math.sin(a) * r, -sz * 0.35)), verts=bm.verts)
        o = obj_from_bm("Hill", bm, rnd.choice(hill), 0)
        for poly in o.data.polygons:
            poly.use_smooth = True
        o["soft"] = 1
        objs.append(o)
    objs = [o for o in objs if o.type == "MESH"] + convert_metas(0.3)
    for o in objs:
        if not o.get("soft"):
            for p in o.data.polygons:
                p.use_smooth = False
    # One mesh per material keeps draw calls low.
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    export(os.path.join(OUT, "world.glb"))
    print("world.glb written", len(bpy.context.active_object.data.polygons), "faces")


# ---------------------------------------------------------------- hands + gun

def slab(name, pts, x0, x1, material, bevel=0.012, seg=4):
    """Side-profile polygon (y, z) extruded across x, with rounded edges."""
    bm = bmesh.new()
    vs = [bm.verts.new((x0, y, z)) for y, z in pts]
    face = bm.faces.new(vs)
    ext = bmesh.ops.extrude_face_region(bm, geom=[face])
    for v in [e for e in ext["geom"] if isinstance(e, bmesh.types.BMVert)]:
        v.co.x = x1
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=seg, profile=0.5, affect="EDGES", clamp_overlap=True)
    o = obj_from_bm(name, bm, material, 0)
    o["nosub"] = 1
    return o


def tube(name, pts, r, material, res=4):
    """Bezier tube through pts (auto handles)."""
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    sp = curve.splines.new("BEZIER")
    sp.bezier_points.add(len(pts) - 1)
    for bp, p in zip(sp.bezier_points, pts):
        bp.co = p
        bp.handle_left_type = bp.handle_right_type = "AUTO"
    curve.bevel_depth = r
    curve.bevel_resolution = res
    curve.use_fill_caps = True
    o = bpy.data.objects.new(name, curve)
    bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(material)
    return o


def glove_hand(name, material, elems):
    """Metaball hand: elems = [(co, radius)], fused into one soft glove mesh."""
    mb = bpy.data.metaballs.new(name)
    mb.resolution = mb.render_resolution = 0.0035
    mb.threshold = 0.6
    o = bpy.data.objects.new(name, mb)
    bpy.context.scene.collection.objects.link(o)
    for co, r in elems:
        e = mb.elements.new()
        e.co = co
        e.radius = r
        e.stiffness = 2.0
    o.data.materials.append(material)
    return o


def chain(p0, p1, r0, r1, step=0.006):
    p0, p1 = Vector(p0), Vector(p1)
    n = max(2, int((p1 - p0).length / step) + 1)
    return [(p0.lerp(p1, i / (n - 1)), r0 + (r1 - r0) * i / (n - 1)) for i in range(n)]


def arc(c, ax, ay, R, t0, t1, r0, r1, along=None, drift=0.0, step=0.006):
    """Balls along a circular arc around centre c in the plane (ax, ay): a curled finger."""
    c = Vector(c)
    n = max(3, int(abs(t1 - t0) * R / step) + 1)
    out = []
    for i in range(n):
        k = i / (n - 1)
        t = math.radians(t0 + (t1 - t0) * k)
        p = c + R * (math.cos(t) * ax + math.sin(t) * ay)
        if along is not None:
            p += along * drift * k
        out.append((p, r0 + (r1 - r0) * k))
    return out


HANDS = False


def build_gun():
    """Pressure-washer trigger gun held in two gloved hands.
    Points down -Y in Blender (= +Z in three.js) so lookAt() aims it. Nozzle mouth at y = -0.72, z = 0.01."""
    reset()
    # Blue housing, white side panels (reference sheet). Skins recolour GunShell, GunAccent,
    # HiVis and Cuff in game (shared/skins.ts).
    shell = mat("GunShell", (0.06, 0.25, 0.85), 0.35)
    accent = mat("GunAccent", (0.92, 0.93, 0.95), 0.4)
    trig = mat("HiVis", (0.04, 0.16, 0.6), 0.35)
    metal = mat("Metal", (0.78, 0.79, 0.81), 0.22, 1.0)
    brass = mat("Brass", (0.85, 0.65, 0.3), 0.3, 1.0)
    tip = mat("Nozzle", (0.3, 0.8, 0.4), 0.35)
    rubber = mat("Rubber", (0.025, 0.027, 0.03), 0.6)
    dial = mat("Dial", (0.95, 0.95, 0.92), 0.4)
    needle = mat("Needle", (0.85, 0.08, 0.05), 0.4)
    glove = mat("Glove", (0.16, 0.19, 0.22), 0.7)
    palmm = mat("GlovePalm", (0.95, 0.62, 0.05), 0.75)
    cuff = mat("Cuff", (1.0, 0.68, 0.02), 0.55)
    sleeve = mat("Sleeve", (0.07, 0.13, 0.24), 0.85)

    def arm(name, wrist, d):
        """Cuff then a work-jacket sleeve running off toward the camera."""
        c = cyl(name + "Cuff", 0.036, 0.045, Vector((0, 0, 0.022)), "z", cuff, verts=24, bevel=0.008, r2=0.04)
        sl = cyl(name + "Sleeve", 0.046, 0.3, Vector((0, 0, 0.195)), "z", sleeve, verts=24, bevel=0.015, r2=0.06)
        for o in (c, sl):
            o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
            o.location = wrist
    hose = mat("Hose", (0.04, 0.045, 0.05), 0.5)

    Z = 0.01  # lance axis height
    # Body: one side profile, a rounded housing that drops into a raked pistol grip.
    slab("Body", [(0.145, 0.03), (0.125, 0.072), (-0.11, 0.068), (-0.165, 0.048), (-0.175, -0.008), (-0.13, -0.036), (0.02, -0.036),
                  (0.062, -0.215), (0.138, -0.215), (0.116, -0.04), (0.152, 0.0)], -0.032, 0.032, shell, bevel=0.017)
    # White side panels: a band along the housing that sweeps down the grip, with vent slots.
    for sx in (-1, 1):
        x0, x1 = (0.029, 0.037) if sx > 0 else (-0.037, -0.029)
        slab("Panel", [(0.1, 0.052), (-0.075, 0.048), (-0.105, 0.022), (-0.03, 0.004), (0.035, -0.02), (0.074, -0.16), (0.106, -0.16), (0.092, -0.012), (0.118, 0.03)],
             x0, x1, accent, bevel=0.005, seg=2)
        for k in range(3):
            z = 0.038 - k * 0.011
            xa, xb = (0.036, 0.04) if sx > 0 else (-0.04, -0.036)
            slab("Vent", [(-0.005 + k * 0.004, z + 0.003), (-0.06 + k * 0.004, z + 0.003), (-0.06 + k * 0.004, z - 0.003), (-0.005 + k * 0.004, z - 0.003)], xa, xb, shell, bevel=0.002, seg=1)
    # Closed trigger guard loop in front of the grip, and the trigger inside it.
    tube("Guard", [(0, -0.115, -0.03), (0, -0.112, -0.1), (0, -0.075, -0.17), (0, 0.0, -0.195), (0, 0.06, -0.19)], 0.011, shell)
    slab("Trigger", [(-0.03, -0.034), (-0.005, -0.034), (0.012, -0.1), (0.002, -0.125), (-0.012, -0.11), (-0.016, -0.06)], -0.01, 0.01, trig, bevel=0.006, seg=3)
    # Hose coupler under the grip: blue ring, black collar, hose.
    cyl("Coupler1", 0.022, 0.03, Vector((0, 0.103, -0.232)), "z", trig, verts=24, bevel=0.005)
    cyl("Coupler2", 0.018, 0.035, Vector((0, 0.106, -0.262)), "z", rubber, verts=20, bevel=0.004)
    tube("Hose", [(0, 0.108, -0.28), (0.01, 0.12, -0.38), (0.08, 0.25, -0.55), (0.2, 0.45, -0.7)], 0.015, hose)
    # Lance: black tube from the nose, black collar, blue ring and the tool-coloured tip.
    cyl("LanceNut", 0.024, 0.04, Vector((0, -0.178, Z)), "y", rubber, verts=24, bevel=0.005)
    cyl("Lance", 0.012, 0.44, Vector((0, -0.41, Z)), "y", metal, verts=20, bevel=0.002)
    cyl("LanceGrip", 0.02, 0.1, Vector((0, -0.25, Z)), "y", rubber, verts=24, bevel=0.008)
    cyl("Collar", 0.021, 0.05, Vector((0, -0.655, Z)), "y", rubber, verts=24, bevel=0.006)
    cyl("Ring", 0.023, 0.018, Vector((0, -0.687, Z)), "y", trig, verts=24, bevel=0.004)
    cyl("Nozzle", 0.019, 0.026, Vector((0, -0.708, Z)), "y", tip, verts=24, bevel=0.004, r2=0.014)
    cyl("Orifice", 0.006, 0.004, Vector((0, -0.7215, Z)), "y", rubber, verts=12)

    # Upgrades (game.ts shows Up_<kind>_<n> once that upgrade reaches level n).
    # Pressure 1: gauge on top. 3: braided steel sleeve on the lance. 5: a booster tank under it.
    # Gauge sits in a boss moulded into the housing (sunk below the top line, so it never floats).
    cyl("Up_pressure_1_boss", 0.03, 0.03, Vector((0, -0.03, 0.06)), "z", shell, verts=28, bevel=0.006)
    cyl("Up_pressure_1_case", 0.023, 0.016, Vector((0, -0.03, 0.078)), "z", metal, verts=24, bevel=0.004)
    cyl("Up_pressure_1_face", 0.019, 0.004, Vector((0, -0.03, 0.0855)), "z", dial, verts=24)
    o = box("Up_pressure_1_needle", -0.002, 0.002, -0.014, 0.0, 0.0875, 0.0895, needle, bevel=0.0)
    o.rotation_euler = (0, 0, 0.7)
    o.location = (0, -0.03, 0)
    o["nosub"] = 1
    for i in range(6):
        cyl(f"Up_pressure_3_band{i}", 0.0155, 0.012, Vector((0, -0.33 - i * 0.045, Z)), "y", metal, verts=16, bevel=0.003)
    cyl("Up_pressure_5_tank", 0.019, 0.13, Vector((0, -0.43, Z - 0.03)), "y", metal, verts=20, bevel=0.008)
    cyl("Up_pressure_5_capA", 0.021, 0.012, Vector((0, -0.365, Z - 0.03)), "y", brass, verts=20, bevel=0.003)
    cyl("Up_pressure_5_capB", 0.021, 0.012, Vector((0, -0.495, Z - 0.03)), "y", brass, verts=20, bevel=0.003)
    for i, y in enumerate((-0.39, -0.47)):  # clamps holding the tank to the lance
        cyl(f"Up_pressure_5_clamp{i}", 0.016, 0.014, Vector((0, y, Z)), "y", metal, verts=20, bevel=0.003)
        box(f"Up_pressure_5_strap{i}", -0.005, 0.005, y - 0.007, y + 0.007, Z - 0.03, Z, metal, bevel=0.002)
    # Nozzle 1: brass quick-connect. 3: flared fan tip. 5: big turbo head.
    cyl("Up_nozzle_1_qc", 0.026, 0.018, Vector((0, -0.622, Z)), "y", brass, verts=24, bevel=0.004)
    cyl("Up_nozzle_3_fan", 0.019, 0.03, Vector((0, -0.72, Z)), "y", tip, verts=24, bevel=0.003, r2=0.03)
    cyl("Up_nozzle_5_turbo", 0.034, 0.05, Vector((0, -0.715, Z)), "y", rubber, verts=28, bevel=0.01)
    cyl("Up_nozzle_5_face", 0.028, 0.012, Vector((0, -0.742, Z)), "y", tip, verts=28, bevel=0.003)

    if HANDS:  # gloved hands + sleeves (off: the gun floats on its own)
        # Right hand round the grip. Grip frame: top g0, axis a (down the grip),
        # f (forward, toward the nozzle), x to the right.
        g0 = Vector((0, 0.065, -0.04))
        a = Vector((0, 0.3, -0.954)).normalized()
        f = Vector((0, -0.954, -0.3)).normalized()
        X = Vector((1, 0, 0))
        gc = lambda t: g0 + a * t + Vector((0, 0.03, 0))  # grip core centre at depth t
        R = []
        # Palm on the back of the grip, pad toward the right side.
        for t in (0.03, 0.06, 0.09, 0.12):
            R += [(gc(t) - f * 0.04 + X * 0.012, 0.03), (gc(t) - f * 0.03 + X * 0.03, 0.026)]
        # Four fingers wrap round the front, longest in the middle.
        for t, spread in ((0.032, 205), (0.062, 215), (0.092, 210), (0.12, 195)):
            R += arc(gc(t), X, f, 0.039, -25, spread - 30, 0.0145, 0.012)
        # Thumb over the top-left of the body, pointing forward.
        R += chain(gc(0.0) - f * 0.03 + X * 0.02, gc(-0.02) - X * 0.045 + f * 0.0, 0.017, 0.015)
        R += chain(gc(-0.02) - X * 0.045, gc(-0.025) - X * 0.045 + f * 0.05, 0.015, 0.013)
        # Wrist back toward the camera.
        w0 = gc(0.08) - f * 0.065 + X * 0.02
        R += chain(w0, w0 - f * 0.08 + a * 0.05, 0.034, 0.036)
        glove_hand("HandR", glove, R)
        arm("R", w0 - f * 0.06 + a * 0.04, (-f * 0.08 + a * 0.05).normalized())

        # Left hand cupping the foregrip from below; fingers curl up over the right side.
        L = []
        yc = -0.36
        for y in (-0.33, -0.36, -0.39):
            c = Vector((0, y, Z))
            L += [(c + Vector((-0.03, 0, -0.035)), 0.03), (c + Vector((-0.01, 0, -0.045)), 0.028)]
        Xz, Zz = Vector((1, 0, 0)), Vector((0, 0, 1))
        for y, end in ((-0.325, 95), (-0.35, 105), (-0.375, 100), (-0.4, 85)):
            L += arc(Vector((0, y, Z)), Xz, Zz, 0.036, -95, end - 25, 0.0135, 0.0115)
        # Thumb along the left side, pointing forward.
        L += chain((-0.045, -0.33, Z - 0.02), (-0.042, -0.4, Z + 0.012), 0.016, 0.013)
        wl = Vector((-0.04, -0.34, Z - 0.06))
        L += chain(wl, wl + Vector((-0.05, 0.08, -0.06)), 0.032, 0.035)
        glove_hand("HandL", glove, L)
        dl = Vector((-0.05, 0.08, -0.06)).normalized()
        arm("L", wl + dl * 0.07, dl)

    for o in list(bpy.context.scene.objects):
        if o.type in ("CURVE", "META"):
            bpy.ops.object.select_all(action="DESELECT")
            bpy.context.view_layer.objects.active = o
            o.select_set(True)
            bpy.ops.object.convert(target="MESH")
    for o in list(bpy.context.scene.objects):
        if o.type == "META":
            bpy.data.objects.remove(o)
    for o in bpy.context.scene.objects:
        if o.type != "MESH":
            continue
        bpy.ops.object.select_all(action="DESELECT")
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        if o.name.startswith("Hand"):
            m = o.modifiers.new("dec", "DECIMATE")
            m.ratio = 0.35
            bpy.ops.object.modifier_apply(modifier=m.name)
            bpy.ops.object.shade_smooth()
        elif o.get("nosub") or o.name.split("_")[0] in ("LanceNut", "Lance", "LanceGrip", "Collar", "Ring", "Nozzle", "Orifice", "Coupler1", "Coupler2", "Up"):
            # Lathe-like parts keep their real ends; a subsurf pass would cone them to points.
            bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
        else:
            m = o.modifiers.new("smooth", "SUBSURF")
            m.levels = 1
            bpy.ops.object.modifier_apply(modifier=m.name)
            bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
    export(os.path.join(OUT, "gun.glb"))
    tris = sum(len(o.data.polygons) for o in bpy.context.scene.objects if o.type == "MESH")
    print("gun.glb written", tris, "faces")


if __name__ == "__main__":  # tools/make_items.py imports the helpers above
    what = sys.argv[sys.argv.index("--") + 2:] or ["cars", "dishes", "bay", "gun", "world"]
    for k in PACK_CARS:
        if "cars" in what or f"car_{k}" in what:
            build_pack_car(k)
    if "dishes" in what:
        for k in ("plate", "bowl", "mug"):
            build_dish(k)
    if "dishes" in what or "bear" in what:
        build_bear()
    if "bay" in what:
        build_bay()
    if "gun" in what:
        build_gun()
    if "world" in what:
        build_world()
