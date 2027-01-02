"""Prepare a depth-mapped tour for walking: which stops have a clear way between them, and the shape of each room.

Two stops are linked when the eye-level line between them is unobstructed in both depth maps (<stop>-depth.png, written
by penthouse.py --depth). Ways through glass doors and round corners, which the maps read as blocked, are listed in EXTRA.

The viewer moves through <stop>-shape.png, a small, smooth version of the depth map: furniture is pushed back onto the
walls behind it, because a surface stretched between a chair and the far wall shreds as you walk past.

    python assets/images/tour_links.py [folder with the depth maps]
"""
import json
import math
import os
import sys

import cv2
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
GROUP = "penthouse"
OUT = os.path.join(ROOT, "apps", "web", "src", "features", "residence", "tour-links.json")
# Through a doorway that no straight line crosses: the marker sits in the door (plan metres) and the view cross-fades.
DOORS = {("bedroom2", "bath3"): (18.0, 3.0), ("bedroom4", "bath4"): (17.8, 11.0)}
MAX = 9.5  # metres: further stops are reached in two walks
EXTRA = [("lounge", "terrace"), ("piano", "terrace-pool"), ("master-window", "terrace"), ("terrace", "terrace-pool")]


def depth(folder, stop):
    im = cv2.imread(os.path.join(folder, f"{stop}-depth.png"), cv2.IMREAD_COLOR)
    return (im[..., 2].astype(np.float32) * 256 + im[..., 1]) / 1000


def clear(d, a, b):
    """Free distance from a towards b at eye level, over a shoulder-wide fan, compared with the distance to b."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    dist = math.hypot(dx, dy)
    h, w = d.shape
    free = 1e9
    for off in (-0.15, 0.0, 0.15):
        brg = math.atan2(dx, dy) + math.atan2(off, dist)
        u = (0.5 - brg / (2 * math.pi)) % 1.0  # the image centre faces +y; +x is to the left of it
        free = min(free, float(d[h // 2, int(u * w) % w]))
    return free >= dist - 0.2


def shape(d, width=256):
    h, w = d.shape
    pad = w // 8
    f = np.hstack([d[:, -pad:], d, d[:, :pad]])
    f = cv2.dilate(f, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (41, 41)))
    f = 1 / cv2.GaussianBlur(1 / f, (0, 0), 13, borderType=cv2.BORDER_REPLICATE)
    f = f[:, pad:-pad]
    lat = np.abs(np.linspace(-90, 90, h))
    k = np.clip((lat - 62) / 20, 0, 1)[:, None]  # straight up and down one pixel row is a single point
    f = f * (1 - k) + k / (1 / f).mean(axis=1, keepdims=True)
    f = cv2.resize(f, (width, width // 2), interpolation=cv2.INTER_AREA)
    mm = np.clip(f * 1000, 1, 60000).astype(np.uint32)
    return np.dstack([np.zeros_like(mm), mm & 255, mm >> 8]).astype(np.uint8)


def main():
    folder = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "apps", "web", "public", "tours", GROUP)
    tours = json.load(open(os.path.join(ROOT, "assets", "models", "source", "tours.json"), encoding="utf-8"))
    at = {s["id"]: s["at"] for s in tours["residences"][GROUP]["stops"]}
    maps = {s: depth(folder, s) for s in at}
    for s, d in maps.items():
        cv2.imwrite(os.path.join(folder, f"{s}-shape.png"), shape(d))
    links = {s: [] for s in at}
    for a in at:
        for b in at:
            if a == b:
                continue
            near = math.dist(at[a], at[b]) <= MAX
            extra = (a, b) in EXTRA or (b, a) in EXTRA
            if extra or (near and clear(maps[a], at[a], at[b]) and clear(maps[b], at[b], at[a])):
                links[a].append(b)
    doors = {s: {} for s in at}
    for (a, b), d in DOORS.items():
        doors[a][b] = doors[b][a] = list(d)
    seen, todo = set(), [next(iter(at))]
    while todo:
        s = todo.pop()
        if s not in seen:
            seen.add(s)
            todo += links[s] + list(doors[s])
    for s, l in links.items():
        print(f"{s:16s}", ", ".join(l + [f"({d})" for d in doors[s]]) or "-")
    print("unreachable on foot:", sorted(set(at) - seen) or "none")
    with open(OUT, "w", encoding="utf-8", newline="\n") as fh:
        json.dump({GROUP: {"walk": links, "door": {k: v for k, v in doors.items() if v}}}, fh, indent=1)
        fh.write("\n")


main()
