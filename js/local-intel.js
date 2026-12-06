// 语桥 ChatSpark — 双城气象感知 & 对象所在市热榜（纯浏览器直连，无第三方代理）

export const CHINA_PRESET_CITIES = [
  { name: '赣州', province: '江西', district: '章贡区', lat: 25.8318, lon: 114.9336 },
  { name: '南昌', province: '江西', district: '东湖区', lat: 28.6829, lon: 115.8582 },
  { name: '九江', province: '江西', district: '浔阳区', lat: 29.7051, lon: 116.0019 },
  { name: '吉安', province: '江西', district: '吉州区', lat: 27.1130, lon: 114.9864 },
  { name: '抚州', province: '江西', district: '临川区', lat: 27.9479, lon: 116.3583 },
  { name: '上饶', province: '江西', district: '信州区', lat: 28.4549, lon: 117.9434 },
  { name: '景德镇', province: '江西', district: '珠山区', lat: 29.2688, lon: 117.1784 },
  { name: '萍乡', province: '江西', district: '安源区', lat: 27.6229, lon: 113.8543 },
  { name: '新余', province: '江西', district: '渝水区', lat: 27.8178, lon: 114.9174 },
  { name: '鹰潭', province: '江西', district: '月湖区', lat: 28.2602, lon: 117.0692 },
  { name: '宜春', province: '江西', district: '袁州区', lat: 27.8156, lon: 114.4168 },
  { name: '杭州', province: '浙江', district: '西湖区', lat: 30.2741, lon: 120.1551 },
  { name: '宁波', province: '浙江', district: '鄞州区', lat: 29.8683, lon: 121.5440 },
  { name: '温州', province: '浙江', district: '鹿城区', lat: 27.9943, lon: 120.6994 },
  { name: '嘉兴', province: '浙江', district: '南湖区', lat: 30.7468, lon: 120.7555 },
  { name: '绍兴', province: '浙江', district: '越城区', lat: 30.0303, lon: 120.5802 },
  { name: '上海', province: '上海', district: '静安区', lat: 31.2304, lon: 121.4737 },
  { name: '北京', province: '北京', district: '朝阳区', lat: 39.9042, lon: 116.4074 },
  { name: '广州', province: '广东', district: '天河区', lat: 23.1291, lon: 113.2644 },
  { name: '深圳', province: '广东', district: '南山区', lat: 22.5431, lon: 114.0579 },
  { name: '珠海', province: '广东', district: '香洲区', lat: 22.2710, lon: 113.5767 },
  { name: '佛山', province: '广东', district: '禅城区', lat: 23.0215, lon: 113.1214 },
  { name: '东莞', province: '广东', district: '南城街道', lat: 23.0207, lon: 113.7518 },
  { name: '惠州', province: '广东', district: '惠城区', lat: 23.1118, lon: 114.4162 },
  { name: '成都', province: '四川', district: '锦江区', lat: 30.5728, lon: 104.0668 },
  { name: '重庆', province: '重庆', district: '渝中区', lat: 29.5630, lon: 106.5516 },
  { name: '武汉', province: '湖北', district: '武昌区', lat: 30.5928, lon: 114.3055 },
  { name: '长沙', province: '湖南', district: '岳麓区', lat: 28.2282, lon: 112.9388 },
  { name: '南京', province: '江苏', district: '鼓楼区', lat: 32.0603, lon: 118.7969 },
  { name: '苏州', province: '江苏', district: '姑苏区', lat: 31.2989, lon: 120.5853 },
  { name: '无锡', province: '江苏', district: '梁溪区', lat: 31.4912, lon: 120.3119 },
  { name: '常州', province: '江苏', district: '天宁区', lat: 31.8112, lon: 119.9741 },
  { name: '厦门', province: '福建', district: '思明区', lat: 24.4798, lon: 118.0894 },
  { name: '福州', province: '福建', district: '鼓楼区', lat: 26.0745, lon: 119.2965 },
  { name: '泉州', province: '福建', district: '丰泽区', lat: 24.8741, lon: 118.6757 },
  { name: '西安', province: '陕西', district: '雁塔区', lat: 34.3416, lon: 108.9398 },
  { name: '青岛', province: '山东', district: '市南区', lat: 36.0671, lon: 120.3826 },
  { name: '济南', province: '山东', district: '历下区', lat: 36.6512, lon: 117.1201 },
  { name: '烟台', province: '山东', district: '芝罘区', lat: 37.4638, lon: 121.4479 },
  { name: '合肥', province: '安徽', district: '蜀山区', lat: 31.8206, lon: 117.2272 },
  { name: '郑州', province: '河南', district: '金水区', lat: 34.7466, lon: 113.6253 },
  { name: '洛阳', province: '河南', district: '洛龙区', lat: 34.6197, lon: 112.4540 },
  { name: '天津', province: '天津', district: '和平区', lat: 39.0842, lon: 117.2010 },
  { name: '沈阳', province: '辽宁', district: '和平区', lat: 41.8057, lon: 123.4315 },
  { name: '大连', province: '辽宁', district: '中山区', lat: 38.9140, lon: 121.6147 },
  { name: '哈尔滨', province: '黑龙江', district: '道里区', lat: 45.8038, lon: 126.5349 },
  { name: '长春', province: '吉林', district: '朝阳区', lat: 43.8171, lon: 125.3235 },
  { name: '石家庄', province: '河北', district: '长安区', lat: 38.0428, lon: 114.5149 },
  { name: '太原', province: '山西', district: '小店区', lat: 37.8706, lon: 112.5489 },
  { name: '南宁', province: '广西', district: '青秀区', lat: 22.8170, lon: 108.3665 },
  { name: '桂林', province: '广西', district: '秀峰区', lat: 25.2736, lon: 110.2990 },
  { name: '昆明', province: '云南', district: '五华区', lat: 25.0389, lon: 102.7183 },
  { name: '贵阳', province: '贵州', district: '南明区', lat: 26.6470, lon: 106.6302 },
  { name: '海口', province: '海南', district: '龙华区', lat: 20.0440, lon: 110.1999 },
  { name: '三亚', province: '海南', district: '吉阳区', lat: 18.2528, lon: 109.5119 },
  { name: '兰州', province: '甘肃', district: '城关区', lat: 36.0611, lon: 103.8343 },
];

