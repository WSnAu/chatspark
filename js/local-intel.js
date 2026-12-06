// 语桥 ChatSpark — 双城气象感知 & 对象所在市热榜（纯浏览器直连，无第三方代理）

export const CHINA_PRESET_CITIES = [
  { name: '赣州', province: '江西', district: '章贡区', lat: 25.8318, lon: 114.9336 },
  { name: '南昌', province: '江西', district: '东湖区', lat: 28.6829, lon: 115.8582 },
  { name: '九江', province: '江西', district: '浔阳区', lat: 29.7051, lon: 116.0019 },
  { name: '吉安', province: '江西', district: '吉州区', lat: 27.1130, lon: 114.9864 },
  { name: '抚州', province: '江西', district: '临川区', lat: 27.9479, lon: 116.3583 },
  { name: '上饶', province: '江西', district: '信州区', lat: 28.4549, lon: 117.9434 },
  { name: '杭州', province: '浙江', district: '西湖区', lat: 30.2741, lon: 120.1551 },
  { name: '上海', province: '上海', district: '静安区', lat: 31.2304, lon: 121.4737 },
  { name: '北京', province: '北京', district: '朝阳区', lat: 39.9042, lon: 116.4074 },
  { name: '广州', province: '广东', district: '天河区', lat: 23.1291, lon: 113.2644 },
  { name: '深圳', province: '广东', district: '南山区', lat: 22.5431, lon: 114.0579 },
  { name: '成都', province: '四川', district: '锦江区', lat: 30.5728, lon: 104.0668 },
  { name: '重庆', province: '重庆', district: '渝中区', lat: 29.5630, lon: 106.5516 },
  { name: '武汉', province: '湖北', district: '武昌区', lat: 30.5928, lon: 114.3055 },
  { name: '长沙', province: '湖南', district: '岳麓区', lat: 28.2282, lon: 112.9388 },
  { name: '南京', province: '江苏', district: '鼓楼区', lat: 32.0603, lon: 118.7969 },
  { name: '苏州', province: '江苏', district: '姑苏区', lat: 31.2989, lon: 120.5853 },
  { name: '厦门', province: '福建', district: '思明区', lat: 24.4798, lon: 118.0894 },
  { name: '福州', province: '福建', district: '鼓楼区', lat: 26.0745, lon: 119.2965 },
  { name: '西安', province: '陕西', district: '雁塔区', lat: 34.3416, lon: 108.9398 },
  { name: '青岛', province: '山东', district: '市南区', lat: 36.0671, lon: 120.3826 },
  { name: '合肥', province: '安徽', district: '蜀山区', lat: 31.8206, lon: 117.2272 },
  { name: '宁波', province: '浙江', district: '鄞州区', lat: 29.8683, lon: 121.5440 },
  { name: '珠海', province: '广东', district: '香洲区', lat: 22.2710, lon: 113.5767 },
];

const WMO_TEXT = {
  0: '晴',
  1: '晴朗',
  2: '多云',
  3: '阴',
  45: '雾',
  48: '冻雾',
  51: '小雨',
  53: '小雨',
  55: '细雨',
  61: '小雨',
  63: '中雨',
  65: '大雨',
  71: '小雪',
  73: '中雪',
  75: '大雪',
  80: '阵雨',
  81: '阵雨',
  82: '强阵雨',
  95: '雷阵雨',
};

export function describeWmoCode(code) {
  return WMO_TEXT[code] || '多云';
}

export function normalizeCityName(name) {
  return String(name || '')
    .trim()
    .replace(/(市|地区|盟)$/, '');
}

export function resolveCityCoords(cityName) {
  const clean = normalizeCityName(cityName);
  const preset = CHINA_PRESET_CITIES.find((c) => c.name === clean);
  if (preset) return { lat: preset.lat, lon: preset.lon, province: preset.province };
  return null;
}

