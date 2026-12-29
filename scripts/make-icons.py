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
    resized = im.copy()
    resized.thumbnail((inner, inner), Image.Resampling.LANCZOS)
    fg.paste(resized, ((sz - resized.width) // 2, (sz - resized.height) // 2), resized)
    fg.save(os.path.join(d, "ic_launcher_foreground.png"), "PNG")

# Replace EVERY default Capacitor splash.png with PURE SOLID CREAM (#FFFBF6).
# The centered, unstretched Textify logo is rendered by res/drawable/splash_layer.xml
# (using fixed dp dimensions + gravity="center") so it is NEVER squeezed on any aspect ratio!
splash_files = list(Path(res_dir).rglob("splash.png"))
for sp in splash_files:
    canvas = Image.new("RGB", (64, 64), (255, 251, 246))
    canvas.save(sp, "PNG")

# Dedicated Android 12+ & layer-list splash icon (288x288 transparent canvas, strict aspect ratio)
s_icon = Image.new("RGBA", (288, 288), (0, 0, 0, 0))
inner_s = 168
logo_s = im.copy()
logo_s.thumbnail((inner_s, inner_s), Image.Resampling.LANCZOS)
s_icon.paste(logo_s, ((288 - logo_s.width) // 2, (288 - logo_s.height) // 2), logo_s)
os.makedirs(os.path.join(res_dir, "drawable"), exist_ok=True)
s_icon.save(os.path.join(res_dir, "drawable", "splash_logo_textify.png"), "PNG")

print(
    f"Generated Textify icons (aspect={im.size}), solid-cream {len(splash_files)} splash.png fallbacks, and splash_logo_textify.png ({logo_s.size})."
)
