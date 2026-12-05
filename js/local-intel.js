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

export const DOUYIN_APP_SEARCH_SCHEME = 'snssdk1128://search';

export function buildDouyinSearchUrl(query) {
  return `https://www.douyin.com/search/${encodeURIComponent(String(query || '').trim())}`;
}

const UI_NOISE_EXACT = new Set([
  '搜索',
  '取消',
  '猜你想搜',
  '历史记录',
  '全部',
  '综合',
  '视频',
  '用户',
  '直播',
  '商品',
  '抖音热榜',
  '热榜',
  '娱乐榜',
  '社会榜',
  '挑战榜',
  '种草榜',
  '上升榜',
  '同城榜',
  '热搜榜',
  '同城',
  '团购',
  '商城',
  '首页',
  '朋友',
  '消息',
  '我',
  '切换城市',
  '查看完整榜单',
  '更多榜单',
  '置顶',
  '热',
  '爆',
  '新',
  '荐',
]);

const PURE_STATUS_RE = /^(?:\d{1,2}:\d{2}|\d{1,3}%|5G|4G|3G|2G|Wi-?Fi|LTE|HD|VPN|中国移动|中国联通|中国电信)$/i;
const PURE_UPDATE_RE = /^(?:每分钟更新|实时更新|刚刚更新|.*更新于\s*\d.*)$/;
const PURE_RANK_RE = /^(?:TOP\s*)?\d{1,2}[.、．]?$/i;
const PURE_HEAT_RE = /^(?:热度\s*)?(\d+(?:\.\d+)?\s*[万wW千kK])(?:\s*(?:热度|人在看|万人在看|讨论|[热爆新荐置顶同城]))*$|^(?:热度\s*)?\d+(?:\.\d+)?\s*(?:人在看|讨论)$/;

export function parseDouyinCityBoardText(rawText, cityName = '') {
  const cleanCity = normalizeCityName(cityName);
  const cleanedShare = String(rawText || '')
    .replace(/https?:\/\/\S+/gi, '\n')
    .replace(/\d+\.\d+\s+[A-Za-z]{2,}\s+\d{2}\/\d{2}\s+[A-Za-z@:/]+/g, '\n')
    .replace(/复制打开抖音[^，。\n]*[，。]?/g, '\n')
    .replace(/打开抖音搜索[^，。\n]*[，。]?/g, '\n');

  const lines = cleanedShare
    .split(/\r?\n+/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const items = [];
  const seen = new Set();

  for (const rawLine of lines) {
    // Skip iOS status bar & UI navigation lines
    if (PURE_STATUS_RE.test(rawLine) || PURE_UPDATE_RE.test(rawLine) || PURE_RANK_RE.test(rawLine)) {
      continue;
    }
    if (UI_NOISE_EXACT.has(rawLine)) continue;
    // Skip combined UI navigation lines where all space-separated tokens are UI noise (e.g. "取消 搜索", "同城 团购 商城")
    const tokens = rawLine.replace(/^[<‹←>|/]+\s*/, '').split(/[\s|/·]+/).filter(Boolean);
    if (tokens.length > 0 && tokens.every((tk) => UI_NOISE_EXACT.has(tk) || PURE_STATUS_RE.test(tk))) {
      continue;
    }
    if (cleanCity && (rawLine === cleanCity || rawLine === `${cleanCity}市` || rawLine === `${cleanCity}榜` || rawLine === `${cleanCity}市榜`)) {
      continue;
    }
    if (/^[\u4e00-\u9fa5]{2,6}榜$/.test(rawLine)) continue;
    // Skip tab rows that contain 2+ board names like "抖音热榜 娱乐榜 赣州榜"
    const boardMatches = rawLine.match(/[\u4e00-\u9fa5]{2,5}榜/g);
    if (boardMatches && boardMatches.length >= 2 && rawLine.length <= 28) continue;

    // Attach standalone heat line (e.g. "156.2万 热") to previous topic
    const heatOnlyMatch = rawLine.match(PURE_HEAT_RE);
    if (heatOnlyMatch) {
      if (items.length > 0 && !items[items.length - 1].hotValue && heatOnlyMatch[1]) {
        items[items.length - 1].hotValue = heatOnlyMatch[1].replace(/\s+/g, '');
      }
      continue;
    }

    let line = rawLine;
    let hotValue = '';

    // Extract trailing heat value & badge (e.g. "话题名 156.2万 热")
    const tailHeat = line.match(/\s+(\d+(?:\.\d+)?\s*[万wW千kK])(?:\s*(?:热度|人在看|[热爆新荐]))?$/);
    if (tailHeat) {
      hotValue = tailHeat[1].replace(/\s+/g, '');
      line = line.slice(0, tailHeat.index).trim();
    } else {
      line = line.replace(/\s+(?:热|爆|新|荐)$/, '').trim();
    }

    // Strip leading ranking number ONLY when it is not part of a year/date/quantity/percentage
    const leadRank = line.match(
      /^(?:TOP\s*)?\d{1,2}(?![\d%月日号点年岁元块斤公里米天小时分钟万亿折倍家个条位名场次届期集部首度℃a-zA-Z])[.、．:\-\s]\s*(.+)$/i
    );
    if (leadRank) {
      line = leadRank[1].trim();
    }

    line = line.replace(/^[#·]+|[#·]+$/g, '').trim();
    if (line.length < 3 || UI_NOISE_EXACT.has(line)) continue;
    if (seen.has(line)) continue;

    seen.add(line);
    items.push({ title: line, hotValue });
    if (items.length >= 20) break;
  }

  return items;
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
