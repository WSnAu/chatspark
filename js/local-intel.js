// 语桥 ChatSpark — 地区实时情报雷达（自动定位、代理天气、真实本地餐厅 POI、娱乐热榜）

export const CHINA_PRESET_CITIES = [
  { name: '北京', district: '朝阳区', lat: 39.9042, lon: 116.4074 },
  { name: '上海', district: '静安区', lat: 31.2304, lon: 121.4737 },
  { name: '广州', district: '天河区', lat: 23.1291, lon: 113.2644 },
  { name: '深圳', district: '南山区', lat: 22.5431, lon: 114.0579 },
  { name: '杭州', district: '西湖区', lat: 30.2741, lon: 120.1551 },
  { name: '成都', district: '锦江区', lat: 30.5728, lon: 104.0668 },
  { name: '重庆', district: '渝中区', lat: 29.5630, lon: 106.5516 },
  { name: '武汉', district: '武昌区', lat: 30.5928, lon: 114.3055 },
  { name: '南京', district: '鼓楼区', lat: 32.0603, lon: 118.7969 },
  { name: '苏州', district: '姑苏区', lat: 31.2989, lon: 120.5853 },
  { name: '西安', district: '雁塔区', lat: 34.3416, lon: 108.9398 },
  { name: '长沙', district: '岳麓区', lat: 28.2282, lon: 112.9388 },
  { name: '天津', district: '和平区', lat: 39.0842, lon: 117.2010 },
  { name: '郑州', district: '金水区', lat: 34.7466, lon: 113.6253 },
  { name: '青岛', district: '市南区', lat: 36.0671, lon: 120.3826 },
  { name: '厦门', district: '思明区', lat: 24.4798, lon: 118.0894 },
  { name: '宁波', district: '鄞州区', lat: 29.8683, lon: 121.5440 },
  { name: '合肥', district: '蜀山区', lat: 31.8206, lon: 117.2272 },
  { name: '福州', district: '鼓楼区', lat: 26.0745, lon: 119.2965 },
  { name: '大连', district: '中山区', lat: 38.9140, lon: 121.6147 },
  { name: '沈阳', district: '和平区', lat: 41.8057, lon: 123.4315 },
  { name: '昆明', district: '五华区', lat: 25.0406, lon: 102.7123 },
  { name: '济南', district: '历下区', lat: 36.6512, lon: 117.1201 },
  { name: '珠海', district: '香洲区', lat: 22.2710, lon: 113.5767 },
];

const WMO_TEXT = {
  0: '晴朗',
  1: '大部晴朗',
  2: '局部多云',
  3: '阴天',
  45: '有雾',
  48: '冻雾',
  51: '毛毛雨',
  53: '小雨',
  55: '中细雨',
  61: '小雨',
  63: '中雨',
  65: '大雨',
  71: '小雪',
  73: '中雪',
  75: '大雪',
  80: '阵雨',
  81: '中阵雨',
  82: '强阵雨',
  95: '雷阵雨',
};

export function describeWmoCode(code) {
  return WMO_TEXT[code] || '多云微风';
}

function getProxyEndpoint(settings = {}) {
  if (settings.connectionMode === 'worker' && settings.proxyUrl) {
    return settings.proxyUrl.replace(/\/+$/, '');
  }
  if (settings.connectionMode !== 'direct') {
    return '/api/proxy';
  }
  return '';
}

function buildProxyHeaders(settings = {}) {
  const headers = {};
  if (settings.accessCode) headers['X-Access-Code'] = settings.accessCode;
  if (settings.amapKey) headers['X-Amap-Key'] = settings.amapKey;
  return headers;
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
  // ~1.5 deg (~150km) threshold
  if (best && bestDist < 2.25) {
    return { city: best.name, district: '' };
  }
  return null;
}

