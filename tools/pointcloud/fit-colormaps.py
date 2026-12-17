"""Samples viridis (CC0, from matplotlib) and turbo (Google LLC, Apache-2.0, as shipped by matplotlib) at 33
stops for plugin/editor/renderers/pointcloud/colormap.ts, which interpolates linearly between them; prints the
stops and the largest error in 8-bit steps.   python tools/pointcloud/fit-colormaps.py"""
import numpy as np
from matplotlib import colormaps

N = 33
t = np.linspace(0, 1, 256)
for name in ("viridis", "turbo"):
    cm = colormaps[name]
    stops = np.round(cm(np.linspace(0, 1, N))[:, :3] * 255).astype(int)
    fit = np.stack([np.interp(t, np.linspace(0, 1, N), stops[:, k]) for k in range(3)], 1)
    err = np.abs(fit - cm(t)[:, :3] * 255).max()
    hexes = "".join(f"{r:02x}{g:02x}{b:02x}" for r, g, b in stops)
    print(f"// {name}: max error {err:.2f} / 255\n{name}: '{hexes}',")
