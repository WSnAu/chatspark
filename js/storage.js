// 语桥 ChatSpark — 本机存储层（支持 v2 -> v3 无损迁移）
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

export function createDefaultState() {
  const demoProfileId = 'prof_demo_xiaoman';
  return {
    version: 3,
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
    },
    settings: {
      provider: 'deepseek',
      apiBaseUrl: 'https://api.deepseek.com/chat/completions',
      apiKey: '',
      model: 'deepseek-chat',
      theme: 'system', // system | light | dark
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
      scope: 'mixed', // mixed | local | universal
      tone: 'warm',
      items: [],
    },
    topicTrees: [],
    activeTreeId: '',
    localIntelCache: {
      cityKey: '',
      updatedAt: '',
      weather: null,
      places: [],
      placesSource: '',
      douyinUpdatedAt: '',
      douyinSource: '',
      douyinLocal: [],
      douyinNational: [],
      pinnedHotspots: [],
      customHotspots: [],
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

  const rawIntel = raw.localIntelCache || {};
  const migratedPinned = Array.isArray(rawIntel.pinnedHotspots)
    ? rawIntel.pinnedHotspots
    : Array.isArray(rawIntel.pinnedNewsTitles)
      ? rawIntel.pinnedNewsTitles
      : [];

  return {
    ...def,
    ...raw,
    version: 3,
    myProfile: { ...def.myProfile, ...(raw.myProfile || {}) },
    settings: mergedSettings,
    profiles: Array.isArray(raw.profiles) && raw.profiles.length > 0 ? raw.profiles : def.profiles,
    dailyTopics: { ...def.dailyTopics, ...(raw.dailyTopics || {}) },
    topicTrees: Array.isArray(raw.topicTrees) ? raw.topicTrees : [],
    localIntelCache: {
      ...def.localIntelCache,
      ...rawIntel,
      pinnedHotspots: migratedPinned,
      customHotspots: Array.isArray(rawIntel.customHotspots) ? rawIntel.customHotspots : [],
      douyinLocal: Array.isArray(rawIntel.douyinLocal) ? rawIntel.douyinLocal : [],
      douyinNational: Array.isArray(rawIntel.douyinNational) ? rawIntel.douyinNational : [],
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

    // Seamless migration from v2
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
