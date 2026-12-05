# 语桥 ChatSpark — 市级本地热点抓取脚本（严格按「XX市榜」归类，零外部依赖）
import concurrent.futures
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUTPUT_PATH = os.path.join(ROOT_DIR, "data", "douyin-hot.json")

UNSAFE_NEWS_RE = re.compile(
    r"遇难|身亡|坠毁|爆炸|地震|战争|枪击|凶杀|贪污|落马|制裁|逮捕|起诉|火灾|车祸|暴毙|逝世|惨案|死亡|被查|自杀|溺亡|失联|大会|工作会议|代表团|政协|人大|党委|市委书记|市长主持|通报批评|省台办|台企|安全监管|工作调度|交通管制"
)
LIFE_BOOST_RE = re.compile(
    r"抖音|美食|夜市|小吃|咖啡|奶茶|火锅|烧烤|探店|天气|降温|升温|下雨|日落|晚霞|樱花|赏花|公园|散步|展|博物馆|电影|剧|综艺|歌手|演唱会|音乐节|热梗|打卡|旅行|周末|市集|甜品|穿搭|橙|街区|文化节|灯光秀"
)

# 24 个主要城市及同城匹配特征词（赣州居首）
CITY_KEYWORDS = {
    "赣州": ["赣州", "赣南", "章贡", "南康", "于都", "瑞金", "郁孤台", "江南宋城"],
    "南昌": ["南昌", "滕王阁", "红谷滩", "八一广场", "万寿宫"],
    "九江": ["九江", "庐山", "浔阳"],
    "吉安": ["吉安", "井冈山", "后河"],
    "抚州": ["抚州", "文昌里"],
    "上饶": ["上饶", "望仙谷", "婺源", "葛仙村"],
    "杭州": ["杭州", "西湖", "余杭", "萧山", "武林"],
    "上海": ["上海", "外滩", "静安", "徐汇", "武康路"],
    "北京": ["北京", "朝阳", "海淀", "三里屯", "故宫"],
    "广州": ["广州", "天河", "珠江", "早茶", "永庆坊"],
    "深圳": ["深圳", "南山", "福田", "大梅沙", "蛇口"],
    "成都": ["成都", "锦江", "春熙路", "太古里"],
    "重庆": ["重庆", "渝中", "洪崖洞", "解放碑"],
    "武汉": ["武汉", "武昌", "汉口", "东湖", "江汉路"],
    "长沙": ["长沙", "岳麓", "五一广场", "橘子洲"],
    "南京": ["南京", "夫子庙", "玄武湖", "新街口"],
    "苏州": ["苏州", "姑苏", "平江路", "金鸡湖"],
    "厦门": ["厦门", "鼓浪屿", "思明", "沙坡尾"],
    "福州": ["福州", "三坊七巷", "鼓楼"],
    "西安": ["西安", "大唐不夜城", "长安", "钟楼"],
    "青岛": ["青岛", "市南", "栈桥", "五四广场"],
    "合肥": ["合肥", "蜀山", "天鹅湖", "淮河路"],
    "宁波": ["宁波", "鄞州", "老外滩", "东钱湖"],
    "珠海": ["珠海", "香洲", "情侣路", "横琴"],
}

FALLBACK_CITY_SEEDS = {
    "赣州": [
        "赣州江南宋城夜游与章江晚风散步",
        "赣南脐橙季街头现榨橙汁与特产小摊",
        "章贡区老街烫皮、薯包米果与夜宵摊",
    ],
}


def clean_city_headline(raw: str) -> str:
    """Strip Weibo/RSS noise (#超话#, @user, trailing ' - Source', zero-width chars)."""
    text = str(raw or "")
    text = text.replace("\u200b", "").replace("\ufeff", "").replace("\xa0", " ")
    # Remove trailing ' - 媒体名'
    text = re.sub(r"\s+[-—|]\s+[^-—|]{2,20}$", "", text)
    # Remove #topic# or #topic tags and @mentions
    text = re.sub(r"#[^#\s]{1,30}#?", " ", text)
    text = re.sub(r"@[^\s]{1,24}", " ", text)
    text = re.sub(r"[【】\[\]]", " ", text)
    text = re.sub(r"\s+", " ", text).strip(" ·，,。.!！")
    if len(text) > 48:
        text = text[:48].rstrip("，,、 ") + "…"
    return text


