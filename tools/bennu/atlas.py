"""Reduce the registered OSIRIS-REx OCAMS data for the GPU. Requires Pillow and numpy."""
from pathlib import Path
from PIL import Image
import numpy as np

source = Path('../artifacts/bennu/source')
out = Path('public/maps/bennu')
Image.MAX_IMAGE_PIXELS = 500_000_000
size = (8192, 4096)

def mosaic(pattern):
    with Image.open(next(source.glob(pattern))) as raw:
        assert raw.mode == 'L'
        return np.asarray(raw.resize(size, Image.Resampling.LANCZOS), dtype='float32')

# The laser ridge and OCAMS boulder features register at east longitude 0
# on the left edge. Centre the prime meridian to match the flight atlas.
albedo = mosaic('*ALBEDO*.tif')
pan = mosaic('*PAN*.tif')
lat = np.abs(np.linspace(-90, 90, size[1]))[:, None]
blend = np.clip((57 - lat) / 6, 0, 1) * np.clip(albedo / 35, 0, 1)
# Match midtones and temper directional contrast where only PAN exists.
result = blend * albedo + (1 - blend) * (136 + .74 * (pan - 108))
img = Image.fromarray(np.roll(result.clip(1, 255).astype('uint8'), size[0] // 2, axis=1))
img.save(out / 'regolith.jpg', quality=94, optimize=True)
img.resize((1024, 512), Image.Resampling.LANCZOS).save(out / 'overview.jpg', quality=91)

# Near-native OCAMS sampling, ~6.3 cm along the equator. Work one
# latitude band at a time. Each tile has 8 pixels of its neighbours
# for anisotropic filtering, including across the prime meridian.
size = (24576, 12288)
tile, border = 2048, 8
near = out / 'near'
near.mkdir(exist_ok=True)
with Image.open(next(source.glob('*ALBEDO*.tif'))) as a, Image.open(next(source.glob('*PAN*.tif'))) as b:
    # Clamp the latitude gutters at the poles.
    def row(raw, y):
        start = max(0, y-border)
        end = min(size[1], y+tile+border)
        scale = raw.height / size[1]
        pixels = raw.resize((size[0], end-start), Image.Resampling.LANCZOS,
            box=(0, start*scale, raw.width, min(raw.height, end*scale)))
        return np.pad(np.asarray(pixels, dtype='float32'), ((start-y+border, y+tile+border-end),(0,0)), mode='edge')

    for j in range(6):
        y = j * tile
        albedo, pan = row(a, y), row(b, y)
        lat = np.abs((np.arange(y-border, y+tile+border, dtype='float32') + .5) * (180 / size[1]) - 90)[:,None]
        blend = np.clip((57 - lat) / 6, 0, 1) * np.clip(albedo / 35, 0, 1)
        result = blend * albedo + (1 - blend) * (136 + .74 * (pan - 108))
        strip = np.roll(result.clip(1,255).astype('uint8'), size[0] // 2, axis=1)
        strip = np.pad(strip, ((0,0),(border,border)), mode='wrap')
        for i in range(12):
            patch = Image.fromarray(strip[:, i*tile:(i+1)*tile+2*border])
            patch.save(near / f'{i}-{5-j}.jpg', quality=87, optimize=True)
