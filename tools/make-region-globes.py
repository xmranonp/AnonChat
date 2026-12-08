# Draws the four region globes for the exit list (public/regions/*.png), in the style of the emoji globes: an orthographic view
# centred on each region, from the country shapes the Map tab already ships (Natural Earth, public domain).
# Usage (from the repository root): python3 tools/make-region-globes.py public/regions     (needs numpy and Pillow)
import json, math, sys, os
import numpy as np
from PIL import Image, ImageDraw
G = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public/vendor/globe.gl/data/countries-50m-lite.geojson')))
OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)
W, H = 3600, 1800
m = Image.new('L', (W, H), 0); d = ImageDraw.Draw(m)
for f in G['features']:
    g = f['geometry']; polys = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]
    for poly in polys:
        for j, ring in enumerate(poly):
            pts = [((lon + 180) * 10, (90 - lat) * 10) for lon, lat in ring]
            xs = [p[0] for p in pts]
            if max(xs) - min(xs) > W / 2: continue          # crosses the antimeridian (none that matter here)
            d.polygon(pts, fill=0 if j else 255)
LAND = np.array(m) > 127
def globe(name, lon0, lat0, S=72, SS=4):
    N = S * SS; R = N / 2 - SS * 1.5
    yy, xx = np.mgrid[0:N, 0:N].astype(float)
    x = (xx - N / 2 + 0.5) / R; y = -(yy - N / 2 + 0.5) / R
    rho = np.hypot(x, y); inside = rho <= 1
    c = np.arcsin(np.clip(rho, 0, 1)); p0 = math.radians(lat0); l0 = math.radians(lon0)
    with np.errstate(invalid='ignore', divide='ignore'):
        lat = np.arcsin(np.cos(c) * math.sin(p0) + np.where(rho > 0, y * np.sin(c) * math.cos(p0) / rho, 0))
        lon = l0 + np.arctan2(x * np.sin(c), rho * np.cos(c) * math.cos(p0) - y * np.sin(c) * math.sin(p0))
    lond = (np.degrees(lon) + 180) % 360; latd = np.degrees(lat)
    px = np.clip((lond * 10).astype(int), 0, W - 1); py = np.clip(((90 - latd) * 10).astype(int), 0, H - 1)
    land = LAND[py, px] & inside
    # light from the upper left, like the emoji
    z = np.sqrt(np.clip(1 - x * x - y * y, 0, 1)); light = np.clip(0.3 + 0.7 * (-0.45 * x + 0.5 * y + 0.74 * z), 0, 1)
    ocean_dark = np.array([5, 55, 190]); ocean_lit = np.array([60, 170, 245])
    land_dark = np.array([60, 165, 75]); land_lit = np.array([240, 238, 165])
    t = light[..., None]
    col = np.where(land[..., None], land_dark + (land_lit - land_dark) * t ** 2.2, ocean_dark + (ocean_lit - ocean_dark) * t)
    rgba = np.zeros((N, N, 4)); rgba[..., :3] = col; rgba[..., 3] = np.where(inside, 255, 0)
    im = Image.fromarray(rgba.astype(np.uint8), 'RGBA').resize((S, S), Image.LANCZOS)
    im.save(f'{OUT}/{name}.png', optimize=True)
for n, lo, la in [('europe', 18, 50), ('north-america', -98, 38), ('asia-pacific', 118, 8), ('africa', 18, 2)]:
    globe(n, lo, la)
