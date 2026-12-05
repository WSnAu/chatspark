# 语桥 ChatSpark — 本地开发预览服务（完整镜像 Vercel /api/proxy 零泄露逻辑）
import os
import re
import socket
import xml.etree.ElementTree as ET
from urllib.parse import quote, urlparse
import requests
from flask import Flask, Response, jsonify, request, send_from_directory

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ALLOWED_LLM_HOSTS = {
    "api.deepseek.com",
    "api.siliconflow.cn",
    "dashscope.aliyuncs.com",
    "openrouter.ai",
    "api.openai.com",
    "generativelanguage.googleapis.com",
    "api.moonshot.cn",
    "open.bigmodel.cn",
}


def load_env_local():
    """Load key=value pairs from .env.local into os.environ without overwriting existing vars."""
    env_path = os.path.join(ROOT_DIR, ".env.local")
    if not os.path.isfile(env_path):
        return
    with open(env_path, "r", encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            k = k.strip()
            v = v.strip().strip('"').strip("'")
            if k and k not in os.environ:
                os.environ[k] = v


def get_lan_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


def create_app() -> Flask:
    load_env_local()
    app = Flask(__name__, static_folder=ROOT_DIR, static_url_path="")

    @app.route("/")
    def index():
        return send_from_directory(ROOT_DIR, "index.html")

    @app.route("/api/proxy", methods=["GET", "POST", "OPTIONS"])
    def proxy():
        if request.method == "OPTIONS":
            return ("", 204)

        action = request.args.get("action", "")

        if request.method == "GET" and action == "status":
            return jsonify(
                {
                    "proxyAvailable": True,
                    "serverKeyConfigured": bool(os.environ.get("DEEPSEEK_API_KEY")),
                    "accessCodeRequired": bool(os.environ.get("APP_ACCESS_CODE")),
                    "amapConfigured": bool(os.environ.get("AMAP_WEB_KEY")),
                    "defaultModel": os.environ.get("DEFAULT_MODEL") or "deepseek-chat",
                }
            )

        expected_code = os.environ.get("APP_ACCESS_CODE", "")
        if expected_code:
            provided = request.headers.get("X-Access-Code", "")
            if provided != expected_code:
                return jsonify({"error": "私人访问口令无效或未填写（401）"}), 401

        if request.method == "GET" and action == "news":
            city = (request.args.get("city") or "").strip()
            if not city:
                return jsonify({"items": []})
            try:
                q = quote(f"{city} 美食 OR 展览 OR 活动 OR 新鲜事")
                rss_url = f"https://news.google.com/rss/search?q={q}&hl=zh-CN&gl=CN&ceid=CN:zh-Hans"
                resp = requests.get(rss_url, timeout=8, headers={"User-Agent": "ChatSpark-Bot/2.0"})
                root = ET.fromstring(resp.text)
                items = []
                for item in root.findall("./channel/item")[:6]:
                    title = (item.findtext("title") or "").strip()
                    title = re.sub(r"\s+-\s+[^-]+$", "", title)
                    pub_date = (item.findtext("pubDate") or "").strip()
                    source = (item.findtext("source") or "同城资讯").strip()
                    if title:
                        items.append({"title": title, "pubDate": pub_date, "source": source})
                return jsonify({"items": items})
            except Exception:
                return jsonify({"items": []})

        if request.method == "GET" and action == "amap":
            amap_key = request.headers.get("X-Amap-Key") or os.environ.get("AMAP_WEB_KEY", "")
            if not amap_key:
                return jsonify({"places": []})
            lat = request.args.get("lat", "")
            lon = request.args.get("lon", "")
            keywords = request.args.get("keywords", "美食|咖啡馆")
            try:
                resp = requests.get(
                    "https://restapi.amap.com/v3/place/around",
                    params={
                        "key": amap_key,
                        "location": f"{lon},{lat}",
                        "keywords": keywords,
                        "radius": 4000,
                        "offset": 12,
                        "extensions": "base",
                    },
                    timeout=7,
                )
                data = resp.json()
                places = [
                    {
                        "name": p.get("name", ""),
                        "category": (p.get("type", "").split(";")[1] if ";" in p.get("type", "") else "精选去处"),
                        "address": p.get("address", ""),
                    }
                    for p in data.get("pois", [])
                    if p.get("name")
                ]
                return jsonify({"places": places})
            except Exception:
                return jsonify({"places": []})

        if request.method != "POST":
            return jsonify({"error": "Method not allowed"}), 405

        body = request.get_json(silent=True) or {}
        target_url = body.get("targetUrl") or "https://api.deepseek.com/chat/completions"
        parsed = urlparse(target_url)
        if parsed.scheme != "https" or parsed.hostname not in ALLOWED_LLM_HOSTS:
            return jsonify({"error": f"目标域名未在安全白名单内: {parsed.hostname}"}), 403

        auth_header = request.headers.get("Authorization", "")
        server_key = os.environ.get("DEEPSEEK_API_KEY", "")
        if not auth_header and server_key and parsed.hostname == "api.deepseek.com":
            auth_header = f"Bearer {server_key}"
        if not auth_header:
            return jsonify({"error": "未检测到有效 API Key（服务端未配置且请求未携带）"}), 401

        forward_payload = {k: v for k, v in body.items() if k != "targetUrl"}
        try:
            upstream = requests.post(
                target_url,
                headers={"Content-Type": "application/json", "Authorization": auth_header},
                json=forward_payload,
                timeout=45,
            )
            return Response(upstream.content, status=upstream.status_code, content_type="application/json; charset=utf-8")
        except Exception as exc:
            return jsonify({"error": f"上游模型服务连接失败: {exc}"}), 502

    return app


if __name__ == "__main__":
    app = create_app()
    lan = get_lan_ip()
    port = int(os.environ.get("PORT", "8080"))
    print("=" * 56)
    print("语桥 ChatSpark 本地预览服务已启动（支持零泄露 .env.local）")
    print(f"电脑访问: http://127.0.0.1:{port}")
    print(f"iPhone 局域网访问: http://{lan}:{port}")
    print("=" * 56)
    app.run(host="0.0.0.0", port=port, debug=False)
