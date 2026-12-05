// 语桥 ChatSpark — Cloudflare Workers 一站式部署与零泄露安全代理
// 在 Cloudflare Workers 控制台 Settings -> Variables and Secrets 配置:
// DEEPSEEK_API_KEY (Secret), APP_ACCESS_CODE (Secret), DEFAULT_MODEL (Text), AMAP_WEB_KEY (可选 Secret)

const ALLOWED_LLM_HOSTS = new Set([
  'api.deepseek.com',
  'api.siliconflow.cn',
  'dashscope.aliyuncs.com',
  'openrouter.ai',
  'api.openai.com',
  'generativelanguage.googleapis.com',
  'api.moonshot.cn',
  'open.bigmodel.cn',
]);

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Access-Code, X-Amap-Key',
};

const UNSAFE_NEWS_RE = /遇难|身亡|坠毁|爆炸|地震|战争|枪击|凶杀|贪污|落马|制裁|逮捕|起诉|火灾|车祸|暴毙|逝世|惨案|死亡|被查/;
const ENTERTAIN_BOOST_RE = /电影|剧|综艺|歌手|演唱会|音乐|热梗|美食|明星|票房|动画|游戏|网红|打卡|旅行|脱口秀|CP|甜|穿搭/;
const DOUYIN_LABEL_MAP = { 1: '新', 2: '荐', 3: '热', 4: '爆' };

function jsonResp(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS },
  });
}

function formatHotValue(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 10000) return `${(n / 10000).toFixed(1).replace(/\.0$/, '')}万`;
  return String(Math.round(n));
}

function isPublicIp(ip) {
  if (!ip) return false;
  return !/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1|fc|fd)/i.test(ip);
}

function getClientIp(request) {
  const cfIp = (request.headers.get('CF-Connecting-IP') || '').trim();
  if (isPublicIp(cfIp)) return cfIp;
  const xff = (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim();
  return isPublicIp(xff) ? xff : '';
}

function parseAmapRectangleCenter(rect) {
  if (typeof rect !== 'string' || !rect.includes(';')) return null;
  const parts = rect.split(';');
  const p1 = parts[0].split(',').map(Number);
  const p2 = parts[1].split(',').map(Number);
  if (p1.length === 2 && p2.length === 2 && p1.every(Number.isFinite) && p2.every(Number.isFinite)) {
    return {
      lon: Number(((p1[0] + p2[0]) / 2).toFixed(4)),
      lat: Number(((p1[1] + p2[1]) / 2).toFixed(4)),
    };
  }
  return null;
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function parseRssItems(xmlText) {
  const items = [];
  const matches = xmlText.matchAll(/<item>([\s\S]*?)<\/item>/g);
  for (const m of matches) {
    const block = m[1];
    const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/);
    const sourceMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/);
    if (titleMatch) {
      const title = decodeXmlEntities(titleMatch[1]).replace(/\s+-\s+[^-]+$/, '');
      if (title && !UNSAFE_NEWS_RE.test(title)) {
        items.push({
          title,
          hotValue: '',
          tag: '热讯',
          source: sourceMatch ? decodeXmlEntities(sourceMatch[1]) : '娱乐资讯',
        });
      }
    }
    if (items.length >= 10) break;
  }
  return items;
}

async function fetchDouyinHotList() {
  const headers = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    Referer: 'https://www.iesdouyin.com/',
    Accept: 'application/json, text/plain, */*',
  };

  try {
    const res = await fetch('https://www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/', { headers });
    if (res.ok) {
      const data = await res.json();
      const list = data.word_list || data.data?.word_list || [];
      if (Array.isArray(list) && list.length > 0) {
        return list
          .map((item) => ({
            title: String(item.word || '').trim(),
            hotValue: formatHotValue(item.hot_value),
            tag: DOUYIN_LABEL_MAP[item.label] || '',
            source: '抖音热榜',
          }))
          .filter((x) => x.title && !UNSAFE_NEWS_RE.test(x.title));
      }
    }
  } catch {
    // Try secondary Douyin web endpoint
  }

  try {
    const res2 = await fetch(
      'https://www.douyin.com/aweme/v1/web/hot/search/list/?device_platform=webapp&aid=6383&channel=channel_pc_web&detail_list=1',
      {
        headers: {
          ...headers,
          Referer: 'https://www.douyin.com/',
        },
      }
    );
    if (res2.ok) {
      const data2 = await res2.json();
      const list2 = data2.data?.word_list || [];
      if (Array.isArray(list2) && list2.length > 0) {
        return list2
          .map((item) => ({
            title: String(item.word || '').trim(),
            hotValue: formatHotValue(item.hot_value),
            tag: DOUYIN_LABEL_MAP[item.label] || '',
            source: '抖音热榜',
          }))
          .filter((x) => x.title && !UNSAFE_NEWS_RE.test(x.title));
      }
    }
  } catch {
    // Fall through
  }

  return [];
}