function findNearestPresetCity(lat, lon) {
  let best = null;
  let bestDist = Infinity;
  for (const c of CHINA_PRESET_CITIES) {
    const d = (c.lat - lat) ** 2 + (c.lon - lon) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  if (best && bestDist < 2.25) {
    return { city: best.name, province: best.province, district: '' };
  }
  return null;
}

export async function geocodeCity(query) {
  const clean = normalizeCityName(query);
  if (!clean) return [];

  const localMatches = CHINA_PRESET_CITIES.filter(
    (c) => c.name.includes(clean) || clean.includes(c.name) || c.district.includes(clean) || c.province.includes(clean)
  ).map((c) => ({
    name: c.name,
    province: c.province,
    district: c.district,
    lat: c.lat,
    lon: c.lon,
    label: `${c.province} · ${c.name}`,
  }));

  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(clean)}&count=6&language=zh&format=json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
    if (!res.ok) return localMatches;
    const data = await res.json();
    const remote = (data.results || []).map((item) => ({
      name: normalizeCityName(item.name),
      province: String(item.admin1 || '').replace(/省$/, ''),
      district: item.admin2 || '',
      lat: item.latitude,
      lon: item.longitude,
      label: [normalizeCityName(item.name), item.admin1, item.country].filter(Boolean).join(' · '),
    }));

    const seen = new Set(localMatches.map((x) => `${x.name}_${Math.round(x.lat)}`));
    const merged = [...localMatches];
    for (const r of remote) {
      const k = `${r.name}_${Math.round(r.lat)}`;
      if (!seen.has(k)) {
        seen.add(k);
        merged.push(r);
      }
    }
    return merged.slice(0, 6);
  } catch {
    return localMatches;
  }
}

