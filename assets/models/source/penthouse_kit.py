"""
Building kit for the signature penthouse (penthouse.py): photo-textured finishes, joinery with real edges, wall
helpers, and the furniture and fittings themselves. Everything is procedural except the CC0 library pieces placed
through interiors.place() / place_part().

Plan convention as in tours.py: (x, y) metres, y towards the view -> Blender (x, -y, z). A piece built between
`push()` and `pop(x, y, rot)` is modelled at the origin facing plan +y; rot turns it counter-clockwise from above
(90 = facing plan +x, 180 = facing -y, -90 = facing -x), the same as interiors.place().
"""
import math
import os
import random

import bmesh
import bpy
from mathutils import Matrix, Vector, noise

import cinematic as cin
import interiors as hd
import tours as T
from cinematic import NT, srgb

M = T.M
LAMP = (1.0, 0.89, 0.76)  # ~4000 K: a touch of warmth, while white marble still reads white
LED = "#FFEBD3"


# ---------------------------------------------------------------- materials
def tex(folder, size, orient="box", tint=None, amt=0.0, rough=(1.0, 0.0), bump=0.1, coat=0.0, sheen=0.0, hsv=None,
        island=False, tone=0.0, seam=None, spec=None):
    """ambientCG set at real scale. orient: "box" (grain along the horizontal), "v" (grain vertical on walls), "uv".
    island: every board / door / tile samples its own part of the slab, its brightness varied by `tone`.
    seam = (axis, at): mirror the slab there (a book-matched pair)."""

    def f(m):
        g = NT(m)
        geo = g.n("ShaderNodeNewGeometry")
        if orient == "uv":
            vec = g.n("ShaderNodeTexCoord").outputs["UV"]
        else:
            sep = g.n("ShaderNodeSeparateXYZ")
            g.link(geo.outputs["Position"], sep.inputs[0])
            x, y, z = sep.outputs
            if seam:
                axis, at = seam
                if axis == "x":
                    x = g.math("ABSOLUTE", g.math("SUBTRACT", x, at))
                else:
                    y = g.math("ABSOLUTE", g.math("ADD", y, at))
            comb = g.n("ShaderNodeCombineXYZ")
            for i, v in enumerate((z, z, g.math("ADD", x, y)) if orient == "v" else (x, y, z)):
                g.link(v, comb.inputs[i])
            vec = comb.outputs[0]
        rnd = geo.outputs["Random Per Island"]
        if island:
            off = g.n("ShaderNodeCombineXYZ")
            for i, k in enumerate((17.3, 41.9, 29.1)):
                g.link(g.math("MULTIPLY", rnd, k), off.inputs[i])
            add = g.n("ShaderNodeVectorMath", operation="ADD")
            g.link(vec, add.inputs[0])
            g.link(off.outputs[0], add.inputs[1])
            vec = add.outputs[0]
        sc = g.n("ShaderNodeVectorMath", operation="SCALE")
        sc.inputs["Scale"].default_value = 1.0 / size
        g.link(vec, sc.inputs[0])

        def im(kind, data):
            path = os.path.join(hd.LIB, "ambientcg", folder, f"{folder}_2K-JPG_{kind}.jpg")
            if not os.path.exists(path):
                return None
            t = g.n("ShaderNodeTexImage") if orient == "uv" else g.n("ShaderNodeTexImage", projection="BOX", projection_blend=0.0)
            t.image = bpy.data.images.load(path, check_existing=True)
            if data:
                t.image.colorspace_settings.name = "Non-Color"
            g.link(sc.outputs["Vector"], t.inputs["Vector"])
            return t.outputs["Color"]

        col = im("Color", False)
        if hsv or tone:
            h = g.n("ShaderNodeHueSaturation")
            hh, ss, vv = hsv or (0.5, 1.0, 1.0)
            h.inputs["Hue"].default_value, h.inputs["Saturation"].default_value, h.inputs["Value"].default_value = hh, ss, vv
            if tone:
                r2 = g.math("FRACT", g.math("MULTIPLY", rnd, 57.7))
                g.link(g.math("ADD", g.math("MULTIPLY", r2, 2 * tone * vv), vv * (1 - tone)), h.inputs["Value"])
            g.link(col, h.inputs["Color"])
            col = h.outputs["Color"]
        if tint:
            col = g.mix_rgb(amt, col, srgb(tint))
        p = g.principled(col, rough=0.5)
        r = im("Roughness", True)
        if r is not None:
            g.link(g.math("ADD", g.math("MULTIPLY", r, rough[0]), rough[1]), p.inputs["Roughness"])
        if bump:
            height = im("Displacement", True)
            if height is not None:
                g.link(g.bump(height, bump, 0.004), p.inputs["Normal"])
        if coat:
            p.inputs["Coat Weight"].default_value = coat
            p.inputs["Coat Roughness"].default_value = 0.03
        if sheen:
            p.inputs["Sheen Weight"].default_value = sheen
        if spec is not None:
            p.inputs["Specular IOR Level"].default_value = spec
        g.surface(p.outputs[0])

    return f


def brushed(color, rough=0.24):
    """Brushed metal: fine streaks in the roughness."""

    def f(m):
        g = NT(m)
        vm = g.n("ShaderNodeVectorMath", operation="MULTIPLY")
        vm.inputs[1].default_value = (600.0, 600.0, 14.0)
        g.link(g.position(), vm.inputs[0])
        nz = g.noise(1.0, 2.0, vm.outputs[0])
        p = g.principled(srgb(color), rough=rough, metal=1.0)
        g.link(g.math("ADD", g.math("MULTIPLY", nz.outputs["Fac"], 0.16), rough - 0.08), p.inputs["Roughness"])
        g.surface(p.outputs[0])

    return f


def paint(color, rough=0.62, bump=0.03):
    """Roller-finished wall paint: a barely visible orange peel."""

    def f(m):
        g = NT(m)
        nz = g.noise(260.0, 3.0, g.position())
        g.surface(g.principled(srgb(color), rough=rough, Normal=g.bump(nz.outputs["Fac"], bump, 0.002)).outputs[0])

    return f


def limewash(c1, c2):
    def f(m):
        g = NT(m)
        a = g.noise(1.7, 8.0, g.position())
        b = g.noise(9.0, 6.0, g.position())
        k = g.math("ADD", g.math("MULTIPLY", a.outputs["Fac"], 0.75), g.math("MULTIPLY", b.outputs["Fac"], 0.25))
        g.surface(g.principled(g.mix_rgb(k, srgb(c1), srgb(c2)), rough=0.8, Normal=g.bump(b.outputs["Fac"], 0.06, 0.004)).outputs[0])

    return f


def glaze(c1, c2):
    """Hand-glazed ceramic: tone shifts tile to tile, glossy with a slight ripple."""

    def f(m):
        g = NT(m)
        rnd = g.n("ShaderNodeNewGeometry").outputs["Random Per Island"]
        nz = g.noise(28.0, 2.0, g.position())
        g.surface(g.principled(g.mix_rgb(rnd, srgb(c1), srgb(c2)), rough=0.12, Coat_Weight=0.5, Normal=g.bump(nz.outputs["Fac"], 0.12, 0.004)).outputs[0])

    return f


def abstract(stops, scale=0.8, warp=0.5, seed=0.0, tilt=0.35):
    """A large calm abstract: colour fields drifting across the canvas with dry-brushed edges and canvas weave."""

    def f(m):
        g = NT(m)
        vm = g.n("ShaderNodeVectorMath", operation="ADD")
        vm.inputs[1].default_value = (seed * 7.1, seed * 3.7, seed * 5.3)
        g.link(g.position(), vm.inputs[0])
        st = g.n("ShaderNodeVectorMath", operation="MULTIPLY")
        st.inputs[1].default_value = (1.0, 1.0, 2.1)
        g.link(vm.outputs[0], st.inputs[0])
        a = g.noise(scale, 2.0, st.outputs[0])
        a.inputs["Distortion"].default_value = warp
        dry = g.noise(11.0, 8.0, st.outputs[0])
        weave = g.noise(240.0, 2.0, vm.outputs[0])
        fac = g.math("ADD", a.outputs["Fac"], g.math("MULTIPLY", g.math("SUBTRACT", dry.outputs["Fac"], 0.5), 0.075))
        ramp = g.n("ShaderNodeValToRGB")
        ramp.color_ramp.interpolation = "LINEAR"
        els = ramp.color_ramp.elements
        while len(els) > 1:
            els.remove(els[-1])
        els[0].position, els[0].color = stops[0][0], srgb(stops[0][1])
        for pos, c in stops[1:]:
            els.new(pos).color = srgb(c)
        g.link(fac, ramp.inputs[0])
        g.surface(g.principled(ramp.outputs[0], rough=0.85, Normal=g.bump(weave.outputs["Fac"], 0.25, 0.002)).outputs[0])

    return f


def strata(stops, seed=0.0, z0=0.95, span=1.45, drift=0.16):
    """A calm abstract landscape: broad horizontal fields of colour with softly torn, dry-brushed edges."""

    def f(m):
        g = NT(m)
        vm = g.n("ShaderNodeVectorMath", operation="ADD")
        vm.inputs[1].default_value = (seed * 7.1, seed * 3.7, 0.0)
        g.link(g.position(), vm.inputs[0])
        st = g.n("ShaderNodeVectorMath", operation="MULTIPLY")
        st.inputs[1].default_value = (1.0, 1.0, 2.6)
        g.link(vm.outputs[0], st.inputs[0])
        sep = g.n("ShaderNodeSeparateXYZ")
        g.link(vm.outputs[0], sep.inputs[0])
        hills = g.noise(0.9, 1.0, st.outputs[0])
        dry = g.noise(9.0, 8.0, st.outputs[0])
        weave = g.noise(240.0, 2.0, vm.outputs[0])
        h = g.math("DIVIDE", g.math("SUBTRACT", sep.outputs["Z"], z0), span)
        h = g.math("ADD", h, g.math("MULTIPLY", g.math("SUBTRACT", hills.outputs["Fac"], 0.5), drift * 4))
        h = g.math("ADD", h, g.math("MULTIPLY", g.math("SUBTRACT", dry.outputs["Fac"], 0.5), 0.07))
        ramp = g.n("ShaderNodeValToRGB")
        els = ramp.color_ramp.elements
        while len(els) > 1:
            els.remove(els[-1])
        els[0].position, els[0].color = stops[0][0], srgb(stops[0][1])
        for pos, c in stops[1:]:
            els.new(pos).color = srgb(c)
        g.link(h, ramp.inputs[0])
        g.surface(g.principled(ramp.outputs[0], rough=0.85, Normal=g.bump(weave.outputs["Fac"], 0.25, 0.002)).outputs[0])

    return f


def shade(color, strength):
    """Fabric lamp shade: glows, and still reads as cloth."""

    def f(m):
        g = NT(m)
        g.surface(g.principled(srgb("#F3E9DA"), rough=0.9, Emission_Color=srgb(color), Emission_Strength=strength).outputs[0])

    return f


