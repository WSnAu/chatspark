# 语桥 ChatSpark — 抖音热榜与同城热点抓取清洗脚本（纯 Python 标准库，零外部依赖）
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUTPUT_PATH = os.path.join(ROOT_DIR, "data", "douyin-hot.json")

UNSAFE_NEWS_RE = re.compile(
    r"遇难|身亡|坠毁|爆炸|地震|战争|枪击|凶杀|贪污|落马|制裁|逮捕|起诉|火灾|车祸|暴毙|逝世|惨案|死亡|被查|自杀|溺亡|失联"
)
LIFE_BOOST_RE = re.compile(
    r"美食|夜市|小吃|咖啡|奶茶|火锅|烧烤|探店|天气|降温|升温|下雨|日落|晚霞|樱花|赏花|公园|散步|展|博物馆|电影|剧|综艺|歌手|演唱会|音乐节|热梗|打卡|旅行|周末|市集|猫|狗|宠物|甜品|穿搭|赣南|脐橙|烫皮|鱼丝|郁孤台|江南宋城"
)

DOUYIN_LABEL_MAP = {1: "新", 2: "荐", 3: "热", 4: "爆"}

CITY_KEYWORDS = {
    "赣州": ["赣州", "赣南", "章贡", "南康", "于都", "瑞金", "赣县", "信丰", "大余", "龙南", "江西"],
    "南昌": ["南昌", "滕王阁", "江西"],
    "九江": ["九江", "庐山"],
    "吉安": ["吉安", "井冈山"],
    "杭州": ["杭州", "西湖", "余杭", "萧山"],
    "上海": ["上海", "魔都", "外滩", "静安", "徐汇"],
    "北京": ["北京", "朝阳", "海淀", "三里屯"],
    "广州": ["广州", "天河", "珠江", "粤语", "早茶"],
    "深圳": ["深圳", "南山", "福田", "大梅沙"],
    "成都": ["成都", "锦江", "春熙路", "火锅"],
    "重庆": ["重庆", "渝中", "洪崖洞", "山城"],
    "武汉": ["武汉", "武昌", "汉口", "东湖", "樱花"],
    "长沙": ["长沙", "岳麓", "五一广场", "茶颜"],
    "南京": ["南京", "夫子庙", "玄武湖"],
    "苏州": ["苏州", "姑苏", "平江路"],
    "厦门": ["厦门", "鼓浪屿", "思明"],
    "西安": ["西安", "大唐不夜城", "长安"],
}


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


def normalize_douyin_items(raw_items, default_source="抖音热榜"):
    """Clean, deduplicate, safety-filter, and normalize hotspot records."""
    cleaned = []
    seen = set()
    for idx, item in enumerate(raw_items or []):
        if not isinstance(item, dict):
            continue
        title = str(
            item.get("title")
            or item.get("word")
            or item.get("sentence")
            or item.get("query")
            or item.get("Title")
            or ""
        ).strip()
        if not title or len(title) < 2 or UNSAFE_NEWS_RE.search(title):
            continue
        key = title.lower()
        if key in seen:
            continue
        seen.add(key)

        label_raw = item.get("label")
        tag = str(item.get("tag") or "").strip()
        if not tag and isinstance(label_raw, int):
            tag = DOUYIN_LABEL_MAP.get(label_raw, "")
        if not tag and LIFE_BOOST_RE.search(title):
            tag = "生活"

        hot_val = item.get("hotValue")
        if hot_val is None:
            hot_val = format_hot_value(item.get("hot_value") or item.get("hot") or item.get("hotScore") or item.get("HotValue"))
        else:
            hot_val = str(hot_val)

        source = str(item.get("source") or default_source).strip()
        search_url = f"https://www.douyin.com/search/{urllib.parse.quote(title)}"
        cleaned.append(
            {
                "title": title,
                "hotValue": hot_val,
                "tag": tag,
                "source": source,
                "url": str(item.get("url") or search_url),
                "_order": idx,
            }
        )

    # Boost light, chat-friendly lifestyle & entertainment hotspots while keeping rank order meaningful
    cleaned.sort(key=lambda x: (1 if LIFE_BOOST_RE.search(x["title"]) else 0, -x["_order"]), reverse=True)
    for item in cleaned:
        item.pop("_order", None)
    return cleaned


