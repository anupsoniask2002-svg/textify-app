import os
from pathlib import Path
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

# Replace EVERY default Capacitor blue-X splash.png with Textify's warm cream launch screen!
splash_files = list(Path(res_dir).rglob("splash.png"))
for sp in splash_files:
    try:
        with Image.open(sp) as old_im:
            w, h = old_im.size
    except Exception:
        w, h = 480, 800
    canvas = Image.new("RGBA", (w, h), (255, 251, 246, 255))
    logo_sz = max(72, int(min(w, h) * 0.28))
    logo = im.resize((logo_sz, logo_sz), Image.Resampling.LANCZOS)
    canvas.paste(logo, ((w - logo_sz) // 2, (h - logo_sz) // 2), logo)
    canvas.convert("RGB").save(sp, "PNG")

# Dedicated Android 12+ centered splash icon (288x288 transparent canvas with safe-zone logo)
s_icon = Image.new("RGBA", (288, 288), (0, 0, 0, 0))
inner_s = 168
logo_s = im.resize((inner_s, inner_s), Image.Resampling.LANCZOS)
s_icon.paste(logo_s, ((288 - inner_s) // 2, (288 - inner_s) // 2), logo_s)
os.makedirs(os.path.join(res_dir, "drawable"), exist_ok=True)
s_icon.save(os.path.join(res_dir, "drawable", "splash_logo_textify.png"), "PNG")

print(f"Generated Textify icons and replaced {len(splash_files)} Capacitor splash.png files.")
