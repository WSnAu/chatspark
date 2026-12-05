# 语桥 ChatSpark — 温润纸墨朱砂印章风 PWA 图标生成器
import os
from PIL import Image, ImageDraw

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ICONS_DIR = os.path.join(BASE_DIR, "icons")
os.makedirs(ICONS_DIR, exist_ok=True)


def draw_seal_icon(size: int) -> Image.Image:
    """Warm rice-paper background with terracotta vermilion seal and minimal bridge arcs."""
    scale = 4
    s = size * scale

    paper = (245, 242, 235, 255)      # #F5F2EB 素宣纸
    vermilion = (184, 74, 57, 255)   # #B84A39 陶土朱砂
    ivory = (252, 251, 247, 255)     # #FCFBF7 暖象牙

    img = Image.new("RGBA", (s, s), paper)
    draw = ImageDraw.Draw(img)

    # Outer subtle ink hairline frame inside safe area
    pad_outer = int(s * 0.11)
    draw.rounded_rectangle(
        [pad_outer, pad_outer, s - pad_outer, s - pad_outer],
        radius=int(s * 0.18),
        outline=(30, 27, 24, 34),
        width=max(2, int(s * 0.008)),
    )

    # Center vermilion seal square with soft corners
    pad_seal = int(s * 0.19)
    draw.rounded_rectangle(
        [pad_seal, pad_seal, s - pad_seal, s - pad_seal],
        radius=int(s * 0.14),
        fill=vermilion,
    )

    # Minimal geometric bridge + two facing dialogue strokes inside the seal
    cx = s // 2
    cy = s // 2
    stroke = max(4, int(s * 0.044))

    # Arch bridge curve
    arch_box = [int(s * 0.31), int(s * 0.36), int(s * 0.69), int(s * 0.72)]
    draw.arc(arch_box, start=195, end=345, fill=ivory, width=stroke)

    # Two balanced ink-white nodes at both ends of the bridge
    r = int(s * 0.042)
    left_x, right_x = int(s * 0.33), int(s * 0.67)
    node_y = int(s * 0.56)
    draw.ellipse([left_x - r, node_y - r, left_x + r, node_y + r], fill=ivory)
    draw.ellipse([right_x - r, node_y - r, right_x + r, node_y + r], fill=ivory)

    # Subtle horizontal water line underneath
    line_y = int(s * 0.66)
    draw.rounded_rectangle(
        [int(s * 0.31), line_y, int(s * 0.69), line_y + max(3, int(s * 0.026))],
        radius=max(2, int(s * 0.013)),
        fill=(252, 251, 247, 210),
    )

    return img.resize((size, size), Image.Resampling.LANCZOS).convert("RGB")


def main():
    targets = [
        ("apple-touch-icon.png", 180),
        ("icon-192.png", 192),
        ("icon-512.png", 512),
    ]
    for filename, sz in targets:
        out_path = os.path.join(ICONS_DIR, filename)
        img = draw_seal_icon(sz)
        img.save(out_path, format="PNG", optimize=True)
        print(f"Generated {out_path} ({sz}x{sz})")


if __name__ == "__main__":
    main()