def classify_hotspots_by_city(items, focus_city="赣州"):
    """Group cleaned hotspots into city-specific buckets and national list."""
    cities = {city: [] for city in CITY_KEYWORDS}
    for item in items:
        title = item["title"]
        for city, kws in CITY_KEYWORDS.items():
            if any(kw in title for kw in kws):
                cities[city].append({**item, "tag": "同城"})

    # Keep non-empty city buckets plus focus_city always present
    compact_cities = {}
    for city, bucket in cities.items():
        if bucket or city == focus_city:
            compact_cities[city] = bucket[:8]

    national = items[:18]
    return {
        "focusCity": focus_city,
        "cities": compact_cities,
        "national": national,
    }


def _http_get_json(url, headers=None, timeout=8):
    req = urllib.request.Request(url, headers=headers or {})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8", errors="replace")
        return json.loads(raw)


def fetch_douyin_sources():
    collected = []
    source_used = ""
    ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

    # Source 1: Douyin iesdouyin hotsearch billboard
    try:
        data = _http_get_json(
            "https://www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/",
            headers={"User-Agent": ua, "Referer": "https://www.iesdouyin.com/", "Accept": "application/json"},
        )
        word_list = data.get("word_list") or (data.get("data") or {}).get("word_list") or []
        if word_list:
            collected.extend(normalize_douyin_items(word_list, "抖音热榜"))
            source_used = "抖音热榜"
    except (urllib.error.URLError, TimeoutError, ValueError, OSError):
        pass

    # Source 2: Douyin web hot search list
    if len(collected) < 8:
        try:
            data = _http_get_json(
                "https://www.douyin.com/aweme/v1/web/hot/search/list/?device_platform=webapp&aid=6383&channel=channel_pc_web&detail_list=1",
                headers={"User-Agent": ua, "Referer": "https://www.douyin.com/", "Accept": "application/json"},
            )
            word_list = (data.get("data") or {}).get("word_list") or []
            if word_list:
                collected.extend(normalize_douyin_items(word_list, "抖音热榜"))
                source_used = source_used or "抖音热榜"
        except (urllib.error.URLError, TimeoutError, ValueError, OSError):
            pass

    # Source 3: Open Douyin hotlist aggregator fallback
    if len(collected) < 8:
        try:
            data = _http_get_json("https://uapis.cn/api/hot/douyin", headers={"User-Agent": ua})
            rows = data.get("data") or data.get("list") or []
            if isinstance(rows, list) and rows:
                collected.extend(normalize_douyin_items(rows, "抖音热点聚合"))
                source_used = source_used or "抖音热点聚合"
        except (urllib.error.URLError, TimeoutError, ValueError, OSError):
            pass

    # Source 4: Toutiao hot board (ByteDance sibling feed) as last-resort live backup
    if len(collected) < 6:
        try:
            data = _http_get_json(
                "https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc",
                headers={"User-Agent": ua},
            )
            rows = data.get("data") or []
            if rows:
                collected.extend(normalize_douyin_items(rows, "头条热榜"))
                source_used = source_used or "抖音/字节热榜"
        except (urllib.error.URLError, TimeoutError, ValueError, OSError):
            pass

    # Re-deduplicate merged results cleanly
    merged = normalize_douyin_items(collected, source_used or "抖音热榜")
    return merged, (source_used or "抖音热榜")


def main():
    os.makedirs(os.path.dirname(OUTPUT_PATH), exist_ok=True)
    items, source_used = fetch_douyin_sources()
    if not items:
        if os.path.isfile(OUTPUT_PATH):
            print("All live Douyin sources unavailable right now; keeping existing data/douyin-hot.json intact.")
            return
        items = []

    classified = classify_hotspots_by_city(items, focus_city="赣州")
    tz_cn = timezone(timedelta(hours=8))
    now_iso = datetime.now(tz_cn).isoformat(timespec="minutes")

    payload = {
        "updatedAt": now_iso,
        "source": source_used,
        "focusCity": classified["focusCity"],
        "cities": classified["cities"],
        "national": classified["national"],
    }

    with open(OUTPUT_PATH, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=2)
    print(f"Saved {len(classified['national'])} national hotspots to {OUTPUT_PATH} (source: {source_used})")


if __name__ == "__main__":
    main()
