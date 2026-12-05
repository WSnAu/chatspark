# 语桥 ChatSpark — 自动化冒烟验证脚本（PWA 结构、Apple Design 规范、零泄露网关安全测试）
import json
import os
import re
import sys
from unittest.mock import MagicMock, patch
from PIL import Image

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT_DIR, ".code"))

import dev_server  # noqa: E402


def assert_files_and_icons():
    required_files = [
        "index.html",
        "manifest.webmanifest",
        "sw.js",
        ".nojekyll",
        ".env.example",
        ".gitignore",
        "README.md",
        "vercel.json",
        "api/proxy.js",
        "worker/cloudflare-worker.js",
        ".github/workflows/deploy-pages.yml",
        "css/apple-design.css",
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
    with open(os.path.join(ROOT_DIR, "vercel.json"), "r", encoding="utf-8") as fh:
        json.load(fh)
    print("[PASS] Required files, PNG icon dimensions, manifest & vercel.json")


def assert_apple_design_skill_audit():
    with open(os.path.join(ROOT_DIR, "index.html"), "r", encoding="utf-8") as fh:
        html = fh.read()
    for token in ("viewport-fit=cover", "apple-mobile-web-app-capable", "apple-touch-icon", "manifest.webmanifest"):
        assert token in html, f"index.html missing iOS PWA meta/link: {token}"

    with open(os.path.join(ROOT_DIR, "css/apple-design.css"), "r", encoding="utf-8") as fh:
        css = fh.read()
    for token in (
        "env(safe-area-inset-bottom",
        "env(safe-area-inset-top",
        "prefers-color-scheme: dark",
        "prefers-reduced-transparency: reduce",
        "prefers-reduced-motion: reduce",
        "min-height: 44px",
        "backdrop-filter:",
        "--text-body: 17px",
    ):
        assert token in css, f"apple-design.css missing Apple Design Skill token: {token}"
    print("[PASS] Apple Design Skill UI & iOS PWA static audit")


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


def assert_zero_leak_proxy_behavior():
    mock_secret = "sk-test-super-secret-do-not-leak-9999"
    mock_code = "ajin-secret-2026"
    with patch.dict(
        os.environ,
        {
            "DEEPSEEK_API_KEY": mock_secret,
            "APP_ACCESS_CODE": mock_code,
            "DEFAULT_MODEL": "deepseek-chat",
        },
        clear=False,
    ):
        app = dev_server.create_app()
        client = app.test_client()

        # 1. Index HTML loads cleanly
        r_idx = client.get("/")
        assert r_idx.status_code == 200
        assert "语桥" in r_idx.get_data(as_text=True)

        # 2. Status endpoint reports capability booleans and NEVER leaks the secret
        r_status = client.get("/api/proxy?action=status")
        assert r_status.status_code == 200
        status_text = r_status.get_data(as_text=True)
        assert mock_secret not in status_text
        assert mock_code not in status_text
        status_json = r_status.get_json()
        assert status_json["serverKeyConfigured"] is True
        assert status_json["accessCodeRequired"] is True

        # 3. Missing or wrong access code -> 401
        r_no_code = client.post("/api/proxy", json={"messages": [{"role": "user", "content": "hi"}]})
        assert r_no_code.status_code == 401
        r_bad_code = client.post(
            "/api/proxy",
            headers={"X-Access-Code": "wrong-code"},
            json={"messages": [{"role": "user", "content": "hi"}]},
        )
        assert r_bad_code.status_code == 401

        # 4. Disallowed target domain -> 403
        r_evil = client.post(
            "/api/proxy",
            headers={"X-Access-Code": mock_code},
            json={"targetUrl": "https://evil.example.com/steal", "messages": []},
        )
        assert r_evil.status_code == 403

        # 5. Valid access code & allowlisted DeepSeek -> injects secret server-side
        fake_resp = MagicMock()
        fake_resp.status_code = 200
        fake_resp.content = json.dumps({"choices": [{"message": {"content": "连接正常"}}]}).encode("utf-8")

        with patch("dev_server.requests.post", return_value=fake_resp) as mocked_post:
            r_ok = client.post(
                "/api/proxy",
                headers={"X-Access-Code": mock_code},
                json={
                    "targetUrl": "https://api.deepseek.com/chat/completions",
                    "model": "deepseek-chat",
                    "messages": [{"role": "user", "content": "test"}],
                },
            )
            assert r_ok.status_code == 200
            assert r_ok.get_json()["choices"][0]["message"]["content"] == "连接正常"
            called_headers = mocked_post.call_args.kwargs["headers"]
            assert called_headers["Authorization"] == f"Bearer {mock_secret}"

    print("[PASS] Zero-leak security proxy: 401 gate, 403 allowlist, server-side key injection")


def main():
    assert_files_and_icons()
    assert_apple_design_skill_audit()
    assert_es_modules_and_syntax()
    assert_zero_leak_proxy_behavior()
    print("ALL SMOKE CHECKS PASSED.")


if __name__ == "__main__":
    main()
