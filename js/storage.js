// 语桥 ChatSpark — 本机隐私存储层（IndexedDB/localStorage + JSON 备份）
const STORAGE_KEY = 'chatspark_state_v2';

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
    version: 2,
    myProfile: {
      city: '杭州',
      district: '西湖区',
      lat: 30.2741,
      lon: 120.1551,
      occupation: '产品与技术工作，日常作息规律',
      hobbies: ['探店美食', '羽毛球', '城市散步', '看电影'],
      vibe: '真诚松弛、不油腻、带一点冷幽默',
      defaultTone: 'warm',
      cityManuallyPicked: false,
      savedSpots: ['青芝坞安静小馆', '西湖边午后咖啡'],
    },
    settings: {
      connectionMode: 'same-origin', // same-origin | worker | direct
      proxyUrl: '',
      accessCode: '',
      apiBaseUrl: 'https://api.deepseek.com/chat/completions',
      apiKey: '',
      model: 'deepseek-chat',
      amapKey: '',
      theme: 'system', // system | light | dark
      dismissedInstallBanner: false,
    },
    activeProfileId: demoProfileId,
    profiles: [
      {
        id: demoProfileId,
        name: '林小满',
        stage: 'familiar',
        city: '杭州',
        district: '西湖区',
        lat: 30.2741,
        lon: 120.1551,
        occupation: '平面设计师 · 作息偏晚，周末爱逛展',
        foodPrefs: ['清淡本帮菜', '桂花拿铁', '微辣川菜'],
        interests: ['摄影看展', '猫狗宠物', 'Citywalk', '独立音乐'],
        taboos: ['忌聊前任', '不喜欢被催婚说教'],
        notes: '第一次见面聊得比较自然，说话温和但回复节奏不算特别快，适合用生活切片引导她分享。',
        hooks: [
          {
            id: 'hook_demo_1',
            content: '上次提到这周想去美术馆看新展',
            triggerHint: '周五晚或周末上午问她逛得怎么样',
            status: 'pending',
            createdAt: new Date().toISOString(),
          },
          {
            id: 'hook_demo_2',
            content: '最近在练手冲咖啡，但总觉得萃取偏酸',
            triggerHint: '早上或午休分享咖啡日常时顺带回访',
            status: 'pending',
            createdAt: new Date().toISOString(),
          },
        ],
      },
    ],
    dailyTopics: {
      updatedAt: '',
      scope: 'mixed',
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
      news: [],
      pinnedNewsTitles: [],
    },
  };
}

function deepMergeDefaults(raw) {
  const def = createDefaultState();
  if (!raw || typeof raw !== 'object') return def;
  return {
    ...def,
    ...raw,
    myProfile: { ...def.myProfile, ...(raw.myProfile || {}) },
    settings: { ...def.settings, ...(raw.settings || {}) },
    profiles: Array.isArray(raw.profiles) && raw.profiles.length > 0 ? raw.profiles : def.profiles,
    dailyTopics: { ...def.dailyTopics, ...(raw.dailyTopics || {}) },
    topicTrees: Array.isArray(raw.topicTrees) ? raw.topicTrees : [],
    localIntelCache: { ...def.localIntelCache, ...(raw.localIntelCache || {}) },
  };
}

export function loadState() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultState();
    const state = deepMergeDefaults(JSON.parse(raw));
    if (!state.profiles.some((p) => p.id === state.activeProfileId)) {
      state.activeProfileId = state.profiles[0].id;
    }
    return state;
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
  // Exclude client API key from plain filename hint? User explicitly backs up their own phone state cleanly.
  const payload = {
    exportedAt: new Date().toISOString(),
    app: 'ChatSpark-v2',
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