def thin_glass(tint="#FFFFFF", refl=0.09):
    """Shower screens, cabinet doors, balustrades: see-through with a fresnel reflection, light passes freely."""

    def f(m):
        g = NT(m)
        tr = g.n("ShaderNodeBsdfTransparent")
        tr.inputs["Color"].default_value = srgb(tint)
        gl = g.n("ShaderNodeBsdfGlossy")
        gl.inputs["Roughness"].default_value = 0.01
        lw = g.n("ShaderNodeLayerWeight")
        lw.inputs["Blend"].default_value = 0.25
        mx = g.n("ShaderNodeMixShader")
        g.link(g.math("ADD", g.math("MULTIPLY", lw.outputs["Fresnel"], 0.7), refl), mx.inputs[0])
        g.link(tr.outputs[0], mx.inputs[1])
        g.link(gl.outputs[0], mx.inputs[2])
        g.surface(mx.outputs[0])

    return f


def flame(m):
    """Thin fire: bright at the heart, vanishing at the edges."""
    g = NT(m)
    lw = g.n("ShaderNodeLayerWeight")
    lw.inputs["Blend"].default_value = 0.5
    k = g.math("POWER", g.math("SUBTRACT", 1.0, lw.outputs["Facing"]), 2.2)
    e = g.n("ShaderNodeEmission")
    g.link(g.mix_rgb(k, srgb("#FF5A12"), srgb("#FFC070")), e.inputs["Color"])
    e.inputs["Strength"].default_value = 5.0
    mx = g.n("ShaderNodeMixShader")
    g.link(g.math("MULTIPLY", k, 0.8), mx.inputs[0])
    g.link(g.n("ShaderNodeBsdfTransparent").outputs[0], mx.inputs[1])
    g.link(e.outputs[0], mx.inputs[2])
    g.surface(mx.outputs[0])


def screen(m):
    """A television showing a slow abstract of the coast: dark at the top, warm at the horizon."""
    g = NT(m)
    sep = g.n("ShaderNodeSeparateXYZ")
    g.link(g.position(), sep.inputs[0])
    ramp = g.n("ShaderNodeValToRGB")
    els = ramp.color_ramp.elements
    nz = g.noise(2.2, 6.0, g.position())
    z = g.math("ADD", g.math("MULTIPLY", g.math("SUBTRACT", sep.outputs[2], 1.0), 0.95), g.math("MULTIPLY", g.math("SUBTRACT", nz.outputs["Fac"], 0.5), 0.3))
    g.link(z, ramp.inputs[0])
    els[0].position, els[0].color = 0.05, srgb("#0B1D2A")
    els[1].position, els[1].color = 1.0, srgb("#0F2338")
    for p, c in ((0.3, "#1F5563"), (0.46, "#D9A36C"), (0.52, "#E9C79A"), (0.7, "#5A7488")):
        els.new(p).color = srgb(c)
    g.surface(g.principled(srgb("#050607"), rough=0.06, Emission_Color=ramp.outputs[0], Emission_Strength=0.55).outputs[0])


def make_materials():
    T.make_materials()
    mat, simple = T.mat, T.simple
    # stone
    mat("floor_marble", tex("Marble014", 2.2, island=True, tone=0.035, rough=(0.35, 0.03), bump=0, coat=0.25, hsv=(0.5, 0.55, 0.98)))
    mat("grout", simple("#A79F92", 0.8))
    mat("calacatta", tex("Onyx015", 2.3, rough=(0.3, 0.03), bump=0, coat=0.35, hsv=(0.5, 1.0, 1.08)))
    mat("calacatta_tile", tex("Onyx015", 2.3, island=True, tone=0.02, rough=(0.3, 0.05), bump=0, coat=0.25, hsv=(0.5, 1.0, 1.06)))
    mat("nero", tex("Onyx013", 2.4, rough=(0.3, 0.04), bump=0, coat=0.4))
    mat("marquina", tex("Marble006", 1.6, rough=(0.3, 0.04), bump=0, coat=0.35))
    mat("carrara", tex("Marble012", 1.7, island=True, tone=0.03, rough=(0.35, 0.06), bump=0, coat=0.2, hsv=(0.5, 0.35, 1.5)))
    mat("trav", tex("Travertine009", 1.8, island=True, tone=0.04, rough=(0.55, 0.12), bump=0.12, hsv=(0.5, 0.45, 1.04)))
    mat("trav_floor", tex("Travertine009", 1.8, island=True, tone=0.05, rough=(0.5, 0.18), bump=0.1, hsv=(0.5, 0.42, 0.9)))
    # timber
    mat("walnut_v", tex("Wood060", 0.6, "v", tint="#70503A", amt=0.4, island=True, tone=0.1, rough=(0.5, 0.15), bump=0.02, hsv=(0.516, 0.66, 1.6)))
    mat("walnut_h", tex("Wood060", 0.6, tint="#70503A", amt=0.4, island=True, tone=0.08, rough=(0.5, 0.15), bump=0.02, hsv=(0.516, 0.66, 1.6)))
    mat("oak_v", tex("Wood049", 0.8, "v", tint="#B08E68", amt=0.4, island=True, tone=0.07, rough=(0.6, 0.15), bump=0.12, hsv=(0.5, 0.85, 1.35)))
    mat("oak_h", tex("Wood049", 0.8, tint="#B08E68", amt=0.4, island=True, tone=0.07, rough=(0.6, 0.15), bump=0.12, hsv=(0.5, 0.85, 1.35)))
    mat("oak_uv", tex("Wood049", 0.9, "uv", tint="#A98863", amt=0.35, island=True, tone=0.12, rough=(0.5, 0.16), bump=0.1, hsv=(0.5, 0.8, 1.4)))
    mat("deck", tex("Wood049", 1.3, island=True, tone=0.14, rough=(0.5, 0.4), bump=0.3, hsv=(0.49, 0.95, 1.05)))
    # paint and lacquer
    mat("wall", paint("#E6E3DD"))
    mat("wall_deep", limewash("#A59A8A", "#B9AE9D"))
    mat("wall_sage", limewash("#8B9384", "#A3AA99"))
    mat("wall_blue", limewash("#5B6B78", "#72818C"))
    mat("ceil", paint("#F2F0EB", 0.85))
    mat("trim", simple("#E9E5DD", 0.35))
    mat("lacquer", simple("#DEDAD2", 0.28, Coat_Weight=0.2))
    mat("lacquer_dark", simple("#37332F", 0.32, Coat_Weight=0.25))
    mat("piano", simple("#060607", 0.06, Coat_Weight=1.0))
    mat("ivory_key", simple("#F4F1E8", 0.2, Coat_Weight=0.4))
    # metal, glass, ceramic
    mat("brass", brushed("#C2A273"))
    mat("bronze", brushed("#6E5236", 0.3))
    mat("gun", brushed("#3A3835", 0.3))
    mat("steel", brushed("#B9BBBD", 0.22))
    mat("black", simple("#151413", 0.4, 0.3))
    mat("appliance", simple("#0B0B0C", 0.05, Coat_Weight=0.6))
    mat("pane", thin_glass())
    mat("smoke", thin_glass("#D8CFC3", 0.05))
    mat("globe", thin_glass("#FFF4E4", 0.1))
    mat("porcelain", simple("#F4F3F0", 0.07, Coat_Weight=0.8))
    mat("clay", simple("#8C6A52", 0.75))
    mat("plaster_pot", limewash("#CFC8BC", "#DAD4C9"))
    mat("soil", simple("#2C221A", 1.0))
    mat("teal_tile", glaze("#1E4F52", "#3D7A78"))
    mat("screen", screen)
    # cloth
    mat("boucle", tex("Fabric062", 0.55, tint="#DDD5C8", amt=0.55, rough=(0.2, 0.75), bump=0.9, sheen=0.3))
    mat("linen_grey", tex("Fabric036", 0.6, tint="#B7AFA3", amt=0.55, rough=(0.3, 0.65), bump=0.5, sheen=0.4))
    mat("linen_sand", tex("Fabric036", 0.6, tint="#CDBB9F", amt=0.65, rough=(0.3, 0.65), bump=0.5, sheen=0.4))
    mat("linen_ink", tex("Fabric036", 0.6, tint="#1F2C38", amt=0.93, rough=(0.3, 0.65), bump=0.5, sheen=0.08))
    mat("linen_olive", tex("Fabric036", 0.6, tint="#57583C", amt=0.93, rough=(0.3, 0.65), bump=0.5, sheen=0.08))
    mat("linen_rust", tex("Fabric036", 0.6, tint="#6B4031", amt=0.93, rough=(0.3, 0.65), bump=0.5, sheen=0.08))
    mat("velvet_green", simple("#2E4A3E", 0.75, Sheen_Weight=1.0))
    mat("cognac", hd.pbr("Leather037", 0.45, "#8E5431", 0.62, rough_mul=0.5, rough_add=0.22, bump=0.35, coat=0.1))
    mat("sheet", tex("Fabric036", 0.5, tint="#F4F1EB", amt=0.86, rough=(0.2, 0.75), bump=0.2, sheen=0.25))
    mat("duvet", tex("Fabric036", 0.5, tint="#E9E3D8", amt=0.82, rough=(0.2, 0.75), bump=0.25, sheen=0.25))
    mat("drape", tex("Fabric036", 0.5, tint="#CFC6B7", amt=0.7, rough=(0.2, 0.75), bump=0.3, sheen=0.3))
    mat("towel", tex("Fabric062", 0.3, tint="#F1EEE8", amt=0.7, rough=(0.1, 0.88), bump=1.0, sheen=0.6))
    mat("rug", tex("Carpet014", 1.0, tint="#D6CDBE", amt=0.35, rough=(0.1, 0.88), bump=1.2, sheen=0.5))
    mat("rug_deep", tex("Carpet014", 1.0, tint="#6F675C", amt=0.75, rough=(0.1, 0.88), bump=1.2, sheen=0.5))
    # light
    mat("led", T.emit(LED, 5.0))
    mat("lamp", shade("#FFE2BE", 1.15))
    mat("wine_glow", T.emit("#FFD9A8", 0.9))
    mat("bulb", T.emit("#FFE0B8", 9.0))
    mat("downlight", T.emit("#FFE7CB", 14.0))
    mat("flame", flame)
    # books, garments, art
    for i, c in enumerate(("#E8E2D6", "#2F3A42", "#8A5B3D", "#B7A68D", "#5E6652", "#C9C2B6", "#73342A", "#1F1E1D")):
        mat(f"bk{i}", simple(c, 0.55))
    for i, c in enumerate(("#E9E4DB", "#2B2F36", "#8F8677", "#B08C66", "#4A5A52", "#101113")):
        mat(f"cl{i}", T.fabric(c))
    mat("art_sea", strata([(0.0, "#23363F"), (0.2, "#2F4A55"), (0.26, "#5F7C84"), (0.36, "#9DB0B1"), (0.4, "#D9CDB6"), (0.43, "#B99B6B"), (0.45, "#E4DCCD"), (0.75, "#EEE9DF"), (1.0, "#DDE0DC")], 1))
    mat("art_sea_hi", strata([(0.0, "#23363F"), (0.2, "#2F4A55"), (0.26, "#5F7C84"), (0.36, "#9DB0B1"), (0.4, "#D9CDB6"), (0.43, "#B99B6B"), (0.45, "#E4DCCD"), (0.75, "#EEE9DF"), (1.0, "#DDE0DC")], 5, z0=1.55, span=1.15))
    mat("art_earth", strata([(0.0, "#3B2E28"), (0.16, "#5A4238"), (0.2, "#94715A"), (0.33, "#B08D73"), (0.37, "#D3BFA6"), (0.52, "#DCCCB6"), (0.55, "#EDE5D8"), (1.0, "#F1ECE2")], 2))
    mat("art_earth_hi", strata([(0.0, "#3B2E28"), (0.16, "#5A4238"), (0.2, "#94715A"), (0.33, "#B08D73"), (0.37, "#D3BFA6"), (0.52, "#DCCCB6"), (0.55, "#EDE5D8"), (1.0, "#F1ECE2")], 6, z0=1.55, span=1.15))
    mat("art_ink", strata([(0.0, "#1E2022"), (0.17, "#2E3133"), (0.21, "#6A6C6B"), (0.31, "#9C9B96"), (0.35, "#C9C5BB"), (0.47, "#DAD6CC"), (0.5, "#F0EDE6"), (0.72, "#EEEAE2"), (0.75, "#D8D3C8"), (1.0, "#E6E1D7")], 3))
    mat("art_ink_hi", strata([(0.0, "#1E2022"), (0.17, "#2E3133"), (0.21, "#6A6C6B"), (0.31, "#9C9B96"), (0.35, "#C9C5BB"), (0.47, "#DAD6CC"), (0.5, "#F0EDE6"), (0.72, "#EEEAE2"), (0.75, "#D8D3C8"), (1.0, "#E6E1D7")], 7, z0=1.55, span=1.15))
    mat("art_sage", strata([(0.0, "#39443A"), (0.18, "#4F5D4D"), (0.22, "#7E8C77"), (0.36, "#98A48F"), (0.4, "#C5C9B8"), (0.56, "#D5D5C6"), (0.6, "#ECE8DD"), (1.0, "#F1EDE3")], 4))
    mat("art_sage_hi", strata([(0.0, "#39443A"), (0.18, "#4F5D4D"), (0.22, "#7E8C77"), (0.36, "#98A48F"), (0.4, "#C5C9B8"), (0.56, "#D5D5C6"), (0.6, "#ECE8DD"), (1.0, "#F1EDE3")], 8, z0=1.55, span=1.15))


