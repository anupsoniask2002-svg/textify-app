import os
from PIL import Image, ImageDraw

im = Image.open("/tmp/textify-512.png").convert("RGBA")
res_dir = "android/app/src/main/res"

for folder, sz in {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}.items():
    d = os.path.join(res_dir, folder)
    os.makedirs(d, exist_ok=True)
    base = Image.new("RGBA", (sz, sz), (255, 251, 246, 255))
    resized = im.resize((sz, sz), Image.Resampling.LANCZOS)
    base.paste(resized, (0, 0), resized)
    base.convert("RGB").save(os.path.join(d, "ic_launcher.png"), "PNG")

    mask = Image.new("L", (sz, sz), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, sz - 1, sz - 1), fill=255)
    rnd = Image.new("RGBA", (sz, sz), (255, 251, 246, 255))
    rnd.paste(base, (0, 0), mask)
    rnd.save(os.path.join(d, "ic_launcher_round.png"), "PNG")

for folder, sz in {
    "mipmap-mdpi": 108,
    "mipmap-hdpi": 162,
    "mipmap-xhdpi": 216,
    "mipmap-xxhdpi": 324,
    "mipmap-xxxhdpi": 432,
}.items():
    d = os.path.join(res_dir, folder)
    os.makedirs(d, exist_ok=True)
    fg = Image.new("RGBA", (sz, sz), (255, 251, 246, 255))
    inner = int(sz * 0.68)
    resized = im.resize((inner, inner), Image.Resampling.LANCZOS)
    off = (sz - inner) // 2
    fg.paste(resized, (off, off), resized)
    fg.save(os.path.join(d, "ic_launcher_foreground.png"), "PNG")

print("Generated Textify Android launcher icons cleanly.")