const CITY_LANDMARKS = {
  赣州: [
    { name: '江南宋城历史文化街区', category: '街区' },
    { name: '郁孤台', category: '街区' },
    { name: '灶儿巷', category: '老街' },
    { name: '古浮桥', category: '江边' },
    { name: '赣州公园', category: '公园' },
    { name: '中央生态公园', category: '公园' },
    { name: '赣州市博物馆', category: '展馆' },
    { name: '渔湾里美食街', category: '美食' },
  ],
  南昌: [
    { name: '滕王阁', category: '地标' },
    { name: '万寿宫历史文化街区', category: '街区' },
    { name: '秋水广场', category: '江边' },
    { name: '八一广场', category: '地标' },
    { name: '蛤蟆街夜市', category: '美食' },
    { name: '江西省博物馆', category: '展馆' },
  ],
  杭州: [
    { name: '西湖湖滨步道', category: '公园' },
    { name: '小河直街', category: '街区' },
    { name: '南宋御街与河坊街', category: '老街' },
    { name: '大兜路历史街区', category: '街区' },
    { name: '浙江省博物馆', category: '展馆' },
  ],
  上海: [
    { name: '安福路与武康路', category: '街区' },
    { name: '徐汇滨江步道', category: '江边' },
    { name: '愚园路', category: '街区' },
    { name: '世纪公园', category: '公园' },
    { name: '上海博物馆', category: '展馆' },
  ],
  北京: [
    { name: '什刹海与南锣鼓巷', category: '街区' },
    { name: '亮马河国际风情水岸', category: '河畔' },
    { name: '朝阳公园', category: '公园' },
    { name: '五道营胡同', category: '老街' },
    { name: '中国美术馆', category: '展馆' },
  ],
  广州: [
    { name: '永庆坊', category: '街区' },
    { name: '东山口', category: '街区' },
    { name: '珠江夜游江边步道', category: '江边' },
    { name: '沙面岛', category: '公园' },
    { name: '广东省博物馆', category: '展馆' },
  ],
  深圳: [
    { name: '深圳湾公园日出剧场', category: '海边' },
    { name: '南头古城', category: '街区' },
    { name: '华侨城创意园', category: '街区' },
    { name: '莲花山公园', category: '公园' },
    { name: '深圳市当代艺术馆', category: '展馆' },
  ],
  成都: [
    { name: '玉林路街区', category: '街区' },
    { name: '望平街滨河路', category: '街区' },
    { name: '人民公园鹤鸣茶社', category: '公园' },
    { name: '东郊记忆', category: '文创园' },
    { name: '成都博物馆', category: '展馆' },
  ],
  重庆: [
    { name: '山城步道', category: '街区' },
    { name: '南滨路江边', category: '江边' },
    { name: '鹅岭二厂文创公园', category: '街区' },
    { name: '观音桥九街', category: '夜市' },
    { name: '三峡博物馆', category: '展馆' },
  ],
  武汉: [
    { name: '昙华林', category: '街区' },
    { name: '汉口江滩', category: '江边' },
    { name: '东湖绿道', category: '公园' },
    { name: '黎黄陂路', category: '老街' },
    { name: '湖北省博物馆', category: '展馆' },
  ],
  长沙: [
    { name: '太平老街与坡子街', category: '美食' },
    { name: '橘子洲头', category: '公园' },
    { name: '谢子龙影像艺术馆', category: '展馆' },
    { name: '渔人码头江边', category: '江边' },
    { name: '湖南博物院', category: '展馆' },
  ],
  南京: [
    { name: '颐和路与先锋书店', category: '街区' },
    { name: '老门东', category: '街区' },
    { name: '玄武湖公园', category: '公园' },
    { name: '科巷', category: '美食' },
    { name: '南京博物院', category: '展馆' },
  ],
  苏州: [
    { name: '平江路', category: '老街' },
    { name: '山塘街', category: '街区' },
    { name: '金鸡湖月光码头', category: '湖边' },
    { name: '十全街', category: '街区' },
    { name: '苏州博物馆', category: '展馆' },
  ],
  厦门: [
    { name: '沙坡尾艺术西区', category: '街区' },
    { name: '环岛路木栈道', category: '海边' },
    { name: '中山路与八市', category: '美食' },
    { name: '植物园', category: '公园' },
  ],
  福州: [
    { name: '三坊七巷', category: '街区' },
    { name: '烟台山商业漫步街区', category: '街区' },
    { name: '上下杭', category: '老街' },
    { name: '闽江公园', category: '公园' },
  ],
  西安: [
    { name: '洒金桥与回民街', category: '美食' },
    { name: '大雁塔南广场与大唐不夜城', category: '街区' },
    { name: '城墙南门步道', category: '地标' },
    { name: '陕西历史博物馆', category: '展馆' },
  ],
  青岛: [
    { name: '八大关与小麦岛', category: '海边' },
    { name: '大学路与龙江路', category: '街区' },
    { name: '台东夜市', category: '美食' },
    { name: '栈桥海滨', category: '海边' },
  ],
  合肥: [
    { name: '淮河路步行街与罍街', category: '美食' },
    { name: '合柴1972文创园', category: '街区' },
    { name: '天鹅湖公园', category: '公园' },
    { name: '安徽博物院', category: '展馆' },
  ],
  宁波: [
    { name: '南塘老街', category: '街区' },
    { name: '宁波老外滩', category: '江边' },
    { name: '月湖公园', category: '公园' },
    { name: '宁波博物院', category: '展馆' },
  ],
  珠海: [
    { name: '情侣路与爱情邮局', category: '海边' },
    { name: '北山大院', category: '街区' },
    { name: '海韵城日月贝', category: '地标' },
    { name: '野狸岛公园', category: '公园' },
  ],
  景德镇: [
    { name: '陶溪川文创街区', category: '街区' },
    { name: '雕塑瓷厂明清园', category: '市集' },
    { name: '御窑博物馆', category: '展馆' },
    { name: '抚州弄夜市', category: '美食' },
  ],
  九江: [
    { name: '浔阳江景区与锁江楼', category: '江边' },
    { name: '甘棠湖公园', category: '公园' },
    { name: '大中路步行街', category: '街区' },
  ],
  吉安: [
    { name: '后河梦回庐陵', category: '街区' },
    { name: '能仁巷历史文化街区', category: '老街' },
    { name: '白鹭洲公园', category: '公园' },
  ],
  上饶: [
    { name: '水南街文化街区', category: '街区' },
    { name: '信江书院江边', category: '江边' },
    { name: '陆羽公园', category: '公园' },
  ],
};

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

  if (localMatches.length > 0) {
    return localMatches.slice(0, 6);
  }

  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(clean)}&count=6&language=zh&format=json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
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

    return remote.slice(0, 6);
  } catch {
    return localMatches;
  }
}

