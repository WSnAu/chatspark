// 语桥 ChatSpark — 本机存储层（支持 v2 -> v3 无损迁移 & 资料变更追踪）
const STORAGE_KEY = 'chatspark_state_v3';
const LEGACY_STORAGE_KEY = 'chatspark_state_v2';

export const STAGE_LABELS = {
  icebreak: '破冰初识',
  familiar: '熟悉好感',
  ambiguous: '情绪升温',
  dating: '邀约窗口',
  steady: '稳定相处',
};

export const STAGE_ORDER = ['icebreak', 'familiar', 'ambiguous', 'dating', 'steady'];

export const TONE_LABELS = {
  warm: '温和真诚',
  humorous: '轻松幽默',
  artsy: '松弛文艺',
  playful: '微甜调侃',
};

export function generateId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function formatShortTime(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

export function recordChangeLog(targetObj, entries) {
  if (!targetObj || !Array.isArray(entries) || entries.length === 0) return false;
  const nowStr = formatShortTime(new Date());
  const list = Array.isArray(targetObj.changeLog) ? targetObj.changeLog : [];
  const stamped = entries
    .map((text) => String(text || '').trim())
    .filter(Boolean)
    .map((text) => ({ time: nowStr, text }));
  if (stamped.length === 0) return false;
  targetObj.changeLog = [...stamped, ...list].slice(0, 18);
  targetObj.updatedAt = new Date().toISOString();
  return true;
}

function diffListField(label, oldArr, newArr) {
  const a = Array.isArray(oldArr) ? oldArr : [];
  const b = Array.isArray(newArr) ? newArr : [];
  const added = b.filter((x) => !a.includes(x));
  const removed = a.filter((x) => !b.includes(x));
  const changes = [];
  if (added.length > 0) changes.push(`新增${label}：${added.join('、')}`);
  if (removed.length > 0) changes.push(`移除${label}：${removed.join('、')}`);
  return changes;
}

export function diffMyProfile(before, after) {
  const changes = [];
  if ((before.city || '') !== (after.city || '')) {
    changes.push(`我的所在地由「${before.city || '未填'}」改为「${after.city || '未填'}」`);
  }
  if ((before.district || '') !== (after.district || '')) {
    changes.push(`我的区县调整为「${after.district || '未填'}」`);
  }
  if ((before.occupation || '') !== (after.occupation || '')) {
    changes.push(`我的日常状态更新为「${after.occupation || '未填'}」`);
  }
  if ((before.vibe || '') !== (after.vibe || '')) {
    changes.push(`沟通气质调整为「${after.vibe || '未填'}」`);
  }
  changes.push(...diffListField('我的兴趣', before.hobbies, after.hobbies));
  changes.push(...diffListField('私藏去处', before.savedSpots, after.savedSpots));
  return changes;
}

export function diffPartnerProfile(before, after) {
  const changes = [];
  if ((before.name || '') !== (after.name || '')) {
    changes.push(`称呼由「${before.name || '未填'}」改为「${after.name || '未填'}」`);
  }
  if ((before.city || '') !== (after.city || '')) {
    changes.push(`所在市由「${before.city || '未填'}」改为「${after.city || '未填'}」`);
  }
  if ((before.district || '') !== (after.district || '')) {
    changes.push(`常驻区域改为「${after.district || '未填'}」`);
  }
  if ((before.stage || '') !== (after.stage || '')) {
    changes.push(
      `关系阶段由「${STAGE_LABELS[before.stage] || before.stage}」调整为「${STAGE_LABELS[after.stage] || after.stage}」`
    );
  }
  if ((before.occupation || '') !== (after.occupation || '')) {
    changes.push(`职业作息更新为「${after.occupation || '未填'}」`);
  }
  if ((before.notes || '') !== (after.notes || '')) {
    changes.push('更新了她的个人备注');
  }
  changes.push(...diffListField('口味偏好', before.foodPrefs, after.foodPrefs));
  changes.push(...diffListField('兴趣标签', before.interests, after.interests));
  changes.push(...diffListField('忌讳雷区', before.taboos, after.taboos));
  return changes;
}

export function createDefaultState() {
  const demoProfileId = 'prof_demo_xiaoman';
  return {
    version: 3,
    profileVersion: 1,
    myProfile: {
      city: '赣州',
      province: '江西',
      district: '章贡区',
      lat: 25.8318,
      lon: 114.9336,
      occupation: '日常工作规律，周末喜欢到处走走',
      hobbies: ['寻味小吃', '羽毛球', '江边散步', '看电影'],
      vibe: '真诚松弛、不油腻、带一点冷幽默',
      defaultTone: 'warm',
      cityManuallyPicked: false,
      savedSpots: ['郁孤台历史文化街区', '章江边晚风步道'],
      updatedAt: '',
      changeLog: [],
    },
    settings: {
      provider: 'deepseek',
      apiBaseUrl: 'https://api.deepseek.com/chat/completions',
      apiKey: '',
      model: 'deepseek-chat',
      theme: 'system',
      dismissedInstallBanner: false,
    },
    activeProfileId: demoProfileId,
    profiles: [
      {
        id: demoProfileId,
        name: '林小满',
        stage: 'familiar',
        city: '赣州',
        district: '章贡区',
        lat: 25.8318,
        lon: 114.9336,
        occupation: '平面设计师 · 作息偏晚，周末爱逛街区拍照',
        foodPrefs: ['清淡小炒', '烫皮', '桂花拿铁', '微辣赣菜'],
        interests: ['摄影看展', '猫狗宠物', '老街散步', '独立音乐'],
        taboos: ['忌聊前任', '不喜欢被催婚说教'],
        notes: '第一次见面聊得比较自然，说话温和但回复节奏不算快，适合用具体的生活小事切入。',
        updatedAt: '',
        changeLog: [],
        hooks: [
          {
            id: 'hook_demo_1',
            content: '上次提到这周想去郁孤台附近逛逛新开的市集',
            triggerHint: '周五傍晚或周六上午顺口问她逛得怎么样',
            status: 'pending',
            createdAt: new Date().toISOString(),
          },
          {
            id: 'hook_demo_2',
            content: '最近在学手冲咖啡，总觉得豆子萃取偏酸',
            triggerHint: '下午茶或午休聊饮品时顺带回访',
            status: 'pending',
            createdAt: new Date().toISOString(),
          },
        ],
      },
    ],
    dailyTopics: {
      updatedAt: '',
      generatedAtProfileVersion: 0,
      scope: 'mixed',
      tone: 'warm',
      items: [],
    },
    topicTrees: [],
    activeTreeId: '',
    localIntelCache: {
      myWeather: null,
      myWeatherCityKey: '',
      partnerWeather: null,
      partnerWeatherCityKey: '',
      partnerPlaces: [],
      partnerPlacesSource: '',
      cityBoards: {},
      pinnedHotspots: [],
    },
  };
}

function deepMergeDefaults(raw) {
  const def = createDefaultState();
  if (!raw || typeof raw !== 'object') return def;

  const rawSettings = raw.settings || {};
  const mergedSettings = {
    provider: rawSettings.provider || def.settings.provider,
    apiBaseUrl: rawSettings.apiBaseUrl || def.settings.apiBaseUrl,
    apiKey: rawSettings.apiKey || '',
    model: rawSettings.model || def.settings.model,
    theme: ['system', 'light', 'dark'].includes(rawSettings.theme) ? rawSettings.theme : 'system',
    dismissedInstallBanner: Boolean(rawSettings.dismissedInstallBanner),
  };

  const myProfile = {
    ...def.myProfile,
    ...(raw.myProfile || {}),
    changeLog: Array.isArray(raw.myProfile?.changeLog) ? raw.myProfile.changeLog : [],
  };

  const rawProfiles = Array.isArray(raw.profiles) && raw.profiles.length > 0 ? raw.profiles : def.profiles;
  const profiles = rawProfiles.map((p) => ({
    ...def.profiles[0],
    ...p,
    city: String(p.city || myProfile.city || '赣州').replace(/市$/, '').trim(),
    changeLog: Array.isArray(p.changeLog) ? p.changeLog : [],
    hooks: Array.isArray(p.hooks) ? p.hooks : [],
  }));

  const rawIntel = raw.localIntelCache || {};
  const cityBoards =
    rawIntel.cityBoards && typeof rawIntel.cityBoards === 'object' ? { ...rawIntel.cityBoards } : {};

  // Migrate legacy customHotspotsByCity / customHotspots into cityBoards
  if (rawIntel.customHotspotsByCity && typeof rawIntel.customHotspotsByCity === 'object') {
    for (const [city, arr] of Object.entries(rawIntel.customHotspotsByCity)) {
      if (!Array.isArray(arr) || arr.length === 0) continue;
      const existing = cityBoards[city]?.items || [];
      const seen = new Set(existing.map((x) => x.title));
      const merged = [
        ...arr.filter((t) => t && !seen.has(t)).map((title) => ({ title, hotValue: '' })),
        ...existing,
      ];
      cityBoards[city] = {
        updatedAt: cityBoards[city]?.updatedAt || new Date().toISOString(),
        items: merged.slice(0, 20),
      };
    }
  }
  if (Array.isArray(rawIntel.customHotspots) && rawIntel.customHotspots.length > 0) {
    const fallbackCity = myProfile.city || '赣州';
    const existing = cityBoards[fallbackCity]?.items || [];
    const seen = new Set(existing.map((x) => x.title));
    cityBoards[fallbackCity] = {
      updatedAt: cityBoards[fallbackCity]?.updatedAt || new Date().toISOString(),
      items: [
        ...rawIntel.customHotspots.filter((t) => t && !seen.has(t)).map((title) => ({ title, hotValue: '' })),
        ...existing,
      ].slice(0, 20),
    };
  }

  return {
    ...def,
    ...raw,
    version: 3,
    profileVersion: Number(raw.profileVersion) || 1,
    myProfile,
    settings: mergedSettings,
    profiles,
    dailyTopics: { ...def.dailyTopics, ...(raw.dailyTopics || {}) },
    topicTrees: Array.isArray(raw.topicTrees) ? raw.topicTrees : [],
    localIntelCache: {
      myWeather: rawIntel.myWeather || rawIntel.weather || null,
      myWeatherCityKey: rawIntel.myWeatherCityKey || '',
      partnerWeather: rawIntel.partnerWeather || null,
      partnerWeatherCityKey: rawIntel.partnerWeatherCityKey || '',
      partnerPlaces: Array.isArray(rawIntel.partnerPlaces)
        ? rawIntel.partnerPlaces
        : Array.isArray(rawIntel.places)
          ? rawIntel.places
          : [],
      partnerPlacesSource: rawIntel.partnerPlacesSource || rawIntel.placesSource || '',
      cityBoards,
      pinnedHotspots: Array.isArray(rawIntel.pinnedHotspots) ? rawIntel.pinnedHotspots : [],
    },
  };
}

export function loadState() {
  try {
    const rawV3 = window.localStorage.getItem(STORAGE_KEY);
    if (rawV3) {
      const state = deepMergeDefaults(JSON.parse(rawV3));
      if (!state.profiles.some((p) => p.id === state.activeProfileId)) {
        state.activeProfileId = state.profiles[0].id;
      }
      return state;
    }

    const rawV2 = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (rawV2) {
      const migrated = deepMergeDefaults(JSON.parse(rawV2));
      if (!migrated.profiles.some((p) => p.id === migrated.activeProfileId)) {
        migrated.activeProfileId = migrated.profiles[0].id;
      }
      saveState(migrated);
      return migrated;
    }

    return createDefaultState();
  } catch (err) {
    console.warn('读取本地状态失败，已回退默认配置', err);
    return createDefaultState();
  }
}

export function saveState(state) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('保存本地状态失败', err);
  }
}

export function getActiveProfile(state) {
  return state.profiles.find((p) => p.id === state.activeProfileId) || state.profiles[0];
}

export function exportBackupJSON(state) {
  const payload = {
    exportedAt: new Date().toISOString(),
    app: 'ChatSpark-v3',
    data: state,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  a.href = url;
  a.download = `chatspark-backup-${day}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function parseBackupJSON(text) {
  const parsed = JSON.parse(text);
  const data = parsed && parsed.data ? parsed.data : parsed;
  if (!data || !Array.isArray(data.profiles)) {
    throw new Error('备份文件格式不正确，缺少对象档案数据');
  }
  return deepMergeDefaults(data);
}
