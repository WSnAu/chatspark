# 语桥 ChatSpark — 自动化冒烟验证脚本（市级热榜、双城位置、资料变更追踪、去 AI 味 UI）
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
        "btn-pick-my-city",
        "btn-pick-partner-city",
        "city-board-heading",
    ):
        assert token in html, f"index.html missing token: {token}"

    assert 'href="/' not in html and 'src="/' not in html, "index.html contains root-absolute asset paths"
    # Confirm old AI-style explanatory labels and national hotlist tabs were removed
    for removed in ("data-hot-tab", "私人备忘与记忆小事", "气候 · 抖音本地热点 · 真实去处", "每日定时同步 · 可选用融入开场"):
        assert removed not in html, f"index.html still contains removed AI-style clutter: {removed}"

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
        "overflow-x: auto",
        "touch-action: pan-x pan-y",
        ".paper-textarea.auto-grow",
        "--font-serif:",
        "#F5F2EB",
        "#B84A39",
    ):
        assert token in css, f"editorial.css missing design/scroll token: {token}"

    for rel in ("js/storage.js", "js/local-intel.js", "js/prompts.js", "js/llm.js", "js/app.js"):
        with open(os.path.join(ROOT_DIR, rel), "r", encoding="utf-8") as fh:
            content = fh.read()
        assert "/api/proxy" not in content, f"{rel} still references /api/proxy"
        assert "restapi.amap.com" not in content, f"{rel} still references restapi.amap.com"
        assert not emoji_re.search(content), f"{rel} still contains decorative emoji"

    with open(os.path.join(ROOT_DIR, "js/storage.js"), "r", encoding="utf-8") as fh:
        storage_js = fh.read()
    for sym in ("diffMyProfile", "diffPartnerProfile", "recordChangeLog"):
        assert f"export function {sym}" in storage_js, f"js/storage.js missing export {sym}"

    print("[PASS] Editorial UI audit, input scroll/auto-grow CSS, dual-city & changelog checks")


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
    assert "national" not in snapshot, "data/douyin-hot.json should not contain national search leaderboard"
    assert isinstance(snapshot.get("cities", {}).get("赣州"), list) and len(snapshot["cities"]["赣州"]) >= 1

    cleaned_title = fetch_douyin_hot.clean_city_headline("#超话# 赣州江南宋城夜游 @某用户 - 凤凰网江西")
    assert "#" not in cleaned_title and "@" not in cleaned_title and "凤凰网" not in cleaned_title
    assert "赣州江南宋城夜游" in cleaned_title

    sample_raw = [
        {"title": "赣州章贡区夜市美食打卡 - 某媒体"},
        {"title": "某地发生严重车祸多人遇难"},
        {"title": "赣州章贡区夜市美食打卡 - 某媒体"},
        {"title": "市委书记主持召开工作会议"},
    ]
    cleaned = fetch_douyin_hot.normalize_city_items(sample_raw, "赣州")
    assert len(cleaned) == 1, f"Expected 1 cleaned city item, got {cleaned}"
    assert cleaned[0]["tag"] == "市榜"

    dy_matched = fetch_douyin_hot.filter_douyin_for_city(
        [{"word": "冷都女妆容"}, {"word": "赣南脐橙采摘季来了"}],
        "赣州",
    )
    assert len(dy_matched) == 1 and "赣南脐橙" in dy_matched[0]["title"]
    print("[PASS] City-level billboard schema, headline cleaner & safety filter")


def main():
    assert_third_party_removed()
    assert_files_and_icons()
    assert_editorial_ui_and_pwa_audit()
    assert_es_modules_and_syntax()
    assert_douyin_hotspot_pipeline()
    print("ALL SMOKE CHECKS PASSED.")


if __name__ == "__main__":
    main()
