"""
The signature penthouse: a fully designed interior for the walk-through tour (FICTIONAL project).

Same floor plan, window views and panorama conventions as tours.py (tours.json, assets/models/env), but every room is
individually designed with penthouse_kit.py: book-matched stone, fluted walnut, herringbone oak, real joinery,
dressed beds, styled shelves, planted terrace.

  blender -b --factory-startup -P assets/models/source/penthouse.py -- --out apps/web/public/tours \
      [--tod golden|day|night] [--stops living,kitchen] [--width 8192] [--samples 160] [--skip-done]
      [--depth]                       only write the walking depth maps (<stop>-depth.png)
      [--views "x,y,z,yaw,pitch,fov;..."] [--size 1200x750]   test frames instead of panoramas (written to --out)

Needs the CC0 library (fetch_assets.py) and the window views (tours.py --only env ...).
"""
import argparse
import json
import math
import os
import sys
import time

import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import interiors as hd  # noqa: E402
import penthouse_kit as pk  # noqa: E402
import tours as T  # noqa: E402
from penthouse_kit import Kit, Wall, downlight, glow, place_part, planter, spot, strip  # noqa: E402

H = 3.2
DROP = 0.2
DOOR = 2.4
M = T.M


def args_():
    p = argparse.ArgumentParser()
    p.add_argument("--out", required=True)
    p.add_argument("--tod", default="golden", choices=["golden", "day", "night"])
    p.add_argument("--stops", default="")
    p.add_argument("--width", type=int, default=8192)
    p.add_argument("--samples", type=int, default=160)
    p.add_argument("--skip-done", action="store_true")
    p.add_argument("--depth", action="store_true")
    p.add_argument("--views", default="")
    p.add_argument("--size", default="1200x750")
    a = p.parse_args(sys.argv[sys.argv.index("--") + 1:])
    a.quality = "final"
    return a


# ---------------------------------------------------------------- plan helpers
class Home:
    def __init__(self, plan, walls):
        self.plan, self.walls = plan, walls
        self.W, self.D = plan["width"], plan["depth"]
        self.rooms = {r["id"]: r for r in plan["rooms"]}
        self.cuts = [{**o, "win": False} for o in plan["openings"]] + [{**w, "win": True, "type": "window"} for w in plan["windows"]]

    def line(self, r, side):
        """(axis, plan line, from, to) of a room's side."""
        x0, y0, x1, y1 = r["x"], r["y"], r["x"] + r["w"], r["y"] + r["h"]
        return {"left": ("v", x0, y0, y1), "right": ("v", x1, y0, y1), "top": ("h", y0, x0, x1), "bottom": ("h", y1, x0, x1)}[side]

    def half(self, axis, at):
        ext = abs(at) < 1e-6 or (axis == "h" and abs(at - self.D) < 1e-6) or (axis == "v" and abs(at - self.W) < 1e-6)
        return 0.125 if ext else 0.06

    def wall(self, b, rid, side, off=0.0):
        r = self.rooms[rid]
        axis, at, _, _ = self.line(r, side)
        s = 1 if side in ("left", "top") else -1
        return Wall(b, side, at + s * (self.half(axis, at) + off))

    def openings(self, rid, side):
        axis, at, a0, a1 = self.line(self.rooms[rid], side)
        return [o for o in self.cuts if o["axis"] == axis and abs(o["at"] - at) < 1e-6 and o["to"] > a0 + 0.01 and o["from"] < a1 - 0.01]

    def solid(self, rid, side, frame=0.0):
        """Uninterrupted stretches of wall on that side, corner to corner."""
        r = self.rooms[rid]
        axis, at, a0, a1 = self.line(r, side)
        ends = ("top", "bottom") if axis == "v" else ("left", "right")
        h0 = self.half(*self.line(r, ends[0])[:2])
        h1 = self.half(*self.line(r, ends[1])[:2])
        return T.spans_minus(a0 + h0, a1 - h1, [(o["from"] - frame, o["to"] + frame) for o in self.openings(rid, side)])


def tiles(b, key, x0, y0, x1, y1, tx, ty, ox=0.0, oy=0.0, gap=0.0016, z=0.0, brick=False):
    """Individually laid slabs on a grout bed, aligned to a grid through (ox, oy)."""
    b.box("grout", x0, y0, x1, y1, z - 0.03, z - 0.0016)
    j = math.floor((y0 - oy) / ty)
    while oy + j * ty < y1 - 1e-6:
        sh = tx / 2 if brick and j % 2 else 0.0
        i = math.floor((x0 - ox - sh) / tx)
        while ox + sh + i * tx < x1 - 1e-6:
            a0, a1 = max(x0, ox + sh + i * tx), min(x1, ox + sh + (i + 1) * tx)
            c0, c1 = max(y0, oy + j * ty), min(y1, oy + (j + 1) * ty)
            if a1 - a0 > 0.005 and c1 - c0 > 0.005:
                b.box(key, a0 + gap / 2, c0 + gap / 2, a1 - gap / 2, c1 - gap / 2, z - 0.02, z)
            i += 1
        j += 1


def herringbone(b, x0, y0, x1, y1, L=0.6, W=0.1, z=0.0):
    """Oak herringbone at 45 degrees: every block is its own piece of timber (UVs along the grain), clipped to the
    room by the walls' footprint."""
    import bmesh

    b.box("black", x0, y0, x1, y1, z - 0.03, z - 0.0015)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    c, s = math.cos(math.pi / 4), math.sin(math.pi / 4)
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    R = math.hypot(x1 - x0, y1 - y0) / 2 + L
    n = int(R / W) + 2
    g = 0.0005
    k = round(L / W)
    for i in range(-n, n + 1):
        for j in range(-n, n + 1):
            # classic herringbone lattice: a horizontal and a vertical block per cell of a skewed grid
            m = (i - j) % (2 * k)
            if m == 0:
                u0, v0, du, dv = i * W, j * W, L, W
            elif m == 2 * k - 1:
                u0, v0, du, dv = i * W, j * W, W, L
            else:
                continue
            q = [(u0 + g, v0 + g), (u0 + du - g, v0 + g), (u0 + du - g, v0 + dv - g), (u0 + g, v0 + dv - g)]
            P = [(cx + u * c - v * s, cy + u * s + v * c) for u, v in q]
            if max(p[0] for p in P) < x0 or min(p[0] for p in P) > x1 or max(p[1] for p in P) < y0 or min(p[1] for p in P) > y1:
                continue
            f = bm.faces.new([bm.verts.new((px, -py, z)) for px, py in reversed(P)])
            horiz = du > dv
            for loop, (u, v) in zip(f.loops, reversed(q)):
                loop[uv].uv = ((u - u0, v - v0) if horiz else (v - v0, u - u0))
    # trim to the room
    geom = lambda: bm.verts[:] + bm.edges[:] + bm.faces[:]  # noqa: E731
    for co, no in (((x0, 0, 0), (-1, 0, 0)), ((x1, 0, 0), (1, 0, 0)), ((0, -y0, 0), (0, 1, 0)), ((0, -y1, 0), (0, -1, 0))):
        bmesh.ops.bisect_plane(bm, geom=geom(), plane_co=co, plane_no=no, clear_outer=True)
    for f in bm.faces:
        if f.normal.z < 0:
            f.normal_flip()
    me = bpy.data.meshes.new("Herringbone")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new("Herringbone", me)
    me.materials.append(M["oak_uv"])
    bpy.context.scene.collection.objects.link(ob)


