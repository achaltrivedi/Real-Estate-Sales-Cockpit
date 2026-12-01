"""Bake the distant downtown seen behind the site into one panoramic strip for the live 3D view.

The real-time scene used to model the city as ~140 flat-shaded boxes, which read as unfinished. Instead this
renders the hero renders' own city (cinematic.py: glass towers, floor bands, golden-hour sun, depth haze) from
the site, at eye level, as an equirectangular strip with a transparent sky. The web viewer wraps it on a ring
of radius ~380 standing on the ground (packages/3d/src/Skyline.tsx): one texture, one draw call.

    blender -b --factory-startup -P assets/models/source/skyline.py -- \
        --seed assets/seed/project.json --out apps/web/public/textures/skyline.webp [--quality draft]

Keep LON / LAT in sync with packages/3d/src/Skyline.tsx.
"""
import argparse
import json
import math
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cinematic as cin  # noqa: E402

LON = 80.0  # degrees either side of straight towards the city (Blender -Y, three.js +Z)
LAT = (-0.6, 14.4)  # degrees below / above the horizon
EYE = 0.5  # eye height: building bases sit on the strip's lower edge, so it stands on the ground in 3D
PX_PER_DEG = 25.6
HAZE = (2.0, 2.15, 2.25)  # linear, before the AgX view transform; --haze-rgb overrides (tune to the live horizon)
# The same ~3.45x the live fog colour (timeOfDay.ts) at the hours the day / night strips stand for.
TOD_HAZE = {"golden": HAZE, "day": (2.04, 2.28, 2.48), "night": (0.075, 0.1, 0.18)}


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--seed", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--quality", default="final", choices=("draft", "final"))
    p.add_argument("--haze", type=float, default=0.55, help="how strongly distance fades towers into the haze")
    p.add_argument("--haze-base", type=float, default=0.15, help="haze even on the nearest towers (0..1)")
    p.add_argument("--haze-rgb", default=None, help="linear haze colour r,g,b")
    p.add_argument("--tod", default="golden", choices=("golden", "day", "night"),
                   help="time of day (tours.TOD): the live scene blends skyline-day / skyline / skyline-night")
    return p.parse_args(argv)


def build_city(material):
    """A layered downtown laid out by bearing and distance from the site, so the strip has no gaps:
    a continuous low-rise band on the horizon, mid-rise behind it, and a tall cluster with a few landmark
    towers left of centre (where the hero renders put downtown). Distance haze then separates the layers."""
    bt = cin.bt
    rng = bt.Rng(2024)
    bm = cin.bmesh.new()

    def tower(bearing, dist, w, d, h, taper):
        a = math.radians(bearing)
        x, y = dist * math.sin(a), -dist * math.cos(a)  # bearing 0 = straight at the city (-Y)
        r = 0.3 + rng() * min(w, d) * 0.5
        bt.add_tapered(bm, bt.rounded_rect(x, y, w, d, r, 2), -0.1, h, taper)

    def downtown(bearing):  # 0..1: how far into the tall cluster this bearing is
        return math.exp(-(((bearing + 12.0) / 26.0) ** 2))

    for _ in range(260):  # low-rise band: fills the whole horizon
        b = (rng() - 0.5) * 2 * (LON + 4)
        tower(b, 160 + rng() * 260, 3 + rng() * 5, 3 + rng() * 5, 3 + rng() * 7, 0.95)
    for _ in range(170):  # mid-rise
        b = (rng() - 0.5) * 2 * (LON + 2)
        tower(b, 260 + rng() * 300, 3 + rng() * 4, 3 + rng() * 4, 10 + rng() * (12 + 18 * downtown(b)), 0.9 + 0.1 * rng())
    for _ in range(90):  # the tall cluster
        b = -12.0 + (rng() + rng() + rng() - 1.5) * 24
        k = downtown(b)
        tower(b, 380 + rng() * 260, 3 + rng() * 3.5, 3 + rng() * 3.5, 22 + rng() * (20 + 45 * k), 0.85 + 0.12 * rng())
    for b, dist, h in ((-14.0, 520.0, 118.0), (-4.0, 600.0, 96.0), (-24.0, 470.0, 84.0)):  # landmark towers
        tower(b, dist, 4.2, 4.2, h, 0.55)
    obj = bpy.data.objects.new("Skyline", bpy.data.meshes.new("Skyline"))
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.materials.append(material)
    bpy.context.scene.collection.objects.link(obj)