# edge radius per material: what catches the light along every joint. Missing = 3 mm, 0 = left sharp.
EDGE = {k: 0.0 for k in ("pane", "smoke", "globe", "glass", "led", "bulb", "downlight", "flame", "mirror", "sheer", "water", "mosaic",
                         "ceil", "screen", "grout", "drape", "wall", "wall_deep", "wall_sage", "wall_blue", "plaster", "ceiling")}
EDGE.update(floor_marble=0.0008, carrara=0.0012, trav=0.0015, trav_floor=0.0015, calacatta_tile=0.0012, oak_uv=0.0008, teal_tile=0.002,
            lacquer=0.002, lacquer_dark=0.002, walnut_v=0.002, oak_v=0.002, trim=0.003, ivory_key=0.001, stone=0.006)


class Kit(T.Builder):
    """tours.Builder with welded boxes (so edges can be rounded), local frames and sharper vocabulary.
    Keys ending in "#b" hold hard-edged parts and get the bevel; the plain key holds already-smooth parts."""

    def __init__(self):
        super().__init__()
        self.stack = []
        self.rnd = random.Random(2404)

    # -- frames
    def push(self):
        self.stack.append(self.bms)
        self.bms = {}

    def pop(self, x=0.0, y=0.0, rot=0.0, z=0.0, scale=1.0):
        part, self.bms = self.bms, self.stack.pop()
        mtx = Matrix.Translation((x, -y, z)) @ Matrix.Rotation(math.radians(rot), 4, "Z") @ Matrix.Scale(scale, 4)
        for key, bm in part.items():
            bm.transform(mtx)
            me = bpy.data.meshes.new("part")
            bm.to_mesh(me)
            bm.free()
            self.bm(key).from_mesh(me)
            bpy.data.meshes.remove(me)

    # -- solids
    def box(self, key, x0, y0, x1, y1, z0, z1):
        x0, x1, y0, y1 = min(x0, x1), max(x0, x1), min(y0, y1), max(y0, y1)
        if x1 - x0 < 1e-5 or y1 - y0 < 1e-5 or z1 - z0 < 1e-5:
            return
        bm = self.bm(key + "#b")
        v = [bm.verts.new((x, -y, z)) for z in (z0, z1) for x, y in ((x0, y1), (x1, y1), (x1, y0), (x0, y0))]
        for q in ((3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
            bm.faces.new([v[i] for i in q])

    def poly(self, key, pts, z0, z1, smooth=False):
        """Welded extrusion of a plan polygon (any winding)."""
        P = [(x, -y) for x, y in pts]
        if sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(P, P[1:] + P[:1])) < 0:
            P.reverse()
        bm = self.bm(key + "#b")
        lo = [bm.verts.new((x, y, z0)) for x, y in P]
        hi = [bm.verts.new((x, y, z1)) for x, y in P]
        bm.faces.new(list(reversed(lo)))
        bm.faces.new(hi)
        for i in range(len(P)):
            j = (i + 1) % len(P)
            bm.faces.new((lo[i], lo[j], hi[j], hi[i])).smooth = smooth

    def ellipse(self, key, cx, cy, rx, ry, z0, z1, seg=72, n=2.0):
        """Elliptical (n=2) to squircle (n=4) slab."""
        pts = []
        for i in range(seg):
            a = 2 * math.pi * i / seg
            c, s = math.cos(a), math.sin(a)
            pts.append((cx + rx * math.copysign(abs(c) ** (2 / n), c), cy + ry * math.copysign(abs(s) ** (2 / n), s)))
        self.poly(key, pts, z0, z1, smooth=True)

    def lathe(self, key, cx, cy, prof, seg=48, sx=1.0, sy=1.0, n=2.0):
        """Turned form from (radius, z) pairs; corners sharper than 35 degrees stay crisp."""
        bm = self.bm(key)
        rows = []
        for i, (r, z) in enumerate(prof):
            twice = False
            if 0 < i < len(prof) - 1:
                a = Vector((prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]))
                b = Vector((prof[i + 1][0] - r, prof[i + 1][1] - z))
                twice = a.length > 1e-6 and b.length > 1e-6 and a.angle(b) > math.radians(35)
            for _ in range(2 if twice else 1):
                ring = []
                for k in range(seg):
                    t = 2 * math.pi * k / seg
                    c, s = math.cos(t), math.sin(t)
                    ring.append(bm.verts.new((cx + r * sx * math.copysign(abs(c) ** (2 / n), c), -cy + r * sy * math.copysign(abs(s) ** (2 / n), s), z)))
                rows.append((ring, i))
        for (a, i), (b, j) in zip(rows, rows[1:]):
            if i == j:
                continue
            for k in range(seg):
                q = (a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k])
                bm.faces.new(q).smooth = True

    def rod(self, key, a, b, r, seg=14):
        hd.cylinder_axis(self.bm(key), a, b, r, seg)

    def tube(self, key, pts, r, seg=12):
        hd.tube(self.bm(key), pts, r, seg)

    def arc(self, key, cx, cy, z, R, r, a0, a1, seg=28):
        """Round bar bent along a plan arc (degrees, 0 = +x, 90 = +y)."""
        self.tube(key, [(cx + R * math.cos(math.radians(a0 + (a1 - a0) * i / seg)), cy + R * math.sin(math.radians(a0 + (a1 - a0) * i / seg)), z) for i in range(seg + 1)], r)

    def soft(self, key, x0, y0, x1, y1, z0, z1, r=0.05, crown=0.0, cuts=10, tilt=None, wrinkle=0.0, scale=7.0, seed=0.0):
        """Upholstered / cloth volume; `wrinkle` (metres) adds soft creases to its surface."""
        bm = self.bm(key)
        n0 = len(bm.verts)
        hd.soft_box(bm, x0, y0, x1, y1, z0, z1, r, crown, cuts, tilt)
        if wrinkle:
            bm.verts.ensure_lookup_table()
            vs = bm.verts[n0:]
            bm.normal_update()
            for v in vs:
                p = v.co * scale + Vector((seed, seed * 1.7, seed * 0.3))
                w = 1 - abs(noise.noise(p)) * 2.2
                w2 = noise.noise(p * 0.37)
                v.co += v.normal * (wrinkle * (0.55 * w + 0.9 * w2))

    def curve_pad(self, key, R, thick, z0, z1, a0, a1, r=0.03, lean=0.0, seg=40, taper=None):
        """Padded band along a plan arc about the origin: barrel backs, curved sofas. Angles in degrees as in arc()."""
        bm = self.bm(key)
        prof = []
        hx, hz = thick / 2, (z1 - z0) / 2
        r = min(r, hx * 0.98, hz * 0.98)
        for (ox, oz, st) in ((hx - r, -hz + r, -90), (hx - r, hz - r, 0), (-hx + r, hz - r, 90), (-hx + r, -hz + r, 180)):
            for i in range(6):
                t = math.radians(st + 90 * i / 5)
                prof.append((ox + r * math.cos(t), oz + r * math.sin(t)))
        rings = []
        steps = [(-1, 0.0)] + [(i, i / seg) for i in range(seg + 1)] + [(seg + 1, 1.0)]
        for i, t in steps:
            ang = math.radians(a0 + (a1 - a0) * t)
            end = i in (-1, seg + 1)
            k = 0.55 if end else 1.0
            push = (r * 0.6 if end else 0.0) * (-1 if i == -1 else 1) * (1 if a1 > a0 else -1) / R
            drop = taper(t) if taper else 0.0
            ring = []
            for u, w in prof:
                h = (w + hz) / (2 * hz)
                rr = R + u * k + lean * h
                zz = z0 + hz + w * (k if end else 1.0) - drop * h
                ring.append(bm.verts.new((rr * math.cos(ang + push), -rr * math.sin(ang + push), zz)))
            rings.append(ring)
        n = len(prof)
        flip = a1 > a0
        for a, b in zip(rings, rings[1:]):
            for k in range(n):
                q = [a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]]
                f = bm.faces.new(q if flip else list(reversed(q)))
                f.smooth = True
        for ring, rev in ((rings[0], flip), (rings[-1], not flip)):
            f = bm.faces.new(list(reversed(ring)) if rev else ring)
            f.smooth = True
        bmesh.ops.recalc_face_normals(bm, faces=list({f for ring in rings for v in ring for f in v.link_faces}))

    def cloth(self, key, x0, y0, x1, y1, z0, z1, amp=0.045, wave=0.13, seed=0, rows=10, flare=0.25):
        """Pleated hanging fabric along the plan line (x0, y0)-(x1, y1)."""
        bm = self.bm(key)
        L = math.hypot(x1 - x0, y1 - y0)
        ux, uy = (x1 - x0) / L, (y1 - y0) / L
        n = max(8, int(L / wave * 12))
        rnd = random.Random(seed * 31 + int(x0 * 91 + y0 * 57))
        ph = [rnd.random() * 6.28 for _ in range(4)]
        grid = []
        for j in range(rows + 1):
            t = j / rows
            z = z1 + (z0 - z1) * t
            row = []
            for i in range(n + 1):
                s = L * i / n
                a = 2 * math.pi * s / wave + 0.5 * math.sin(s * 3.1 + ph[0])
                k = amp * (0.75 + flare * t) * (0.85 + 0.25 * math.sin(s * 5.3 + ph[1]))
                d = k * math.sin(a) + 0.012 * t * math.sin(s * 9 + ph[2] + t * 2)
                row.append(bm.verts.new((x0 + ux * s - uy * d, -(y0 + uy * s + ux * d), z)))
            grid.append(row)
        for a, b in zip(grid, grid[1:]):
            for i in range(n):
                bm.faces.new((a[i], a[i + 1], b[i + 1], b[i])).smooth = True

    def finish(self):
        coll = bpy.context.scene.collection
        for key, bm in self.bms.items():
            base, _, hard = key.partition("#")
            me = bpy.data.meshes.new(key)
            bm.to_mesh(me)
            bm.free()
            ob = bpy.data.objects.new(key, me)
            ob.data.materials.append(M[base])
            coll.objects.link(ob)
            w = EDGE.get(base, 0.003)
            if hard and w > 0:
                mod = ob.modifiers.new("Edge", "BEVEL")
                mod.width, mod.segments, mod.limit_method = w, 2, "ANGLE"
                mod.angle_limit = math.radians(40)
        self.bms = {}