async function fetchBaiduEntertainmentHot() {
  try {
    const res = await fetch('https://top.baidu.com/api/board?platform=wise&tab=entertainment', {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
        Referer: 'https://top.baidu.com/board?tab=entertainment',
      },
    });
    if (!res.ok) return [];
    const data = await res.json();
    const rawCards = data?.data?.cards?.[0]?.content || [];
    const flat = [];
    for (const entry of rawCards) {
      if (Array.isArray(entry.content)) flat.push(...entry.content);
      else flat.push(entry);
    }
    return flat
      .map((item) => {
        const title = String(item.word || item.query || '').trim();
        const tagCode = String(item.hotTag || '');
        const tag = tagCode === '3' ? '爆' : tagCode === '1' ? '热' : '娱乐';
        return {
          title,
          hotValue: formatHotValue(item.hotScore),
          tag,
          source: '娱乐热榜',
        };
      })
      .filter((x) => x.title && !UNSAFE_NEWS_RE.test(x.title));
  } catch {
    return [];
  }
}

async function fetchToutiaoHot() {
  try {
    const res = await fetch('https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc', {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
    });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.data || [])
      .map((item) => ({
        title: String(item.Title || '').trim(),
        hotValue: formatHotValue(item.HotValue),
        tag: item.LabelDesc || '',
        source: '头条热榜',
      }))
      .filter((x) => x.title && !UNSAFE_NEWS_RE.test(x.title));
  } catch {
    return [];
  }
}

