import argparse
import numpy as np
from PIL import Image, ImageFilter

Image.MAX_IMAGE_PIXELS = None
SIZE = (4096, 2048)
LUMINANCE = [0.2126, 0.7152, 0.0722]


def linear(colour):
    return np.where(colour <= 0.04045, colour / 12.92, ((colour + 0.055) / 1.055) ** 2.4)


def display(colour):
    return np.where(colour <= 0.0031308, colour * 12.92, 1.055 * np.clip(colour, 0, None) ** (1 / 2.4) - 0.055)


def read(path):
    return np.asarray(Image.open(path).convert('RGB').resize(SIZE, Image.Resampling.LANCZOS), dtype=np.float32) / 255


def image(values):
    return Image.fromarray((np.clip(values, 0, 1) * 255).round().astype(np.uint8))


def save_web(picture, textures, name, quality=90):
    for width, suffix in [(picture.width, ''), (2048, '-2048'), (1024, '-preview')]:
        if width < picture.width or not suffix:
            picture.resize((width, width // 2), Image.Resampling.LANCZOS).save(f'{textures}/web/{name}{suffix}.webp', quality=70 if width == 1024 else quality, method=6, use_sharp_yuv=True)


def relief(height, radius, exaggeration):
    height = np.asarray(Image.fromarray(height.astype(np.float32)).resize(SIZE, Image.Resampling.BOX))
    latitude = (0.5 - (np.arange(SIZE[1]) + 0.5) / SIZE[1]) * np.pi
    pixel = radius * np.pi / SIZE[1]
    east = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2 * pixel * np.maximum(np.cos(latitude), 0.15)[:, None])
    north = -np.gradient(height, axis=0) / pixel
    normal = np.dstack([-east * exaggeration, -north * exaggeration, np.ones_like(east)])
    return image(normal / np.linalg.norm(normal, axis=2, keepdims=True) * 0.5 + 0.5)


def recolour(path, target):
    intensity = linear(read(path)) @ LUMINANCE
    return image(display(intensity[..., None] / intensity[600:1450].mean() * linear(np.array(target) / 255)))


def venus(path):
    colour = np.asarray(Image.fromarray(np.pad(np.asarray(Image.open(path)), ((0, 0), (16, 16), (0, 0)), 'wrap')).filter(ImageFilter.GaussianBlur(2)), dtype=np.float32)[:, 16:-16] / 255
    return image(np.array([236, 213, 166]) / 255 + colour - colour.mean(axis=(0, 1)))


def earth(path, land):
    colour, ocean = read(path), read(land)[..., :1]
    return image(colour + (np.array([10, 30, 66]) / 255 - colour) * ocean * 0.6)


def rings(path):
    scan = np.asarray(Image.open(path).convert('RGB'), dtype=np.float32) / 255
    rows = len(scan)
    profile = np.median(scan[int(rows * 0.4):int(rows * 0.6)], axis=0)
    column = (np.linspace(74510, 140390, SIZE[0]) - 74300) / 67950 * (len(profile) - 1)
    colour = np.stack([np.interp(column, np.arange(len(profile)), channel) for channel in profile.T], axis=1)
    alpha = np.clip(colour.max(axis=1) * 1.35, 0, 1) ** 0.8
    alpha[alpha < 0.03] = alpha[0] = alpha[-1] = 0
    colour = np.where(alpha[:, None] > 0, colour * 1.15, colour[alpha > 0].mean(axis=0))
    return image(np.repeat(np.column_stack([colour, alpha])[None], 4, axis=0))


def prepare(sources, textures):
    mars = np.fromfile(f'{sources}/megt90n000eb.img', dtype='>i2').reshape(2880, 5760)
    save_web(relief(mars, 3396190, 6), textures, 'mars-relief', 60)
    mercury = np.fromfile(f'{sources}/Mercury_Messenger_USGS_DEM_Global_665m_v2.tif', dtype='<i2', offset=92981).reshape(11520, 23040)
    save_web(relief(np.roll(mercury, 11520, 1), 2439400, 6), textures, 'mercury-relief', 60)
    for name, picture in [('earth', earth(f'{sources}/world.topo.bathy.200407.3x5400x2700.jpg', f'{textures}/matteo/land.jpg')),
                          ('jupiter', image(read(f'{sources}/PIA07782.jpg')))]:
        picture.save(f'{textures}/{name}.jpg', quality=92, optimize=True)
        save_web(picture, textures, name)
    for name, target in [('uranus', (150, 196, 206)), ('neptune', (88, 144, 196))]:
        save_web(recolour(f'{textures}/{name}.jpg', target), textures, name)
    save_web(venus(f'{textures}/venus.jpg'), textures, 'venus')
    save_web(Image.open(f'{textures}/matteo/clouds.jpg'), textures, 'clouds', 60)
    for name in ['land', 'night']:
        save_web(Image.open(f'{textures}/matteo/{name}.jpg').resize((2048, 1024), Image.Resampling.LANCZOS), textures, name, 80)
    rings(f'{sources}/PIA11142.tif').save(f'{textures}/saturn-ring.png', optimize=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('sources')
    parser.add_argument('textures')
    args = parser.parse_args()
    prepare(args.sources, args.textures)