def normalize_city_items(raw_items, city: str, default_source: str = "市级热点"):
    """Clean, safety-filter, deduplicate, and format items for a single city board."""
    cleaned = []
    seen = set()
    for idx, item in enumerate(raw_items or []):
        if isinstance(item, str):
            raw_title = item
            source = default_source
            url = ""
        elif isinstance(item, dict):
            raw_title = item.get("title") or item.get("word") or ""
            source = str(item.get("source") or default_source).strip()
            url = str(item.get("url") or "").strip()
        else:
            continue

        title = clean_city_headline(raw_title)
        if not title or len(title) < 4 or UNSAFE_NEWS_RE.search(title):
            continue
        key = title.lower()
        if key in seen:
            continue
        seen.add(key)

        search_url = url or f"https://www.douyin.com/search/{urllib.parse.quote(title)}"
        cleaned.append(
            {
                "title": title,
                "tag": "市榜",
                "source": source,
                "url": search_url,
                "_score": (1 if LIFE_BOOST_RE.search(title) else 0) * 100 - idx,
            }
        )

    cleaned.sort(key=lambda x: x["_score"], reverse=True)
    for row in cleaned:
        row.pop("_score", None)
    return cleaned[:8]


def filter_douyin_for_city(douyin_words, city: str):
    """Extract Douyin hot-search entries that explicitly match a city or its landmarks."""
    kws = CITY_KEYWORDS.get(city, [city])
    matched = []
    for item in douyin_words or []:
        word = str(item.get("word") or item.get("title") or "").strip()
        if word and any(kw in word for kw in kws):
            matched.append(
                {
                    "title": word,
                    "source": "抖音同城匹配",
                    "url": f"https://www.douyin.com/search/{urllib.parse.quote(word)}",
                }
            )
    return normalize_city_items(matched, city, default_source="抖音同城匹配")


def _fetch_douyin_raw_words():
    ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    endpoints = [
        "https://www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/",
        "https://www.douyin.com/aweme/v1/web/hot/search/list/?device_platform=webapp&aid=6383&channel=channel_pc_web&detail_list=1",
    ]
    for url in endpoints:
        try:
            req = urllib.request.Request(url, headers={"User-Agent": ua, "Referer": "https://www.douyin.com/"})
            with urllib.request.urlopen(req, timeout=7) as resp:
                data = json.loads(resp.read().decode("utf-8", errors="replace"))
            wl = data.get("word_list") or (data.get("data") or {}).get("word_list") or []
            if wl:
                return wl
        except (urllib.error.URLError, TimeoutError, ValueError, OSError):
            continue
    return []


def _fetch_city_rss_items(city: str):
    ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    q = urllib.parse.quote(f"{city} 抖音 OR 演唱会 OR 美食 OR 夜市 OR 展览 OR 打卡 OR 活动 when:7d")
    url = f"https://news.google.com/rss/search?q={q}&hl=zh-CN&gl=CN&ceid=CN:zh-Hans"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": ua})
        with urllib.request.urlopen(req, timeout=8) as resp:
            xml_text = resp.read().decode("utf-8", errors="replace")
        root = ET.fromstring(xml_text)
        items = []
        for entry in root.findall("./channel/item")[:14]:
            t = (entry.findtext("title") or "").strip()
            if not t:
                continue
            items.append({"title": t, "source": f"{city}本地风向"})
        return normalize_city_items(items, city, default_source=f"{city}本地风向")
    except (urllib.error.URLError, TimeoutError, ET.ParseError, OSError):
        return []


def _load_existing_cities():
    if not os.path.isfile(OUTPUT_PATH):
        return {}
    try:
        with open(OUTPUT_PATH, "r", encoding="utf-8") as fh:
            old = json.load(fh)
        return old.get("cities") if isinstance(old.get("cities"), dict) else {}
    except Exception:
        return {}


def main():
    os.makedirs(os.path.dirname(OUTPUT_PATH), exist_ok=True)
    existing_cities = _load_existing_cities()
    douyin_words = _fetch_douyin_raw_words()

    cities_result = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        rss_futures = {city: pool.submit(_fetch_city_rss_items, city) for city in CITY_KEYWORDS}
        for city, fut in rss_futures.items():
            dy_matched = filter_douyin_for_city(douyin_words, city)
            rss_items = []
            try:
                rss_items = fut.result()
            except Exception:
                rss_items = []

            combined = normalize_city_items(dy_matched + rss_items, city, default_source=f"{city}本地风向")
            if combined:
                cities_result[city] = combined
            elif isinstance(existing_cities.get(city), list) and existing_cities[city]:
                cities_result[city] = existing_cities[city]
            elif city in FALLBACK_CITY_SEEDS:
                cities_result[city] = normalize_city_items(FALLBACK_CITY_SEEDS[city], city, default_source=f"{city}本地向导")
            else:
                cities_result[city] = []

    tz_cn = timezone(timedelta(hours=8))
    payload = {
        "updatedAt": datetime.now(tz_cn).isoformat(timespec="minutes"),
        "source": "市级热点 · 抖音同城",
        "cities": cities_result,
    }

    with open(OUTPUT_PATH, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=2)
    non_empty = sum(1 for v in cities_result.values() if v)
    print(f"Updated city boards for {non_empty}/{len(cities_result)} cities -> {OUTPUT_PATH}")


if __name__ == "__main__":
    main()
