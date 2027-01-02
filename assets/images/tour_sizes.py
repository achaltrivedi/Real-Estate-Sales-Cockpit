"""Write the smaller versions of the 360-degree tour panoramas (apps/web/public/tours).

<stop>-8192.webp (the penthouse) -> -4096 and -2048; <stop>-4096.webp (every other tour) -> -2048 for phones.

    python assets/images/tour_sizes.py [--force]
"""
import glob
import os
import sys

import cv2

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TOURS = os.path.join(ROOT, "apps", "web", "public", "tours")
force = "--force" in sys.argv


def shrink(src, dst, width, quality):
    if not force and os.path.exists(dst) and os.path.getmtime(dst) >= os.path.getmtime(src):
        return
    im = cv2.imread(src, cv2.IMREAD_COLOR)
    if im is None:  # an interrupted render; tour_audit.py flags it for re-rendering
        print(f"skip {os.path.relpath(src, ROOT)}: does not decode")
        return
    h, w = im.shape[:2]
    if w != 2 * h:
        raise SystemExit(f"{src}: not equirectangular ({w}x{h})")
    cv2.imwrite(dst, cv2.resize(im, (width, width // 2), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_WEBP_QUALITY, quality])
    print(os.path.relpath(dst, ROOT), f"{os.path.getsize(dst) // 1024} KB")


for src in sorted(glob.glob(os.path.join(TOURS, "*", "*-8192.webp"))):
    shrink(src, src.replace("-8192.webp", "-4096.webp"), 4096, 88)
for src in sorted(glob.glob(os.path.join(TOURS, "*", "*-4096.webp"))):
    shrink(src, src.replace("-4096.webp", "-2048.webp"), 2048, 84)
