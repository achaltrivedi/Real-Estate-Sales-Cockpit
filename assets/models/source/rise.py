"""Azure Crest "Watch it rise": the towers built from an empty plot to a lit night skyline (FICTIONAL project).

One fixed drone camera, one Cycles frame per stage; the web page scrubs through them on scroll
(apps/web/src/features/showcase/RiseSequence.tsx). Built from the same geometry as the hero renders
(build_tower.py + cinematic.py), then staged per frame:

  site      excavated plot behind a hoarding, site cabins
  raft      foundation raft, two tower cranes go up
  podium    raw concrete podium decks
  frame     concrete slabs, columns and the core climb a floor per frame under a climbing screen;
            the cranes climb with them
  facade    curtain wall, fins, balconies and the furnished homes follow a few floors behind
  topped    crowns and sky terraces; cranes come down; podium cladding
  finished  hoarding off, plaza, palms and pools
  evening   the same finished view through golden hour, blue hour and night (homes and city light up)

  blender -b --factory-startup -P assets/models/source/rise.py -- \
      --seed assets/seed/project.json --out apps/web/public/rise [--quality draft] [--frames 0,12,30,37]
"""
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cinematic as cin  # noqa: E402

bt = cin.bt
FH, PT, ST = bt.FLOOR_H, bt.PODIUM_TOP, bt.SLAB_T

# ---------------------------------------------------------------- timeline
FRAMES = 38
F_RAFT, F_PODIUM, F_FRAME = 1, 2, 4
F_PODIUM_CLAD, F_LANDSCAPE, F_DONE = 26, 30, 31

# (label, first frame) for the page's captions
CHAPTERS = [
    ("ground", 0),
    ("foundations", F_RAFT),
    ("frame", F_FRAME),
    ("facade", 12),
    ("topped", 26),
    ("finished", F_LANDSCAPE),
    ("evening", 33),
    ("night", 36),
]


def struct_z(t):
    """Top of the concrete frame (towers), a floor per frame from F_FRAME."""
    return -1.0 if t < F_FRAME else PT + (t - F_FRAME) * FH + ST


def facade_z(t, roof_top):
    """Top of the finished envelope: follows the frame, then catches up once it tops out."""
    z = PT + (t - 11) * 1.45
    s = struct_z(t)
    if s < roof_top:
        z = min(z, s - 4.0)
    return z


# Sun and sky per frame: (frame, elevation deg, rotation deg, sun energy, sun rgb, sky strength,
#   haze rgb, haze amount, homes' lights, city lights, clouds, exposure)
TOD = [
    (0, 38.0, 58.0, 3.6, (1.0, 0.96, 0.9), 0.45, (0.74, 0.82, 0.92), 0.12, 0.25, 0.0, 0.25, -0.55),
    (F_DONE, 25.0, 36.0, 3.5, (1.0, 0.92, 0.82), 0.42, (0.80, 0.82, 0.86), 0.15, 0.3, 0.0, 0.3, -0.55),
    (33, 6.0, 22.0, 3.2, (1.0, 0.8, 0.58), 0.28, (0.86, 0.74, 0.68), 0.27, 0.8, 0.1, 0.55, -0.5),
    (34, 2.2, 18.0, 3.0, (1.0, 0.72, 0.48), 0.28, (0.86, 0.70, 0.64), 0.28, 1.0, 0.25, 0.55, -0.42),
    (35, -1.2, 16.0, 0.0, (1.0, 0.7, 0.5), 0.75, (0.55, 0.52, 0.6), 0.25, 1.1, 0.6, 0.3, -0.2),
    (36, -3.5, 14.0, 0.0, (1.0, 0.7, 0.5), 1.4, (0.28, 0.32, 0.45), 0.22, 1.6, 0.9, 0.12, 0.0),
    (37, -6.0, 12.0, 0.0, (1.0, 0.7, 0.5), 2.2, (0.14, 0.17, 0.27), 0.2, 1.9, 1.0, 0.05, 0.15),
]


