# 语桥 ChatSpark — PWA App Icon Generator
import os
from PIL import Image, ImageDraw, ImageFilter

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ICONS_DIR = os.path.join(BASE_DIR, "icons")
os.makedirs(ICONS_DIR, exist_ok=True)


def create_gradient_bg(size: int) -> Image.Image:
    """Create a warm Apple System Pink to Coral-Rose vertical/diagonal gradient."""
    img = Image.new("RGBA", (size, size))
    pixels = img.load()
    # Top-left: #FF3B6B -> Bottom-right: #FF7A59 (warm, refined rose-coral)
    c1 = (255, 45, 85)
    c2 = (255, 110, 92)
    for y in range(size):
        ty = y / max(size - 1, 1)
        for x in range(size):
            tx = x / max(size - 1, 1)
            t = 0.65 * ty + 0.35 * tx
            r = int(c1[0] * (1 - t) + c2[0] * t)
            g = int(c1[1] * (1 - t) + c2[1] * t)
            b = int(c1[2] * (1 - t) + c2[2] * t)
            pixels[x, y] = (r, g, b, 255)
    return img


def draw_icon(size: int) -> Image.Image:
    """Draw interlocking speech bridge emblem at 4x supersampling for crisp edges."""
    scale = 4
    s = size * scale
    bg = create_gradient_bg(s)

    # Subtle top specular glow
    glow = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glow)
    gdraw.ellipse(
        [int(s * 0.12), int(-s * 0.25), int(s * 0.88), int(s * 0.55)],
        fill=(255, 255, 255, 58),
    )
    glow = glow.filter(ImageFilter.GaussianBlur(radius=int(s * 0.08)))
    bg = Image.alpha_composite(bg, glow)

    # Soft shadow layer for bubbles
    shadow = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    sdraw = ImageDraw.Draw(shadow)

    # Back bubble (top-right, translucent warm white)
    b2 = [int(s * 0.36), int(s * 0.20), int(s * 0.80), int(s * 0.58)]
    sdraw.rounded_rectangle(b2, radius=int(s * 0.13), fill=(180, 20, 50, 55))

    # Front bubble (bottom-left, crisp pure white)
    b1 = [int(s * 0.20), int(s * 0.38), int(s * 0.68), int(s * 0.78)]
    sdraw.rounded_rectangle(b1, radius=int(s * 0.14), fill=(180, 20, 50, 75))
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius=int(s * 0.025)))
    # Offset shadow down slightly
    shadow_shifted = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    shadow_shifted.paste(shadow, (0, int(s * 0.018)))
    bg = Image.alpha_composite(bg, shadow_shifted)

    # Crisp emblem layer
    fg = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    draw = ImageDraw.Draw(fg)

    # Back bubble + tail
    draw.rounded_rectangle(b2, radius=int(s * 0.13), fill=(255, 255, 255, 205))
    draw.polygon(
        [
            (int(s * 0.67), int(s * 0.55)),
            (int(s * 0.77), int(s * 0.62)),
            (int(s * 0.75), int(s * 0.51)),
        ],
        fill=(255, 255, 255, 205),
    )

    # Front bubble + tail
    draw.rounded_rectangle(b1, radius=int(s * 0.14), fill=(255, 255, 255, 250))
    draw.polygon(
        [
            (int(s * 0.27), int(s * 0.73)),
            (int(s * 0.21), int(s * 0.83)),
            (int(s * 0.36), int(s * 0.76)),
        ],
        fill=(255, 255, 255, 250),
    )

    # Three small rose dots inside front bubble (representing live conversation & branches)
    cy = int(s * 0.58)
    r_dot = int(s * 0.032)
    for cx in (int(s * 0.34), int(s * 0.44), int(s * 0.54)):
        draw.ellipse(
            [cx - r_dot, cy - r_dot, cx + r_dot, cy + r_dot],
            fill=(255, 55, 95, 235),
        )

    # Tiny spark / star accent at top-left of front bubble
    sx, sy = int(s * 0.26), int(s * 0.25)
    sr = int(s * 0.055)
    draw.polygon(
        [
            (sx, sy - sr),
            (sx + int(sr * 0.28), sy - int(sr * 0.28)),
            (sx + sr, sy),
            (sx + int(sr * 0.28), sy + int(sr * 0.28)),
            (sx, sy + sr),
            (sx - int(sr * 0.28), sy + int(sr * 0.28)),
            (sx - sr, sy),
            (sx - int(sr * 0.28), sy - int(sr * 0.28)),
        ],
        fill=(255, 255, 255, 235),
    )

    combined = Image.alpha_composite(bg, fg)
    return combined.resize((size, size), Image.Resampling.LANCZOS).convert("RGB")


def main():
    targets = [
        ("apple-touch-icon.png", 180),
        ("icon-192.png", 192),
        ("icon-512.png", 512),
    ]
    for filename, sz in targets:
        out_path = os.path.join(ICONS_DIR, filename)
        img = draw_icon(sz)
        img.save(out_path, format="PNG", optimize=True)
        print(f"Generated {out_path} ({sz}x{sz})")


if __name__ == "__main__":
    main()