def ceiling(b, x0, y0, x1, y1, recess=None, holes=(), band_light=6.0, key="ceil"):
    """Dropped ceiling at H - DROP; `recess` = raised tray with a hidden cove light round its edge."""
    cut = list(holes) + ([recess] if recess else [])
    xs = sorted({x0, x1} | {c[0] for c in cut} | {c[2] for c in cut})
    ys = sorted({y0, y1} | {c[1] for c in cut} | {c[3] for c in cut})
    for i in range(len(xs) - 1):
        for j in range(len(ys) - 1):
            cx, cy = (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2
            if not any(c[0] < cx < c[2] and c[1] < cy < c[3] for c in cut):
                b.box(key, xs[i], ys[j], xs[i + 1], ys[j + 1], H - DROP, H)
    if recess:
        a, c, d, e = recess
        t, lip = 0.09, 0.015
        for q in ((a, c, d, c + t), (a, e - t, d, e), (a, c + t, a + t, e - t), (d - t, c + t, d, e - t)):
            b.box(key, *q, H - DROP, H - DROP + lip)
        for q in ((a + t - 0.01, c + t - 0.01, d - t + 0.01, c + t), (a + t - 0.01, e - t, d - t + 0.01, e - t + 0.01),
                  (a + t - 0.01, c + t, a + t, e - t), (d - t, c + t, d - t + 0.01, e - t)):
            b.box(key, *q, H - DROP + lip, H - DROP + 0.05)
        m = 0.035
        for q in ((a + m, c + m, d - m, c + m), (a + m, e - m, d - m, e - m), (a + m, c + m, a + m, e - m), (d - m, c + m, d - m, e - m)):
            strip(*q, H - DROP + 0.03, band_light)
            b.box("led", q[0] - 0.005, q[1] - 0.005, q[2] + 0.005, q[3] + 0.005, H - DROP + lip, H - DROP + lip + 0.006)


def door(b, o, t):
    """Walnut frame and leaf (standing open 90 degrees), brass lever, hinges."""
    a0, a1, at = o["from"], o["to"], o["at"]
    h = t / 2 + 0.008

    def bx(key, p0, p1, d0, d1, z0, z1):
        if o["axis"] == "h":
            b.box(key, p0, at + d0, p1, at + d1, z0, z1)
        else:
            b.box(key, at + d0, p0, at + d1, p1, z0, z1)

    f = 0.03
    for p0, p1 in ((a0, a0 + f), (a1 - f, a1)):
        bx("walnut_v", p0, p1, -h, h, 0, DOOR)
    bx("walnut_h", a0, a1, -h, h, DOOR - f, DOOR)
    for s in (-1, 1):  # architraves
        d0, d1 = s * h, s * (h + 0.01)
        bx("walnut_v", a0 - 0.05, a0 + 0.01, min(d0, d1), max(d0, d1), 0, DOOR + 0.05)
        bx("walnut_v", a1 - 0.01, a1 + 0.05, min(d0, d1), max(d0, d1), 0, DOOR + 0.05)
        bx("walnut_h", a0 - 0.05, a1 + 0.05, min(d0, d1), max(d0, d1), DOOR - 0.01, DOOR + 0.05)
    if o["type"] != "door":
        return
    sgn = -1 if o.get("into") == "-" else 1
    L = a1 - a0 - 2 * f - 0.006
    hinge_to = o.get("hinge") == "to"
    p = a1 - f - 0.048 if hinge_to else a0 + f + 0.003
    bx("walnut_v", p, p + 0.045, min(sgn * h, sgn * (h + L)), max(sgn * h, sgn * (h + L)), 0.008, DOOR - f - 0.004)
    e = sgn * (h + L - 0.07)
    for s in (-1, 1):
        q = p + (0.045 if s > 0 else 0.0)
        pts = [(q, e), (q + s * 0.05, e), (q + s * 0.05, e - sgn * 0.12)]
        P = [(u, at + v, 1.02) if o["axis"] == "h" else (at + v, u, 1.02) for u, v in pts]
        b.tube("brass", P, 0.009, 12)
        r0, r1 = (P[0][0], P[0][1]), pts[0]
        q2 = (r1[0] + s * 0.008, r1[1])
        P2 = (q2[0], at + q2[1], 1.02) if o["axis"] == "h" else (at + q2[1], q2[0], 1.02)
        b.rod("brass", (*r0, 1.02), P2, 0.025, 28)


def window(b, home, w, top, drape_w=0.6, sheer=1.0, drape="drape"):
    """Slim bronze sliding glazing with its curtains: full drapes stacked at the ends, sheers drawn a little further."""
    a, c, at = w["from"], w["to"], w["at"]
    ax = w["axis"]

    def bx(key, p0, p1, d0, d1, z0, z1):
        if ax == "h":
            b.box(key, p0, at + d0, p1, at + d1, z0, z1)
        else:
            b.box(key, at + d0, p0, at + d1, p1, z0, z1)

    bx("glass", a, c, -0.006, 0.006, 0.03, H)
    n = max(1, round((c - a) / 1.95))
    for i in range(n + 1):
        p = a + (c - a) * i / n
        k = 0.022 if 0 < i < n else 0.03
        bx("gun", max(a, p - k), min(c, p + k), -0.045, 0.045, 0, H)
    bx("gun", a, c, -0.06, 0.06, 0, 0.035)
    bx("gun", a, c, -0.06, 0.06, top - 0.03, top + 0.02)
    if n > 1:
        p = a + (c - a) * (n // 2) / n + 0.05
        bx("gun", p - 0.008, p + 0.008, -0.085, -0.06, 0.9, 1.3)

    def hang(key, p0, p1, d, amp, wave, seed):
        q = ((p0, at - d), (p1, at - d)) if ax == "h" else ((at - d, p0), (at - d, p1))
        b.cloth(key, *q[0], *q[1], 0.012, top - 0.005, amp, wave, seed)

    wd = min(drape_w, (c - a) * 0.22)
    for s, e, k in ((a - 0.12, a - 0.12 + wd, 1), (c + 0.12 - wd, c + 0.12, 2)):
        hang(drape, s, e, 0.25, 0.05, 0.13, k)
        if sheer:
            hang("sheer", *((s, e + sheer * wd * 0.9) if k == 1 else (s - sheer * wd * 0.9, e)), 0.145, 0.03, 0.1, k + 5)


def clad(b, home, rid, keys, tw=1.2, th=1.6, top=H - DROP):
    """Tile a wet room floor to ceiling. keys = material per side, or one for all."""
    t = 0.014
    for side in ("left", "right", "top", "bottom"):
        key = keys if isinstance(keys, str) else keys.get(side, keys["all"])
        w = home.wall(b, rid, side)
        spans = [(a0, a1, 0.0, top) for a0, a1 in home.solid(rid, side)]
        spans += [(o["from"], o["to"], DOOR, top) for o in home.openings(rid, side) if not o["win"]]
        for a0, a1, z0, z1 in spans:
            if key == "teal_tile":
                w.box("grout", a0, a1, 0, 0.008, z0, z1)
                n, m = max(1, round((a1 - a0) / 0.05)), max(1, round((z1 - z0) / 0.2))
                w.panels(key, a0, a1, z0, z1, n, m, depth=t, gap=0.003)
            elif key in ("calacatta", "nero"):
                w.box(key, a0, a1, 0, t, z0, z1)
            else:
                w.panels(key, a0, a1, z0, z1, max(1, round((a1 - a0) / tw)), max(1, round((z1 - z0) / th)), depth=t, gap=0.0018, back="grout")


def grid_lights(b, x0, y0, x1, y1, nx, ny, energy=11.0, z=H - DROP, size=72):
    for i in range(nx):
        for j in range(ny):
            downlight(b, x0 + (x1 - x0) * (i / (nx - 1) if nx > 1 else 0.5), y0 + (y1 - y0) * (j / (ny - 1) if ny > 1 else 0.5), z, energy, size)


# ---------------------------------------------------------------- shell
def shell(b, home):
    W, D, rooms = home.W, home.D, home.rooms
    R = lambda rid: (rooms[rid]["x"], rooms[rid]["y"], rooms[rid]["x"] + rooms[rid]["w"], rooms[rid]["y"] + rooms[rid]["h"])  # noqa: E731
    for rid in ("foyer", "powder", "kitchen", "living", "hall"):
        tiles(b, "floor_marble", *R(rid), 1.2, 1.2, 5.2, 0.0)
    for rid in ("master", "dressing", "bed2", "bed3", "bed4"):
        herringbone(b, *R(rid))
    tiles(b, "trav_floor", *R("ensuite"), 1.2, 0.6, 0.0, 0.0, brick=True)
    tiles(b, "carrara", *R("bath2"), 0.6, 0.6, 13.6, 0.0)
    tiles(b, "carrara", *R("bath3"), 1.2, 0.6, 16.8, 0.0, brick=True)
    tiles(b, "trav_floor", *R("bath4"), 0.6, 0.6, 17.8, 10.2)
    for s in home.walls:
        t = 0.25 if s["exterior"] else 0.12
        if abs(s["y1"] - s["y2"]) < 1e-6:
            b.box("wall", s["x1"] - t / 2 if s["x1"] < 1e-6 else s["x1"], s["y1"] - t / 2, s["x2"], s["y1"] + t / 2, 0, H)
        else:
            b.box("wall", s["x1"] - t / 2, s["y1"] - t / 2, s["x1"] + t / 2, s["y2"] + t / 2, 0, H)
    for o in home.plan["openings"]:
        t = 2 * home.half(o["axis"], o["at"])
        span = o["to"] - o["from"]
        z = DOOR if o["type"] != "open" else (2.6 if span < 1.8 else None)
        if z:
            if o["axis"] == "h":
                b.box("wall", o["from"], o["at"] - t / 2, o["to"], o["at"] + t / 2, z, H)
            else:
                b.box("wall", o["at"] - t / 2, o["from"], o["at"] + t / 2, o["to"], z, H)
        if o["type"] in ("door", "entry"):
            door(b, o, t)
    b.box("ceil", -0.3, -0.3, 12.45, D + 0.12, H, H + 0.25)  # structural slab, open above the stair
    b.box("ceil", 13.55, -0.3, W + 0.3, D + 0.12, H, H + 0.25)
    b.box("ceil", 12.45, -0.3, 13.55, 6.2, H, H + 0.25)
    b.box("ceil", 12.45, 10.6, 13.55, D + 0.12, H, H + 0.25)
    b.box("wall", -0.3, -0.3, W + 0.3, D + 0.12, -0.6, -0.03)
    for rid in ("foyer", "living", "hall", "master", "dressing", "bed2", "bed3", "bed4", "kitchen"):
        for side in ("left", "right", "top", "bottom"):
            home.wall(b, rid, side).skirting(home.solid(rid, side, 0.05))
    for w in home.plan["windows"]:
        bath = w["at"] == D and w["from"] > 18
        window(b, home, w, H - DROP, 0.75 if w["to"] - w["from"] > 6 else 0.5, 1.0, "sheer" if bath else "drape")


def stair(b, home):
    """Floating oak treads from the wall, lit from beneath, glass balustrade with a brass rail; up to the roof terrace."""
    x0, x1, y0, y1 = 12.45, 13.54, 6.2, 10.6
    n = 18
    rise, run = (H + 0.25) / n, (y1 - y0) / (n - 1)
    for i in range(n - 1):
        z = rise * (i + 1)
        ya = y0 + run * i
        b.box("oak_h", x0 + 0.03, ya, x1, ya + run + 0.03, z - 0.06, z)
        b.box("led", x0 + 0.1, ya + 0.03, x1 - 0.06, ya + 0.038, z - 0.063, z - 0.06)
        if i % 3 == 1:
            glow((x0 + x1) / 2, ya + 0.1, z - 0.12, 0.8, 0.04)
    bm = b.bm("pane")
    V = [(y0 - 0.05, 0.02), (y1, rise * (n - 1) - 0.1), (y1, rise * (n - 1) + 1.0), (y0 - 0.05, 1.08)]
    for x in (x0 + 0.005, x0 + 0.017):
        bm.faces.new([bm.verts.new((x, -y, z)) for y, z in V])
    b.tube("brass", [(x0 + 0.011, y0 - 0.3, 1.0), (x0 + 0.011, y0 - 0.05, 1.1), (x0 + 0.011, y1, rise * (n - 1) + 1.02)], 0.02, 16)
    # travertine flank wall with a grazing light
    w = Wall(b, "right", 13.54)
    w.panels("trav", 5.62, 10.68, 0, H + 2.6, 4, 4, depth=0.02, gap=0.003, back="grout")
    # the upper landing, seen through the opening
    X0, X1, Y0, Y1, Z = 11.6, 13.56, 5.9, 12.4, H + 0.25
    b.box("wall", X0 - 0.1, Y0 - 0.1, X0, Y1, Z, Z + 2.8)
    b.box("wall", X0 - 0.1, Y0 - 0.1, X1 + 0.1, Y0, Z, Z + 2.8)
    b.box("wall", X0 - 0.1, Y1, X1 + 0.1, Y1 + 0.1, Z, Z + 2.8)
    b.box("wall", X1, Y0, X1 + 0.1, Y1, Z, Z + 2.8)
    b.box("ceil", X0 - 0.1, Y0 - 0.1, X1 + 0.1, Y1 + 0.1, Z + 2.8, Z + 2.9)
    b.box("pane", x0 - 0.01, y0, x0, y1, Z, Z + 1.05)
    b.box("brass", x0 - 0.025, y0, x0 + 0.015, y1, Z + 1.05, Z + 1.08)
    b.box("pane", x0, y0 - 0.01, x1, y0, Z, Z + 1.05)
    pk.ring_chandelier(b, 12.95, 8.4, Z + 2.8, (0.42, 0.3, 0.2), Z + 1.3, 30.0)
    for k in (7.0, 8.4, 9.8):
        spot(13.0, k, Z + 2.75, 14, 70)


# ---------------------------------------------------------------- rooms
def foyer(b, home):
    ceiling(b, 5.2, 0, 7.8, 3.6, (5.75, 0.55, 7.25, 3.05), band_light=12)
    for q in ((5.55, 0.4, 7.45, 0.46), (5.55, 3.1, 7.45, 3.16), (5.55, 0.46, 5.61, 3.1), (7.39, 0.46, 7.45, 3.1)):
        b.box("marquina", *q, -0.001, 0.0006)
    L = home.wall(b, "foyer", "left")
    L.slats("walnut_v", 0.14, 3.54, 0, H - DROP, 0.052, 0.034, 0.028)
    L.box("walnut_h", 1.05, 2.75, 0.03, 0.38, 0.62, 0.8)
    L.box("black", 1.06, 2.74, 0.03, 0.383, 0.708, 0.712)
    L.box("marquina", 1.03, 2.77, 0.03, 0.4, 0.8, 0.825)
    L.led(1.1, 2.7, 0.07, 0.606)
    x, y = L.pt(1.9, 0.0)
    m = Wall(b, "left", L.face + 0.042)
    pk.pill_mirror(m, 1.9, 1.62, 1.0, 1.0, 2.0, round_=True)
    glow(5.75, 1.9, 1.7, 5, 0.3)
    hd.place("marble_bust_01", 5.5, 1.32, 75, 0.825, scale=0.8)
    top = pk.books(b, 5.5, 2.38, 0.825, 3, 84)
    hd.place("brass_vase_03", 5.5, 2.38, 0, top, scale=1.2)
    pk.candle(b, 5.48, 2.62, 0.825)
    Rw = home.wall(b, "foyer", "right")
    Rw.box("wall_deep", 0.14, 2.52, 0, 0.004, 0.0, H - DROP)
    Rw.picture("art_earth", 1.33, 1.72, 1.25, 1.5, "brass")
    b.soft("cognac", 7.3, 0.72, 7.68, 1.94, 0.38, 0.47, r=0.035, crown=0.012, cuts=18)
    for yy in (0.85, 1.81):
        b.box("bronze", 7.34, yy - 0.012, 7.64, yy + 0.012, 0, 0.38)
    b.box("bronze", 7.34, 0.85, 7.64, 1.81, 0.36, 0.385)
    # entry door: full-height walnut, long brass pull, smart lock
    b.box("walnut_v", 6.08, -0.03, 7.02, 0.03, 0.005, DOOR - 0.03)
    for xx in (6.25, 6.42):
        b.box("brass", xx, 0.028, xx + 0.006, 0.033, 0.005, DOOR - 0.03)
    b.rod("brass", (6.92, 0.085, 0.55), (6.92, 0.085, 1.75), 0.013)
    for zz in (0.62, 1.68):
        b.rod("brass", (6.92, 0.02, zz), (6.92, 0.085, zz), 0.009)
    b.box("appliance", 6.8, 0.03, 6.86, 0.05, 1.0, 1.28)
    b.soft("rug_deep", 6.0, 0.32, 7.1, 0.95, 0.0, 0.014, r=0.006, cuts=4)
    pk.ring_chandelier(b, 6.5, 1.85, H, (0.36, 0.25), 2.42, 9)
    planter(b, 7.4, 3.2, 0.42, 0.19, "bush", 40, "clay", 0.95)
    grid_lights(b, 5.5, 0.35, 7.5, 3.3, 2, 2, 14)


def media_wall(b, home):
    """Book-matched stone with a linear fire and a television, lit shelves either side."""
    w = home.wall(b, "living", "left")
    a0, a1, top = 8.75, 13.95, H - DROP
    s0, s1 = 10.15, 12.55
    w.box("calacatta", s0, s1, 0, 0.3, 0.92, top)
    w.box("calacatta", s0, s1, 0, 0.3, 0.34, 0.5)
    for q in ((s0, s0 + 0.2), (s1 - 0.2, s1)):
        w.box("calacatta", q[0], q[1], 0, 0.3, 0.5, 0.92)
    pk.fireplace(w, s0 + 0.2, s1 - 0.2, 0.5, 0.92)
    w.box("appliance", 11.35 - 0.95, 11.35 + 0.95, 0.3, 0.335, 1.2, 2.28)
    w.box("screen", 11.35 - 0.94, 11.35 + 0.94, 0.335, 0.337, 1.21, 2.27)
    w.box("marquina", a0, a1, 0, 0.5, 0.28, 0.34)
    w.box("walnut_h", a0 + 0.02, a1 - 0.02, 0, 0.46, 0.12, 0.28)
    w.led(a0 + 0.1, a1 - 0.1, 0.1, 0.108)
    strip(*w.pt(a0 + 0.1, 0.2), *w.pt(a1 - 0.1, 0.2), 0.1, 2.5, down=True)
    for p0, p1 in ((a0, s0), (s1, a1)):
        w.box("walnut_v", p0, p1, 0, 0.02, 0.34, top)
        for p in (p0, p1 - 0.025):
            w.box("walnut_v", p, p + 0.025, 0.02, 0.3, 0.34, top)
        levels = (0.34, 0.86, 1.32, 1.78, 2.24, 2.7)
        for z in levels[1:]:
            w.box("walnut_h", p0 + 0.025, p1 - 0.025, 0.02, 0.29, z - 0.03, z)
            w.led(p0 + 0.03, p1 - 0.03, 0.03, z - 0.04, 0.008)
            strip(*w.pt(p0 + 0.05, 0.06), *w.pt(p1 - 0.05, 0.06), z - 0.045, 1.3, down=True)
        left = p0 == a0
        x = w.pt(0, 0.16)[0]
        m = lambda t: p0 + 0.06 + (p1 - p0 - 0.12) * t  # noqa: E731
        pk.book_row(w, m(0.0), m(0.55), 0.03, 0.34 if left else 0.86, 0.3)
        pk.book_row(w, m(0.45), m(1.0), 0.03, 1.32 if left else 1.78, 0.29)
        pk.book_row(w, m(0.0), m(0.4), 0.03, 2.24, 0.29)
        if left:
            hd.place("book_encyclopedia_set_01", x, m(0.3), 90, 0.86)
            pk.vase(b, x, m(0.82), 0.34, 0.34, 0.12, "clay", "moon")
            hd.place("brass_vase_01", x, m(0.85), 0, 0.86, scale=0.55)
            hd.place("horse_statue_01", x, m(0.2), 60, 1.32, scale=1.3)
            pk.vase(b, x, m(0.3), 1.78, 0.3, 0.1, "plaster_pot", "bottle")
            pk.vase(b, x, m(0.68), 1.78, 0.13, 0.15, "gun", "bowl")
            hd.place("ceramic_vase_02", x, m(0.75), 0, 2.24)
        else:
            hd.place("ceramic_vase_01", x, m(0.25), 0, 0.34)
            hd.place("wicker_basket_02", x, m(0.7), 70, 0.34, scale=1.1)
            pk.vase(b, x, m(0.82), 0.86, 0.3, 0.11, "plaster_pot", "moon")
            top_ = pk.books(b, x, m(0.28), 1.32, 3, 88, 0.26, 0.2)
            hd.place("brass_vase_03", x, m(0.28), 0, top_)
            hd.place("ceramic_vase_04", x, m(0.75), 0, 1.32, scale=0.9)
            pk.vase(b, x, m(0.22), 1.78, 0.24, 0.12, "clay", "moon")
            hd.place("potted_plant_04", x, m(0.72), 0, 2.24, scale=1.1)


def living(b, home):
    void = (12.45, 6.2, 13.55, 10.6)
    ceiling(b, 5.2, 3.6, 13.6, 14.8, (6.3, 8.0, 11.9, 13.9), [void], 8)
    for q in ((12.44, 6.19, 12.46, 10.61), (12.44, 6.19, 13.56, 6.21), (12.44, 10.59, 13.56, 10.61)):
        b.box("ceil", *q, H - DROP, H + 0.25)
    media_wall(b, home)
    stair(b, home)
    # walnut ceiling raft over the dining table
    b.box("black", 5.75, 4.3, 9.05, 6.0, H - DROP - 0.02, H - DROP)
    n = 40
    for i in range(n):
        x = 5.76 + 3.28 * (i + 0.5) / n
        b.box("walnut_h", x - 0.022, 4.3, x + 0.022, 6.0, H - DROP - 0.065, H - DROP - 0.02)
    # dining
    pk.dining_table(b, 7.4, 5.15, 2.9, 1.12)
    for i in range(4):
        x = 6.38 + 0.68 * i
        pk.dining_chair(b, x, 4.3, 0 + (4 if i == 1 else 0))
        pk.dining_chair(b, x, 6.0, 180 + (-5 if i == 2 else 0))
        pk.place_setting(b, x, 4.84, 0.745, 180)
        pk.place_setting(b, x, 5.46, 0.745, 0)
        pk.wine_glass(b, x + 0.2, 4.98, 0.745)
        pk.wine_glass(b, x - 0.2, 5.32, 0.745)
    pk.vase(b, 7.4, 5.15, 0.745, 0.24, 0.12, "clay", "moon")
    pk.branches(b, 7.4, 5.15, 0.94, 0.62, 11, seed=9)
    for dx in (-0.42, 0.46, 0.6):
        pk.candle(b, 7.4 + dx, 5.15 + 0.02, 0.745, 0.12 if dx < 0.5 else 0.08)
    pk.globe_cluster(b, 7.4, 5.15, H - DROP - 0.065, 2.3, 9, 1.72)
    w = home.wall(b, "living", "left")
    w.moulding(6.05, 8.5, 0.28, 2.82)
    w.picture("art_sea", 7.28, 1.62, 1.75, 1.45, "brass")
    b.box("walnut_h", 5.3, 6.45, 5.66, 8.1, 0.36, 0.68)  # sideboard
    for k in range(3):
        b.box("walnut_v", 5.66, 6.46 + 0.546 * k, 5.678, 6.995 + 0.546 * k, 0.37, 0.67)
    b.box("calacatta", 5.29, 6.43, 5.69, 8.12, 0.68, 0.7)
    for yy in (6.6, 7.95):
        for xx in (5.36, 5.62):
            b.rod("brass", (xx, yy, 0), (xx, yy, 0.37), 0.011)
    pk.table_lamp(b, 5.48, 6.72, 0.7, "clay", 0.5, 4)
    pk.tray(b, 5.48, 7.75, 0.7, 0.3, 0.44)
    place_part("wine_bottles_01", ("burgundy",), 5.44, 7.66, 0.71)
    pk.wine_glass(b, 5.5, 7.8, 0.71)
    pk.wine_glass(b, 5.44, 7.88, 0.71)
    t = home.wall(b, "living", "top")
    t.picture("art_ink", 8.6, 1.68, 1.05, 1.5, "black", 0.07)
    # lounge
    b.soft("rug", 5.95, 9.85, 11.55, 13.75, 0.0, 0.018, r=0.008, cuts=8)
    pk.sofa(b, 6.2, 10.4, 9.7, 11.4, chaise="left")
    pk.coffee_tables(b, 8.35, 12.15)
    pk.swivel_chair(b, 10.85, 10.95, -100)
    pk.swivel_chair(b, 10.85, 12.25, -72)
    pk.stool(b, 11.25, 11.6, "marquina", 0.48, 0.16)
    hd.place("potted_plant_04", 11.25, 11.6, 0, 0.48, scale=0.8)
    b.box("walnut_h", 6.5, 10.02, 9.4, 10.34, 0.7, 0.735)  # console behind the sofa
    for xx in (6.55, 9.33):
        b.box("brass", xx, 10.04, xx + 0.02, 10.32, 0, 0.7)
    b.box("brass", 6.55, 10.17, 9.35, 10.19, 0.1, 0.115)
    pk.table_lamp(b, 6.85, 10.18, 0.735, "plaster_pot", 0.55, 4.5)
    pk.table_lamp(b, 9.05, 10.18, 0.735, "plaster_pot", 0.55, 4.5)
    hd.place("chess_set", 8.0, 10.19, 8, 0.735, scale=0.55)
    top = pk.books(b, 7.45, 10.18, 0.735, 3, 5)
    pk.vase(b, 7.45, 10.18, top, 0.07, 0.1, "gun", "bowl")
    pk.floor_lamp(b, 11.9, 11.62, 11.1, 11.6, 2.1, 8)
    pk.ring_chandelier(b, 8.6, 11.3, H, (0.75, 0.55, 0.36), 2.3, 16)
    # piano by the window
    pk.piano(b, 12.35, 12.35, 180)
    rw = home.wall(b, "living", "right")
    rw.picture("art_sage", 12.7, 1.95, 1.5, 1.1, "walnut_h")
    planter(b, 5.72, 14.32, 0.5, 0.25, "tree", 20, "plaster_pot", 1.05)
    planter(b, 13.18, 14.3, 0.44, 0.2, "bush", 120, "clay")
    grid_lights(b, 5.75, 3.95, 11.6, 7.4, 4, 2, 19)
    grid_lights(b, 5.85, 8.4, 5.85, 13.6, 1, 4, 9, size=60)
    grid_lights(b, 12.1, 8.4, 12.1, 14.2, 1, 3, 9)
    for yy in (10.5, 12.3):  # wall washers on the stone
        spot(6.15, yy, H - DROP - 0.02, 8, 55, (5.3, yy, 1.9))


def kitchen(b, home):
    ceiling(b, 9.4, 0, 13.6, 3.6, (10.0, 1.1, 12.8, 3.1), band_light=7)
    w = home.wall(b, "kitchen", "top")
    a0, a1, top = 9.47, 12.92, H - DROP
    w.box("black", a0, a1, 0, 0.5, 0, 0.1)
    w.box("lacquer_dark", a0, a1, 0, 0.55, 0.1, 0.86)
    n = 6
    for i in range(n):
        p0, p1 = a0 + (a1 - a0) * i / n, a0 + (a1 - a0) * (i + 1) / n
        if i in (2,):
            continue
        for z0, z1 in (((0.102, 0.46), (0.463, 0.82)) if i % 2 == 0 else ((0.102, 0.82),)):
            w.box("lacquer", p0 + 0.0015, p1 - 0.0015, 0.55, 0.572, z0, z1)
    p0, p1 = a0 + (a1 - a0) * 2 / n, a0 + (a1 - a0) * 3 / n
    w.box("appliance", p0 + 0.002, p1 - 0.002, 0.55, 0.574, 0.2, 0.82)
    w.rod("steel", (p0 + 0.05, 0.61, 0.74), (p1 - 0.05, 0.61, 0.74), 0.008)
    for p in (p0 + 0.07, p1 - 0.07):
        w.rod("steel", (p, 0.57, 0.74), (p, 0.61, 0.74), 0.006)
    w.box("calacatta", a0, a1, 0, 0.6, 0.87, 0.9)
    w.box("calacatta", a0, a1, 0, 0.012, 0.9, 1.52)
    hc = (p0 + p1) / 2
    w.box("appliance", hc - 0.4, hc + 0.4, 0.07, 0.55, 0.9, 0.905)
    for da, d, r in ((-0.22, 0.2, 0.08), (-0.22, 0.42, 0.1), (0.2, 0.3, 0.13)):
        x, y = w.pt(hc + da, d)
        b.lathe("steel", x, y, [(r, 0.9052), (r + 0.0015, 0.9054)], 48)
    place = w.pt(hc - 0.22, 0.42)
    hd.place("ceramic_pot", place[0], place[1], 20, 0.905, scale=0.42)
    # hood zone in stone, walnut uppers left, lit glass cabinet right
    h0, h1 = hc - 0.5, hc + 0.5
    w.box("calacatta", h0, h1, 0, 0.3, 1.72, top)
    w.box("gun", h0 + 0.02, h1 - 0.02, 0.02, 0.44, 1.68, 1.72)
    w.led(h0 + 0.1, h1 - 0.1, 0.2, 1.676)
    spot(*w.pt(hc, 0.3), 1.66, 4, 110)
    w.box("calacatta", h0, h1, 0, 0.012, 1.5, 1.7)
    w.box("walnut_v", a0, h0, 0, 0.33, 1.52, top)
    k = 2
    for i in range(k):
        q0, q1 = a0 + (h0 - a0) * i / k, a0 + (h0 - a0) * (i + 1) / k
        w.box("walnut_v", q0 + 0.0015, q1 - 0.0015, 0.33, 0.35, 1.522, top - 0.06)
    w.box("walnut_h", h1, a1, 0, 0.35, top - 0.06, top)
    w.box("walnut_h", h1, a1, 0, 0.015, 1.52, top)
    for z in (1.52, 1.86, 2.2, 2.56):
        w.box("walnut_h", h1, a1, 0.015, 0.32, z, z + 0.018)
        if z > 1.6:
            w.led(h1 + 0.02, a1 - 0.02, 0.03, z - 0.008, 0.007)
            strip(*w.pt(h1 + 0.05, 0.08), *w.pt(a1 - 0.05, 0.08), z - 0.012, 1.6, down=True)
    for q in (h1, (h1 + a1) / 2, a1 - 0.018):
        w.box("walnut_v", q, q + 0.018, 0.015, 0.33, 1.52, top - 0.06)
    for q0, q1 in ((h1, (h1 + a1) / 2), ((h1 + a1) / 2, a1)):
        w.box("smoke", q0 + 0.004, q1 - 0.004, 0.334, 0.339, 1.52, top - 0.062)
        for s in ((q0 + 0.002, q0 + 0.016, 1.52, top - 0.06), (q1 - 0.016, q1 - 0.002, 1.52, top - 0.06)):
            w.box("brass", s[0], s[1], 0.332, 0.35, s[2], s[3])
    for i in range(7):
        x, y = w.pt(h1 + 0.09 + (a1 - h1 - 0.18) * i / 6, 0.17)
        pk.wine_glass(b, x, y, 1.538)
        if i % 2 == 0:
            for s in range(5):
                b.lathe("porcelain", x, y, [(0.03, 1.879 + s * 0.012), (0.085, 1.889 + s * 0.012), (0.03, 1.884 + s * 0.012)], 32)
        elif i != 3:
            pk.vase(b, x, y, 1.878, 0.16, 0.05, "clay", "cyl")
        if i in (1, 5):
            pk.vase(b, x, y, 2.218, 0.24, 0.07, "gun", "bottle")
        if i == 3:
            pk.vase(b, x, y, 2.218, 0.12, 0.12, "plaster_pot", "bowl")
    w.led(a0 + 0.05, h0 - 0.05, 0.04, 1.511)
    strip(*w.pt(a0 + 0.05, 0.1), *w.pt(h0 - 0.05, 0.1), 1.505, 5, down=True)
    strip(*w.pt(h1 + 0.05, 0.1), *w.pt(a1 - 0.05, 0.1), 1.505, 5, down=True)
    # coffee machine, boards, jars
    b.push()
    b.box("steel", -0.15, -0.19, 0.15, 0.06, 0, 0.36)
    b.box("appliance", -0.15, 0.06, 0.15, 0.14, 0.27, 0.36)
    b.box("gun", -0.14, 0.06, 0.14, 0.19, 0, 0.03)
    for s in (-0.06, 0.06):
        b.cyl("steel", s, 0.1, 0.026, 0.22, 0.27, 24)
        b.rod("black", (s, 0.12, 0.235), (s, 0.24, 0.225), 0.011)
    b.pop(9.85, 0.38, 0, 0.9)
    hd.place("wooden_cutting_board", 12.25, 0.42, 6, 0.9)
    hd.place("food_lime_01", 12.14, 0.42, 40, 0.94)
    hd.place("food_lime_01", 12.3, 0.47, 150, 0.94)
    for i, (k_, hh) in enumerate((("clay", 0.2), ("plaster_pot", 0.16), ("gun", 0.13))):
        pk.vase(b, 12.55 + i * 0.13, 0.25, 0.9, hh, 0.052, k_, "cyl")
    # tall walnut bank: fridge, twin ovens
    r = home.wall(b, "kitchen", "right")
    t0, t1 = 0.13, 2.06
    r.box("lacquer_dark", t0, t1, 0, 0.58, 0.08, 2.62)
    r.box("wall", t0, t1, 0, 0.585, 2.62, top)
    r.box("walnut_v", t1, t1 + 0.02, 0, 0.6, 0.0, 2.62)
    for q0, q1, z0, z1 in ((0.72, 1.4, 0.09, 1.9), (0.72, 1.4, 1.904, 2.615), (1.404, 2.056, 0.09, 0.62), (1.404, 2.056, 1.86, 2.615)):
        r.box("walnut_v", q0 + 0.0015, q1 - 0.0015, 0.58, 0.6, z0, z1 - 0.003)
    r.box("brass", 1.376, 1.39, 0.6, 0.625, 0.8, 1.7)
    for z0, z1 in ((0.625, 1.225), (1.23, 1.855)):
        r.box("appliance", 1.408, 2.052, 0.58, 0.602, z0, z1)
        r.rod("steel", (1.46, 0.635, z1 - 0.1), (2.0, 0.635, z1 - 0.1), 0.008)
        for p in (1.5, 1.96):
            r.rod("steel", (p, 0.6, z1 - 0.1), (p, 0.635, z1 - 0.1), 0.005)
        r.box("led", 1.7, 1.76, 0.602, 0.6025, z1 - 0.045, z1 - 0.03)
    r.picture("art_ink", 2.85, 1.65, 0.8, 1.05, "walnut_h", 0.05)
    # backlit wine wall
    l = home.wall(b, "kitchen", "left")
    v0, v1 = 1.35, 3.25
    l.box("walnut_h", v0, v1, 0, 0.02, 0.0, 2.62)
    l.box("wine_glow", v0 + 0.05, v1 - 0.05, 0.02, 0.022, 0.16, 2.56)
    for z in (0.0, 0.5, 0.92, 1.34, 1.76, 2.18, 2.6):
        l.box("walnut_h", v0, v1, 0, 0.2, z, z + (0.12 if z == 0 else 0.02))
    for q in (v0, (v0 + v1) / 2 - 0.01, v1 - 0.02):
        l.box("walnut_v", q, q + 0.02, 0, 0.2, 0, 2.62)
    l.box("pane", v0, v1, 0.204, 0.21, 0.0, 2.62)
    l.box("brass", (v0 + v1) / 2 - 0.05, (v0 + v1) / 2 - 0.035, 0.21, 0.23, 1.0, 1.4)
    kinds = ("bordeaux", "burgundy", "alsace", "champagne")
    for j, z in enumerate((0.12, 0.52, 0.94, 1.36, 1.78, 2.2)):
        for i in range(14):
            a = v0 + 0.1 + (v1 - v0 - 0.2) * i / 13
            if abs(a - (v0 + v1) / 2) < 0.05 or (i * 7 + j * 5) % 11 == 0:
                continue
            x, y = l.pt(a, 0.11)
            place_part("wine_bottles_01", (kinds[(j + i // 5) % 4],), x, y, z, i * 50)
    l.box("wall", v0, v1, 0, 0.2, 2.62, top)
    # island: stone waterfall, fluted walnut, sink and brass tap
    X0, X1, Y0, Y1 = 10.15, 12.65, 1.68, 2.72
    b.box("calacatta", X0, Y0, X1, Y1, 0.89, 0.93)
    for x in (X0, X1 - 0.04):
        b.box("calacatta", x, Y0, x + 0.04, Y1, 0, 0.8895)
    b.box("lacquer_dark", X0 + 0.04, Y0 + 0.03, X1 - 0.04, Y1 - 0.36, 0.09, 0.889)
    b.box("black", X0 + 0.04, Y0 + 0.08, X1 - 0.04, Y1 - 0.4, 0, 0.09)
    for i in range(4):
        q0 = X0 + 0.04 + (X1 - X0 - 0.08) * i / 4
        q1 = X0 + 0.04 + (X1 - X0 - 0.08) * (i + 1) / 4
        for z0, z1 in ((0.1, 0.5), (0.503, 0.85)):
            b.box("lacquer", q0 + 0.0015, Y0 + 0.01, q1 - 0.0015, Y0 + 0.03, z0, z1)
    Wall(b, "top", Y1 - 0.36).slats("walnut_v", X0 + 0.04, X1 - 0.04, 0.0, 0.888, 0.05, 0.034, 0.028)
    b.box("gun", 10.5, 1.82, 11.1, 2.2, 0.9302, 0.9308)
    b.box("black", 10.515, 1.835, 11.085, 2.185, 0.9306, 0.9312)
    pk.deck_tap(b, 10.8, 2.28, 0.93, 0, -1, 0.42, 0.2)
    hd.place("wooden_bowl_01", 11.75, 2.15, 0, 0.93)
    place_part("food_pears_asian_01", ("_a", "_b", "_c", "_d", "_e"), 11.77, 2.12, 0.965, 30, 1.05)
    hd.place("food_pomegranate_01", 11.66, 2.2, 10, 0.962, scale=0.8)
    top_ = pk.books(b, 12.3, 2.1, 0.93, 2, 80)
    hd.place("brass_vase_03", 12.3, 2.1, 0, top_)
    pk.vase(b, 11.33, 2.45, 0.93, 0.3, 0.1, "plaster_pot", "bottle")
    pk.branches(b, 11.33, 2.45, 1.2, 0.5, 7, seed=5)
    for i in range(4):
        pk.bar_stool(b, 10.55 + 0.57 * i, 2.98, 180 + (6 if i == 2 else 0))
    for x in (10.7, 11.4, 12.1):  # brass domes over the island
        b.cyl("black", x, 2.2, 0.0025, 1.98, H, 6)
        b.lathe("brass", x, 2.2, [(0.0, 1.99), (0.02, 1.985), (0.05, 1.95), (0.12, 1.86), (0.135, 1.79), (0.132, 1.79), (0.115, 1.855), (0.045, 1.94), (0, 1.95)], 56)
        b.sphere("bulb", x, 2.2, 1.86, 0.03)
        spot(x, 2.2, 1.82, 9, 100)
    grid_lights(b, 9.9, 0.85, 12.6, 0.85, 4, 1, 9)
    grid_lights(b, 10.2, 3.35, 13.1, 3.35, 3, 1, 8)


def wardrobe(w, a0, a1, bays, d=0.56, top=2.62, glass=()):
    """Open walk-in units with lit bays. bays: "long", "short", "shelf", "bags"."""
    b = w.b
    n = len(bays)
    p = (a1 - a0) / n
    w.box("walnut_v", a0, a1, 0, 0.018, 0, top)
    w.box("black", a0, a1, 0.02, d - 0.06, 0, 0.07)
    w.box("walnut_h", a0, a1, 0.018, d, 0.07, 0.095)
    w.box("walnut_h", a0, a1, 0.018, d, top - 0.025, top)
    w.box("wall", a0, a1, 0, d - 0.02, top, H)
    for i in range(n + 1):
        q = a0 + p * i
        q0 = min(max(q - 0.011, a0), a1 - 0.022)
        w.box("walnut_v", q0, q0 + 0.022, 0.018, d, 0.07, top)
        if i < n:
            w.box("led", q0 + 0.024, q0 + 0.03, d - 0.05, d - 0.044, 0.1, top - 0.03)
    for i, kind in enumerate(bays):
        q0, q1 = a0 + p * i + 0.012, a0 + p * (i + 1) - 0.012
        c = (q0 + q1) / 2
        x, y = w.pt(c, d * 0.5)
        glow(*w.pt(c, d + 0.05), 1.95, 4.0, 0.15)
        glow(*w.pt(c, d + 0.05), 0.9, 2.5, 0.15)
        rot = 0 if w.side in ("left", "right") else 90
        rails = []
        if kind == "long":
            rails = [(top - 0.16, 1.25)]
            w.box("lacquer", q0, q1, 0.02, d - 0.03, 0.1, 0.36)
            w.box("walnut_h", q0, q1, 0.02, d, 0.36, 0.38)
            w.box("brass", c - 0.08, c + 0.08, d - 0.03, d - 0.015, 0.3, 0.31)
        elif kind == "short":
            rails = [(top - 0.14, 0.88), (1.38, 0.82)]
            w.box("walnut_h", q0, q1, 0.02, d, 1.44, 1.46)
        else:
            lv = (0.5, 0.9, 1.3, 1.7, 2.1) if kind == "shelf" else (0.62, 1.12, 1.62, 2.1)
            for z in lv:
                w.box("walnut_h", q0, q1, 0.02, d - 0.03, z - 0.02, z)
                w.led(q0 + 0.02, q1 - 0.02, d - 0.05, z - 0.028, 0.007)
            for j, z in enumerate((0.095,) + lv):
                cols = ("#", "clay", "cognac", "linen_ink", "linen_sand", "linen_olive")
                if kind == "shelf":
                    for s in (-1, 1):
                        xx, yy = w.pt(c + s * (q1 - q0) * 0.24, d * 0.48)
                        b.push()
                        for t in range(3 + (j + i + s) % 3):
                            key = f"cl{(j * 2 + t + (s + 1)) % 6}"
                            b.soft(key, -0.14, -0.12, 0.14, 0.12, t * 0.038, t * 0.038 + 0.04, r=0.018, cuts=8, wrinkle=0.002, scale=14, seed=t + j)
                        b.pop(xx, yy, w.rot, z)
                else:
                    for s in (-1, 1):
                        xx, yy = w.pt(c + s * (q1 - q0) * 0.24, d * 0.46)
                        b.push()
                        if (j + (s > 0)) % 3 == 0:  # lidded box
                            b.box("linen_sand", -0.13, -0.15, 0.13, 0.15, 0, 0.16)
                            b.box("cognac", -0.134, -0.154, 0.134, 0.154, 0.16, 0.205)
                        else:  # handbag
                            key = ("cognac", "linen_ink", "hd_leather", "linen_rust")[(j + s + 2) % 4]
                            b.soft(key, -0.14, -0.055, 0.14, 0.055, 0, 0.19, r=0.03, cuts=10)
                            b.tube("brass" if s > 0 else key, [(-0.08, 0, 0.18), (-0.075, 0, 0.27), (-0.03, 0, 0.32), (0.03, 0, 0.32), (0.075, 0, 0.27), (0.08, 0, 0.18)], 0.006, 8)
                            b.box("brass", -0.02, 0.054, 0.02, 0.06, 0.11, 0.135)
                        b.pop(xx, yy, w.rot, z)
        for z, hh in rails:
            w.rod("brass", (q0, d * 0.5, z), (q1, d * 0.5, z), 0.011)
            a, j = q0 + 0.06, 0
            while a < q1 - 0.05:
                xx, yy = w.pt(a, d * 0.5)
                key = f"cl{b.rnd.choice((0, 0, 1, 2, 2, 3, 4, 5))}"
                pk.garment(b, xx, yy, z, key, hh * b.rnd.uniform(0.82, 1.0), rot + b.rnd.uniform(-4, 4))
                a += b.rnd.uniform(0.052, 0.085)
                j += 1
        if i in glass:
            w.box("smoke", q0, q1, d + 0.004, d + 0.01, 0.1, top - 0.03)
            for s in ((q0, q0 + 0.014, 0.1, top - 0.03), (q1 - 0.014, q1, 0.1, top - 0.03), (q0, q1, 0.1, 0.114), (q0, q1, top - 0.044, top - 0.03)):
                w.box("bronze", s[0], s[1], d, d + 0.016, s[2], s[3])
            w.rod("brass", (q1 - 0.03, d + 0.035, 1.0), (q1 - 0.03, d + 0.035, 1.35), 0.006)


def dressing(b, home):
    ceiling(b, 3.2, 0, 5.2, 4.4, None)
    wardrobe(home.wall(b, "dressing", "left"), 0.13, 4.3, ("long", "short", "shelf", "short", "long"), 0.56, glass=(0, 4))
    wardrobe(home.wall(b, "dressing", "right"), 0.13, 3.05, ("bags", "shelf", "bags"), 0.56)
    t = home.wall(b, "dressing", "top")
    t.box("walnut_v", 3.84, 4.56, 0, 0.02, 0, H - DROP)
    t.box("mirror", 3.88, 4.52, 0.02, 0.026, 0.08, 2.6)
    t.led(3.87, 4.53, 0.02, 2.61)
    t.box("led", 3.868, 3.876, 0.02, 0.028, 0.08, 2.6)
    t.box("led", 4.524, 4.532, 0.02, 0.028, 0.08, 2.6)
    b.soft("rug", 3.95, 0.9, 4.45, 3.9, 0, 0.014, r=0.006, cuts=6)
    r = home.wall(b, "dressing", "right")
    r.picture("art_ink", 3.72, 1.6, 0.6, 0.85, "brass", 0.05, light=False)
    grid_lights(b, 4.2, 0.6, 4.2, 3.9, 1, 4, 7)


def tv_wall(b, w, c, half, tw=1.65):
    w.slats("walnut_v", c - half, c + half, 0, H - DROP, 0.05, 0.034, 0.024)
    w.box("appliance", c - tw / 2, c + tw / 2, 0.036, 0.07, 1.0, 1.0 + tw * 0.57)
    w.box("screen", c - tw / 2 + 0.01, c + tw / 2 - 0.01, 0.07, 0.072, 1.01, 0.99 + tw * 0.57)
    w.box("walnut_h", c - half + 0.1, c + half - 0.1, 0.036, 0.42, 0.34, 0.56)
    w.box("marquina", c - half + 0.09, c + half - 0.09, 0.036, 0.43, 0.56, 0.58)
    w.led(c - half + 0.15, c + half - 0.15, 0.08, 0.328)


def master(b, home):
    ceiling(b, 0, 4.4, 5.2, 14.8, (0.75, 6.1, 4.45, 12.4), band_light=7)
    w = home.wall(b, "master", "left")
    top = H - DROP
    c = 8.9
    for q0, q1 in ((5.9, 7.2), (10.6, 11.9)):
        w.panels("walnut_v", q0, q1, 0, top, 2, 1, depth=0.03, gap=0.005, back="black")
    w.box("wall_deep", 7.2, 10.6, 0, 0.02, 0, top)
    for q in (7.2, 10.59):
        w.box("led", q, q + 0.01, 0.02, 0.028, 0, top)
    pk.channel_head(w, 7.25, 10.55, 0.08, 1.32, "linen_grey", 0.165, 0.1)
    w.box("brass", 7.22, 10.58, 0, 0.105, 1.325, 1.34)
    w.picture("art_sea", c, 2.1, 2.0, 0.95, "brass", light=True)
    pk.bed(b, w.face + 0.1, c, 90, 1.9, 2.12)
    for a in (7.64, 10.16):
        z = pk.nightstand(w, a, 0.56)
        pk.drop_lamp(b, *w.pt(a, 0.26), 1.05, top, 4)
    pk.books(b, *w.pt(10.2, 0.22), 0.48, 2, 70, 0.24, 0.17)
    pk.vase(b, *w.pt(7.52, 0.2), 0.48, 0.2, 0.06, "clay", "bottle")
    pk.candle(b, *w.pt(7.78, 0.22), 0.48, 0.07)
    b.soft("rug", 0.4, 7.0, 3.75, 10.8, 0, 0.02, r=0.009, cuts=8)
    b.soft("boucle", 2.55, 8.15, 2.98, 9.65, 0.28, 0.46, r=0.06, crown=0.015, cuts=20)
    b.box("walnut_h", 2.6, 8.22, 2.93, 9.58, 0.05, 0.28)
    r = home.wall(b, "master", "right")
    tv_wall(b, r, 9.1, 1.5)
    hd.place("ceramic_vase_03", *r.pt(7.95, 0.24), 0, 0.58)
    top_ = pk.books(b, *r.pt(10.2, 0.24), 0.58, 3, 88)
    hd.place("brass_vase_03", *r.pt(10.2, 0.24), 0, top_)
    # dressing table
    r.box("walnut_h", 6.1, 7.3, 0, 0.46, 0.66, 0.76)
    r.box("calacatta", 6.09, 7.31, 0, 0.47, 0.76, 0.775)
    pk.pill_mirror(r, 6.7, 1.45, 0.75, 0.75, 2.0, round_=True)
    glow(*r.pt(6.7, 0.45), 1.5, 4, 0.2)
    pk.stool(b, 4.35, 6.7, "boucle", 0.45, 0.2)
    b.lathe("smoke", *r.pt(6.35, 0.2), [(0, 0.776), (0.03, 0.776), (0.03, 0.86), (0.01, 0.875), (0.01, 0.9), (0, 0.9)], 24)
    b.lathe("brass", *r.pt(6.45, 0.25), [(0, 0.776), (0.02, 0.776), (0.02, 0.85), (0, 0.85)], 24)
    pk.vase(b, *r.pt(7.1, 0.2), 0.775, 0.18, 0.055, "plaster_pot", "bottle")
    pk.branches(b, *r.pt(7.1, 0.2), 0.94, 0.34, 5, seed=12)
    # sitting area at the glass
    b.soft("rug_deep", 1.1, 12.55, 4.1, 14.45, 0, 0.016, r=0.007, cuts=6)
    pk.sofa(b, 1.6, 12.9, 3.8, 13.78, "linen_sand", ("linen_rust", "boucle", "linen_ink"))
    pk.stool(b, 1.3, 13.4, "marquina", 0.5, 0.17)
    pk.vase(b, 1.3, 13.4, 0.5, 0.2, 0.08, "clay", "moon")
    pk.floor_lamp(b, 4.1, 12.75, 3.5, 13.25, 1.8, 6)
    planter(b, 0.62, 14.2, 0.46, 0.22, "tree", 200, "plaster_pot", 0.95)
    r.moulding(11.0, 14.3, 0.28, 2.75)
    r.picture("art_earth", 12.6, 1.6, 1.15, 1.45, "walnut_h", 0.06)
    w.moulding(12.15, 14.3, 0.28, 2.75)
    w.moulding(4.65, 5.7, 0.28, 2.75)
    t = home.wall(b, "master", "top")
    t.picture("art_sage", 0.62, 1.6, 0.62, 0.9, "brass", 0.05, light=False)
    grid_lights(b, 0.45, 5.2, 4.8, 5.2, 3, 1, 8)
    grid_lights(b, 0.9, 13.3, 4.4, 13.3, 3, 1, 8)
    grid_lights(b, 0.42, 7.0, 0.42, 10.8, 1, 3, 6)


def ensuite(b, home):
    ceiling(b, 0, 0, 3.2, 4.4, (0.5, 1.5, 2.6, 3.9), band_light=10)
    clad(b, home, "ensuite", {"all": "trav", "top": "calacatta"}, 1.05, 1.5)
    off = 0.014
    T_, L, R, B = (home.wall(b, "ensuite", s, off) for s in ("top", "left", "right", "bottom"))
    pk.tub(b, 1.08, 0.66, 1.72, 0.84)
    pk.tub_filler(b, 1.62, 1.2, 1.4, 0.7)
    pk.shower(b, 2.14, 0.14, 3.125, 1.25, H - DROP, ("left", "bottom"), T_)
    pk.niche(R, 0.45, 0.95, 1.05, 1.42)
    pk.wc(R, 1.78)
    pk.vanity(L, 1.98, 3.82, 0.54, basins=2, top="calacatta", mirror="pill")
    pk.towel_rail(R, 3.0, 1.3, 0.6)
    pk.stool(b, 0.42, 1.4, "marquina", 0.46, 0.17)
    pk.towel_stack(b, 0.42, 1.4, 0.46, 2)
    pk.candle(b, 2.0, 0.28, 0.0, 0.16, 0.05)
    planter(b, 2.78, 3.95, 0.4, 0.2, "calathea", 30, "clay")
    b.soft("towel", 0.95, 2.3, 1.55, 3.5, 0, 0.018, r=0.008, cuts=10, wrinkle=0.002)
    spot(1.05, 0.75, H - DROP - 0.02, 7, 70, (1.05, 0.13, 1.4))
    grid_lights(b, 0.4, 1.2, 2.4, 4.1, 2, 2, 13)


def powder(b, home):
    ceiling(b, 7.8, 0, 9.4, 3.6, (8.1, 0.5, 9.1, 3.1), band_light=18, key="wall_deep")
    clad(b, home, "powder", "nero")
    R, T_, L = (home.wall(b, "powder", s, 0.014) for s in ("right", "top", "left"))
    R.box("marquina", 1.05, 2.25, 0, 0.46, 0.78, 0.84)
    R.slats("walnut_v", 1.07, 2.23, 0.5, 0.78, 0.04, 0.028, 0.03, d0=0.4)
    R.box("lacquer_dark", 1.07, 2.23, 0, 0.4, 0.5, 0.78)
    R.led(1.1, 2.2, 0.08, 0.486)
    x, y = R.pt(1.65, 0.25)
    pk.basin(b, x, y, 0.84, 0.16, 0.22, 0.13, "brass")
    pk.wall_tap(R, 1.65, 1.1)
    pk.pill_mirror(R, 1.65, 1.72, 0.72, 1.1, 3.0)
    for a in (1.12, 2.18):
        pk.drop_lamp(b, *R.pt(a, 0.2), 1.55, H - DROP, 3.5)
    pk.wc(T_, 8.95)
    pk.vase(b, *R.pt(2.1, 0.2), 0.84, 0.22, 0.07, "plaster_pot", "bottle")
    pk.branches(b, *R.pt(2.1, 0.2), 1.04, 0.36, 6, seed=21)
    pk.towel_rail(L, 1.5, 1.2, 0.4)
    grid_lights(b, 8.3, 0.7, 8.3, 2.9, 1, 3, 26)


def hall(b, home):
    ceiling(b, 13.6, 3.0, 15.0, 10.2, (13.95, 4.3, 14.65, 9.8), band_light=10)
    L, R = home.wall(b, "hall", "left"), home.wall(b, "hall", "right")
    L.moulding(5.8, 7.5, 0.28, 2.72)
    L.moulding(7.65, 9.95, 0.28, 2.72)
    R.moulding(4.4, 7.4, 0.28, 2.72)
    R.moulding(8.6, 9.95, 0.28, 2.72)
    L.picture("art_sage", 6.65, 1.62, 1.0, 1.3, "walnut_h", 0.07)
    L.picture("art_earth", 8.8, 1.72, 1.3, 1.05, "walnut_h", 0.07)
    R.picture("art_sea", 5.9, 1.62, 1.7, 1.15, "brass")
    L.box("walnut_h", 8.2, 9.4, 0, 0.26, 0.78, 0.84)
    L.led(8.25, 9.35, 0.05, 0.766)
    hd.place("ceramic_vase_01", *L.pt(8.45, 0.14), 0, 0.84, scale=0.85)
    top = pk.books(b, *L.pt(9.1, 0.14), 0.84, 2, 90, 0.26, 0.18)
    hd.place("lambis_shell", *L.pt(9.1, 0.14), 70, top)
    b.soft("rug_deep", 13.95, 4.6, 14.65, 9.5, 0, 0.014, r=0.006, cuts=8)
    grid_lights(b, 14.3, 3.5, 14.3, 3.5, 1, 1, 12)
    grid_lights(b, 14.3, 5.2, 14.3, 9.0, 1, 3, 12, z=H)
    R.switch(4.38)


def desk(b, w, a0, a1, chair_rot, lamp=True):
    """Wall desk with a laptop, lamp and chair."""
    c = (a0 + a1) / 2
    w.box("walnut_h", a0, a1, 0, 0.52, 0.72, 0.755)
    w.box("walnut_h", a0 + 0.02, a1 - 0.02, 0.02, 0.46, 0.62, 0.72)
    for a in (a0 + 0.03, a1 - 0.05):
        for d in (0.05, 0.46):
            w.box("bronze", a, a + 0.02, d, d + 0.02, 0, 0.62)
    b.push()
    b.box("steel", -0.16, -0.11, 0.16, 0.11, 0, 0.012)
    b.box("appliance", -0.14, -0.08, 0.14, 0.02, 0.012, 0.0135)
    b.push()
    b.box("steel", -0.16, -0.004, 0.16, 0.004, 0, 0.21)
    b.box("screen", -0.152, 0.004, 0.152, 0.005, 0.008, 0.202)
    for bm in b.bms.values():
        bm.transform(Matrix.Rotation(math.radians(12), 4, "X"))
    b.pop(0, -0.11, 0, 0.012)
    b.pop(*w.pt(c, 0.26), w.rot, 0.755)
    if lamp:
        pk.table_lamp(b, *w.pt(a1 - 0.16, 0.2), 0.755, "clay", 0.42, 3)
    pk.books(b, *w.pt(a0 + 0.16, 0.22), 0.755, 3, 80, 0.24, 0.18)
    pk.dining_chair(b, *w.pt(c, 0.78), chair_rot, "cognac")


def bedroom2(b, home):
    ceiling(b, 15.0, 3.0, 20.0, 7.2, (15.7, 3.9, 19.2, 6.5), band_light=6)
    w = home.wall(b, "bed2", "bottom")
    w.box("wall_sage", 15.07, 19.87, 0, 0.006, 0, H - DROP)
    pk.channel_head(w, 15.95, 19.25, 0.06, 1.28, "velvet_green", 0.15, 0.1)
    w.box("brass", 15.93, 19.27, 0, 0.105, 1.285, 1.3)
    w.picture("art_sage", 17.6, 2.05, 1.5, 0.95, "brass")
    pk.bed(b, 17.6, w.face - 0.1, 180, 1.8, 2.0, "linen_olive", "linen_sand", "linen_rust")
    for a in (16.4, 18.8):
        z = pk.nightstand(w, a, 0.5)
        pk.table_lamp(b, *w.pt(a, 0.22), z, "plaster_pot", 0.46, 4)
    b.soft("rug", 16.0, 4.75, 19.2, 6.75, 0, 0.018, r=0.008, cuts=8)
    l = home.wall(b, "bed2", "left")
    desk(b, l, 5.0, 6.2, -90)
    l.box("walnut_h", 4.95, 6.25, 0, 0.24, 1.5, 1.53)
    pk.book_row(l, 5.0, 5.6, 0.0, 1.53, 0.26)
    pk.vase(b, *l.pt(5.85, 0.12), 1.53, 0.2, 0.08, "clay", "moon")
    t = home.wall(b, "bed2", "top")
    t.box("lacquer_dark", 15.95, 17.5, 0, 0.54, 0.06, H - DROP)
    t.panels("lacquer", 15.95, 17.5, 0.065, H - DROP - 0.01, 3, 1, depth=0.02, gap=0.003, d0=0.54)
    for a in (16.45, 16.52, 16.99):
        t.box("brass", a, a + 0.012, 0.56, 0.58, 0.9, 1.5)
    t.picture("art_ink", 19.2, 1.6, 0.8, 1.05, "walnut_h", 0.06)
    planter(b, 19.5, 3.5, 0.42, 0.2, "bush", 60, "plaster_pot")
    grid_lights(b, 15.45, 3.45, 19.5, 3.9, 3, 1, 7)
    grid_lights(b, 16.0, 6.85, 19.2, 6.85, 2, 1, 6, size=55)


def bedroom3(b, home):
    ceiling(b, 15.0, 7.2, 20.0, 10.2, (15.6, 7.8, 19.3, 9.6), band_light=6)
    w = home.wall(b, "bed3", "bottom")
    w.box("wall_blue", 15.07, 19.87, 0, 0.006, 0, H - DROP)
    w.slats("walnut_v", 16.1, 19.5, 0.0, 1.42, 0.05, 0.034, 0.028)
    w.box("walnut_h", 16.08, 19.52, 0, 0.12, 1.42, 1.45)
    w.led(16.15, 19.45, 0.02, 1.455, 0.008)
    w.soft("linen_ink", 16.95, 18.65, 0.04, 0.13, 0.35, 1.2, r=0.045, cuts=14)
    pk.bed(b, 17.8, w.face - 0.13, 180, 1.55, 2.0, "linen_ink", "linen_rust", "linen_sand")
    for a in (16.68, 18.92):
        z = pk.nightstand(w, a, 0.48)
        pk.drop_lamp(b, *w.pt(a, 0.24), 1.05, H - DROP, 3.5)
    pk.vase(b, *w.pt(18.95, 0.2), 0.48, 0.16, 0.06, "clay", "moon")
    w.picture("art_earth", 17.8, 2.1, 1.3, 0.85, "walnut_h", 0.05)
    b.soft("rug_deep", 16.3, 7.75, 19.4, 9.75, 0, 0.018, r=0.008, cuts=8)
    l = home.wall(b, "bed3", "left")
    desk(b, l, 8.75, 9.95, -90)
    l.box("walnut_h", 8.7, 10.0, 0, 0.24, 1.5, 1.53)
    l.box("walnut_h", 8.7, 10.0, 0, 0.24, 1.95, 1.98)
    pk.book_row(l, 8.75, 9.5, 0.0, 1.53, 0.27)
    pk.book_row(l, 9.3, 9.95, 0.0, 1.98, 0.25)
    hd.place("horse_statue_01", *l.pt(9.75, 0.12), 80, 1.53)
    pk.vase(b, *l.pt(8.95, 0.12), 1.98, 0.22, 0.08, "plaster_pot", "moon")
    t = home.wall(b, "bed3", "top")
    t.moulding(15.25, 19.55, 0.28, 2.72)
    t.picture("art_sea", 17.6, 1.62, 1.6, 1.0, "brass")
    grid_lights(b, 15.5, 7.5, 19.5, 7.5, 3, 1, 7)


def bedroom4(b, home):
    ceiling(b, 13.6, 10.2, 17.8, 14.8, (14.3, 10.9, 17.1, 13.9), band_light=6)
    w = home.wall(b, "bed4", "top")
    w.panels("oak_v", 14.86, 17.73, 0, H - DROP, 5, 1, depth=0.025, gap=0.005, back="black")
    pk.channel_head(Wall(b, "top", w.face + 0.025), 15.1, 17.3, 0.06, 1.2, "linen_sand", 0.37, 0.09)
    pk.bed(b, 16.2, w.face + 0.12, 0, 1.6, 2.0, "linen_sand", "linen_ink", "linen_olive")
    for a in (15.08, 17.33):
        z = pk.nightstand(w, a, 0.44)
        pk.table_lamp(b, *w.pt(a, 0.24), z, "clay", 0.44, 4)
    w.picture("art_ink", 16.2, 1.95, 1.3, 0.9, "brass", 0.06)
    b.soft("rug", 14.7, 10.9, 17.6, 12.9, 0, 0.018, r=0.008, cuts=8)
    l = home.wall(b, "bed4", "left")
    l.box("wall_deep", 11.2, 14.67, 0, 0.005, 0, H - DROP)
    l.box("oak_h", 11.7, 13.3, 0.0, 0.42, 0.12, 0.8)
    for i in range(2):
        for j in range(3):
            l.box("oak_h", 11.71 + 0.795 * i, 12.495 + 0.795 * i, 0.42, 0.438, 0.13 + 0.222 * j, 0.348 + 0.222 * j)
            l.box("brass", 12.03 + 0.795 * i, 12.17 + 0.795 * i, 0.438, 0.45, 0.29 + 0.222 * j, 0.3 + 0.222 * j)
    l.box("marquina", 11.69, 13.31, 0, 0.45, 0.8, 0.82)
    pk.pill_mirror(l, 12.5, 1.55, 0.85, 0.85, 2.0, round_=True)
    pk.table_lamp(b, *l.pt(11.95, 0.22), 0.82, "plaster_pot", 0.45, 3.5)
    top = pk.books(b, *l.pt(13.0, 0.22), 0.82, 3, 90)
    hd.place("brass_vase_03", *l.pt(13.0, 0.22), 0, top)
    pk.swivel_chair(b, 14.45, 13.95, 130, "boucle", 0.95)
    r = home.wall(b, "bed4", "right")
    r.moulding(11.65, 14.5, 0.28, 2.72)
    r.picture("art_earth", 13.1, 1.62, 1.2, 1.3, "walnut_h", 0.06)
    planter(b, 17.35, 14.25, 0.44, 0.2, "tree", 250, "plaster_pot", 0.85)
    grid_lights(b, 14.0, 10.6, 17.4, 14.25, 2, 2, 7)


def bath2(b, home):
    ceiling(b, 13.6, 0, 16.8, 3.0, (14.0, 1.3, 16.4, 2.7), band_light=14)
    clad(b, home, "bath2", {"all": "carrara", "top": "teal_tile"}, 0.9, 1.5)
    T_, R, B = (home.wall(b, "bath2", s, 0.014) for s in ("top", "right", "bottom"))
    L = home.wall(b, "bath2", "left", 0.014)
    pk.shower(b, 13.68, 0.14, 14.68, 1.05, H - DROP, ("right", "bottom"), T_)
    pk.niche(L, 0.35, 0.8, 1.05, 1.4)
    pk.vanity(T_, 15.0, 16.2, 0.5, top="marquina", key="walnut_v", mirror="round")
    pk.wc(R, 1.3)
    pk.towel_rail(R, 2.35, 1.3, 0.5)
    planter(b, 16.45, 2.72, 0.36, 0.17, "fern", 0, "plaster_pot", 0.9)
    pk.stool(b, 15.0, 2.72, "trav", 0.44, 0.16)
    pk.towel_stack(b, 15.0, 2.72, 0.44, 3)
    grid_lights(b, 14.9, 1.15, 16.3, 1.15, 2, 1, 20)


def bath3(b, home):
    ceiling(b, 16.8, 0, 20, 3.0, (17.1, 1.2, 19.4, 2.7), band_light=14)
    clad(b, home, "bath3", {"all": "carrara", "top": "marquina"}, 1.2, 1.5)
    T_, R, B = (home.wall(b, "bath3", s, 0.014) for s in ("top", "right", "bottom"))
    pk.tub(b, 17.8, 0.58, 1.68, 0.78)
    pk.tub_filler(b, 18.78, 0.6, 18.4, 0.6)
    pk.wc(T_, 19.35)
    pk.vanity(R, 0.95, 2.15, 0.5, top="calacatta", key="oak_v", mirror="pill")
    pk.towel_rail(B, 19.1, 1.3, 0.6)
    pk.stool(b, 17.1, 1.3, "trav", 0.44, 0.16)
    pk.candle(b, 17.1, 1.3, 0.44)
    T_.picture("art_sage", 17.8, 1.75, 0.95, 0.7, "brass", 0.05)
    grid_lights(b, 17.2, 1.0, 19.2, 2.8, 2, 2, 18)


def bath4(b, home):
    ceiling(b, 17.8, 10.2, 20, 14.8, (18.15, 11.0, 19.65, 14.0), band_light=8)
    clad(b, home, "bath4", {"all": "trav", "right": "calacatta_tile"}, 1.1, 1.5)
    R, L, T_ = (home.wall(b, "bath4", s, 0.014) for s in ("right", "left", "top"))
    pk.tub(b, 19.4, 11.22, 1.66, 0.8, 90)
    pk.tub_filler(b, 18.82, 10.75, 19.3, 10.95)
    pk.vanity(R, 12.7, 14.05, 0.5, top="marquina", key="walnut_v", mirror="pill")
    pk.wc(L, 12.83)
    pk.towel_rail(L, 13.95, 1.3, 0.5)
    planter(b, 18.3, 14.3, 0.42, 0.19, "calathea", 80, "clay")
    b.soft("towel", 18.5, 12.9, 19.05, 13.9, 0, 0.018, r=0.008, cuts=10, wrinkle=0.002)
    pk.niche(R, 10.95, 11.5, 1.0, 1.36)
    grid_lights(b, 18.9, 10.65, 18.9, 14.4, 1, 3, 11)


def terrace(b, home):
    W, D = home.W, home.D
    d = home.plan["outdoor"]["depth"]
    pool = next(f for f in home.plan["fixtures"] if f["kind"] == "pool")
    px0, py0, px1, py1 = pool["x"], pool["y"], pool["x"] + pool["w"], pool["y"] + pool["h"]
    for q in ((0, D, W, py0), (0, py1, W, D + d), (0, py0, px0, py1), (px1, py0, W, py1)):
        tiles(b, "trav_floor", q[0], q[1], q[2], q[3], 1.2, 0.6, 0.0, D, z=-0.02, brick=True)
        b.box("wall", q[0], q[1], q[2], q[3], -0.35, -0.05)
    b.box("water", px0, py0, px1, py1, -0.09, -0.07)
    b.box("mosaic", px0, py0, px1, py1, -1.2, -1.15)
    for q in ((px0, py0, px0 + 0.05, py1), (px1 - 0.05, py0, px1, py1), (px0, py0, px1, py0 + 0.05), (px0, py1 - 0.05, px1, py1)):
        b.box("mosaic", *q, -1.2, -0.07)
    hd.pool_edge(b, px0, py0, px1, py1, -0.08, 1.2, steps_at="left", rails=False, lights=True)
    for q in ((0, D + d - 0.02, W, D + d), (-0.02, D, 0, D + d), (W, D, W + 0.02, D + d)):
        b.box("glass", *q, -0.02, 1.1)
    b.box("brass", -0.03, D + d - 0.035, W + 0.03, D + d + 0.015, 1.1, 1.13)
    for x in (-0.035, W - 0.015):
        b.box("brass", x, D, x + 0.05, D + d, 1.1, 1.13)
    # overhang with a timber soffit
    b.box("wall", -0.3, D + 0.12, W + 0.3, D + 1.35, H + 0.05, H + 0.45)
    n = int((W + 0.6) / 0.12)
    for i in range(n):
        x = -0.3 + (W + 0.6) * (i + 0.5) / n
        b.box("deck", x - 0.055, D + 0.12, x + 0.055, D + 1.33, H + 0.02, H + 0.05)
    for i in range(9):
        downlight(b, 1.2 + 2.2 * i, D + 0.75, H + 0.02, 8)
    # lounge with a fire table
    b.soft("rug_deep", 0.5, 15.35, 3.1, 17.45, -0.02, -0.004, r=0.005, cuts=4)
    b.push()
    b.box("deck", -1.0, -0.42, 1.0, 0.42, 0.14, 0.2)
    for sx in (-0.95, 0.89):
        for sy in (-0.37, 0.31):
            b.box("gun", sx, sy, sx + 0.06, sy + 0.06, 0, 0.14)
    b.box("deck", -1.0, -0.42, 1.0, -0.36, 0.2, 0.62)
    for s in (-1, 1):
        b.box("deck", s * 1.0, -0.42, s * 0.93, 0.42, 0.2, 0.5)
    for i in range(2):
        b.soft("boucle", -0.92 + 0.93 * i, -0.34, -0.01 + 0.93 * i, 0.42, 0.2, 0.38, r=0.05, crown=0.02, cuts=16, wrinkle=0.003)
        b.soft("boucle", -0.9 + 0.93 * i, -0.35, -0.03 + 0.93 * i, -0.16, 0.37, 0.76, r=0.07, crown=0.02, cuts=16, tilt=("x", math.radians(10), 0.37), wrinkle=0.004)
    b.soft("linen_rust", -0.85, -0.18, -0.42, -0.04, 0.38, 0.78, r=0.06, crown=0.03, cuts=14, tilt=("x", math.radians(20), 0.38), wrinkle=0.004)
    b.soft("linen_ink", 0.42, -0.18, 0.85, -0.04, 0.38, 0.76, r=0.06, crown=0.03, cuts=14, tilt=("x", math.radians(20), 0.38), wrinkle=0.004)
    b.pop(0.72, 16.4, 90, -0.02)
    b.box("marquina", 1.55, 15.95, 2.25, 16.85, -0.02, 0.36)
    b.box("black", 1.72, 16.15, 2.08, 16.65, 0.36, 0.362)
    pk.fireplace(Wall(b, "left", 1.78), 16.12, 16.68, 0.335, 0.355)
    planter(b, 0.5, 15.1, 0.55, 0.24, "tree", 10, "plaster_pot", 1.0)
    planter(b, 0.45, 17.5, 0.45, 0.22, "fern", 10, "plaster_pot", 1.1)
    # planted troughs along the far ends of the glass
    for x0, x1, kinds in ((13.4, 14.2, 3), (17.7, 19.7, 7)):
        b.box("plaster_pot", x0, 17.3, x1, 17.7, -0.02, 0.5)
        b.box("soil", x0 + 0.03, 17.33, x1 - 0.03, 17.67, 0.5, 0.502)
        for i in range(kinds):
            place_part("fern_02", ("_a", ) if i % 2 else ("_d",), x0 + (x1 - x0) * (i + 0.5) / kinds, 17.5, 0.48, i * 70, 0.85)
    planter(b, 19.3, 15.3, 0.55, 0.26, "tree", 90, "clay", 1.05)
    # loungers
    for i, x in enumerate((14.85, 15.85, 16.85)):
        b.push()
        b.box("deck", -0.34, -0.95, 0.34, 0.95, 0.16, 0.21)
        for sx in (-0.33, 0.27):
            for sy in (-0.9, 0.84):
                b.box("gun", sx, sy, sx + 0.06, sy + 0.06, 0, 0.16)
        b.soft("boucle", -0.32, -0.3, 0.32, 0.93, 0.21, 0.32, r=0.04, crown=0.01, cuts=16, wrinkle=0.002)
        b.soft("boucle", -0.32, -0.96, 0.32, -0.26, 0.21, 0.32, r=0.04, crown=0.01, cuts=14, tilt=("x", math.radians(-32), 0.24), wrinkle=0.002)
        b.soft("towel", -0.18, 0.45, 0.18, 0.75, 0.33, 0.4, r=0.03, cuts=10, wrinkle=0.003)
        b.pop(x, 16.25, 0, -0.02)
        if i < 2:
            pk.stool(b, x + 0.5, 15.75, "trav", 0.38, 0.14)
    glow(1.9, 16.4, 0.7, 3, 0.1)


ROOMS = (foyer, living, kitchen, dressing, master, ensuite, powder, hall, bedroom2, bedroom3, bedroom4, bath2, bath3, bath4, terrace)
LOOK = {  # exposure + how bright the room's own lamps are at each time of day
    "golden": dict(wb=(1.0, 0.955, 0.87), expo=0.55, lamps=1.0, sun=3.0, sun_color=(1.0, 0.86, 0.7), world=0.9, out=-0.45),
    "day": dict(wb=(1.0, 0.98, 0.94), expo=0.05, lamps=0.85, sun=2.3, sun_color=(1.0, 0.96, 0.9), world=0.8, out=-0.7),
    "night": dict(wb=(1.0, 0.95, 0.85), expo=0.88, lamps=1.25, sun=0.0, sun_color=(1, 1, 1), world=1.0, out=0.3),
}
# Midday exposure is set for the sunny rooms; rooms away from the glass open up (stops), as a photographer would,
# or they look darker at noon than at night. The two stops facing the sun on white marble close down a little.
DAY_LIFT = {
    "living": 0.5, "foyer": 1.15, "dining": 0.9, "stairs": 0.85, "kitchen": 1.0, "kitchen-counter": 0.95, "powder": 1.2,
    "master": 0.7, "master-entry": 0.8, "dressing": 1.1, "ensuite": 1.3, "hall": 1.0, "hall-entry": 1.0,
    "bedroom2": 0.6, "bedroom3": 0.8, "bath2": 1.3, "bath3": 1.25, "lounge": -0.35, "piano": -0.35,
}


def setup(a):
    T.interior_scene("penthouse", T.POSITION_THETA["04"], a)
    scn = bpy.context.scene
    c = scn.cycles
    c.samples = a.samples
    c.adaptive_threshold = 0.012
    c.max_bounces, c.diffuse_bounces, c.glossy_bounces, c.transmission_bounces, c.transparent_max_bounces = 10, 4, 4, 6, 24
    c.sample_clamp_indirect = 6.0
    c.blur_glossy = 0.5
    c.denoiser = "OPENIMAGEDENOISE"
    c.denoising_prefilter = "ACCURATE"
    c.denoising_use_gpu = True  # the CPU needs minutes per band
    c.use_light_tree = True
    scn.view_settings.look = "AgX - Medium High Contrast"
    k = LOOK[a.tod]
    scn.view_settings.exposure = k["expo"]
    # White balance: the camera adapts to the lamps, so marble and plaster stay neutral.
    scn.view_settings.use_curve_mapping = True
    scn.view_settings.curve_mapping.white_level = k["wb"]
    scn.view_settings.curve_mapping.update()
    scn.world.node_tree.nodes["Background"].inputs["Strength"].default_value = k["world"]
    sun = bpy.data.objects["Sun"]
    sun.data.energy, sun.data.color, sun.hide_render = k["sun"], k["sun_color"], k["sun"] <= 0
    sun.data.angle = math.radians(1.6)


def build(a, home):
    hd.WARM = T.WARM = pk.LAMP
    setup(a)
    pk.make_materials()
    T.PLAN["W"], T.PLAN["D"] = home.W, home.D
    # the book-matched seam of the living-room stone
    b = Kit()
    shell(b, home)
    for f in ROOMS:
        f(b, home)
    b.finish()
    T.scale_room_lights(LOOK[a.tod]["lamps"])


def write_depth(a, stop):
    """Distance from the eye in every direction, for walking between stops: 16-bit millimetres packed into the red
    (high) and green (low) bytes of a 1024 x 512 PNG, 0..65.535 m."""
    import numpy as np

    scn = bpy.context.scene
    path = os.path.join(a.out, "penthouse", f"{stop['id']}-depth.png")
    img = bpy.data.images.load(os.path.join(bpy.app.tempdir, "depth0001.exr"), check_existing=False)
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    mm = np.clip(np.nan_to_num(px.reshape(h, w, 4)[..., 0], posinf=60.0) * 1000, 1, 60000).astype(np.uint32)
    out = np.ones((h, w, 4), dtype=np.float32)
    out[..., 0], out[..., 1], out[..., 2] = (mm >> 8) / 255.0, (mm & 255) / 255.0, 0
    im = bpy.data.images.new("depth_out", w, h, alpha=False)
    im.colorspace_settings.name = "Non-Color"
    im.pixels.foreach_set(out.ravel())
    im.filepath_raw, im.file_format = path, "PNG"
    im.save()
    bpy.data.images.remove(im)
    print("DEPTH", stop["id"], f"{mm.min() / 1000:.2f}..{mm.max() / 1000:.2f} m", flush=True)


def render_bands(path, width, bands=4, overlap=48):
    """Render a panorama in overlapping horizontal bands and blend them: denoising all of 8K at once needs 12 GB."""
    import numpy as np

    scn = bpy.context.scene
    rd = scn.render
    height = width // 2
    rd.resolution_x, rd.resolution_y, rd.resolution_percentage = width, height, 100
    rd.use_border = rd.use_crop_to_border = True
    rd.border_min_x, rd.border_max_x = 0.0, 1.0
    rd.image_settings.file_format, rd.image_settings.color_mode, rd.image_settings.color_depth = "PNG", "RGB", "8"
    rd.image_settings.compression = 0
    out = np.zeros((height, width, 4), dtype=np.float32)
    out[..., 3] = 1.0
    total = np.zeros((height, 1, 1), dtype=np.float32)
    for i in range(bands):  # rows count from the bottom, like the border and the pixel buffer
        y0 = max(0, height * i // bands - overlap)
        y1 = min(height, height * (i + 1) // bands + overlap)
        rd.border_min_y, rd.border_max_y = y0 / height, y1 / height
        tmp = os.path.join(bpy.app.tempdir, f"band{i}.png")
        rd.filepath = tmp
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(tmp, check_existing=False)
        img.colorspace_settings.name = "Non-Color"  # keep the finished display values
        w, h = img.size
        assert (w, h) == (width, y1 - y0), (w, h, width, y1 - y0)
        px = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        bpy.data.images.remove(img)
        os.remove(tmp)
        k = np.ones(h, dtype=np.float32)
        ramp = (np.arange(2 * overlap, dtype=np.float32) + 0.5) / (2 * overlap)
        if i > 0:
            k[: 2 * overlap] = ramp
        if i < bands - 1:
            k[-2 * overlap:] = ramp[::-1]
        k = k[:, None, None]
        out[y0:y1, :, :3] += px.reshape(h, w, 4)[..., :3] * k
        total[y0:y1] += k
    rd.use_border = rd.use_crop_to_border = False
    assert abs(float(total.min()) - 1) < 1e-3 and abs(float(total.max()) - 1) < 1e-3
    im = bpy.data.images.new("pano", width, height, alpha=False, float_buffer=False)
    im.pixels.foreach_set(out.ravel())
    im.filepath_raw, im.file_format = path, "WEBP"
    im.save(filepath=path, quality=88)
    bpy.data.images.remove(im)


def main():
    a = args_()
    a.out = os.path.abspath(a.out)
    with open(os.path.join(HERE, "tours.json"), encoding="utf-8") as fh:
        r = json.load(fh)["residences"]["penthouse"]
    home = Home(r["plan"], r["walls"])
    t0 = time.time()
    build(a, home)
    scn = bpy.context.scene
    print(f"BUILT in {time.time() - t0:.0f}s, {sum(len(o.data.polygons) for o in bpy.data.objects if o.type == 'MESH')} faces", flush=True)
    if a.views:
        scn.cycles.adaptive_threshold = 0.03
        w, h = map(int, a.size.split("x"))
        cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
        scn.collection.objects.link(cam)
        scn.camera = cam
        cam.data.clip_start = 0.02
        cam.data.clip_end = 8000
        for i, v in enumerate(a.views.split(";")):
            x, y, z, yaw, pitch, fov = map(float, v.split(","))
            cam.location = (x, -y, z)
            cam.data.angle = math.radians(fov)
            # yaw: 0 = towards the view (plan +y), 90 = towards plan +x
            d = Vector((math.sin(math.radians(yaw)) * math.cos(math.radians(pitch)), -math.cos(math.radians(yaw)) * math.cos(math.radians(pitch)), math.sin(math.radians(pitch))))
            cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
            t = time.time()
            T.render_to(os.path.join(a.out, f"v{i}.webp"), w, h, quality=90)
            print(f"VIEW {i} {time.time() - t:.0f}s", flush=True)
        return
    wanted = set(a.stops.split(",")) if a.stops else None
    cam = T.pano_camera("Pano", (0, 0, 0), T.PANO_ROT)
    suffix = "" if a.tod == "golden" else f"-{a.tod}"
    os.makedirs(os.path.join(a.out, "penthouse"), exist_ok=True)
    if a.depth:
        scn.cycles.samples, scn.cycles.use_denoising, scn.cycles.use_adaptive_sampling = 1, False, False
        scn.view_layers[0].use_pass_z = True
        scn.use_nodes = True
        nt = scn.node_tree
        nt.nodes.clear()
        rl = nt.nodes.new("CompositorNodeRLayers")
        fo = nt.nodes.new("CompositorNodeOutputFile")
        fo.base_path = bpy.app.tempdir
        fo.format.file_format, fo.format.color_depth = "OPEN_EXR", "32"
        fo.file_slots[0].path = "depth"
        nt.links.new(rl.outputs["Depth"], fo.inputs[0])
        scn.frame_set(1)
    for s in r["stops"]:
        if wanted and s["id"] not in wanted:
            continue
        cam.location = (s["at"][0], -s["at"][1], T.EYE)
        if a.depth:
            scn.render.resolution_x, scn.render.resolution_y = 1024, 512
            bpy.ops.render.render()
            write_depth(a, s)
            continue
        path = os.path.join(a.out, "penthouse", f"{s['id']}{suffix}-{a.width}.webp")
        made_from = max(os.path.getmtime(os.path.join(HERE, f)) for f in ("penthouse.py", "penthouse_kit.py"))
        if a.skip_done and os.path.exists(path) and os.path.getmtime(path) > made_from:
            print("HAVE", s["id"], flush=True)
            continue
        scn.view_settings.exposure = LOOK[a.tod]["expo"] + (LOOK[a.tod]["out"] if s["label"] == "terrace" else 0)
        if a.tod == "day":
            scn.view_settings.exposure += DAY_LIFT.get(s["id"], 0)
        t = time.time()
        tmp = path.replace(".webp", ".part.webp")
        if a.width > 4096:
            render_bands(tmp, a.width)
        else:
            T.render_to(tmp, a.width, a.width // 2, quality=88)
        os.replace(tmp, path)
        print(f"STOP {s['id']} {time.time() - t:.0f}s", flush=True)
    print("PENTHOUSE DONE", flush=True)


main()