async function resolveCoordsToCity(lat, lon) {
  try {
    const bdcUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=zh`;
    const res = await fetch(bdcUrl, { signal: AbortSignal.timeout(2800) });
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

function buildDeltaSignals(todayMax, tomorrowMax, tomorrowMin, tomorrowDesc, tomorrowRain = 0) {
  const diffMax = tomorrowMax - todayMax;
  const deltaSignals = [];
  if (diffMax <= -4) {
    deltaSignals.push(`明天降温 ${Math.abs(diffMax)}°C（最高 ${tomorrowMax}°C）`);
  } else if (diffMax >= 4) {
    deltaSignals.push(`明天回暖 +${diffMax}°C（最高 ${tomorrowMax}°C）`);
  }
  if (tomorrowRain >= 50) {
    deltaSignals.push(`明天降水概率 ${tomorrowRain}%（${tomorrowDesc}）`);
  }
  if (deltaSignals.length === 0) {
    deltaSignals.push(`明天 ${tomorrowMin}~${tomorrowMax}°C ${tomorrowDesc}`);
  }
  return deltaSignals;
}

async function fetchDomesticWeather(cityName) {
  const clean = normalizeCityName(cityName);
  if (!clean) return null;
  try {
    const res = await fetch(`https://60s.viki.moe/v2/weather/forecast?query=${encodeURIComponent(clean)}`, {
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const data = json?.data;
    if (!data || !Array.isArray(data.daily_forecast) || data.daily_forecast.length === 0) return null;

    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const upcoming = data.daily_forecast.filter((d) => String(d.date || '') >= todayStr);
    const days = upcoming.length > 0 ? upcoming : data.daily_forecast.slice(-4);

    const todayRow = days[0] || {};
    const tomorrowRow = days[1] || todayRow;
    const hourly0 = Array.isArray(data.hourly_forecast) ? data.hourly_forecast[0] : null;

    const currentTemp = Math.round(Number(hourly0?.temperature ?? todayRow.max_temperature ?? 20));
    const currentDesc = String(hourly0?.condition || todayRow.day_condition || '多云').trim();
    const todayMax = Math.round(Number(todayRow.max_temperature ?? currentTemp));
    const tomorrowMax = Math.round(Number(tomorrowRow.max_temperature ?? todayMax));
    const tomorrowMin = Math.round(Number(tomorrowRow.min_temperature ?? currentTemp));
    const tomorrowDesc = String(tomorrowRow.day_condition || '多云').trim();
    const tomorrowRain = /雨|雪/.test(tomorrowDesc) ? 70 : 0;

    return {
      currentTemp,
      apparentTemp: currentTemp,
      currentDesc,
      windSpeed: 0,
      deltaSignals: buildDeltaSignals(todayMax, tomorrowMax, tomorrowMin, tomorrowDesc, tomorrowRain),
      forecastDays: days.slice(0, 4).map((d) => ({
        date: d.date,
        text: String(d.day_condition || '多云'),
        min: Math.round(Number(d.min_temperature ?? 0)),
        max: Math.round(Number(d.max_temperature ?? 0)),
        rainProb: /雨|雪/.test(String(d.day_condition || '')) ? 70 : 0,
      })),
    };
  } catch {
    return null;
  }
}