export async function geocodeCity(query) {
  const clean = (query || '').trim();
  if (!clean) return [];

  const localMatches = CHINA_PRESET_CITIES.filter(
    (c) => c.name.includes(clean) || clean.includes(c.name) || c.district.includes(clean)
  ).map((c) => ({
    name: c.name,
    district: c.district,
    admin1: c.name,
    lat: c.lat,
    lon: c.lon,
    label: `${c.name} · ${c.district}`,
  }));

  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(clean)}&count=6&language=zh&format=json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
    if (!res.ok) return localMatches;
    const data = await res.json();
    const remote = (data.results || []).map((item) => ({
      name: item.name,
      district: item.admin2 || item.admin1 || '',
      admin1: item.admin1 || '',
      lat: item.latitude,
      lon: item.longitude,
      label: [item.name, item.admin1, item.country].filter(Boolean).join(' · '),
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

async function resolveCoordsToCity(lat, lon, settings = {}) {
  const endpoint = getProxyEndpoint(settings);
  const headers = buildProxyHeaders(settings);

  if (endpoint) {
    try {
      const res = await fetch(`${endpoint}?action=regeo&lat=${lat}&lon=${lon}`, {
        headers,
        signal: AbortSignal.timeout(6500),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.city) {
          return {
            city: data.city,
            district: data.district || '',
            lat,
            lon,
            method: 'gps',
            source: data.source || 'GPS 定位',
          };
        }
      }
    } catch {
      // Fall through to browser direct BigDataCloud
    }
  }

  try {
    const bdcUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=zh`;
    const res = await fetch(bdcUrl, { signal: AbortSignal.timeout(5500) });
    if (res.ok) {
      const data = await res.json();
      const city = String(data.city || data.principalSubdivision || '').replace(/市$/, '').trim();
      const district = String(data.locality || '').trim();
      if (city) {
        return { city, district, lat, lon, method: 'gps', source: 'GPS 定位' };
      }
    }
  } catch {
    // Fall through to nearest preset city
  }

  const nearest = findNearestPresetCity(lat, lon);
  return {
    city: nearest ? nearest.city : '当前位置',
    district: nearest ? nearest.district : '',
    lat,
    lon,
    method: 'gps',
    source: 'GPS 坐标',
  };
}

async function fallbackIpLocate(settings = {}) {
  const endpoint = getProxyEndpoint(settings);
  if (!endpoint) return null;
  try {
    const res = await fetch(`${endpoint}?action=ipgeo`, {
      headers: buildProxyHeaders(settings),
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data.city && Number.isFinite(Number(data.lat)) && Number.isFinite(Number(data.lon))) {
      return {
        city: data.city,
        district: data.district || '',
        lat: Number(data.lat),
        lon: Number(data.lon),
        method: 'ip',
        source: data.source || '网络 IP 定位',
      };
    }
  } catch {
    // Ignore
  }
  return null;
}

export async function locateCurrentDevice(settings = {}) {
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
      { enableHighAccuracy: false, timeout: 7000, maximumAge: 60000 }
    );
  });

  if (gpsResult.ok) {
    return resolveCoordsToCity(gpsResult.lat, gpsResult.lon, settings);
  }

  const ipLoc = await fallbackIpLocate(settings);
  if (ipLoc) {
    return ipLoc;
  }

  if (gpsResult.reason === 'denied') {
    throw new Error('未授权定位权限，请在手机设置中允许定位或点「切换城市」');
  }
  throw new Error('自动定位失败，请点「切换城市」手动选择所在城市');
}

export async function fetchLocalWeatherDelta(lat, lon, settings = {}) {
  const endpoint = getProxyEndpoint(settings);
  const baseQuery = `latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FShanghai&forecast_days=4`;
  let data = null;

  // 1. Prefer server-side proxy so mainland China users don't get blocked on Open-Meteo
  if (endpoint) {
    try {
      const res = await fetch(`${endpoint}?action=weather&lat=${lat}&lon=${lon}`, {
        headers: buildProxyHeaders(settings),
        signal: AbortSignal.timeout(8500),
      });
      if (res.ok) {
        const json = await res.json();
        if (json && json.current && json.daily && Array.isArray(json.daily.temperature_2m_max)) {
          data = json;
        }
      }
    } catch {
      // Fall through to direct Open-Meteo
    }
  }

  // 2. Direct fallback
  if (!data) {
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
    deltaSignals.push(`明天降温 ${Math.abs(diffMax)}°C（最高 ${tomorrowMax}°C），适合提醒添衣`);
  } else if (diffMax >= 4) {
    deltaSignals.push(`明天回暖 +${diffMax}°C（最高 ${tomorrowMax}°C），适合聊出门走走`);
  }
  if (tomorrowRain >= 50) {
    deltaSignals.push(`明天降水概率 ${tomorrowRain}%（${describeWmoCode(codes[1])}），可顺手提醒带伞`);
  } else if ((codes[1] === 0 || codes[1] === 1) && tomorrowMax >= 16 && tomorrowMax <= 28) {
    deltaSignals.push(`明天${describeWmoCode(codes[1])} ${tomorrowMin}~${tomorrowMax}°C，体感舒适宜散步探店`);
  }
  if (deltaSignals.length === 0) {
    deltaSignals.push(`今明气温平稳（${tomorrowMin}~${tomorrowMax}°C，${describeWmoCode(codes[1])}）`);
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

export async function fetchLocalPOIs(lat, lon, city, foodPrefs = [], settings = {}) {
  const endpoint = getProxyEndpoint(settings);

  // 1. Optional Amap enhanced search via proxy
  if (endpoint) {
    try {
      const headers = buildProxyHeaders(settings);
      const kw = foodPrefs.length > 0 ? foodPrefs.slice(0, 2).join('|') : '美食|咖啡馆|展馆';
      const url = `${endpoint}?action=amap&lat=${lat}&lon=${lon}&city=${encodeURIComponent(city || '')}&keywords=${encodeURIComponent(kw)}`;
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(7000) });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.places) && data.places.length > 0) {
          return { places: data.places, source: '高德本地实景 POI' };
        }
      }
    } catch {
      // Fall through to free Overpass OSM
    }
  }

  // 2. Free CORS-native OpenStreetMap Overpass API
  try {
    const query = `[out:json][timeout:8];(node["amenity"~"restaurant|cafe|tea|bar|ice_cream"]["name"](around:3500,${lat},${lon});node["tourism"~"museum|gallery"]["name"](around:4500,${lat},${lon});node["leisure"="park"]["name"](around:4000,${lat},${lon}););out body 28;`;
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: `data=${encodeURIComponent(query)}`,
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return { places: [], source: '未获取到周边 POI' };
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
        tea: '茶饮店',
        bar: '小酒馆',
        ice_cream: '甜品店',
        museum: '美术馆/博物馆',
        gallery: '艺术展馆',
        park: '公园散步',
      };
      const kind = kindMap[tags.amenity || tags.tourism || tags.leisure] || '好去处';
      const cuisine = tags.cuisine ? ` (${tags.cuisine})` : '';
      places.push({
        name,
        category: `${kind}${cuisine}`,
        address: tags['addr:street'] || '',
      });
      if (places.length >= 12) break;
    }
    return { places, source: 'OpenStreetMap 实时周边地点' };
  } catch {
    return { places: [], source: '周边雷达暂离线' };
  }
}

export async function fetchLocalNews(city, settings = {}) {
  const endpoint = getProxyEndpoint(settings);
  if (!endpoint || !city) return [];
  try {
    const headers = {};
    if (settings.accessCode) headers['X-Access-Code'] = settings.accessCode;
    const res = await fetch(`${endpoint}?action=news&city=${encodeURIComponent(city)}`, {
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data.items) ? data.items : [];
  } catch {
    return [];
  }
}

export async function refreshFullLocalIntel(cityObj, foodPrefs = [], settings = {}) {
  const { city, lat, lon } = cityObj;
  const [weatherRes, poiRes, newsRes] = await Promise.allSettled([
    fetchLocalWeatherDelta(lat, lon, settings),
    fetchLocalPOIs(lat, lon, city, foodPrefs, settings),
    fetchLocalNews(city, settings),
  ]);

  return {
    cityKey: `${city}_${lat}_${lon}`,
    updatedAt: new Date().toISOString(),
    weather: weatherRes.status === 'fulfilled' ? weatherRes.value : null,
    places: poiRes.status === 'fulfilled' ? poiRes.value.places : [],
    placesSource: poiRes.status === 'fulfilled' ? poiRes.value.source : '',
    news: newsRes.status === 'fulfilled' ? newsRes.value : [],
  };
}