async function fetchEntertainmentHotspots(city) {
  const collected = [];
  const seen = new Set();
  const pushItems = (list) => {
    for (const item of list) {
      const key = item.title.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        collected.push(item);
      }
    }
  };

  pushItems(await fetchDouyinHotList());
  if (collected.length < 6) {
    pushItems(await fetchBaiduEntertainmentHot());
  }
  if (collected.length < 6) {
    pushItems(await fetchToutiaoHot());
  }
  if (collected.length === 0 && city) {
    try {
      const q = encodeURIComponent(`${city} 演唱会 OR 电影 OR 综艺 OR 音乐节 OR 美食 OR 展`);
      const upstream = await fetch(`https://news.google.com/rss/search?q=${q}&hl=zh-CN&gl=CN&ceid=CN:zh-Hans`, {
        headers: { 'User-Agent': 'ChatSpark-Bot/2.2' },
      });
      if (upstream.ok) {
        pushItems(parseRssItems(await upstream.text()));
      }
    } catch {
      // Empty fallback
    }
  }

  return collected
    .map((item, idx) => {
      const isCity = Boolean(city && item.title.includes(city));
      const isEntertain = ENTERTAIN_BOOST_RE.test(item.title) || item.source === '娱乐热榜';
      return {
        ...item,
        tag: isCity ? '同城' : item.tag || (isEntertain ? '娱乐' : '热议'),
        _score: (isCity ? 200 : 0) + (isEntertain ? 100 : 0) - idx,
      };
    })
    .sort((a, b) => b._score - a._score)
    .slice(0, 10)
    .map(({ _score, ...rest }) => rest);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Serve static PWA assets when Workers Static Assets binding is present
    if (env.ASSETS && !url.pathname.startsWith('/api/proxy')) {
      return env.ASSETS.fetch(request);
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const action = url.searchParams.get('action') || '';

    // Safe capability check — never leaks any secret values
    if (request.method === 'GET' && action === 'status') {
      return jsonResp({
        proxyAvailable: true,
        serverKeyConfigured: Boolean(env.DEEPSEEK_API_KEY),
        accessCodeRequired: Boolean(env.APP_ACCESS_CODE),
        amapConfigured: Boolean(env.AMAP_WEB_KEY),
        defaultModel: env.DEFAULT_MODEL || 'deepseek-chat',
      });
    }

    // Enforce private access code when configured
    if (env.APP_ACCESS_CODE) {
      const provided = request.headers.get('X-Access-Code') || '';
      if (provided !== env.APP_ACCESS_CODE) {
        return jsonResp({ error: '私人访问口令无效或未填写（401）' }, 401);
      }
    }

    // Action: Reverse Geocode GPS -> Chinese City & District
    if (request.method === 'GET' && action === 'regeo') {
      const lat = url.searchParams.get('lat') || '';
      const lon = url.searchParams.get('lon') || '';
      if (!lat || !lon) return jsonResp({ city: '', district: '' });

      const amapKey = request.headers.get('X-Amap-Key') || env.AMAP_WEB_KEY;
      if (amapKey) {
        try {
          const amapUrl = `https://restapi.amap.com/v3/geocode/regeo?key=${encodeURIComponent(
            amapKey
          )}&location=${encodeURIComponent(`${lon},${lat}`)}&extensions=base`;
          const res = await fetch(amapUrl);
          if (res.ok) {
            const data = await res.json();
            const ac = data?.regeocode?.addressComponent || {};
            const rawCity = Array.isArray(ac.city) ? ac.province || '' : ac.city || ac.province || '';
            const city = String(rawCity).replace(/市$/, '').trim();
            const district = Array.isArray(ac.district) ? '' : String(ac.district || '').trim();
            if (city) {
              return jsonResp({ city, district, lat: Number(lat), lon: Number(lon), source: '高德逆地理定位' });
            }
          }
        } catch {
          // Fall through
        }
      }

      try {
        const bdcUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(
          lat
        )}&longitude=${encodeURIComponent(lon)}&localityLanguage=zh`;
        const res = await fetch(bdcUrl);
        if (res.ok) {
          const data = await res.json();
          const city = String(data.city || data.principalSubdivision || '').replace(/市$/, '').trim();
          const district = String(data.locality || '').trim();
          if (city) {
            return jsonResp({ city, district, lat: Number(lat), lon: Number(lon), source: 'BigDataCloud 定位' });
          }
        }
      } catch {
        // Fall through
      }

      try {
        const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${encodeURIComponent(
          lat
        )}&lon=${encodeURIComponent(lon)}&accept-language=zh-CN`;
        const res = await fetch(nomUrl, { headers: { 'User-Agent': 'ChatSpark-Bot/2.2' } });
        if (res.ok) {
          const data = await res.json();
          const addr = data.address || {};
          const city = String(addr.city || addr.town || addr.state || '').replace(/市$/, '').trim();
          const district = String(addr.suburb || addr.district || addr.county || '').trim();
          if (city) {
            return jsonResp({ city, district, lat: Number(lat), lon: Number(lon), source: 'Nominatim 定位' });
          }
        }
      } catch {
        // Fall through
      }

      return jsonResp({ city: '', district: '', lat: Number(lat), lon: Number(lon) });
    }

    // Action: IP Geolocation fallback (Amap IP -> Cloudflare request.cf)
    if (request.method === 'GET' && action === 'ipgeo') {
      const amapKey = request.headers.get('X-Amap-Key') || env.AMAP_WEB_KEY;
      const clientIp = getClientIp(request);

      if (amapKey) {
        try {
          const ipParam = clientIp ? `&ip=${encodeURIComponent(clientIp)}` : '';
          const amapUrl = `https://restapi.amap.com/v3/ip?key=${encodeURIComponent(amapKey)}${ipParam}`;
          const res = await fetch(amapUrl);
          if (res.ok) {
            const data = await res.json();
            if (data.status === '1' && typeof data.city === 'string' && data.city) {
              const center = parseAmapRectangleCenter(data.rectangle);
              return jsonResp({
                city: data.city.replace(/市$/, '').trim(),
                district: '',
                lat: center ? center.lat : null,
                lon: center ? center.lon : null,
                source: '高德 IP 定位',
              });
            }
          }
        } catch {
          // Fall through to Cloudflare request.cf
        }
      }

      if (request.cf && request.cf.city && request.cf.latitude && request.cf.longitude) {
        return jsonResp({
          city: String(request.cf.city).replace(/市$/, '').trim(),
          district: '',
          lat: Number(request.cf.latitude),
          lon: Number(request.cf.longitude),
          source: 'Cloudflare 网络定位',
        });
      }

      return jsonResp({ city: '', district: '', lat: null, lon: null });
    }

    // Action: Proxied Open-Meteo Weather Forecast
    if (request.method === 'GET' && action === 'weather') {
      const lat = url.searchParams.get('lat') || '';
      const lon = url.searchParams.get('lon') || '';
      if (!lat || !lon) return jsonResp({ error: '缺少经纬度参数' }, 400);
      const baseQuery = `latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(
        lon
      )}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FShanghai&forecast_days=4`;
      try {
        const res = await fetch(`https://api.open-meteo.com/v1/forecast?${baseQuery}&models=cma_grapes_global`);
        if (res.ok) {
          const data = await res.json();
          if (data && data.current && data.daily) return jsonResp(data);
        }
      } catch {
        // Fallback without model param
      }
      try {
        const res2 = await fetch(`https://api.open-meteo.com/v1/forecast?${baseQuery}`);
        if (!res2.ok) return jsonResp({ error: '天气接口暂不可用' }, 502);
        return jsonResp(await res2.json());
      } catch {
        return jsonResp({ error: '天气接口连接超时' }, 502);
      }
    }

    // Action: Entertainment Hot List + Local Buzz (Douyin-style)
    if (request.method === 'GET' && action === 'news') {
      const city = String(url.searchParams.get('city') || '').trim();
      const items = await fetchEntertainmentHotspots(city);
      return jsonResp({ items });
    }

    // Action: Optional Amap POI Search
    if (request.method === 'GET' && action === 'amap') {
      const amapKey = request.headers.get('X-Amap-Key') || env.AMAP_WEB_KEY;
      if (!amapKey) {
        return jsonResp({ places: [], note: '未配置高德 Key，前端将自动使用免 Key 雷达' });
      }
      const lat = url.searchParams.get('lat') || '';
      const lon = url.searchParams.get('lon') || '';
      const keywords = url.searchParams.get('keywords') || '美食|咖啡馆';
      try {
        const amapUrl = `https://restapi.amap.com/v3/place/around?key=${encodeURIComponent(
          amapKey
        )}&location=${encodeURIComponent(`${lon},${lat}`)}&keywords=${encodeURIComponent(
          keywords
        )}&radius=4000&offset=12&extensions=base`;
        const upstream = await fetch(amapUrl);
        const data = await upstream.json();
        const places = (data.pois || []).map((p) => ({
          name: p.name,
          category: (p.type || '').split(';')[1] || '精选去处',
          address: p.address || '',
        }));
        return jsonResp({ places });
      } catch {
        return jsonResp({ places: [] });
      }
    }

    // Action: LLM Relay
    if (request.method !== 'POST') {
      return jsonResp({ error: 'Method not allowed' }, 405);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResp({ error: '请求体 JSON 格式无效' }, 400);
    }

    const targetUrl = (body && body.targetUrl) || 'https://api.deepseek.com/chat/completions';
    let parsedUrl;
    try {
      parsedUrl = new URL(targetUrl);
    } catch {
      return jsonResp({ error: '无效的目标接口 URL' }, 400);
    }

    if (parsedUrl.protocol !== 'https:' || !ALLOWED_LLM_HOSTS.has(parsedUrl.hostname)) {
      return jsonResp({ error: `目标域名未在安全白名单内: ${parsedUrl.hostname}` }, 403);
    }

    // Inject server-side DeepSeek key if client did not provide one
    let authHeader = request.headers.get('Authorization') || '';
    if (!authHeader && env.DEEPSEEK_API_KEY && parsedUrl.hostname === 'api.deepseek.com') {
      authHeader = `Bearer ${env.DEEPSEEK_API_KEY}`;
    }
    if (!authHeader) {
      return jsonResp({ error: '未检测到有效 API Key（服务端未配置且请求未携带）' }, 401);
    }

    const forwardPayload = { ...body };
    delete forwardPayload.targetUrl;

    try {
      const upstream = await fetch(parsedUrl.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: authHeader,
        },
        body: JSON.stringify(forwardPayload),
      });
      const text = await upstream.text();
      return new Response(text, {
        status: upstream.status,
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS },
      });
    } catch (err) {
      return jsonResp({ error: `上游模型服务连接失败: ${err.message}` }, 502);
    }
  },
};