class Wall:
    """Work on one face of a room: `a` runs along the wall in plan coordinates, `d` is the distance out from it."""

    def __init__(self, b, side, face):
        self.b, self.side, self.face = b, side, face

    def pt(self, a, d):
        return {"left": (self.face + d, a), "right": (self.face - d, a), "top": (a, self.face + d), "bottom": (a, self.face - d)}[self.side]

    @property
    def rot(self):
        """Rotation that turns a +y-facing piece to face out of this wall."""
        return {"left": 90, "right": -90, "top": 0, "bottom": 180}[self.side]

    def box(self, key, a0, a1, d0, d1, z0, z1):
        (x0, y0), (x1, y1) = self.pt(a0, d0), self.pt(a1, d1)
        self.b.box(key, x0, y0, x1, y1, z0, z1)

    def soft(self, key, a0, a1, d0, d1, z0, z1, **kw):
        (x0, y0), (x1, y1) = self.pt(a0, d0), self.pt(a1, d1)
        self.b.soft(key, x0, y0, x1, y1, z0, z1, **kw)

    def rod(self, key, a, b, r, seg=14):
        (x0, y0), (x1, y1) = self.pt(a[0], a[1]), self.pt(b[0], b[1])
        self.b.rod(key, (x0, y0, a[2]), (x1, y1, b[2]), r, seg)

    def tube(self, key, pts, r, seg=12):
        self.b.tube(key, [(*self.pt(a, d), z) for a, d, z in pts], r, seg)

    def slats(self, key, a0, a1, z0, z1, pitch=0.05, width=0.03, depth=0.03, d0=0.012, back="walnut_v"):
        """Fluted timber: individual battens on a dark backing."""
        if back:
            self.box("black", a0, a1, 0.0, d0, z0, z1)
        n = max(1, round((a1 - a0) / pitch))
        p = (a1 - a0) / n
        for i in range(n):
            c = a0 + (i + 0.5) * p
            self.box(key, c - width / 2, c + width / 2, d0, d0 + depth, z0, z1)

    def panels(self, key, a0, a1, z0, z1, cols, rows=1, depth=0.02, gap=0.004, d0=0.0, back=None):
        """Flush panels with shadow gaps (veneer, stone or lacquer)."""
        if back:
            self.box(back, a0, a1, d0, d0 + depth * 0.4, z0, z1)
        for i in range(cols):
            for j in range(rows):
                p0, p1 = a0 + (a1 - a0) * i / cols, a0 + (a1 - a0) * (i + 1) / cols
                q0, q1 = z0 + (z1 - z0) * j / rows, z0 + (z1 - z0) * (j + 1) / rows
                self.box(key, p0 + gap / 2, p1 - gap / 2, d0, d0 + depth, q0 + gap / 2, q1 - gap / 2)

    def moulding(self, a0, a1, z0, z1, key="trim", w=0.03, d=0.014):
        """Picture-frame wall moulding."""
        for k in (0, 1):
            o, dd = k * 0.012, d * (1 - 0.45 * k)
            self.box(key, a0 + o, a1 - o, 0, dd, z0 + o, z0 + o + w - k * 0.012)
            self.box(key, a0 + o, a1 - o, 0, dd, z1 - o - w + k * 0.012, z1 - o)
            self.box(key, a0 + o, a0 + o + w - k * 0.012, 0, dd, z0 + w, z1 - w)
            self.box(key, a1 - o - w + k * 0.012, a1 - o, 0, dd, z0 + w, z1 - w)

    def picture(self, art, a, z, w, h, frame="walnut_h", mat=0.0, light=True):
        if z > 1.74 and art + "_hi" in M:  # hung high, e.g. above a bed: the landscape sits higher up the wall
            art += "_hi"
        t = 0.018
        self.box("black", a - w / 2 + 0.01, a + w / 2 - 0.01, 0, 0.02, z - h / 2 + 0.01, z + h / 2 - 0.01)
        for (a0, a1, z0, z1) in ((a - w / 2, a + w / 2, z - h / 2, z - h / 2 + t), (a - w / 2, a + w / 2, z + h / 2 - t, z + h / 2),
                                 (a - w / 2, a - w / 2 + t, z - h / 2 + t, z + h / 2 - t), (a + w / 2 - t, a + w / 2, z - h / 2 + t, z + h / 2 - t)):
            self.box(frame, a0, a1, 0, 0.045, z0, z1)
        if mat:
            self.box("sheet", a - w / 2 + t, a + w / 2 - t, 0, 0.022, z - h / 2 + t, z + h / 2 - t)
        m = mat + t + 0.004
        self.box(art, a - w / 2 + m, a + w / 2 - m, 0, 0.03, z - h / 2 + m, z + h / 2 - m)
        if light:
            self.rod("brass", (a - w * 0.22, 0.16, z + h / 2 + 0.1), (a + w * 0.22, 0.16, z + h / 2 + 0.1), 0.011)
            self.rod("brass", (a, 0.0, z + h / 2 + 0.06), (a, 0.16, z + h / 2 + 0.1), 0.006)
            spot(*self.pt(a, 0.55), 3.15, 9.0, 48, target=(*self.pt(a, 0.0), z))

    def skirting(self, spans, h=0.09):
        for a0, a1 in spans:
            self.box("trim", a0, a1, 0, 0.012, 0.006, h)
            self.box("black", a0, a1, 0, 0.006, 0.0, 0.006)

    def switch(self, a, z=1.1, n=2):
        self.box("brass", a - 0.043 * n, a + 0.043 * n, 0, 0.007, z - 0.043, z + 0.043)
        for i in range(n):
            c = a + (i - (n - 1) / 2) * 0.08
            self.rod("brass", (c, 0.006, z), (c, 0.02, z - 0.006), 0.005, 10)

    def led(self, a0, a1, d, z, size=0.012):
        self.box("led", a0, a1, d, d + size, z, z + size)


# ---------------------------------------------------------------- lights
def spot(x, y, z, energy=12.0, size=75.0, target=None, blend=0.85):
    li = bpy.data.lights.new("Downlight", "SPOT")
    li.energy, li.color, li.spot_size, li.spot_blend, li.shadow_soft_size = energy, LAMP, math.radians(size), blend, 0.035
    ob = bpy.data.objects.new("Downlight", li)
    ob.location = (x, -y, z)
    if target:
        d = Vector((target[0], -target[1], target[2])) - ob.location
        ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(ob)


def glow(x, y, z, energy=5.0, radius=0.06):
    hd.point(x, y, z, energy, radius, LAMP)
    bpy.context.scene.collection.objects[-1].visible_camera = False
    bpy.context.scene.collection.objects[-1].visible_glossy = False  # its shade shows in mirrors, not the light itself


def strip(x0, y0, x1, y1, z, energy, down=False):
    """Invisible area light along a cove or under a cabinet (the visible LED itself is a small emitter)."""
    li = bpy.data.lights.new("Cove", "AREA")
    li.shape = "RECTANGLE"
    L = math.hypot(x1 - x0, y1 - y0)
    li.size, li.size_y, li.energy, li.color = L, 0.03, energy * L, LAMP
    ob = bpy.data.objects.new("Cove", li)
    ob.location = ((x0 + x1) / 2, -(y0 + y1) / 2, z)
    ob.rotation_euler = (0 if down else math.pi, 0, math.atan2(-(y1 - y0), x1 - x0))
    ob.visible_camera = False
    ob.visible_glossy = False
    bpy.context.scene.collection.objects.link(ob)


def downlight(b, x, y, H, energy=12.0, size=75.0):
    b.lathe("black", x, y, [(0.032, H + 0.001), (0.032, H - 0.002), (0.046, H - 0.003), (0.046, H + 0.001)], 24)
    b.cyl("downlight", x, y, 0.028, H - 0.0015, H - 0.0005, 20)
    spot(x, y, H - 0.012, energy, size)


# ---------------------------------------------------------------- library parts
def place_part(asset, names, x, y, z=0.0, rot=0.0, scale=1.0, material=None):
    """Place chosen objects of a multi-variant library set, re-centred on their own footprint. A name matches the
    object's suffix ("_a") or any part of it."""
    got = hd._load(asset)
    if not got:
        return False
    obs = [o for o in got[0] if any(n in o.name for n in names)]
    if not obs:
        raise ValueError(f"{asset}: nothing matches {names} in {[o.name for o in got[0]]}")
    pts = [o.matrix_world @ Vector(c) for o in obs for c in o.bound_box]
    c = Vector(((min(p.x for p in pts) + max(p.x for p in pts)) / 2, (min(p.y for p in pts) + max(p.y for p in pts)) / 2, min(p.z for p in pts)))
    xf = Matrix.Translation((x, -y, z)) @ Matrix.Rotation(math.radians(rot), 4, "Z") @ Matrix.Scale(scale, 4) @ Matrix.Translation(-c)
    for src in obs:
        ob = bpy.data.objects.new(f"{asset}_part", src.data)
        ob.matrix_world = xf @ src.matrix_world
        if material:
            for slot in ob.material_slots:
                slot.link, slot.material = "OBJECT", M[material]
        bpy.context.scene.collection.objects.link(ob)
    return True


def planter(b, x, y, h=0.5, r=0.24, kind="tree", rot=0.0, key="plaster_pot", scale=1.0):
    """Tapered designer pot with a real plant in it."""
    b.lathe(key, x, y, [(0.0, 0.0), (r * 0.72, 0.0), (r * 0.78, 0.01), (r, h - 0.015), (r, h), (r - 0.025, h), (r - 0.03, h - 0.05), (0.0, h - 0.05)], 56)
    b.cyl("soil", x, y, r - 0.03, h - 0.06, h - 0.045, 32)
    z = h - 0.05
    if kind == "tree":
        place_part("pachira_aquatica_01", ("bark_d", "leaves_d"), x, y, z, rot, scale)
    elif kind == "bush":
        place_part("pachira_aquatica_01", ("bark_c", "leaves_c"), x, y, z, rot, scale)
    elif kind == "calathea":
        place_part("calathea_orbifolia_01", ("_a",), x, y, z, rot, 1.35 * scale)
    elif kind == "anthurium":
        place_part("anthurium_botany_01", ("01_b",), x, y, z, rot, scale)
    else:
        place_part("fern_02", ("_a",), x, y, z, rot, scale)