export async function fetchLocalWeatherDelta(lat, lon, cityName = '') {
  if (cityName) {
    const domestic = await fetchDomesticWeather(cityName);
    if (domestic) return domestic;
  }

  const baseQuery = `latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FShanghai&forecast_days=4`;
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${baseQuery}`, {
    signal: AbortSignal.timeout(4500),
  });
  if (!res.ok) throw new Error('天气接口暂时不可用');
  const data = await res.json();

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
    deltaSignals: buildDeltaSignals(todayMax, tomorrowMax, tomorrowMin, describeWmoCode(codes[1]), tomorrowRain),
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

export function fetchLocalPOIs(lat, lon, cityName = '') {
  const clean = normalizeCityName(cityName || '');
  const list = CITY_LANDMARKS[clean] || [];
  return {
    places: list.slice(0, 8),
    source: list.length ? '本地常见去处' : '',
  };
}

export function buildDouyinSearchUrl(query) {
  return `https://www.douyin.com/search/${encodeURIComponent(String(query || '').trim())}`;
}

export async function refreshFullLocalIntel({ myLoc, partnerLoc }) {
  const myCity = normalizeCityName(myLoc.city || '赣州');
  const partnerCity = normalizeCityName(partnerLoc.city || myCity);
  const sameCity = myCity === partnerCity;

  const myWeatherPromise = fetchLocalWeatherDelta(myLoc.lat, myLoc.lon, myCity);
  const partnerWeatherPromise = sameCity ? myWeatherPromise : fetchLocalWeatherDelta(partnerLoc.lat, partnerLoc.lon, partnerCity);
  const poiRes = fetchLocalPOIs(partnerLoc.lat, partnerLoc.lon, partnerCity);

  const [myWRes, partnerWRes] = await Promise.allSettled([
    myWeatherPromise,
    partnerWeatherPromise,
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
    partnerPlaces: poiRes.places || [],
    partnerPlacesSource: poiRes.source || '',
  };
}

async function fetchJsonSoft(url, timeoutMs = 3500) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

const NATIONAL_FEED_TTL_MS = 15 * 60 * 1000;
let nationalFeedCache = { ts: 0, baidu: [], weibo: [], douyin: [] };

function sanitizeHttpUrl(rawUrl, fallbackUrl = '') {
  const s = String(rawUrl || '').trim();
  if (/^https?:\/\//i.test(s)) return s;
  return fallbackUrl;
}

function extractItemsFromFeed(json, sourceName, fallbackUrlFn, limit = 12) {
  const list = Array.isArray(json?.data) ? json.data : Array.isArray(json?.list) ? json.list : [];
  const seen = new Set();
  const out = [];
  for (const it of list) {
    const title = String(it?.title || it?.word || '').trim().replace(/\s+/g, ' ');
    if (!title || seen.has(title)) continue;
    seen.add(title);
    const desc = String(it?.desc || '').trim().replace(/\s+/g, ' ');
    const url = sanitizeHttpUrl(it?.url || it?.link, fallbackUrlFn(title));
    out.push({ title, desc, url, sourceName });
    if (out.length >= limit) break;
  }
  return out;
}

async function fetchPlatformHot(primaryUrl, fallbackUrl, sourceName, fallbackUrlFn, limit = 12) {
  const attempt = async (u) => {
    const json = await fetchJsonSoft(u, 3200);
    const items = extractItemsFromFeed(json, sourceName, fallbackUrlFn, limit);
    if (items.length === 0) throw new Error('empty');
    return items;
  };
  const tasks = [attempt(primaryUrl)];
  if (fallbackUrl) tasks.push(attempt(fallbackUrl));
  try {
    return await Promise.any(tasks);
  } catch {
    return [];
  }
}

async function fetchRecentCityNews(query, maxAgeDays = 60, limit = 8) {
  const rssUrl = `https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss`;
  const apiUrl = `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(rssUrl)}`;
  const json = await fetchJsonSoft(apiUrl, 3500);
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
    const url = sanitizeHttpUrl(it?.link || it?.url, `https://www.baidu.com/s?wd=${encodeURIComponent(title)}`);
    parsed.push({ ts, dateTag, title, url, sourceName: '本地资讯' });
  }

  parsed.sort((a, b) => b.ts - a.ts);
  const seen = new Set();
  const out = [];
  for (const item of parsed) {
    if (seen.has(item.title)) continue;
    seen.add(item.title);
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

export function buildQuickSearchLinks(query) {
  const q = String(query || '').trim();
  if (!q) return [];
  const enc = encodeURIComponent(q);
  return [
    { site: '百度搜索', title: `在百度查看「${q}」`, url: `https://www.baidu.com/s?wd=${enc}` },
    { site: '微博热搜', title: `在微博查看「${q}」`, url: `https://s.weibo.com/weibo?q=${enc}` },
    { site: '抖音搜索', title: `在抖音查看「${q}」`, url: buildDouyinSearchUrl(q) },
  ];
}

const LOCAL_OFFICIAL_ACCOUNTS = {
  赣州: ['赣州发布', '赣州文旅', '赣南红', '章贡发布', '赣州大剧院'],
  南昌: ['南昌发布', '南昌文旅', '天下英雄城'],
  九江: ['九江发布', '九江文旅'],
  吉安: ['吉安发布', '吉安文旅'],
  抚州: ['抚州发布', '抚州文旅'],
  上饶: ['上饶发布', '上饶文旅'],
  景德镇: ['景德镇发布', '景德镇文旅', '陶溪川'],
  杭州: ['杭州发布', '杭州文广旅游发布'],
  上海: ['上海发布', '乐游上海'],
  北京: ['北京发布', '文旅北京'],
  广州: ['中国广州发布', '广州市文化广电旅游局'],
  深圳: ['深圳发布', '文旅深圳'],
  成都: ['成都发布', '文旅成都'],
  重庆: ['重庆发布', '重庆文旅'],
  武汉: ['武汉发布', '武汉市文化和旅游局'],
  长沙: ['长沙发布', '文旅长沙'],
  南京: ['南京发布', '南京文旅'],
  苏州: ['苏州发布', '好玩苏州'],
  厦门: ['厦门发布', '厦门文旅'],
  福州: ['福州发布', '遇见福州'],
  西安: ['西安发布', '西安文旅之声'],
  青岛: ['青岛发布', '青岛市文化和旅游局'],
  合肥: ['合肥发布', '合肥文旅'],
  宁波: ['宁波发布', '宁波文旅'],
  珠海: ['珠海发布', '珠海文旅'],
};

export function getTargetOfficialSources(cityName) {
  const city = normalizeCityName(cityName || '赣州');
  const local = LOCAL_OFFICIAL_ACCOUNTS[city] || [`${city}发布`, `${city}文旅`, `${city}广播电视台`];
  return {
    national: ['人民日报', '新华社', '央视新闻', '澎湃新闻', '三联生活周刊'],
    local,
  };
}

export async function fetchLiveHotFeeds(cityName, { includeCityNews = true } = {}) {
  const city = normalizeCityName(cityName || '赣州');
  const hasFreshNational =
    Date.now() - nationalFeedCache.ts < NATIONAL_FEED_TTL_MS &&
    nationalFeedCache.baidu.length + nationalFeedCache.weibo.length + nationalFeedCache.douyin.length > 0;

  const nationalPromise = hasFreshNational
    ? Promise.resolve([nationalFeedCache.baidu, nationalFeedCache.weibo, nationalFeedCache.douyin])
    : Promise.all([
        fetchPlatformHot(
          'https://v2.xxapi.cn/api/baiduhot',
          'https://60s.viki.moe/v2/baidu/hot',
          '百度热搜',
          (t) => `https://www.baidu.com/s?wd=${encodeURIComponent(t)}`,
          10
        ),
        fetchPlatformHot(
          'https://v2.xxapi.cn/api/weibohot',
          'https://60s.viki.moe/v2/weibo',
          '微博热搜',
          (t) => `https://s.weibo.com/weibo?q=${encodeURIComponent(t)}`,
          10
        ),
        fetchPlatformHot(
          'https://v2.xxapi.cn/api/douyinhot',
          'https://60s.viki.moe/v2/douyin',
          '抖音热榜',
          (t) => buildDouyinSearchUrl(t),
          10
        ),
      ]);

  const [[baiduRaw, weiboRaw, douyinRaw], cityNewsMain, cityNewsOfficial, cityShowsA, cityShowsB] = await Promise.all([
    nationalPromise,
    includeCityNews ? fetchRecentCityNews(city, 60, 6) : Promise.resolve([]),
    includeCityNews ? fetchRecentCityNews(`${city}发布 ${city}文旅`, 45, 6) : Promise.resolve([]),
    includeCityNews ? fetchRecentCityNews(`${city} 演唱会 音乐节`, 75, 6) : Promise.resolve([]),
    includeCityNews ? fetchRecentCityNews(`${city} 文旅 演出`, 60, 6) : Promise.resolve([]),
  ]);

  if (!hasFreshNational && baiduRaw.length + weiboRaw.length + douyinRaw.length > 0) {
    nationalFeedCache = { ts: Date.now(), baidu: baiduRaw, weibo: weiboRaw, douyin: douyinRaw };
  }

  const mergeDatedItems = (lists, maxCount) => {
    const seen = new Set();
    const merged = [];
    for (const item of lists.flat()) {
      if (!item?.title || seen.has(item.title)) continue;
      seen.add(item.title);
      merged.push(item);
    }
    merged.sort((a, b) => b.ts - a.ts);
    return merged.slice(0, maxCount);
  };

  const cityNewsRaw = mergeDatedItems([cityNewsOfficial, cityNewsMain], 8);
  const cityShowsRaw = mergeDatedItems([cityShowsA, cityShowsB], 8);

  const sourceMap = {};
  let seq = 1;
  const register = (item, text) => {
    const id = `S${seq++}`;
    sourceMap[id] = {
      id,
      title: item.title,
      url: item.url,
      site: item.sourceName,
      dateTag: item.dateTag || '',
    };
    return `[${id}] ${text}`;
  };

  const baidu = baiduRaw.map((it) =>
    register(it, it.desc && it.desc !== it.title ? `${it.title}（${it.desc.slice(0, 26)}）` : it.title)
  );
  const weibo = weiboRaw.map((it) => register(it, it.title));
  const douyin = douyinRaw.map((it) => register(it, it.title));
  const cityNews = cityNewsRaw.map((it) => register(it, `[${it.dateTag}] ${it.title}`));
  const cityShows = cityShowsRaw.map((it) => register(it, `[${it.dateTag}] ${it.title}`));

  const totalCount = baidu.length + weibo.length + douyin.length + cityNews.length + cityShows.length;
  return {
    baidu,
    weibo,
    douyin,
    cityNews,
    cityShows,
    sourceMap,
    totalCount,
    fetchedAt: new Date().toISOString(),
  };
}
