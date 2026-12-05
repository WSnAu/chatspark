# 语桥 ChatSpark — 自动化冒烟验证脚本（纯 GitHub Pages、去 AI 味 UI、抖音热点清洗单测）
import json
import os
import re
import sys
from PIL import Image

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT_DIR, ".code"))

import fetch_douyin_hot  # noqa: E402


def assert_third_party_removed():
    forbidden_paths = [
        "api/proxy.js",
        "api",
        "vercel.json",
        "functions/api/proxy.js",
        "functions",
        "worker/cloudflare-worker.js",
        "worker",
        "wrangler.jsonc",
        "_headers",
        ".assetsignore",
        ".env.example",
        "css/apple-design.css",
    ]
    for rel in forbidden_paths:
        path = os.path.join(ROOT_DIR, rel)
        assert not os.path.exists(path), f"Third-party/legacy artifact still exists: {rel}"
    print("[PASS] Zero third-party hosting / proxy / legacy CSS files remain")


def assert_files_and_icons():
    required_files = [
        "index.html",
        "manifest.webmanifest",
        "sw.js",
        ".nojekyll",
        ".gitignore",
        "README.md",
        ".github/workflows/deploy-pages.yml",
        ".github/workflows/update-douyin-hot.yml",
        ".code/fetch_douyin_hot.py",
        "data/douyin-hot.json",
        "css/editorial.css",
        "js/storage.js",
        "js/local-intel.js",
        "js/prompts.js",
        "js/llm.js",
        "js/app.js",
        "icons/apple-touch-icon.png",
        "icons/icon-192.png",
        "icons/icon-512.png",
    ]
    for rel in required_files:
        path = os.path.join(ROOT_DIR, rel)
        assert os.path.isfile(path), f"Missing required file: {rel}"

    expected_sizes = {
        "icons/apple-touch-icon.png": (180, 180),
        "icons/icon-192.png": (192, 192),
        "icons/icon-512.png": (512, 512),
    }
    for rel, sz in expected_sizes.items():
        with Image.open(os.path.join(ROOT_DIR, rel)) as img:
            assert img.size == sz, f"Icon {rel} size {img.size} != {sz}"

    with open(os.path.join(ROOT_DIR, "manifest.webmanifest"), "r", encoding="utf-8") as fh:
        manifest = json.load(fh)
        assert manifest["display"] == "standalone"
        assert manifest["background_color"] == "#F5F2EB"
        assert manifest["start_url"] == "./"

    print("[PASS] Required files, PNG icon dimensions, and standalone manifest")


def assert_editorial_ui_and_pwa_audit():
    with open(os.path.join(ROOT_DIR, "index.html"), "r", encoding="utf-8") as fh:
        html = fh.read()
    for token in (
        "viewport-fit=cover",
        "apple-mobile-web-app-capable",
        "apple-touch-icon",
        "manifest.webmanifest",
        "./css/editorial.css",
        "./js/app.js",
    ):
        assert token in html, f"index.html missing token: {token}"

    # No root-absolute paths that would break on github.io/<repo>/
    assert 'href="/' not in html and 'src="/' not in html, "index.html contains root-absolute asset paths"

    # Zero decorative emojis in UI markup
    emoji_re = re.compile(r"[\U0001F300-\U0001FAFF]")
    assert not emoji_re.search(html), "index.html still contains decorative emoji"

    with open(os.path.join(ROOT_DIR, "css/editorial.css"), "r", encoding="utf-8") as fh:
        css = fh.read()
    for token in (
        "env(safe-area-inset-bottom",
        "env(safe-area-inset-top",
        "prefers-color-scheme: dark",
        "prefers-reduced-motion: reduce",
        "min-height: 44px",
        "--font-serif:",
        "#F5F2EB",
        "#B84A39",
    ):
        assert token in css, f"editorial.css missing design token: {token}"

    # Verify zero leftover proxy/amap references in frontend JS
    for rel in ("js/storage.js", "js/local-intel.js", "js/prompts.js", "js/llm.js", "js/app.js"):
        with open(os.path.join(ROOT_DIR, rel), "r", encoding="utf-8") as fh:
            content = fh.read()
        assert "/api/proxy" not in content, f"{rel} still references /api/proxy"
        assert "restapi.amap.com" not in content, f"{rel} still references restapi.amap.com"
        assert not emoji_re.search(content), f"{rel} still contains decorative emoji"

    print("[PASS] Editorial UI audit, GitHub Pages relative paths, and zero-proxy JS checks")


def assert_es_modules_and_syntax():
    js_files = ["js/storage.js", "js/local-intel.js", "js/prompts.js", "js/llm.js", "js/app.js"]
    exports_map = {}
    for rel in js_files:
        with open(os.path.join(ROOT_DIR, rel), "r", encoding="utf-8") as fh:
            code = fh.read()
        names = set(re.findall(r"export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_]+)", code))
        exports_map[rel] = names

    for rel in js_files:
        with open(os.path.join(ROOT_DIR, rel), "r", encoding="utf-8") as fh:
            code = fh.read()
        for imp_block, target in re.findall(r"import\s*\{([^}]+)\}\s*from\s*['\"](\.[^'\"]+)['\"]", code):
            target_rel = os.path.normpath(os.path.join(os.path.dirname(rel), target)).replace("\\", "/")
            assert target_rel in exports_map, f"{rel} imports unknown module {target_rel}"
            for sym in [s.strip() for s in imp_block.split(",") if s.strip()]:
                assert sym in exports_map[target_rel], f"{rel} imports missing symbol {sym} from {target_rel}"
    print("[PASS] ES module import/export graph integrity")


def assert_douyin_hotspot_pipeline():
    with open(os.path.join(ROOT_DIR, "data/douyin-hot.json"), "r", encoding="utf-8") as fh:
        snapshot = json.load(fh)
    assert snapshot.get("focusCity") == "赣州"
    assert isinstance(snapshot.get("national"), list) and len(snapshot["national"]) >= 3
    assert isinstance(snapshot.get("cities", {}).get("赣州"), list) and len(snapshot["cities"]["赣州"]) >= 1

    # Unit test normalization, unsafe filtering & Ganzhou local classification
    sample_raw = [
        {"word": "赣州章贡区夜市美食打卡", "hot_value": 520000, "label": 3},
        {"word": "某地发生严重车祸多人遇难", "hot_value": 999999, "label": 4},
        {"word": "赣州章贡区夜市美食打卡", "hot_value": 520000, "label": 3},  # duplicate
        {"word": "周末去公园散步晒太阳", "hot_value": 180000, "label": 1},
    ]
    cleaned = fetch_douyin_hot.normalize_douyin_items(sample_raw)
    titles = [x["title"] for x in cleaned]
    assert len(titles) == 2, f"Expected 2 cleaned items, got {titles}"
    assert all("遇难" not in t for t in titles)

    classified = fetch_douyin_hot.classify_hotspots_by_city(cleaned, focus_city="赣州")
    assert len(classified["cities"]["赣州"]) == 1
    assert classified["cities"]["赣州"][0]["tag"] == "同城"
    print("[PASS] Douyin hotspot JSON schema, safety filter & Ganzhou city classifier")


def main():
    assert_third_party_removed()
    assert_files_and_icons()
    assert_editorial_ui_and_pwa_audit()
    assert_es_modules_and_syntax()
    assert_douyin_hotspot_pipeline()
    print("ALL SMOKE CHECKS PASSED.")


if __name__ == "__main__":
    main()