# ---------------------------------------------------------------- small objects
def books(b, x, y, z, n=3, rot=0.0, w=0.3, d=0.22):
    """A flat stack of coffee-table books."""
    b.push()
    zz = 0.0
    for i in range(n):
        h = b.rnd.uniform(0.018, 0.034)
        k = b.rnd.choice((0, 1, 2, 3, 4, 5))
        sw, sd = w * (1 - 0.1 * i) / 2, d * (1 - 0.1 * i) / 2
        o = b.rnd.uniform(-0.012, 0.012)
        b.box(f"bk{k}", o - sw, -sd, o + sw, sd, zz, zz + 0.003)
        b.box("sheet", o - sw + 0.004, -sd + 0.004, o + sw - 0.004, sd - 0.004, zz + 0.003, zz + h - 0.003)
        b.box(f"bk{k}", o - sw, -sd, o + sw, sd, zz + h - 0.003, zz + h)
        b.box(f"bk{k}", o - sw, -sd, o - sw + 0.003, sd, zz, zz + h)
        zz += h
    b.pop(x, y, rot, z)
    return z + zz


def book_row(w, a0, a1, d, z, h=0.25):
    """Upright books on a shelf of Wall `w`, the last ones leaning."""
    b, a = w.b, a0
    while a < a1 - 0.02:
        t = b.rnd.uniform(0.016, 0.042)
        hh = h * b.rnd.uniform(0.72, 1.0)
        dd = b.rnd.uniform(0.15, 0.2)
        k = b.rnd.choice((0, 0, 1, 2, 3, 3, 4, 5, 6, 7))
        w.box(f"bk{k}", a, min(a + t - 0.001, a1), d + 0.02, d + 0.02 + dd, z, z + hh)
        a += t


def vase(b, x, y, z, h=0.3, r=0.09, key="plaster_pot", shape="bottle"):
    P = {
        "bottle": [(0, 0), (0.62, 0), (0.95, 0.18), (1.0, 0.38), (0.75, 0.62), (0.32, 0.78), (0.28, 0.94), (0.36, 1.0), (0.28, 1.0), (0.2, 0.9)],
        "moon": [(0, 0), (0.45, 0), (0.85, 0.2), (1.0, 0.5), (0.85, 0.8), (0.42, 0.96), (0.42, 1.0), (0.34, 1.0), (0.34, 0.93)],
        "cyl": [(0, 0), (0.9, 0), (1.0, 0.03), (1.0, 0.97), (0.96, 1.0), (0.86, 1.0), (0.84, 0.9)],
        "bowl": [(0, 0), (0.35, 0), (0.4, 0.12), (0.8, 0.5), (1.0, 1.0), (0.96, 1.0), (0.74, 0.55), (0.3, 0.2), (0, 0.17)],
    }[shape]
    b.lathe(key, x, y, [(pr * r, z + pz * h) for pr, pz in P], 48)


def branches(b, x, y, z, h=0.7, n=7, key="leaf", seed=1):
    """Eucalyptus-like stems for a vase."""
    rnd = random.Random(seed)
    bm = b.bm(key)
    for _ in range(n):
        a, lean = rnd.uniform(0, 6.28), rnd.uniform(0.12, 0.34)
        hh = h * rnd.uniform(0.7, 1.0)
        pts = [(x + math.cos(a) * lean * t ** 1.6, y + math.sin(a) * lean * t ** 1.6, z + hh * t) for t in (0, 0.25, 0.5, 0.75, 1.0)]
        b.tube("walnut_h", pts, 0.0028, 6)
        for i in range(13):
            t = 0.3 + 0.7 * i / 12
            px, py, pz = x + math.cos(a) * lean * t ** 1.6, y + math.sin(a) * lean * t ** 1.6, z + hh * t
            L = 0.03 * (1.25 - 0.5 * t)
            side = a + (1.4 if i % 2 else -1.4) + rnd.uniform(-0.4, 0.4)
            mtx = (Matrix.Translation((px + math.cos(side) * L, -(py + math.sin(side) * L), pz)) @ Matrix.Rotation(-side, 4, "Z")
                   @ Matrix.Rotation(rnd.uniform(-0.7, 0.2), 4, "Y") @ Matrix.Diagonal((L, L * 0.72, 0.0016, 1)))
            for v in bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0, matrix=mtx)["verts"]:
                for f in v.link_faces:
                    f.smooth = True


def candle(b, x, y, z, h=0.1, r=0.035):
    b.lathe("pane", x, y, [(r, z), (r, z + h * 1.25)], 28)
    b.cyl("sheet", x, y, r * 0.86, z + 0.004, z + h * 0.75, 24)
    b.sphere("flame", x, y, z + h * 0.75 + 0.018, 0.006, sz=2.0)


def tray(b, x, y, z, w, d, rot=0.0, key="walnut_h"):
    b.push()
    b.box(key, -w / 2, -d / 2, w / 2, d / 2, 0, 0.01)
    for q in ((-w / 2, -d / 2, w / 2, -d / 2 + 0.01), (-w / 2, d / 2 - 0.01, w / 2, d / 2), (-w / 2, -d / 2, -w / 2 + 0.01, d / 2), (w / 2 - 0.01, -d / 2, w / 2, d / 2)):
        b.box(key, *q, 0.01, 0.035)
    b.pop(x, y, rot, z)


def wine_glass(b, x, y, z, s=1.0):
    b.lathe("globe", x, y, [(0.034 * s, z), (0.004 * s, z + 0.006 * s), (0.004 * s, z + 0.09 * s), (0.03 * s, z + 0.12 * s), (0.042 * s, z + 0.16 * s), (0.032 * s, z + 0.215 * s)], 28)


def place_setting(b, x, y, z, rot):
    b.push()
    b.cyl("linen_sand", 0, 0, 0.17, 0, 0.003, 40)
    b.lathe("porcelain", 0, 0, [(0, 0.004), (0.08, 0.004), (0.135, 0.018), (0.137, 0.021), (0.08, 0.009), (0, 0.009)], 48)
    b.lathe("gun", 0, 0, [(0, 0.012), (0.06, 0.012), (0.098, 0.026), (0.1, 0.029), (0.06, 0.016), (0, 0.016)], 44)
    b.soft("linen_olive", -0.035, -0.06, 0.035, 0.07, 0.018, 0.032, r=0.006, cuts=8, wrinkle=0.002, scale=30)
    for dx in (-0.2, 0.2):
        b.box("brass", dx - 0.004, -0.1, dx + 0.004, 0.06, 0.001, 0.004)
        b.box("brass", dx - 0.01, -0.1, dx + 0.01, -0.04, 0.001, 0.004)
    b.pop(x, y, rot, z)


# ---------------------------------------------------------------- seating
def dining_chair(b, x, y, rot, cover="linen_sand"):
    """Barrel-back dining chair on slim bronze legs."""
    b.push()
    b.soft(cover, -0.24, -0.22, 0.24, 0.24, 0.4, 0.5, r=0.045, crown=0.018, cuts=14)
    b.curve_pad(cover, 0.255, 0.055, 0.46, 0.8, -198, 18, r=0.026, lean=0.035, taper=lambda t: 0.14 * abs(2 * t - 1) ** 3)
    for sx in (-1, 1):
        for sy in (-1, 1):
            b.rod("bronze", (sx * 0.235, sy * 0.225, 0.0), (sx * 0.18, sy * 0.17, 0.42), 0.011)
    b.pop(x, y, rot)


def bar_stool(b, x, y, rot, cover="cognac"):
    b.push()
    b.soft(cover, -0.2, -0.19, 0.2, 0.2, 0.62, 0.7, r=0.035, crown=0.015, cuts=12)
    b.curve_pad(cover, 0.21, 0.04, 0.72, 0.9, -168, -12, r=0.019, lean=0.03)
    for a in (-150, -90, -30):
        ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
        b.rod("brass", (0.18 * ca, 0.18 * sa, 0.64), (0.222 * ca, 0.222 * sa, 0.76), 0.007)
    for sx in (-1, 1):
        for sy in (-1, 1):
            b.rod("brass", (sx * 0.2, sy * 0.2, 0.0), (sx * 0.15, sy * 0.15, 0.63), 0.0095)
    for p, q in (((-1, -1), (1, -1)), ((1, -1), (1, 1)), ((1, 1), (-1, 1)), ((-1, 1), (-1, -1))):
        b.rod("brass", (p[0] * 0.183, p[1] * 0.183, 0.21), (q[0] * 0.183, q[1] * 0.183, 0.21), 0.008)
    b.pop(x, y, rot)


def swivel_chair(b, x, y, rot, cover="boucle", s=1.0):
    """Round boucle lounge chair."""
    b.push()
    b.lathe("bronze", 0, 0, [(0, 0), (0.26, 0), (0.26, 0.012), (0.03, 0.02), (0.03, 0.12), (0, 0.12)], 48)
    b.lathe(cover, 0, 0.02, [(0, 0.1), (0.3, 0.1), (0.365, 0.14), (0.385, 0.25), (0.37, 0.36), (0.3, 0.42), (0.16, 0.44), (0, 0.445)], 64)
    b.curve_pad(cover, 0.37, 0.15, 0.14, 0.76, -205, 25, r=0.072, lean=0.03, taper=lambda t: 0.2 * abs(2 * t - 1) ** 2.4)
    b.soft("linen_rust", -0.2, -0.28, 0.2, -0.14, 0.43, 0.76, r=0.06, crown=0.03, cuts=14, tilt=("x", math.radians(16), 0.43), wrinkle=0.003)
    b.pop(x, y, rot, 0, s)


def sofa(b, x0, y0, x1, y1, cover="boucle", pillows=("linen_rust", "linen_sand", "linen_ink"), chaise=None, back="top"):
    """Deep modern sofa facing +y (back="top") or -y: plinth, block seats, plump loose backs. chaise="left"/"right"."""
    L, D = x1 - x0, y1 - y0
    b.push()
    arm, bk = 0.22, 0.24
    b.box("walnut_h", -L / 2 + 0.06, -D / 2 + 0.06, L / 2 - 0.06, D / 2 - 0.08, 0.03, 0.1)
    b.soft(cover, -L / 2, -D / 2, L / 2, D / 2, 0.1, 0.29, r=0.045, cuts=18)
    b.soft(cover, -L / 2, -D / 2, L / 2, -D / 2 + bk, 0.25, 0.68, r=0.085, cuts=18, crown=0.005)
    for s in (-1, 1):
        b.soft(cover, s * L / 2, -D / 2, s * (L / 2 - arm), D / 2, 0.25, 0.57, r=0.08, cuts=16, crown=0.006)
    n = max(2, round((L - 2 * arm) / 0.95))
    cw = (L - 2 * arm) / n
    for i in range(n):
        a0 = -L / 2 + arm + i * cw
        ext = 0.72 if chaise and ((chaise == "left" and i == 0) or (chaise == "right" and i == n - 1)) else 0.0
        if ext:
            b.soft(cover, a0 - 0.01, D / 2 - 0.1, a0 + cw + 0.01, D / 2 + ext, 0.1, 0.29, r=0.045, cuts=14)
        b.soft(cover, a0 + 0.004, -D / 2 + bk - 0.03, a0 + cw - 0.004, D / 2 + ext, 0.28, 0.44, r=0.055, crown=0.022, cuts=20, wrinkle=0.0035, scale=5, seed=i)
        b.soft(cover, a0 + 0.012, -D / 2 + bk - 0.02, a0 + cw - 0.012, -D / 2 + bk + 0.19, 0.43, 0.87, r=0.08, crown=0.02, cuts=18,
               tilt=("x", math.radians(11), 0.43), wrinkle=0.005, scale=5.5, seed=i + 4)
    for i, (a, k) in enumerate(((-L / 2 + arm + 0.27, pillows[0]), (-L / 2 + arm + 0.62, pillows[1]), (L / 2 - arm - 0.28, pillows[2]))):
        b.soft(k, a - 0.23, -D / 2 + bk + 0.16, a + 0.23, -D / 2 + bk + 0.3, 0.44, 0.88 - 0.05 * (i % 2), r=0.066, crown=0.03, cuts=16,
               tilt=("x", math.radians(21), 0.44), wrinkle=0.005, scale=8, seed=i + 9)
    b.pop((x0 + x1) / 2, (y0 + y1) / 2, 0 if back == "top" else 180)