def compositor(haze_amount, haze_base=0.0, haze_rgb=HAZE):
    """Depth haze on straight (un-premultiplied) colour, so semi-transparent tower edges don't glow."""
    scn = bpy.context.scene
    scn.use_nodes = True
    scn.render.use_compositing = True
    t = scn.node_tree
    t.nodes.clear()
    rl = t.nodes.new("CompositorNodeRLayers")
    straight = t.nodes.new("CompositorNodePremulKey")
    straight.mapping = "PREMUL_TO_STRAIGHT"
    t.links.new(rl.outputs["Image"], straight.inputs[0])
    fac = t.nodes.new("CompositorNodeMath")
    fac.operation = "MULTIPLY"
    fac.inputs[1].default_value = haze_amount
    t.links.new(rl.outputs["Mist"], fac.inputs[0])
    base = t.nodes.new("CompositorNodeMath")
    base.operation = "ADD"
    base.use_clamp = True
    base.inputs[1].default_value = haze_base
    t.links.new(fac.outputs[0], base.inputs[0])
    mix = t.nodes.new("CompositorNodeMixRGB")
    t.links.new(base.outputs[0], mix.inputs[0])
    t.links.new(straight.outputs[0], mix.inputs[1])
    mix.inputs[2].default_value = (*haze_rgb, 1.0)
    alpha = t.nodes.new("CompositorNodeSetAlpha")
    alpha.mode = "REPLACE_ALPHA"
    t.links.new(mix.outputs[0], alpha.inputs["Image"])
    t.links.new(rl.outputs["Alpha"], alpha.inputs["Alpha"])
    premul = t.nodes.new("CompositorNodePremulKey")
    premul.mapping = "STRAIGHT_TO_PREMUL"
    t.links.new(alpha.outputs[0], premul.inputs[0])
    comp = t.nodes.new("CompositorNodeComposite")
    comp.use_alpha = True
    t.links.new(premul.outputs[0], comp.inputs["Image"])


def main():
    args = parse_args()
    with open(args.seed, encoding="utf-8") as fh:
        seed = json.load(fh)
    cin.build(seed)
    cin.setup_render(args.quality)
    # Only the city: no site, land, sea or clouds (the live scene has its own).
    for ob in list(bpy.data.objects):
        if ob.type == "MESH":
            bpy.data.objects.remove(ob)
    build_city(bpy.data.materials["Context"])
    scn = bpy.context.scene
    scn.render.film_transparent = True
    scn.world.mist_settings.start = 60
    scn.world.mist_settings.depth = 520
    scn.world.mist_settings.falloff = "LINEAR"
    if args.tod != "golden":
        import tours  # noqa: E402  (shares the time-of-day lighting with the tour and rise renders)

        tours.apply_exterior_tod(tours.TOD[args.tod])
    rgb = tuple(float(c) for c in args.haze_rgb.split(",")) if args.haze_rgb else TOD_HAZE.get(args.tod, HAZE)
    compositor(args.haze, args.haze_base, rgb)

    cam = bpy.data.objects.new("Strip", bpy.data.cameras.new("Strip"))
    scn.collection.objects.link(cam)
    cam.location = (0.0, 0.0, EYE)
    cam.rotation_euler = (math.pi / 2, 0.0, math.pi)  # level, looking towards -Y (the city)
    cam.data.type = "PANO"
    cam.data.panorama_type = "EQUIRECTANGULAR"
    cam.data.longitude_min, cam.data.longitude_max = math.radians(-LON), math.radians(LON)
    cam.data.latitude_min, cam.data.latitude_max = math.radians(LAT[0]), math.radians(LAT[1])
    cam.data.clip_end = 5000
    scn.camera = cam

    scale = 0.5 if args.quality == "draft" else 1.0
    scn.render.resolution_x = int(round(2 * LON * PX_PER_DEG * scale))
    scn.render.resolution_y = int(round((LAT[1] - LAT[0]) * PX_PER_DEG * scale))
    scn.render.resolution_percentage = 100
    scn.render.image_settings.file_format = "WEBP"
    scn.render.image_settings.color_mode = "RGBA"
    scn.render.image_settings.quality = 88
    scn.render.filepath = os.path.abspath(args.out)
    bpy.ops.render.render(write_still=True)
    print("SKYLINE", scn.render.filepath, scn.render.resolution_x, scn.render.resolution_y)


main()
