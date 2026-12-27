"""生成应用图标（build/icon.ico），Pillow 绘制：深色圆角底 + 指纹弧线。"""
from PIL import Image, ImageDraw
import os

SIZE = 512
img = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
draw = ImageDraw.Draw(img)

# 背景：深色圆角矩形
radius = 108
draw.rounded_rectangle([0, 0, SIZE - 1, SIZE - 1], radius=radius, fill=(15, 20, 28, 255))

# 顶部高光渐变（用多条横线近似）
for i in range(160):
    a = int(38 * (1 - i / 160))
    draw.line([(0, i + 40), (SIZE, i + 40)], fill=(60, 110, 190, a))

# 指纹弧线：同心半圆弧
center = (SIZE // 2, SIZE // 2 + 40)
colors = [
    (59, 130, 246),
    (34, 211, 238),
    (99, 102, 241),
]
radii = [150, 112, 74, 38]
for idx, r in enumerate(radii):
    color = colors[idx % len(colors)]
    width = 16 if idx % 2 == 0 else 12
    bbox = [center[0] - r, center[1] - r, center[0] + r, center[1] + r]
    draw.arc(bbox, start=205, end=335, fill=color + (255,), width=width)

# 底部指纹脊线
for i, y in enumerate(range(center[1] + 20, center[1] + 118, 26)):
    inset = 40 + i * 12
    draw.arc(
        [inset, y - 60, SIZE - inset, y + 40],
        start=200,
        end=340,
        fill=(120, 180, 240, 210),
        width=10,
    )

out_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'build')
os.makedirs(out_dir, exist_ok=True)
png_path = os.path.join(out_dir, 'icon.png')
ico_path = os.path.join(out_dir, 'icon.ico')

img.save(png_path)
img.save(ico_path, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print('saved', png_path)
print('saved', ico_path, os.path.getsize(ico_path), 'bytes')