# ---------------------------------------------------------------- beds
def bed(b, x, y, rot, W=1.9, L=2.1, cover="linen_grey", throw="linen_rust", bolster="linen_ink"):
    """Dressed bed: (x, y) is the middle of the headboard edge; the bed runs out from it."""
    b.push()
    h = W / 2
    b.box("walnut_h", -h + 0.05, 0.1, h - 0.05, L - 0.12, 0.0, 0.08)
    b.soft(cover, -h - 0.04, 0.0, h + 0.04, L + 0.03, 0.08, 0.31, r=0.05, cuts=18)
    b.soft("sheet", -h + 0.01, 0.02, h - 0.01, L - 0.03, 0.3, 0.55, r=0.07, crown=0.012, cuts=22, wrinkle=0.0025, scale=6)
    b.soft("duvet", -h - 0.055, L * 0.36, h + 0.055, L + 0.045, 0.2, 0.6, r=0.06, crown=0.035, cuts=64, wrinkle=0.024, scale=3.6, seed=2)
    b.soft("sheet", -h - 0.05, L * 0.29, h + 0.05, L * 0.42, 0.4, 0.64, r=0.06, crown=0.014, cuts=44, wrinkle=0.016, scale=4.6, seed=5)
    b.soft(throw, -h - 0.08, L * 0.74, h + 0.08, L * 0.93, 0.24, 0.645, r=0.05, crown=0.03, cuts=56, wrinkle=0.02, scale=4.4, seed=2)
    n = 2 if W > 1.3 else 1
    pw = (W - 0.06) / n
    for i in range(n):
        a = -h + 0.03 + i * pw
        b.soft("sheet", a + 0.02, 0.03, a + pw - 0.02, 0.2, 0.55, 1.05, r=0.08, crown=0.03, cuts=22, tilt=("x", math.radians(20), 0.55), wrinkle=0.008, scale=7, seed=i)
        b.soft(cover, a + 0.06, 0.17, a + pw - 0.06, 0.32, 0.55, 0.99, r=0.07, crown=0.03, cuts=22, tilt=("x", math.radians(27), 0.55), wrinkle=0.007, scale=7, seed=i + 3)
        b.soft("sheet", a + 0.05, 0.34, a + pw - 0.05, 0.68, 0.545, 0.68, r=0.065, crown=0.035, cuts=24, wrinkle=0.009, scale=7, seed=i + 6)
    b.soft(bolster, -0.33, 0.45, 0.33, 0.6, 0.66, 0.9, r=0.07, crown=0.02, cuts=20, tilt=("x", math.radians(30), 0.66), wrinkle=0.005, scale=9)
    b.pop(x, y, rot)


def channel_head(w, a0, a1, z0, z1, key="linen_grey", pitch=0.16, d=0.09):
    """Vertically channelled upholstered headboard across a Wall."""
    n = max(3, round((a1 - a0) / pitch))
    p = (a1 - a0) / n
    for i in range(n):
        w.soft(key, a0 + i * p + 0.001, a0 + (i + 1) * p - 0.001, 0.0, d, z0, z1, r=0.04, cuts=8)


def nightstand(w, a, width=0.52, z=0.48, top="marquina", key="walnut_h"):
    """Wall-hung bedside drawer with a stone top; returns the top height."""
    w.box(key, a - width / 2, a + width / 2, 0, 0.4, z - 0.2, z - 0.02)
    w.box("black", a - width / 2 + 0.01, a + width / 2 - 0.01, 0, 0.402, z - 0.112, z - 0.108)
    w.box(top, a - width / 2 - 0.008, a + width / 2 + 0.008, 0, 0.41, z - 0.02, z)
    w.led(a - width / 2 + 0.03, a + width / 2 - 0.03, 0.05, z - 0.212)
    return z


def table_lamp(b, x, y, z, key="plaster_pot", h=0.5, energy=5.0):
    b.lathe(key, x, y, [(0, z), (0.075, z), (0.085, z + 0.01), (0.1, z + h * 0.18), (0.09, z + h * 0.34), (0.03, z + h * 0.47), (0.012, z + h * 0.52), (0.012, z + h * 0.6), (0, z + h * 0.6)], 48)
    b.lathe("lamp", x, y, [(0.155, z + h * 0.54), (0.115, z + h), (0.112, z + h), (0.152, z + h * 0.54)], 56)
    glow(x, y, z + h * 0.74, energy, 0.05)


def drop_lamp(b, x, y, z, H, energy=4.0):
    """Slim glass pendant beside a bed."""
    b.cyl("black", x, y, 0.002, z + 0.16, H, 6)
    b.lathe("brass", x, y, [(0, z + 0.17), (0.016, z + 0.17), (0.018, z + 0.1), (0.03, z + 0.095), (0, z + 0.095)], 28)
    b.lathe("globe", x, y, [(0.03, z + 0.095), (0.06, z + 0.03), (0.062, z - 0.03), (0.04, z - 0.075), (0, z - 0.085)], 36)
    b.sphere("bulb", x, y, z + 0.01, 0.022)
    glow(x, y, z + 0.01, energy, 0.03)


def floor_lamp(b, x, y, tx, ty, h=1.95, energy=9.0):
    """Arc lamp standing at (x, y), its dome over (tx, ty)."""
    b.lathe("marquina", x, y, [(0, 0), (0.17, 0), (0.17, 0.05), (0, 0.05)], 48)
    pts = []
    for i in range(25):
        t = i / 24
        a = math.pi / 2 * min(1, t * 1.15)
        pts.append((x + (tx - x) * (1 - math.cos(a)) if t < 0.87 else tx, y + (ty - y) * (1 - math.cos(a)) if t < 0.87 else ty, 0.05 + (h - 0.05) * math.sin(a) if t < 0.87 else h - (t - 0.87) * 0.9))
    b.tube("brass", pts, 0.011, 12)
    z = pts[-1][2]
    b.lathe("brass", tx, ty, [(0, z + 0.02), (0.05, z + 0.015), (0.13, z - 0.04), (0.17, z - 0.13), (0.167, z - 0.13), (0.125, z - 0.045), (0, z)], 48)
    b.sphere("bulb", tx, ty, z - 0.06, 0.035)
    spot(tx, ty, z - 0.1, energy, 120)


# ---------------------------------------------------------------- tables and feature pieces
def dining_table(b, cx, cy, L=2.9, W=1.15):
    b.ellipse("calacatta", cx, cy, L / 2, W / 2, 0.715, 0.745, 120, n=2.6)
    for s in (-1, 1):
        x = cx + s * L * 0.24
        n = 40
        for i in range(n):
            a = 2 * math.pi * i / n
            b.cyl("walnut_v", x + 0.2 * math.cos(a), cy + 0.2 * math.sin(a), 0.0155, 0.02, 0.715, 10)
        b.cyl("black", x, cy, 0.2, 0.0, 0.71, 40)
        b.lathe("brass", x, cy, [(0.222, 0), (0.222, 0.02), (0.2, 0.02)], 64)


def coffee_tables(b, cx, cy):
    """A low travertine block and a taller bronze drum, overlapping."""
    b.ellipse("marquina", cx - 0.22, cy, 0.52, 0.42, 0.27, 0.31, 96, n=2.8)
    b.ellipse("marquina", cx - 0.22, cy, 0.34, 0.26, 0.0, 0.27, 72, n=2.8)
    b.lathe("brass", cx + 0.55, cy - 0.12, [(0, 0), (0.25, 0), (0.25, 0.4), (0.262, 0.4), (0.262, 0.412), (0, 0.412)], 72)
    top = books(b, cx - 0.4, cy + 0.04, 0.31, 3, 12)
    hd.place("lambis_shell", cx - 0.4, cy + 0.04, 30, top, scale=1.1)
    vase(b, cx + 0.0, cy - 0.16, 0.31, 0.2, 0.1, "clay", "moon")
    branches(b, cx + 0.0, cy - 0.16, 0.47, 0.42, 6, seed=3)
    candle(b, cx + 0.06, cy + 0.17, 0.31)
    tray(b, cx + 0.55, cy - 0.12, 0.412, 0.3, 0.2, 20)
    place_part("tea_set_01", ("saucer_circular_03",), cx + 0.49, cy - 0.13, 0.423, 0)
    place_part("tea_set_01", ("cup_small_01",), cx + 0.49, cy - 0.13, 0.432, 40)


def ring_chandelier(b, cx, cy, H, radii=(0.62, 0.44, 0.28), z=2.35, energy=13.0):
    """Three tilted brass rings with a lit inner edge."""
    for i, R in enumerate(radii):
        b.push()
        b.lathe("brass", 0, 0, [(R, -0.022), (R + 0.012, -0.022), (R + 0.012, 0.022), (R, 0.022), (R, 0.016)], 96)
        b.lathe("led", 0, 0, [(R - 0.001, 0.016), (R - 0.001, -0.016)], 96)
        tilt = math.radians((5, -7, 9)[i])
        for bm in b.bms.values():
            bm.transform(Matrix.Rotation(tilt, 4, "X") @ Matrix.Rotation(tilt * 0.6, 4, "Y"))
        zz = z + i * 0.2
        b.pop(cx + (i - 1) * 0.05, cy, 0, zz)
        for k in range(3):
            a = 2 * math.pi * k / 3 + i
            b.rod("black", (cx + (i - 1) * 0.05 + R * math.cos(a), cy + R * math.sin(a), zz), (cx, cy, H - 0.03), 0.0011, 5)
    b.lathe("brass", cx, cy, [(0, H - 0.035), (0.09, H - 0.035), (0.09, H), (0, H)], 40)
    glow(cx, cy, z + 0.1, energy, 0.3)


def globe_cluster(b, cx, cy, H, L=2.0, n=9, z=1.85):
    """Linear canopy with hand-blown globes at staggered heights."""
    b.box("brass", cx - L / 2, cy - 0.05, cx + L / 2, cy + 0.05, H - 0.03, H)
    rnd = random.Random(5)
    for i in range(n):
        x = cx - L / 2 + 0.1 + (L - 0.2) * i / (n - 1)
        y = cy + (0.09 if i % 2 else -0.09)
        zz = z + rnd.uniform(0.0, 0.42)
        r = rnd.choice((0.07, 0.085, 0.1))
        b.cyl("black", x, y, 0.0016, zz + r, H - 0.02, 6)
        b.cyl("brass", x, y, 0.013, zz + r - 0.012, zz + r + 0.05, 16)
        b.sphere("globe", x, y, zz, r, subdiv=4)
        b.sphere("bulb", x, y, zz + 0.005, 0.021)
        if i % 2 == 0:
            glow(x, y, zz, 4.5, 0.05)


