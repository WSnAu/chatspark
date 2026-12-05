# 语桥 ChatSpark — 本地开发预览服务（完整镜像代理零泄露逻辑）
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
UNSAFE_NEWS_RE = re.compile(r"遇难|身亡|坠毁|爆炸|地震|战争|枪击|凶杀|贪污|落马|制裁|逮捕|起诉|火灾|车祸|暴毙|逝世|惨案|死亡|被查")
ENTERTAIN_BOOST_RE = re.compile(r"电影|剧|综艺|歌手|演唱会|音乐|热梗|美食|明星|票房|动画|游戏|网红|打卡|旅行|脱口秀|CP|甜|穿搭")
DOUYIN_LABEL_MAP = {1: "新", 2: "荐", 3: "热", 4: "爆"}


def format_hot_value(val) -> str:
    try:
        n = float(val)
    except (TypeError, ValueError):
        return ""
    if n <= 0:
        return ""
    if n >= 10000:
        return f"{n / 10000:.1f}".rstrip("0").rstrip(".") + "万"
    return str(int(round(n)))


def parse_amap_rectangle_center(rect):
    if not isinstance(rect, str) or ";" not in rect:
        return None
    parts = rect.split(";")
    try:
        p1 = [float(x) for x in parts[0].split(",")]
        p2 = [float(x) for x in parts[1].split(",")]
        if len(p1) == 2 and len(p2) == 2:
            return {"lon": round((p1[0] + p2[0]) / 2, 4), "lat": round((p1[1] + p2[1]) / 2, 4)}
    except Exception:
        pass
    return None


