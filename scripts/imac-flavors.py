# Makes assets/computer*.webp from assets/computer.png: one iMac per flavor, recolouring only the coloured plastic.
# Run by hand after changing the photo: python scripts/imac-flavors.py  (needs pillow, numpy, scipy)
import numpy as np
from PIL import Image
from scipy import ndimage as nd

# OKLCH hue, chroma multiplier, lightness shift
FLAVORS = {"Strawberry": (14, 1.55, -.02), "Lime": (128, 1.45, .06), "Tangerine": (55, 1.4, .05), "Grape": (296, 1.35, -.07)}
M1 = np.array([[.4122214708, .5363325363, .0514459929], [.2119034982, .6806995451, .1073969566], [.0883024619, .2817188376, .6299787005]])
M2 = np.array([[.2104542553, .7936177850, -.0040720468], [1.9779984951, -2.4285922050, .4505937099], [.0259040371, .7827717662, -.8086757660]])

def to_lab(rgb):
    lin = np.where(rgb <= .04045, rgb / 12.92, ((rgb + .055) / 1.055) ** 2.4)
    return np.cbrt(lin @ M1.T) @ M2.T

def to_rgb(lab):
    lin = ((lab @ np.linalg.inv(M2).T) ** 3 @ np.linalg.inv(M1).T).clip(0, 1)
    return np.where(lin <= .0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - .055)

img = np.asarray(Image.open("assets/computer.png").convert("RGBA")).astype(float) / 255
alpha = img[..., 3].copy()
# Keep the computer and its shadow; drop stray specks left over from the cut-out
label, n = nd.label(alpha > 0, np.ones((3, 3)))
size = nd.sum(alpha > 0, label, range(1, n + 1))
alpha[~np.isin(label, 1 + np.flatnonzero(size > 2000))] = 0

# The cut-out left jagged edges on the bright lower-left corner and the shadow: feather those into the white page
y, x = np.mgrid[:alpha.shape[0], :alpha.shape[1]]
edge = nd.binary_dilation(alpha > 0, iterations=5) & nd.binary_dilation(alpha == 0, iterations=5) & (((x < 135) & (y > 575)) | (y > 698))
page = img[..., :3] * alpha[..., None] + 1 - alpha[..., None]
img[edge, :3] = nd.gaussian_filter(page, (2.2, 2.2, 0))[edge]
alpha[edge] = 1

lab = to_lab(img[..., :3])
L, chroma, hue = lab[..., 0], np.hypot(lab[..., 1], lab[..., 2]), np.degrees(np.arctan2(lab[..., 2], lab[..., 1])) % 360
cool = (hue > 150) & (hue < 300)
plastic = np.clip((chroma - .025) / .035, 0, 1) * cool  # 0 = white shell, 1 = coloured plastic
plastic = plastic * plastic * (3 - 2 * plastic)

def save(rgb, name):
    out = (np.dstack([rgb, alpha]) * 255).round().astype("uint8")
    Image.fromarray(out, "RGBA").save(f"assets/{name}.webp", quality=86, method=6)

save(img[..., :3], "computer")
for name, (h, mult, lift) in FLAVORS.items():
    c = np.where(cool, chroma * mult * plastic, chroma)  # the shell's faint blue cast becomes neutral, not tinted
    a = np.radians(np.where(cool, h + (hue - 215) * .2, hue))
    save(to_rgb(np.dstack([(L + lift * plastic).clip(0, 1), c * np.cos(a), c * np.sin(a)])), f"computer-{name.lower()}")