def piano(b, x, y, rot):
    """Concert-black baby grand, keyboard side facing +y at the origin, lid raised."""
    b.push()
    # rim outline in local plan: straight spine on the left (-x), curved bentside on the right
    pts = [(-0.74, 0.0), (0.74, 0.0), (0.74, -0.42)]
    for i in range(1, 15):
        t = i / 15
        pts.append((0.74 - 1.02 * t ** 1.15 + 0.12 * math.sin(t * math.pi * 2), -0.42 - 1.08 * t ** 0.85))
    pts += [(-0.36, -1.56), (-0.5, -1.6), (-0.66, -1.56), (-0.74, -1.42)]
    b.poly("piano", pts, 0.62, 0.66)
    n = len(pts)
    for i in range(n):  # the rim wall
        p, q = pts[i], pts[(i + 1) % n]
        if i == 0:
            continue
        d = Vector((q[0] - p[0], q[1] - p[1])).normalized()
        nx, ny = -d.y * 0.035, d.x * 0.035
        s = 1 if (Vector((-p[0], -0.7 - p[1])).dot(Vector((nx, ny))) > 0) else -1
        b.poly("piano", [p, q, (q[0] + nx * s, q[1] + ny * s), (p[0] + nx * s, p[1] + ny * s)], 0.64, 0.98)
    inner = [(px * 0.93 - 0.0, -0.1 + (py + 0.1) * 0.95) for px, py in pts[2:]] + [(-0.69, -0.42)]
    b.poly("brass", inner, 0.84, 0.855)
    for i in range(34):  # strings
        xx = -0.62 + 1.2 * i / 33
        b.box("steel", xx - 0.0009, -0.45 - 0.95 * (1 - 0.72 * (i / 33)), xx + 0.0009, -0.4, 0.87, 0.873)
    # keyboard, fallboard, music desk
    b.box("piano", -0.74, -0.02, 0.74, 0.18, 0.6, 0.7)
    for s in (-1, 1):
        b.box("piano", s * 0.74, -0.05, s * 0.64, 0.18, 0.7, 0.8)
    for i in range(52):
        k = -0.635 + 1.27 * i / 52
        b.box("ivory_key", k + 0.0006, 0.0, k + 1.27 / 52 - 0.0006, 0.155, 0.7, 0.722)
        if i % 7 in (0, 2, 3, 5, 6) and i < 51:
            c = k + 1.27 / 52
            b.box("piano", c - 0.006, 0.0, c + 0.006, 0.095, 0.72, 0.734)
    b.box("piano", -0.64, -0.06, 0.64, 0.0, 0.7, 0.86)
    b.box("piano", -0.74, -0.42, 0.74, -0.05, 0.96, 0.985)
    b.push()
    b.box("piano", -0.34, -0.008, 0.34, 0.008, 0, 0.24)
    for dx in (-0.12, 0.1):
        b.box("sheet", dx - 0.105, 0.009, dx + 0.105, 0.012, 0.012, 0.225)
    for bm in b.bms.values():
        bm.transform(Matrix.Rotation(math.radians(-16), 4, "X"))
    b.pop(0, -0.16, 0, 0.985)
    # raised lid, hinged on the spine, and its prop
    b.push()
    b.poly("piano", [(px + 0.74, py) for px, py in pts[2:]] + [(0.0, -0.42)], 0, 0.018)
    for bm in b.bms.values():
        bm.transform(Matrix.Rotation(math.radians(-38), 4, "Y"))
    b.pop(-0.74, 0, 0, 0.985)
    b.rod("piano", (0.52, -0.66, 0.97), (0.26, -0.66, 1.77), 0.009)
    for lx, ly in ((-0.6, -0.12), (0.6, -0.12), (-0.42, -1.3)):
        b.lathe("piano", lx, ly, [(0, 0.04), (0.035, 0.04), (0.04, 0.1), (0.06, 0.45), (0.065, 0.62), (0, 0.62)], 28)
        b.sphere("brass", lx, ly, 0.025, 0.025)
    for dx in (-0.06, 0.06):
        b.rod("piano", (dx, -0.25, 0.12), (dx, -0.25, 0.62), 0.012)
    b.box("piano", -0.11, -0.3, 0.11, -0.2, 0.08, 0.13)
    for dx in (-0.06, 0.0, 0.06):
        b.box("brass", dx - 0.012, -0.2, dx + 0.012, -0.1, 0.09, 0.1)
    # bench
    b.soft("cognac", -0.38, 0.55, 0.38, 0.9, 0.42, 0.5, r=0.03, crown=0.012, cuts=14)
    b.box("piano", -0.37, 0.56, 0.37, 0.89, 0.36, 0.42)
    for sx in (-1, 1):
        for sy in (0.585, 0.865):
            b.box("piano", sx * 0.34 - 0.02, sy - 0.02, sx * 0.34 + 0.02, sy + 0.02, 0, 0.37)
    b.pop(x, y, rot)


def fireplace(w, a0, a1, z0, z1):
    """Linear bioethanol fire in a dark recess (built proud of the wall by the caller's cladding)."""
    b = w.b
    w.box("black", a0, a1, 0.0, 0.02, z0, z1)
    w.box("gun", a0, a1, 0.02, 0.24, z0, z0 + 0.02)
    rnd = random.Random(8)
    bm = b.bm("flame")
    n = int((a1 - a0) / 0.014)
    for i in range(n):
        a = a0 + 0.08 + (a1 - a0 - 0.16) * (i + rnd.random() * 0.6) / n
        x, y = w.pt(a, 0.12 + rnd.uniform(-0.02, 0.02))
        h = rnd.uniform(0.04, 0.19) * (0.75 + 0.25 * math.sin(i * 0.31))
        mtx = Matrix.Translation((x, -y, z0 + 0.03 + h * 0.6)) @ Matrix.Rotation(rnd.uniform(-0.12, 0.12), 4, "X") @ Matrix.Diagonal((0.017, 0.017, h * 0.6, 1))
        for v in bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0, matrix=mtx)["verts"]:
            t = (v.co.z - z0 - 0.03) / max(h * 1.2, 1e-4)
            v.co.y += 0.02 * t * math.sin(t * 4 + i * 1.3)
            v.co += (Vector((x, -y, v.co.z)) - v.co) * (0.7 * max(0.0, t) ** 1.2)
            for f in v.link_faces:
                f.smooth = True
    for k in range(3):
        x, y = w.pt(a0 + (a1 - a0) * (k + 0.5) / 3, 0.16)
        hd.point(x, y, z0 + 0.14, 2.5, 0.05, (1.0, 0.5, 0.2))
        ob = bpy.context.scene.collection.objects[-1]
        ob.visible_camera = ob.visible_glossy = ob.visible_transmission = False


def garment(b, x, y, top, key, h=0.95, rot=0.0, w=0.42):
    """A shirt / jacket / dress on a hanger; rot=0 hangs it edge-on to +y (rail along y)."""
    b.push()
    bm = b.bm(key)
    seg, rows = 40, 12
    rings = []
    ph = b.rnd.uniform(0, 6)
    for j in range(rows + 1):
        t = j / rows
        z = -0.06 - h * t
        hw = w / 2 * (0.34 + 0.66 * min(1, t * 7) ** 0.5) * (1 + 0.06 * t)
        hd_ = 0.022 + 0.018 * min(1, t * 4)
        ring = []
        for k in range(seg):
            a = 2 * math.pi * k / seg
            fold = 1 + 0.3 * min(1, t * 2) * math.sin(a * 6 + ph)
            ring.append(bm.verts.new((hw * math.cos(a), hd_ * fold * math.sin(a), z - 0.035 * abs(math.cos(a)) * (1 - min(1, t * 5)))))
        rings.append(ring)
    for p, q in zip(rings, rings[1:]):
        for k in range(seg):
            bm.faces.new((p[(k + 1) % seg], p[k], q[k], q[(k + 1) % seg])).smooth = True
    bm.faces.new(rings[0])
    b.tube("brass", [(0, 0, -0.07), (0, 0, -0.02), (0.012, 0, 0.005), (0.0, 0, 0.018), (-0.014, 0, 0.005)], 0.0017, 6)
    b.pop(x, y, rot, top)


# ---------------------------------------------------------------- bathroom fittings
def tub(b, cx, cy, L, W, rot=0.0):
    """Freestanding oval bath, thin rim, with a floor-standing filler at its side."""
    b.push()
    P = [(0, 0.0), (0.74, 0.0), (0.82, 0.03), (0.93, 0.3), (0.995, 0.57), (1.0, 0.585), (0.985, 0.59), (0.955, 0.57), (0.88, 0.3), (0.78, 0.13), (0.6, 0.095), (0, 0.09)]
    b.lathe("porcelain", 0, 0, P, 96, L / 2, W / 2, n=2.5)
    b.ellipse("bathwater", 0, 0, L / 2 * 0.925, W / 2 * 0.925, 0.43, 0.435, 96, n=2.5)
    b.pop(cx, cy, rot)


def tub_filler(b, x, y, tx, ty):
    """Floor-mounted brass bath filler at (x, y) pouring towards (tx, ty)."""
    d = Vector((tx - x, ty - y)).normalized()
    b.lathe("brass", x, y, [(0, 0), (0.045, 0), (0.045, 0.008), (0.014, 0.012), (0.014, 0.72), (0, 0.72)], 28)
    b.tube("brass", [(x, y, 0.7), (x, y, 0.86), (x + d.x * 0.03, y + d.y * 0.03, 0.91), (x + d.x * 0.18, y + d.y * 0.18, 0.92), (x + d.x * 0.21, y + d.y * 0.21, 0.87)], 0.013)
    b.rod("brass", (x - d.y * 0.07, y + d.x * 0.07, 0.72), (x + d.y * 0.07, y - d.x * 0.07, 0.72), 0.012)
    b.rod("brass", (x - d.y * 0.07, y + d.x * 0.07, 0.72), (x - d.y * 0.07 + d.x * 0.02, y + d.x * 0.07 + d.y * 0.02, 0.82), 0.011)


def basin(b, x, y, z, rx=0.25, ry=0.17, h=0.12, key="porcelain"):
    b.lathe(key, x, y, [(0, z), (0.72, z), (0.8, z + 0.012), (1.0, z + h - 0.006), (0.99, z + h), (0.965, z + h - 0.004), (0.78, z + 0.035), (0.5, z + 0.022), (0, z + 0.02)], 72, rx, ry, n=2.3)
    b.cyl("brass", x, y, 0.018, z + 0.02, z + 0.025, 20)


def wall_tap(w, a, z, reach=0.19):
    w.box("brass", a - 0.11, a + 0.11, 0, 0.008, z - 0.03, z + 0.03)
    w.tube("brass", [(a, 0, z), (a, reach - 0.02, z), (a, reach, z - 0.015), (a, reach, z - 0.04)], 0.011)
    for da in (-0.08, 0.08):
        w.rod("brass", (a + da, 0, z), (a + da, 0.045, z), 0.014, 20)
        w.rod("brass", (a + da, 0.04, z), (a + da, 0.04, z + 0.045), 0.0045, 10)


def deck_tap(b, x, y, z, dx, dy, h=0.3, reach=0.17, key="brass"):
    b.lathe(key, x, y, [(0, z), (0.026, z), (0.026, z + 0.006), (0.014, z + 0.01), (0.014, z + 0.05), (0, z + 0.05)], 28)
    pts = [(x, y, z + 0.04), (x, y, z + h - reach / 2)]
    for i in range(1, 11):
        a = math.pi * i / 10
        k = reach / 2 * (1 - math.cos(a))
        pts.append((x + dx * k, y + dy * k, z + h - reach / 2 + reach / 2 * math.sin(a)))
    pts.append((x + dx * reach, y + dy * reach, z + h - reach / 2 - 0.05))
    b.tube(key, pts, 0.0105, 14)
    b.rod(key, (x, y, z + 0.035), (x - dy * 0.07, y + dx * 0.07, z + 0.06), 0.006)