async function resolveCoordsToCity(lat, lon) {
  try {
    const bdcUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=zh`;
    const res = await fetch(bdcUrl, { signal: AbortSignal.timeout(6000) });
    if (res.ok) {
      const data = await res.json();
      const city = normalizeCityName(data.city || data.principalSubdivision || '');
      const province = String(data.principalSubdivision || '').replace(/省$/, '').trim();
      const district = String(data.locality || '').trim();
      if (city) {
        return { city, province, district, lat, lon, source: 'GPS 定位' };
      }
    }
  } catch {
    // Fall through
  }

  const nearest = findNearestPresetCity(lat, lon);
  return {
    city: nearest ? nearest.city : '赣州',
    province: nearest ? nearest.province : '江西',
    district: nearest ? nearest.district : '',
    lat,
    lon,
    source: 'GPS 坐标',
  };
}

export async function locateCurrentDevice() {
  const gpsResult = await new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve({ ok: false, reason: 'unsupported' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          ok: true,
          lat: Number(pos.coords.latitude.toFixed(4)),
          lon: Number(pos.coords.longitude.toFixed(4)),
        });
      },
      (err) => {
        resolve({ ok: false, reason: err.code === 1 ? 'denied' : 'timeout' });
      },
      { enableHighAccuracy: false, timeout: 7500, maximumAge: 60000 }
    );
  });

  if (gpsResult.ok) {
    return resolveCoordsToCity(gpsResult.lat, gpsResult.lon);
  }
  if (gpsResult.reason === 'denied') {
    throw new Error('未开启定位权限，请在手机设置中允许或手动选城市');
  }
  throw new Error('暂未获取到 GPS 坐标，请手动选城市');
}

export async function fetchLocalWeatherDelta(lat, lon) {
  const baseQuery = `latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FShanghai&forecast_days=4`;
  let data = null;

  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?${baseQuery}&models=cma_grapes_global`, {
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const json = await res.json();
      if (json && json.current && json.daily && Array.isArray(json.daily.temperature_2m_max)) {
        data = json;
      }
    }
  } catch {
    // Fallback below
  }

  if (!data) {
    const res2 = await fetch(`https://api.open-meteo.com/v1/forecast?${baseQuery}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res2.ok) throw new Error('天气接口暂时不可用');
    data = await res2.json();
  }

  const curr = data.current || {};
  const daily = data.daily || {};
  const dates = daily.time || [];
  const maxTemps = daily.temperature_2m_max || [];
  const minTemps = daily.temperature_2m_min || [];
  const rainProbs = daily.precipitation_probability_max || [];
  const codes = daily.weather_code || [];

  const todayMax = Math.round(maxTemps[0] ?? curr.temperature_2m ?? 20);
  const tomorrowMax = Math.round(maxTemps[1] ?? todayMax);
  const tomorrowMin = Math.round(minTemps[1] ?? curr.temperature_2m ?? 12);
  const tomorrowRain = Math.round(rainProbs[1] ?? 0);
  const diffMax = tomorrowMax - todayMax;

  const deltaSignals = [];
  if (diffMax <= -4) {
    deltaSignals.push(`明天降温 ${Math.abs(diffMax)}°C（最高 ${tomorrowMax}°C）`);
  } else if (diffMax >= 4) {
    deltaSignals.push(`明天回暖 +${diffMax}°C（最高 ${tomorrowMax}°C）`);
  }
  if (tomorrowRain >= 50) {
    deltaSignals.push(`明天降水概率 ${tomorrowRain}%（${describeWmoCode(codes[1])}）`);
  } else if ((codes[1] === 0 || codes[1] === 1) && tomorrowMax >= 16 && tomorrowMax <= 28) {
    deltaSignals.push(`明天${describeWmoCode(codes[1])} ${tomorrowMin}~${tomorrowMax}°C`);
  }
  if (deltaSignals.length === 0) {
    deltaSignals.push(`明天 ${tomorrowMin}~${tomorrowMax}°C ${describeWmoCode(codes[1])}`);
  }

  const forecastDays = dates.map((d, i) => ({
    date: d,
    text: describeWmoCode(codes[i]),
    min: Math.round(minTemps[i] ?? 0),
    max: Math.round(maxTemps[i] ?? 0),
    rainProb: Math.round(rainProbs[i] ?? 0),
  }));

  return {
    currentTemp: Math.round(curr.temperature_2m ?? todayMax),
    apparentTemp: Math.round(curr.apparent_temperature ?? todayMax),
    currentDesc: describeWmoCode(curr.weather_code),
    windSpeed: Math.round(curr.wind_speed_10m ?? 0),
    deltaSignals,
    forecastDays,
  };
}

export function buildWeatherContrast(myCity, myWeather, partnerCity, partnerWeather) {
  const c1 = normalizeCityName(myCity || '赣州');
  const c2 = normalizeCityName(partnerCity || c1);
  if (!c1 || !c2 || c1 === c2) return '';
  if (!myWeather || !partnerWeather) return `${c1} ↔ ${c2}（异地）`;
  const diff = partnerWeather.currentTemp - myWeather.currentTemp;
  const diffText =
    Math.abs(diff) >= 4
      ? diff < 0
        ? `她那边低 ${Math.abs(diff)}°C`
        : `她那边高 ${diff}°C`
      : '两地温差不大';
  return `你在${c1} ${myWeather.currentTemp}°C ${myWeather.currentDesc}，她在${c2} ${partnerWeather.currentTemp}°C ${partnerWeather.currentDesc}（${diffText}）`;
}

export async function fetchLocalPOIs(lat, lon) {
  try {
    const query = `[out:json][timeout:8];(node["amenity"~"restaurant|cafe|tea|bar|ice_cream"]["name"](around:3500,${lat},${lon});node["tourism"~"museum|gallery|attraction"]["name"](around:4500,${lat},${lon});node["leisure"="park"]["name"](around:4000,${lat},${lon}););out body 24;`;
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: `data=${encodeURIComponent(query)}`,
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return { places: [], source: '周边地点暂未更新' };
    const data = await res.json();
    const seen = new Set();
    const places = [];
    for (const el of data.elements || []) {
      const tags = el.tags || {};
      const name = (tags['name:zh'] || tags.name || '').trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      const kindMap = {
        restaurant: '餐厅',
        cafe: '咖啡馆',
        tea: '茶室',
        bar: '小酒馆',
        ice_cream: '甜品',
        museum: '博物馆',
        gallery: '展馆',
        attraction: '街区',
        park: '公园',
      };
      const kind = kindMap[tags.amenity || tags.tourism || tags.leisure] || '去处';
      places.push({
        name,
        category: kind,
        address: tags['addr:street'] || '',
      });
      if (places.length >= 10) break;
    }
    return { places, source: 'OpenStreetMap 周边' };
  } catch {
    return { places: [], source: '周边地点暂离线' };
  }
}

export function buildDouyinSearchUrl(query) {
  return `https://www.douyin.com/search/${encodeURIComponent(String(query || '').trim())}`;
}

export async function refreshFullLocalIntel({ myLoc, partnerLoc }) {
  const myCity = normalizeCityName(myLoc.city || '赣州');
  const partnerCity = normalizeCityName(partnerLoc.city || myCity);
  const sameCity = myCity === partnerCity;

  const myWeatherPromise = fetchLocalWeatherDelta(myLoc.lat, myLoc.lon);
  const partnerWeatherPromise = sameCity ? myWeatherPromise : fetchLocalWeatherDelta(partnerLoc.lat, partnerLoc.lon);
  const poiPromise = fetchLocalPOIs(partnerLoc.lat, partnerLoc.lon);

  const [myWRes, partnerWRes, poiRes] = await Promise.allSettled([
    myWeatherPromise,
    partnerWeatherPromise,
    poiPromise,
  ]);

  const myWeather = myWRes.status === 'fulfilled' ? myWRes.value : null;
  const partnerWeather = sameCity
    ? myWeather
    : partnerWRes.status === 'fulfilled'
      ? partnerWRes.value
      : null;

  return {
    myWeather,
    myWeatherCityKey: `${myCity}_${myLoc.lat}_${myLoc.lon}`,
    partnerWeather,
    partnerWeatherCityKey: `${partnerCity}_${partnerLoc.lat}_${partnerLoc.lon}`,
    partnerPlaces: poiRes.status === 'fulfilled' ? poiRes.value.places : [],
    partnerPlacesSource: poiRes.status === 'fulfilled' ? poiRes.value.source : '',
  };
}

async function fetchJsonSoft(url, timeoutMs = 6500) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

function extractTitlesFromFeed(json, limit = 12) {
  const list = Array.isArray(json?.data) ? json.data : Array.isArray(json?.list) ? json.list : [];
  const seen = new Set();
  const out = [];
  for (const it of list) {
    const title = String(it?.title || it?.word || '').trim().replace(/\s+/g, ' ');
    if (!title || seen.has(title)) continue;
    seen.add(title);
    const desc = String(it?.desc || '').trim().replace(/\s+/g, ' ');
    const line = desc && desc !== title ? `${title}（${desc.slice(0, 32)}）` : title;
    out.push(line);
    if (out.length >= limit) break;
  }
  return out;
}

async function fetchPlatformHot(primaryUrl, fallbackUrl, limit = 12) {
  const primary = await fetchJsonSoft(primaryUrl);
  const first = extractTitlesFromFeed(primary, limit);
  if (first.length > 0) return first;
  if (!fallbackUrl) return [];
  const fallback = await fetchJsonSoft(fallbackUrl);
  return extractTitlesFromFeed(fallback, limit);
}

async function fetchRecentCityNews(query, maxAgeDays = 60, limit = 8) {
  const rssUrl = `https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss`;
  const apiUrl = `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(rssUrl)}`;
  const json = await fetchJsonSoft(apiUrl, 7500);
  const raw = Array.isArray(json?.items) ? json.items : [];
  const now = Date.now();
  const maxAgeMs = maxAgeDays * 86400000;
  const maxFutureMs = 7 * 86400000;

  const parsed = [];
  for (const it of raw) {
    const rawDate = String(it?.pubDate || '').trim();
    const ts = Date.parse(rawDate.includes('T') ? rawDate : rawDate.replace(' ', 'T'));
    if (!Number.isFinite(ts)) continue;
    if (now - ts > maxAgeMs || ts - now > maxFutureMs) continue;
    const title = String(it?.title || '').trim().replace(/\s+/g, ' ');
    if (!title) continue;
    const d = new Date(ts);
    const dateTag = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    parsed.push({ ts, title, formatted: `[${dateTag}] ${title}` });
  }

  parsed.sort((a, b) => b.ts - a.ts);
  const seen = new Set();
  const out = [];
  for (const item of parsed) {
    if (seen.has(item.title)) continue;
    seen.add(item.title);
    out.push(item.formatted);
    if (out.length >= limit) break;
  }
  return out;
}

export async function fetchLiveHotFeeds(cityName, { includeCityNews = true } = {}) {
  const city = normalizeCityName(cityName || '赣州');
  const [baidu, weibo, douyin, cityNews, cityShowsA, cityShowsB] = await Promise.all([
    fetchPlatformHot('https://v2.xxapi.cn/api/baiduhot', 'https://60s.viki.moe/v2/baidu/hot', 12),
    fetchPlatformHot('https://v2.xxapi.cn/api/weibohot', 'https://60s.viki.moe/v2/weibo', 12),
    fetchPlatformHot('https://v2.xxapi.cn/api/douyinhot', 'https://60s.viki.moe/v2/douyin', 12),
    includeCityNews ? fetchRecentCityNews(city, 60, 8) : Promise.resolve([]),
    includeCityNews ? fetchRecentCityNews(`${city} 演唱会 音乐节`, 75, 6) : Promise.resolve([]),
    includeCityNews ? fetchRecentCityNews(`${city} 演出`, 60, 6) : Promise.resolve([]),
  ]);

  const showSeen = new Set();
  const mergedShows = [];
  for (const line of [...cityShowsA, ...cityShowsB]) {
    const key = line.replace(/^\[\d{4}-\d{2}-\d{2}\]\s*/, '');
    if (!key || showSeen.has(key)) continue;
    showSeen.add(key);
    mergedShows.push(line);
  }
  mergedShows.sort((a, b) => b.slice(1, 11).localeCompare(a.slice(1, 11)));
  const cityShows = mergedShows.slice(0, 8);

  const totalCount = baidu.length + weibo.length + douyin.length + cityNews.length + cityShows.length;
  return {
    baidu,
    weibo,
    douyin,
    cityNews,
    cityShows,
    totalCount,
    fetchedAt: new Date().toISOString(),
  };
}