def tod(t):
    for a, b in zip(TOD, TOD[1:]):
        if a[0] <= t <= b[0]:
            k = (t - a[0]) / (b[0] - a[0]) if b[0] > a[0] else 0.0
            k = k * k * (3 - 2 * k)
            return [lerp(x, y, k) for x, y in zip(a[1:], b[1:])]
    return list(TOD[-1][1:])


def lerp(a, b, k):
    if isinstance(a, tuple):
        return tuple(x + (y - x) * k for x, y in zip(a, b))
    return a + (b - a) * k


def parse_args():
    import argparse

    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--seed", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--quality", default="final", choices=["draft", "final"])
    p.add_argument("--frames", default="", help="comma list (default: all)")
    p.add_argument("--orient", default="landscape,portrait")
    p.add_argument("--skip-existing", action="store_true")
    return p.parse_args(argv)


# ---------------------------------------------------------------- geometry helpers
def beam(bm, a, b, w):
    """Square-section bar from a to b."""
    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    u = d.cross(Vector((0, 0, 1)))
    if u.length < 1e-4:
        u = Vector((1, 0, 0))
    u = u.normalized() * (w / 2)
    v = d.cross(u).normalized() * (w / 2)
    vs = [bm.verts.new(p + s * u + r * v) for p in (a, b) for (s, r) in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    for f in ((0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)):
        bm.faces.new([vs[i] for i in f])


def crane(steel, weight, x, y, h, ang, trolley=0.6):
    """Flat-top tower crane: lattice mast, slewing unit + cab, lattice jib and counter-jib with ballast."""
    s = 0.28
    corners = [(x - s, y - s), (x + s, y - s), (x + s, y + s), (x - s, y + s)]
    for cx, cy in corners:
        beam(steel, (cx, cy, 0), (cx, cy, h), 0.05)
    step = 0.56
    n = int(h / step)
    for i in range(n):
        z0, z1 = i * step, min((i + 1) * step, h)
        for k in range(4):
            (ax, ay), (bx_, by_) = corners[k], corners[(k + 1) % 4]
            if i % 2:
                beam(steel, (ax, ay, z0), (bx_, by_, z1), 0.022)
            else:
                beam(steel, (bx_, by_, z0), (ax, ay, z1), 0.022)
            beam(steel, (ax, ay, z1), (bx_, by_, z1), 0.022)
    bt.add_box(steel, x, y, h, s + 0.06, s + 0.06, h + 0.28)  # slewing ring
    dx, dy = math.cos(ang), math.sin(ang)
    px, py = -dy, dx
    cab = (x + px * 0.5, y + py * 0.5)
    bt.add_box(steel, cab[0], cab[1], h + 0.02, 0.22, 0.22, h + 0.46)
    zj = h + 0.28
    L, C, wj, hj = 15.0, 5.2, 0.22, 0.42

    def jib(length, sign, top):
        for side in (-1, 1):
            a = (x + px * wj * side, y + py * wj * side, zj)
            b = (a[0] + dx * length * sign, a[1] + dy * length * sign, zj)
            beam(steel, a, b, 0.05)
        if top:
            beam(steel, (x, y, zj + hj), (x + dx * length * sign, y + dy * length * sign, zj + hj * 0.25), 0.045)
        seg = 0.6
        for i in range(int(length / seg)):
            d0, d1 = i * seg * sign, (i + 1) * seg * sign
            for side in (-1, 1):
                p0 = (x + dx * d0 + px * wj * side, y + dy * d0 + py * wj * side, zj)
                if top:
                    frac = (i + 1) * seg / length
                    p1 = (x + dx * d1, y + dy * d1, zj + hj * (1 - 0.75 * frac))
                else:
                    p1 = (x + dx * d1 + px * wj * side * -1, y + dy * d1 + py * wj * side * -1, zj)
                beam(steel, p0, p1, 0.02)

    jib(L, 1, True)
    jib(C, -1, True)
    # ballast on the counter-jib
    cx, cy = x - dx * (C - 0.8), y - dy * (C - 0.8)
    for k in range(3):
        o = (k - 1) * 0.36
        bt.add_box(weight, cx + dx * o, cy + dy * o, zj - 0.65, 0.16 if abs(dx) > 0.5 else 0.34, 0.34 if abs(dx) > 0.5 else 0.16, zj + 0.05)
    # trolley, hoist rope and hook block
    tx, ty = x + dx * L * trolley, y + dy * L * trolley
    bt.add_box(steel, tx, ty, zj - 0.12, 0.2, 0.2, zj)
    drop = min(7.0, h * 0.55)
    beam(steel, (tx, ty, zj - 0.12), (tx, ty, zj - drop), 0.012)
    bt.add_box(weight, tx, ty, zj - drop - 0.3, 0.09, 0.09, zj - drop)


def ring_band(bm, pts, out, z0, z1):
    """Closed vertical band around an outline pushed out by `out` (open top/bottom)."""
    n = len(pts)
    cx = sum(p[0] for p in pts) / n
    cy = sum(p[1] for p in pts) / n
    ring = []
    for x, y in pts:
        d = math.hypot(x - cx, y - cy) or 1
        ring.append((x + (x - cx) / d * out, y + (y - cy) / d * out))
    lo = [bm.verts.new((x, y, z0)) for x, y in ring]
    hi = [bm.verts.new((x, y, z1)) for x, y in ring]
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((lo[i], lo[j], hi[j], hi[i]))


# ---------------------------------------------------------------- staged meshes
class Staged:
    """Keeps an object's full mesh and rebuilds a clipped copy per frame."""

    def __init__(self, ob):
        self.ob = ob
        self.full = bmesh.new()
        self.full.from_mesh(ob.data)
        zs = [v.co.z for v in self.full.verts] or [0.0]
        self.lo, self.hi = min(zs), max(zs)
        self.state = None

    def show(self, on):
        self.ob.hide_render = not on

    def faces(self, lo, hi):
        """Keep whole faces that lie within [lo, hi] (per-floor pieces)."""
        key = ("f", round(lo, 3), round(hi, 3))
        if key == self.state:
            return
        self.state = key
        if hi <= self.lo + 1e-4 or lo >= self.hi:
            self.show(False)
            return
        self.show(True)
        bm = self.full.copy()
        drop = [f for f in bm.faces if min(v.co.z for v in f.verts) < lo - 1e-4 or max(v.co.z for v in f.verts) > hi + 1e-4]
        bmesh.ops.delete(bm, geom=drop, context="FACES")
        bm.to_mesh(self.ob.data)
        bm.free()

    def cut(self, z):
        """Slice everything at z and cap it (full-height members: core, mullions, fins)."""
        key = ("c", round(z, 3))
        if key == self.state:
            return
        self.state = key
        if z <= self.lo + 1e-3:
            self.show(False)
            return
        self.show(True)
        bm = self.full.copy()
        if z < self.hi:
            geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
            res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, 0, z), plane_no=(0, 0, 1), clear_outer=True)
            edges = [e for e in res["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
            if edges:
                bmesh.ops.holes_fill(bm, edges=edges, sides=0)
        bm.to_mesh(self.ob.data)
        bm.free()


def dynamic(name, mat, coll):
    me = bpy.data.meshes.new(name)
    ob = bpy.data.objects.new(name, me)
    me.materials.append(mat)
    coll.objects.link(ob)
    return ob


def fill(ob, bm):
    bm.to_mesh(ob.data)
    bm.free()
    ob.hide_render = len(ob.data.polygons) == 0


# ---------------------------------------------------------------- materials
def make_site_materials():
    M = {}
    for key, fn in {
        "concrete": lambda m: cin.shade_textured(m, "#97938C", "#7F7B75", 2.0, rough=0.9, bump=0.2),
        "dirt": lambda m: cin.shade_textured(m, "#8E7356", "#735A41", 3.0, rough=1.0, bump=0.4),
        "pit": lambda m: cin.shade_textured(m, "#6E5842", "#5A4634", 2.0, rough=1.0, bump=0.5),
        "crane": lambda m: cin.shade_simple(m, "#E2A417", rough=0.45, metal=0.25),
        "ballast": lambda m: cin.shade_simple(m, "#8D8A84", rough=0.85),
        "screen": lambda m: cin.shade_simple(m, "#4F555B", rough=0.6, Alpha=0.72),
        "screen_band": lambda m: cin.shade_simple(m, "#C9692E", rough=0.6),
        "hoarding": lambda m: cin.shade_simple(m, "#F1EEE7", rough=0.6),
        "hoarding_band": lambda m: cin.shade_simple(m, "#1E3A4C", rough=0.5),
        "cabin": lambda m: cin.shade_simple(m, "#DCDFE2", rough=0.5, metal=0.2),
    }.items():
        M[key] = cin.mat_new(f"site_{key}")
        fn(M[key])
    return M


def city_lights(m):
    """Lit windows on the distant city: emission on the Context material, strength set per frame."""
    nt = m.node_tree
    p = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    pos = nt.nodes.new("ShaderNodeNewGeometry").outputs["Position"]
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(pos, sep.inputs[0])

    def math_(op, a, b):
        n = nt.nodes.new("ShaderNodeMath")
        n.operation = op
        for i, v in enumerate((a, b)):
            if isinstance(v, (int, float)):
                n.inputs[i].default_value = v
            else:
                nt.links.new(v, n.inputs[i])
        return n.outputs[0]

    row = math_("FLOOR", math_("DIVIDE", sep.outputs[2], 0.8), 0)
    col = math_("FLOOR", math_("DIVIDE", math_("ADD", sep.outputs[0], sep.outputs[1]), 0.55), 0)
    in_row = math_("LESS_THAN", math_("FRACT", math_("DIVIDE", sep.outputs[2], 0.8), 0), 0.62)
    comb = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(row, comb.inputs[0])
    nt.links.new(col, comb.inputs[1])
    wn = nt.nodes.new("ShaderNodeTexWhiteNoise")
    wn.noise_dimensions = "3D"
    nt.links.new(comb.outputs[0], wn.inputs["Vector"])
    lit = math_("MULTIPLY", math_("GREATER_THAN", wn.outputs["Value"], 0.76), in_row)
    p.inputs["Emission Color"].default_value = cin.srgb("#FFC27A")
    strength = nt.nodes.new("ShaderNodeValue")
    strength.name = "CityLights"
    nt.links.new(math_("MULTIPLY", lit, strength.outputs[0]), p.inputs["Emission Strength"])
    return strength


def emission_nodes():
    """Every emission source whose strength follows the time of day: name -> (node input, base strength)."""
    out = {}
    for mname in ("InteriorLight", "cin_cove", "cin_lamp", "cin_clouds"):
        m = bpy.data.materials.get(mname)
        if not m:
            continue
        for n in m.node_tree.nodes:
            if n.type == "EMISSION":
                out[mname] = (n.inputs["Strength"], n.inputs["Strength"].default_value)
    return out


def shade_district(m):
    """Low/mid-rise city blocks: a light facade colour per building, darker window rows per storey; windows
    light up at night (strength node returned)."""
    g = cin.NT(m)
    pos = g.position()
    sep = g.n("ShaderNodeSeparateXYZ")
    g.link(pos, sep.inputs[0])
    cell = g.n("ShaderNodeVectorMath", operation="SNAP")  # one mesh, so key the colour on a building-sized cell
    cell.inputs[1].default_value = (6.0, 6.0, 1000.0)
    g.link(pos, cell.inputs[0])
    wn = g.n("ShaderNodeTexWhiteNoise", noise_dimensions="3D")
    g.link(cell.outputs[0], wn.inputs["Vector"])
    ramp = g.n("ShaderNodeValToRGB")
    els = ramp.color_ramp.elements
    els[0].color = cin.srgb("#E6DCCB")
    els[1].color = cin.srgb("#B9AC97")
    for pos_, c in ((0.25, "#D8C7AA"), (0.5, "#EDE7DC"), (0.7, "#A9A49C"), (0.85, "#CDB596")):
        e = els.new(pos_)
        e.color = cin.srgb(c)
    ramp.color_ramp.interpolation = "CONSTANT"
    g.link(wn.outputs["Value"], ramp.inputs[0])
    zf = g.math("FRACT", sep.outputs[2])
    bayf = g.math("FRACT", g.math("DIVIDE", g.math("ADD", sep.outputs[0], sep.outputs[1]), 0.7))
    win = g.math("MULTIPLY", g.math("MULTIPLY", g.math("GREATER_THAN", zf, 0.36), g.math("LESS_THAN", zf, 0.7)),
                 g.math("LESS_THAN", bayf, 0.62))
    col = g.mix_rgb(g.math("MULTIPLY", win, 0.8), ramp.outputs[0], cin.srgb("#3A434B"))
    nrm = g.n("ShaderNodeSeparateXYZ")
    g.link(g.n("ShaderNodeNewGeometry").outputs["Normal"], nrm.inputs[0])
    roof = g.math("GREATER_THAN", nrm.outputs[2], 0.5)
    roof_col = g.mix_rgb(g.noise(3.0, 3.0).outputs["Fac"], cin.srgb("#A59E93"), cin.srgb("#C4BDB1"))
    col = g.mix_rgb(roof, col, roof_col)
    p = g.principled(col, rough=0.6)
    g.link(g.math("ADD", g.math("MULTIPLY", win, -0.45), 0.6), p.inputs["Roughness"])
    # lit windows: per storey and ~0.7-unit bay
    row = g.math("FLOOR", sep.outputs[2])
    bay = g.math("FLOOR", g.math("DIVIDE", g.math("ADD", sep.outputs[0], sep.outputs[1]), 0.7))
    comb = g.n("ShaderNodeCombineXYZ")
    g.link(row, comb.inputs[0])
    g.link(bay, comb.inputs[1])
    wn2 = g.n("ShaderNodeTexWhiteNoise", noise_dimensions="3D")
    g.link(comb.outputs[0], wn2.inputs["Vector"])
    lit = g.math("MULTIPLY", g.math("GREATER_THAN", wn2.outputs["Value"], 0.8), win)
    p.inputs["Emission Color"].default_value = cin.srgb("#FFC685")
    strength = g.n("ShaderNodeValue")
    strength.name = "CityLights"
    g.link(g.math("MULTIPLY", lit, strength.outputs[0]), p.inputs["Emission Strength"])
    g.surface(p.outputs[0])
    return strength


def build_district(mat, tower_mat, leaf_mat, coll):
    """The city seen from the drone: dense low/mid-rise blocks with street trees around the site, a taller
    downtown further out on the city side. Never on the water (+Y beyond the quay)."""
    from mathutils import Matrix

    rng = bt.Rng(4242)
    low, tall, trees = bmesh.new(), bmesh.new(), bmesh.new()

    def clear(x, y):
        if y > 8.5:  # water / promenade
            return False
        if abs(x) < 31 and y > -19.5:  # the site and its road
            return False
        if -19.2 < y < -13.8:  # the avenue behind the site
            return False
        return True

    for bx_ in range(-180, 181, 12):
        for by_ in range(-240, 9, 10):
            for _ in range(4):
                x = bx_ + (rng() - 0.5) * 8.5
                y = by_ + (rng() - 0.5) * 6.5
                if not clear(x, y) or math.hypot(x, y) > 250:
                    continue
                far = min(1.0, max(0.0, (-y - 20) / 200))
                w, d = 1.6 + rng() * 2.4, 1.6 + rng() * 2.0
                h = 0.8 + rng() * (1.6 + 3.5 * far) + (4.0 * rng() if rng() < 0.08 + 0.12 * far else 0.0)
                bt.add_box(low, x, y, -0.1, w, d, h)
            for _ in range(3):  # street trees on the block edge
                x = bx_ + 6 + (rng() - 0.5) * 1.0
                y = by_ + (rng() - 0.5) * 9
                if clear(x, y) and math.hypot(x, y) < 200:
                    r = 0.45 + rng() * 0.35
                    bmesh.ops.create_icosphere(trees, subdivisions=1, radius=r, matrix=Matrix.Translation((x, y, r * 0.9)))
    # downtown: the tall glass cluster beyond, left of centre as in the hero renders
    for _ in range(70):
        bearing = math.radians(18 + (rng() + rng() - 1.0) * 34)
        dist = 240 + rng() * 220
        x, y = dist * math.sin(bearing), -dist * math.cos(bearing)
        w = 2.5 + rng() * 3.0
        h = 14 + rng() * 30 + 18 * rng() * (dist > 330)
        bt.add_tapered(tall, bt.rounded_rect(x, y, w, w * (0.8 + 0.4 * rng()), 0.3 + rng(), 3), -0.1, h, 0.88 + 0.1 * rng())
    cin.mesh_obj("District", low, mat, coll)
    cin.mesh_obj("Downtown", tall, tower_mat, coll)
    cin.mesh_obj("StreetTrees", trees, leaf_mat, coll)


# ---------------------------------------------------------------- scene
def main():
    args = parse_args()
    with open(args.seed, encoding="utf-8") as fh:
        seed = json.load(fh)
    colls = cin.build(seed)
    cin.setup_render(args.quality)
    cin.setup_compositor(True)
    scn = bpy.context.scene
    SM = make_site_materials()
    bpy.data.objects.remove(bpy.data.objects["Skyline"])  # cinematic's ground-level skyline: replaced below
    district_mat = cin.mat_new("district")
    city = [city_lights(bpy.data.materials["Context"]), shade_district(district_mat)]
    build_district(district_mat, bpy.data.materials["Context"], bpy.data.materials["cin_leaf"], colls["bg"])
    emis = emission_nodes()
    site = bpy.data.collections.new("site")
    scn.collection.children.link(site)

    towers = []
    for bdef in seed["project"]["buildings"]:
        bid, floors = bdef["id"], bdef["floors"]
        roof_z = PT + (floors - 2) * FH
        units = [u for u in seed["units"] if u["building"] == bid]
        tw = {
            "bid": bid,
            "bx": bt.BUILDING_OFFSET[bid],
            "floors": floors,
            "roof_top": roof_z + ST,
            "crown_top": roof_z + ST + 1.78,
            "units": [(bpy.data.objects[u["meshId"]], PT + (u["floor"] - 2) * FH) for u in units],
        }
        o = bpy.data.objects
        tw["slabs"] = Staged(o[f"{bid}_Slabs"])
        raw = o[f"{bid}_Slabs"].copy()
        raw.data = o[f"{bid}_Slabs"].data.copy()
        raw.name = f"{bid}_SlabsRaw"
        raw.data.materials[0] = SM["concrete"]
        site.objects.link(raw)
        tw["raw_slabs"] = Staged(raw)
        tw["core"] = Staged(o[f"{bid}_Core"])
        for k in ("Mullions", "Fins"):
            tw[k] = Staged(o[f"{bid}_{k}"])
        tw["per_floor"] = [Staged(o[f"{bid}_{k}"]) for k in ("Handrails", "Planters", "Balustrade", "Cove")] + [
            Staged(o[f"{bid}_Int_{k}"]) for k in ("int_fabric", "int_dark", "int_rug", "int_light", "sheer")
        ]
        tw["crown_struct"] = [o[f"{bid}_CrownFrame"]]
        tw["crown_finish"] = [o[f"{bid}_CrownGlass"], o[f"{bid}_RoofPool"]] + [
            o[f"{bid}_{k}"] for k in ("Deck", "Loungers", "Cushions", "TerraceGlass", "RoofPlanting")
        ]
        if bid == "T1":
            tw["crown_finish"].append(o["LoungeLight"])
        tw["columns"] = dynamic(f"{bid}_RawColumns", SM["concrete"], site)
        tw["screen"] = dynamic(f"{bid}_Screen", SM["screen"], site)
        tw["screen_band"] = dynamic(f"{bid}_ScreenBand", SM["screen_band"], site)
        tw["crane"] = dynamic(f"{bid}_Crane", SM["crane"], site)
        tw["ballast"] = dynamic(f"{bid}_Ballast", SM["ballast"], site)
        towers.append(tw)

    podium_final = [bpy.data.objects[n] for n in ("Podium", "Podium_Glass", "Podium_Fins", "Podium_CanopyLight")]
    landscape = [bpy.data.objects[n] for n in ("Podium_Pool", "Podium_Planting", "Plaza_PalmTrunks", "Plaza_PalmLeaves")]
    raw_podium = dynamic("PodiumRaw", SM["concrete"], site)

    # Static site furniture: hoarding, dirt over the plaza, the pit, the raft, cabins.
    hoard, band, dirt, pit, raft, cabins = (bmesh.new() for _ in range(6))
    outline = bt.rounded_rect(0, -1.5, 27.5, 12.0, 3.5, 8)
    ring_band(hoard, outline, 0.0, 0.0, 0.55)
    ring_band(band, outline, 0.01, 0.42, 0.52)
    bt.add_prism(dirt, bt.rounded_rect(0, -1.5, 27.4, 11.9, 3.4, 8), 0.0, 0.03)
    bt.add_prism(pit, bt.rounded_rect(0, 0, 15.4, 7.4, 2.6, 8), 0.031, 0.04)
    bt.add_prism(raft, bt.rounded_rect(0, 0, 15.0, 7.0, 2.4, 8), 0.04, 0.12)
    for i, (cx, cy) in enumerate([(-22.0, -10.0), (-19.4, -10.0), (-22.0, -10.0)]):
        z0 = 0.55 if i == 2 else 0.03
        bt.add_box(cabins, cx, cy, z0, 1.2, 0.45, z0 + 0.52)
    objs = {}
    for name, bm_, mat in (
        ("Hoarding", hoard, SM["hoarding"]),
        ("HoardingBand", band, SM["hoarding_band"]),
        ("SiteDirt", dirt, SM["dirt"]),
        ("Pit", pit, SM["pit"]),
        ("Raft", raft, SM["concrete"]),
        ("Cabins", cabins, SM["cabin"]),
    ):
        objs[name] = dynamic(name, mat, site)
        fill(objs[name], bm_)

    # ------------------------------------------------------------ per-frame staging
    def stage(t):
        s = struct_z(t)
        for name in ("Hoarding", "HoardingBand", "SiteDirt", "Cabins"):
            objs[name].hide_render = t >= F_LANDSCAPE
        objs["Pit"].hide_render = t >= F_RAFT
        objs["Raft"].hide_render = not (F_RAFT <= t < F_PODIUM_CLAD)
        for ob in podium_final:
            ob.hide_render = t < F_PODIUM_CLAD
        for ob in landscape:
            ob.hide_render = t < F_LANDSCAPE

        # raw podium: decks + columns, rising over two frames
        bm = bmesh.new()
        if F_PODIUM <= t < F_PODIUM_CLAD:
            top = 1.0 if t == F_PODIUM else PT + 0.1
            for z in (0.12, 1.0, PT - 0.02):
                if z < top:
                    bt.add_prism(bm, bt.rounded_rect(0, 0, 14.6, 6.6, 2.2, 8), z, z + 0.1)
            for gx in range(-13, 14, 2):
                for gy in (-5.5, -2.0, 2.0, 5.5):
                    if abs(gx) > 2.5 or abs(gy) > 2.5:
                        bt.add_box(bm, gx, gy, 0.12, 0.09, 0.09, min(top, PT - 0.02))
        fill(raw_podium, bm)

        for tw in towers:
            f = facade_z(t, tw["roof_top"])
            topped = s >= tw["crown_top"]
            # finished slabs below the envelope line, raw concrete above it
            tw["slabs"].faces(-1, f)
            tw["raw_slabs"].faces(max(f, PT - 0.01), s)
            tw["core"].cut(min(s + 0.55, tw["roof_top"] - ST))
            tw["Mullions"].cut(f)
            tw["Fins"].cut(f)
            for st in tw["per_floor"]:
                st.faces(-1, f)
            for ob, z1 in tw["units"]:
                ob.hide_render = z1 > f
            for ob in tw["crown_struct"]:
                ob.hide_render = not topped
            for ob in tw["crown_finish"]:
                ob.hide_render = f < tw["roof_top"] + 1.6
            # raw columns between the envelope and the frame top
            bm = bmesh.new()
            ring = bt.glass_ring(tw["bx"], 0.0)
            if s > max(f, PT) + 0.2:
                for (x, y, nx, ny) in ring[:: max(1, len(ring) // 16)]:
                    bt.add_box(bm, x - nx * 0.2, y - ny * 0.2, max(f, PT), 0.07, 0.07, min(s, tw["roof_top"] - ST))
            fill(tw["columns"], bm)
            # climbing screen around the top floors while the frame climbs
            scr, sband = bmesh.new(), bmesh.new()
            if PT + 1.0 < s < tw["roof_top"] + 0.5:
                pts = bt.rounded_rect(tw["bx"], 0.0, bt.CORE_HALF + 0.95, bt.CORE_HALF + 0.95, 1.5, 6)
                ring_band(scr, pts, 0.0, max(PT, s - 1.15), s + 0.55)
                ring_band(sband, pts, 0.012, s + 0.4, s + 0.52)
            fill(tw["screen"], scr)
            fill(tw["screen_band"], sband)
            # crane: up from the raft until the envelope is finished; climbs with the frame
            done = f >= tw["crown_top"] - 0.1
            steel, weight = bmesh.new(), bmesh.new()
            if F_RAFT <= t and not done:
                side = -1 if tw["bid"] == "T1" else 1
                h = max(9.0, s + 5.5)
                h = min(h, tw["crown_top"] + 5.0)
                ang = math.radians((150 if side < 0 else 35) + 9 * math.sin(t * 1.3 + side))
                crane(steel, weight, tw["bx"] + side * 6.4, -2.6, h, ang, 0.45 + 0.25 * math.sin(t * 0.9 + side))
            fill(tw["crane"], steel)
            fill(tw["ballast"], weight)

        # time of day
        (el, rot, energy, col, sky_k, haze, haze_k, homes, city_k, clouds, expo) = tod(t)
        world = scn.world.node_tree
        sky = next(n for n in world.nodes if n.type == "TEX_SKY")
        sky.sun_elevation, sky.sun_rotation = math.radians(el), math.radians(rot)
        world.nodes["Background"].inputs["Strength"].default_value = sky_k
        sun = bpy.data.objects["Sun"]
        e, r = math.radians(max(el, 0.5)), math.radians(rot)
        d = Vector((math.sin(r) * math.cos(e), math.cos(r) * math.cos(e), math.sin(e)))
        sun.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
        sun.data.energy = energy
        sun.data.color = col
        scn.view_settings.exposure = expo
        for node in city:
            node.outputs[0].default_value = 1.7 * city_k
        for key, (inp, base) in emis.items():
            k = {"InteriorLight": homes, "cin_cove": homes, "cin_lamp": max(0.15, homes), "cin_clouds": clouds / 0.55}[key]
            inp.default_value = base * k
        ct = scn.node_tree
        for n in ct.nodes:
            if n.bl_idname == "CompositorNodeMixRGB":
                n.inputs[2].default_value = (*haze, 1.0)
            if n.bl_idname == "CompositorNodeMath" and n.operation == "MULTIPLY":
                n.inputs[1].default_value = haze_k

    # ------------------------------------------------------------ cameras + render
    cams = {
        "landscape": cin.make_camera("RiseL", (27.0, 47.0, 19.0), (-1.0, -2.0, 10.0), 30),
        "portrait": cin.make_camera("RiseP", (17.0, 44.0, 15.0), (-1.5, -1.0, 12.0), 26),
    }
    frames = [int(x) for x in args.frames.split(",")] if args.frames else list(range(FRAMES))
    out_root = os.path.abspath(args.out)
    for orient in args.orient.split(","):
        w, h = (1920, 1080) if orient == "landscape" else (1080, 1920)
        if args.quality == "draft":
            w, h = w // 2, h // 2
        scn.render.resolution_x, scn.render.resolution_y = w, h
        scn.render.image_settings.quality = 80
        scn.camera = cams[orient]
        d = os.path.join(out_root, orient)
        os.makedirs(d, exist_ok=True)
        for t in frames:
            path = os.path.join(d, f"rise-{t:02d}.webp")
            if args.skip_existing and os.path.exists(path):
                continue
            stage(t)
            cin.render(path)

    manifest = {
        "version": 1,
        "frames": FRAMES,
        "files": [f"rise-{t:02d}.webp" for t in range(FRAMES)],
        "chapters": [{"id": cid, "frame": f} for cid, f in CHAPTERS],
    }
    with open(os.path.join(out_root, "manifest.json"), "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, indent=2)


if __name__ == "__main__":
    main()