def vanity(w, a0, a1, depth=0.5, z=0.84, top="marquina", key="walnut_v", basins=1, mirror="pill", energy=6.0):
    """Wall-hung fluted vanity, stone top, vessel basins, wall taps, back-lit mirrors and amenities."""
    b = w.b
    w.box("black", a0 + 0.01, a1 - 0.01, 0, depth - 0.045, z - 0.42, z - 0.04)
    n = max(4, round((a1 - a0) / 0.032))
    p = (a1 - a0) / n
    for i in range(n):
        c = a0 + (i + 0.5) * p
        w.rod(key, (c, depth - 0.035, z - 0.42), (c, depth - 0.035, z - 0.04), p * 0.47, 12)
    for s in (a0, a1 - 0.02):
        w.box("walnut_h" if key.startswith("walnut") else "oak_h", s, s + 0.02, 0, depth - 0.03, z - 0.42, z - 0.04)
    w.box(top, a0 - 0.01, a1 + 0.01, 0, depth, z - 0.04, z)
    w.box(top, a0 - 0.01, a1 + 0.01, 0, 0.015, z, z + 0.1)
    w.led(a0 + 0.03, a1 - 0.03, 0.06, z - 0.435)
    x0, y0 = w.pt(a0 + 0.05, 0.1)
    x1, y1 = w.pt(a1 - 0.05, 0.1)
    strip(x0, y0, x1, y1, z - 0.44, 2.2, down=True)
    step = (a1 - a0) / basins
    lay = w.side in ("top", "bottom")
    for i in range(basins):
        a = a0 + (i + 0.5) * step
        x, y = w.pt(a, depth * 0.54)
        basin(b, x, y, z, *((0.23, 0.165) if lay else (0.165, 0.23)))
        wall_tap(w, a, z + 0.23)
        mw, mh, mz = min(0.62, step * 0.72), 0.95, z + 0.86
        pill_mirror(w, a, mz, mw, mh, 2.0 if mirror == "round" else 3.2, round_=mirror == "round")
        glow(*w.pt(a, 0.5), mz + 0.2, energy, 0.25)
    # soap, tumbler, towel, a small plant
    x, y = w.pt(a1 - 0.1, depth * 0.35)
    b.lathe("smoke", x, y, [(0.028, z), (0.028, z + 0.11), (0.01, z + 0.12)], 28)
    b.cyl("cl3", x, y, 0.025, z + 0.003, z + 0.07, 24)
    b.cyl("brass", x, y, 0.011, z + 0.115, z + 0.145, 16)
    x, y = w.pt(a0 + 0.1, depth * 0.45)
    b.lathe("clay", x, y, [(0, z), (0.032, z), (0.034, z + 0.09), (0.03, z + 0.09), (0.028, z + 0.01), (0, z + 0.01)], 28)


def pill_mirror(w, a, z, mw, mh, n=3.2, round_=False):
    """Back-lit mirror with a slim brass edge."""
    b = w.b
    if round_:
        mh = mw
    bm_keys = (("led", 1.02, 0.0, 0.006), ("brass", 1.0, 0.018, 0.034), ("mirror", 0.975, 0.0341, 0.036))
    for key, k, d0, d1 in bm_keys:
        bm = b.bm(key + ("#b" if key == "brass" else ""))
        lo, hi = [], []
        seg = 96
        for i in range(seg):
            t = 2 * math.pi * i / seg
            c, s = math.cos(t), math.sin(t)
            aa = a + mw / 2 * k * math.copysign(abs(c) ** (2 / n), c)
            zz = z + mh / 2 * k * math.copysign(abs(s) ** (2 / n), s)
            for lst, d in ((lo, d0), (hi, d1)):
                x, y = w.pt(aa, d)
                lst.append(bm.verts.new((x, -y, zz)))
        fs = [bm.faces.new(hi), bm.faces.new(list(reversed(lo)))]
        for i in range(seg):
            j = (i + 1) % seg
            fs.append(bm.faces.new((lo[i], lo[j], hi[j], hi[i])))
        bmesh.ops.recalc_face_normals(bm, faces=fs)


def wc(w, a):
    """Wall-hung pan with a slim seat and a brass flush plate."""
    b = w.b
    x, y = w.pt(a, 0.29)
    lay = w.side in ("top", "bottom")
    s = (0.18, 0.27) if lay else (0.27, 0.18)
    b.lathe("porcelain", x, y, [(0, 0.1), (0.5, 0.1), (0.72, 0.14), (0.95, 0.3), (1.0, 0.38), (0.98, 0.395), (0, 0.395)], 64, *s, n=2.5)
    b.lathe("porcelain", x, y, [(0, 0.4), (1.0, 0.4), (1.02, 0.41), (1.0, 0.422), (0.9, 0.428), (0, 0.43)], 64, *s, n=2.5)
    w.soft("porcelain", a - 0.16, a + 0.16, 0.0, 0.2, 0.12, 0.395, r=0.03, cuts=8)
    w.box("brass", a - 0.12, a + 0.12, 0, 0.008, 0.98, 1.14)
    for s_ in (-1, 1):
        w.box("brass", a + s_ * 0.008, a + s_ * 0.105, 0.008, 0.012, 1.0, 1.12)
    # paper holder
    w.rod("brass", (a + 0.3, 0.0, 0.72), (a + 0.3, 0.06, 0.72), 0.006)
    w.rod("brass", (a + 0.3, 0.06, 0.72), (a + 0.42, 0.06, 0.72), 0.006)
    w.rod("sheet", (a + 0.31, 0.06, 0.72), (a + 0.41, 0.06, 0.72), 0.05, 32)


def shower(b, x0, y0, x1, y1, H, glass, head_wall, H_glass=2.25):
    """Walk-in shower: linear drain, ceiling rain head, hand shower, lit niche. glass = open sides to screen."""
    b.box("gun", x0 + 0.08, y0 + 0.05, x1 - 0.08, y0 + 0.11, 0.0, 0.003)
    for side in glass:
        if side == "left":
            q, f = (x0, y0, x0 + 0.01, y1), [(x0 - 0.008, y0, x0 + 0.018, y0 + 0.02), (x0 - 0.008, y1 - 0.02, x0 + 0.018, y1)]
        elif side == "right":
            q, f = (x1 - 0.01, y0, x1, y1), [(x1 - 0.018, y0, x1 + 0.008, y0 + 0.02), (x1 - 0.018, y1 - 0.02, x1 + 0.008, y1)]
        elif side == "bottom":
            q, f = (x0, y1 - 0.01, x1, y1), [(x0, y1 - 0.018, x0 + 0.02, y1 + 0.008), (x1 - 0.02, y1 - 0.018, x1, y1 + 0.008)]
        else:
            q, f = (x0, y0, x1, y0 + 0.01), [(x0, y0 - 0.008, x0 + 0.02, y0 + 0.018), (x1 - 0.02, y0 - 0.008, x1, y0 + 0.018)]
        b.box("pane", *q, 0.012, H_glass)
        for s in f:
            b.box("brass", *s, 0.0, H_glass)
        b.box("brass", q[0] - 0.006, q[1] - 0.006, q[2] + 0.006, q[3] + 0.006, H_glass, H_glass + 0.02)
        if side in ("left", "right"):
            hx = q[0] - 0.03 if side == "left" else q[2] + 0.03
            b.rod("brass", (hx, y1 - 0.18, 0.95), (hx, y1 - 0.18, 1.3), 0.008)
            for zz in (1.0, 1.25):
                b.rod("brass", (hx, y1 - 0.18, zz), (q[0], y1 - 0.18, zz), 0.005)
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    b.lathe("brass", cx, cy, [(0, H - 0.2), (0.15, H - 0.2), (0.15, H - 0.188), (0.012, H - 0.18), (0.012, H), (0, H)], 56)
    w = head_wall
    a = cx if w.side in ("top", "bottom") else cy
    w.box("brass", a - 0.06, a + 0.06, 0, 0.01, 1.02, 1.22)
    for zz in (1.07, 1.17):
        w.rod("brass", (a, 0, zz), (a, 0.05, zz), 0.02, 24)
    w.rod("brass", (a + 0.2, 0.05, 0.95), (a + 0.2, 0.05, 1.75), 0.008)
    for zz in (0.97, 1.73):
        w.rod("brass", (a + 0.2, 0, zz), (a + 0.2, 0.05, zz), 0.007)
    w.rod("brass", (a + 0.2, 0.05, 1.62), (a + 0.2, 0.13, 1.7), 0.012)
    w.tube("gun", [(a + 0.2, 0.07, 1.6), (a + 0.24, 0.09, 1.3), (a + 0.22, 0.08, 0.95), (a + 0.1, 0.05, 0.9), (a + 0.03, 0.03, 1.02)], 0.006, 8)
    spot(cx, cy, H - 0.03, 9.0, 80)


def niche(w, a0, a1, z0, z1):
    """Lit recess look: a dark-framed box with bottles, proud of the cladding by its frame only."""
    b = w.b
    w.box("marquina", a0, a1, 0.0, 0.004, z0, z1)
    for q in ((a0 - 0.012, a1 + 0.012, z0 - 0.012, z0), (a0 - 0.012, a1 + 0.012, z1, z1 + 0.012), (a0 - 0.012, a0, z0, z1), (a1, a1 + 0.012, z0, z1)):
        w.box("brass", q[0], q[1], 0.0, 0.1 if q[2] < z0 else 0.012, q[2], q[3])
    w.led(a0 + 0.01, a1 - 0.01, 0.006, z1 - 0.014)
    for i, (k, h) in enumerate((("porcelain", 0.17), ("smoke", 0.15), ("clay", 0.13))):
        x, y = w.pt(a0 + (a1 - a0) * (0.25 + 0.24 * i), 0.055)
        b.lathe(k, x, y, [(0, z0), (0.026, z0), (0.027, z0 + h * 0.75), (0.01, z0 + h * 0.85), (0.01, z0 + h), (0, z0 + h)], 24)


def towel_rail(w, a, z=1.25, width=0.55, key="towel"):
    w.rod("brass", (a - width / 2, 0.07, z), (a + width / 2, 0.07, z), 0.009)
    for s in (-1, 1):
        w.rod("brass", (a + s * width / 2, 0, z), (a + s * width / 2, 0.07, z), 0.009)
    w.soft(key, a - width * 0.36, a + width * 0.3, 0.045, 0.1, z - 0.62, z + 0.018, r=0.022, cuts=22, wrinkle=0.006, scale=7)
    w.soft(key, a - width * 0.2, a + width * 0.14, 0.085, 0.118, z - 0.34, z + 0.022, r=0.014, cuts=14, wrinkle=0.004, scale=9, seed=3)


def towel_stack(b, x, y, z, n=3, rot=0.0):
    b.push()
    for i in range(n):
        b.soft("towel", -0.17, -0.11, 0.17, 0.11, i * 0.062, i * 0.062 + 0.066, r=0.03, cuts=14, wrinkle=0.003, scale=14, seed=i)
    b.pop(x, y, rot, z)


def stool(b, x, y, key="trav", h=0.45, r=0.17):
    b.lathe(key, x, y, [(0, 0), (r, 0), (r * 1.02, 0.02), (r * 0.82, h * 0.5), (r * 1.02, h - 0.02), (r, h), (0, h)], 56)