def fetch_entertainment_hotspots(city: str):
    collected = []
    seen = set()

    def push_items(items):
        for item in items:
            title = (item.get("title") or "").strip()
            if not title or UNSAFE_NEWS_RE.search(title):
                continue
            key = title.lower()
            if key not in seen:
                seen.add(key)
                collected.append(item)

    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Referer": "https://www.iesdouyin.com/",
    }
    try:
        r = requests.get("https://www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/", headers=headers, timeout=6)
        if r.ok:
            data = r.json()
            word_list = data.get("word_list") or data.get("data", {}).get("word_list") or []
            push_items([
                {
                    "title": (it.get("word") or "").strip(),
                    "hotValue": format_hot_value(it.get("hot_value")),
                    "tag": DOUYIN_LABEL_MAP.get(it.get("label"), ""),
                    "source": "抖音热榜",
                }
                for it in word_list
            ])
    except Exception:
        pass

    if len(collected) < 6:
        try:
            r2 = requests.get(
                "https://top.baidu.com/api/board?platform=wise&tab=entertainment",
                headers={"User-Agent": headers["User-Agent"], "Referer": "https://top.baidu.com/board?tab=entertainment"},
                timeout=6,
            )
            if r2.ok:
                cards = r2.json().get("data", {}).get("cards", [{}])[0].get("content", [])
                flat = []
                for entry in cards:
                    if isinstance(entry.get("content"), list):
                        flat.extend(entry["content"])
                    else:
                        flat.append(entry)
                push_items([
                    {
                        "title": (it.get("word") or it.get("query") or "").strip(),
                        "hotValue": format_hot_value(it.get("hotScore")),
                        "tag": "爆" if str(it.get("hotTag", "")) == "3" else ("热" if str(it.get("hotTag", "")) == "1" else "娱乐"),
                        "source": "娱乐热榜",
                    }
                    for it in flat
                ])
        except Exception:
            pass

    if len(collected) == 0 and city:
        try:
            q = quote(f"{city} 演唱会 OR 电影 OR 综艺 OR 音乐节 OR 美食 OR 展")
            rss_url = f"https://news.google.com/rss/search?q={q}&hl=zh-CN&gl=CN&ceid=CN:zh-Hans"
            resp = requests.get(rss_url, timeout=8, headers={"User-Agent": "ChatSpark-Bot/2.2"})
            root = ET.fromstring(resp.text)
            rss_items = []
            for item in root.findall("./channel/item")[:10]:
                title = re.sub(r"\s+-\s+[^-]+$", "", (item.findtext("title") or "").strip())
                source = (item.findtext("source") or "娱乐资讯").strip()
                if title:
                    rss_items.append({"title": title, "hotValue": "", "tag": "热讯", "source": source})
            push_items(rss_items)
        except Exception:
            pass

    scored = []
    for idx, item in enumerate(collected):
        is_city = bool(city and city in item["title"])
        is_ent = bool(ENTERTAIN_BOOST_RE.search(item["title"]) or item.get("source") == "娱乐热榜")
        item_copy = dict(item)
        item_copy["tag"] = "同城" if is_city else (item.get("tag") or ("娱乐" if is_ent else "热议"))
        scored.append(((200 if is_city else 0) + (100 if is_ent else 0) - idx, item_copy))
    scored.sort(key=lambda pair: pair[0], reverse=True)
    return [pair[1] for pair in scored[:10]]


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

        if request.method == "GET" and action == "regeo":
            lat = request.args.get("lat", "")
            lon = request.args.get("lon", "")
            if not lat or not lon:
                return jsonify({"city": "", "district": ""})
            amap_key = request.headers.get("X-Amap-Key") or os.environ.get("AMAP_WEB_KEY", "")
            if amap_key:
                try:
                    resp = requests.get(
                        "https://restapi.amap.com/v3/geocode/regeo",
                        params={"key": amap_key, "location": f"{lon},{lat}", "extensions": "base"},
                        timeout=6,
                    )
                    if resp.ok:
                        ac = resp.json().get("regeocode", {}).get("addressComponent", {})
                        raw_city = ac.get("province", "") if isinstance(ac.get("city"), list) else (ac.get("city") or ac.get("province") or "")
                        city = re.sub(r"市$", "", str(raw_city)).strip()
                        district = "" if isinstance(ac.get("district"), list) else str(ac.get("district") or "").strip()
                        if city:
                            return jsonify({"city": city, "district": district, "lat": float(lat), "lon": float(lon), "source": "高德逆地理定位"})
                except Exception:
                    pass
            try:
                resp = requests.get(
                    "https://api.bigdatacloud.net/data/reverse-geocode-client",
                    params={"latitude": lat, "longitude": lon, "localityLanguage": "zh"},
                    timeout=6,
                )
                if resp.ok:
                    d = resp.json()
                    city = re.sub(r"市$", "", str(d.get("city") or d.get("principalSubdivision") or "")).strip()
                    district = str(d.get("locality") or "").strip()
                    if city:
                        return jsonify({"city": city, "district": district, "lat": float(lat), "lon": float(lon), "source": "BigDataCloud 定位"})
            except Exception:
                pass
            return jsonify({"city": "", "district": "", "lat": float(lat), "lon": float(lon)})

        if request.method == "GET" and action == "ipgeo":
            amap_key = request.headers.get("X-Amap-Key") or os.environ.get("AMAP_WEB_KEY", "")
            if amap_key:
                try:
                    resp = requests.get("https://restapi.amap.com/v3/ip", params={"key": amap_key}, timeout=6)
                    if resp.ok:
                        d = resp.json()
                        if d.get("status") == "1" and isinstance(d.get("city"), str) and d.get("city"):
                            center = parse_amap_rectangle_center(d.get("rectangle"))
                            return jsonify({
                                "city": re.sub(r"市$", "", d["city"]).strip(),
                                "district": "",
                                "lat": center["lat"] if center else None,
                                "lon": center["lon"] if center else None,
                                "source": "高德 IP 定位",
                            })
                except Exception:
                    pass
            return jsonify({"city": "", "district": "", "lat": None, "lon": None})

        if request.method == "GET" and action == "weather":
            lat = request.args.get("lat", "")
            lon = request.args.get("lon", "")
            if not lat or not lon:
                return jsonify({"error": "缺少经纬度参数"}), 400
            params = {
                "latitude": lat,
                "longitude": lon,
                "current": "temperature_2m,apparent_temperature,weather_code,wind_speed_10m",
                "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
                "timezone": "Asia/Shanghai",
                "forecast_days": 4,
            }
            for extra in [{"models": "cma_grapes_global"}, {}]:
                try:
                    resp = requests.get("https://api.open-meteo.com/v1/forecast", params={**params, **extra}, timeout=8)
                    if resp.ok:
                        data = resp.json()
                        if data.get("current") and data.get("daily"):
                            return jsonify(data)
                except Exception:
                    pass
            return jsonify({"error": "天气接口暂不可用"}), 502

        if request.method == "GET" and action == "news":
            city = (request.args.get("city") or "").strip()
            return jsonify({"items": fetch_entertainment_hotspots(city)})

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
