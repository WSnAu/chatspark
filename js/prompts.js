// 语桥 ChatSpark — 中文相亲对话思路引擎（双城气象对比 + 对象市榜 + 资料变更感知）
import { buildWeatherContrast, getTargetOfficialSources, normalizeCityName } from './local-intel.js';
import { STAGE_LABELS, TONE_LABELS } from './storage.js';

function getTimeContext() {
  const now = new Date();
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const month = now.getMonth() + 1;
  const season = month >= 3 && month <= 5 ? '春季' : month >= 6 && month <= 8 ? '夏季' : month >= 9 && month <= 11 ? '秋季' : '冬季';
  const hour = now.getHours();
  let period = '白天';
  if (hour < 9) period = '早晨出门前';
  else if (hour < 12) period = '上午工作时段';
  else if (hour < 14) period = '午休饭点';
  else if (hour < 18) period = '下午茶时段';
  else if (hour < 21) period = '晚饭后放松时段';
  else period = '睡前松弛时段';
  return {
    dateStr: now.toLocaleDateString('zh-CN'),
    month,
    season,
    weekday: weekdays[now.getDay()],
    hour,
    period,
  };
}

function formatContextSummary(myProfile, partner, localIntel) {
  const myCity = normalizeCityName(myProfile.city || '赣州');
  const partnerCity = normalizeCityName(partner.city || myCity);
  const isCrossCity = Boolean(myCity && partnerCity && myCity !== partnerCity);

  const myW = localIntel?.myWeather;
  const partnerW = isCrossCity ? localIntel?.partnerWeather : myW;

  const myWeatherLine = myW
    ? `${myCity} ${myW.currentTemp}°C（${myW.currentDesc}，${(myW.deltaSignals || []).join('；')}）`
    : `${myCity} 暂无实时天气`;
  const partnerWeatherLine = partnerW
    ? `${partnerCity} ${partnerW.currentTemp}°C（${partnerW.currentDesc}，${(partnerW.deltaSignals || []).join('；')}）`
    : `${partnerCity} 暂无实时天气`;
  const contrastLine = isCrossCity ? buildWeatherContrast(myCity, myW, partnerCity, partnerW) : '同城天气一致';

  const verifiedPlaces = [
    ...(myProfile.savedSpots || []).map((s) => `${s}（我私藏去处）`),
    ...(localIntel?.partnerPlaces || []).slice(0, 8).map((p) => `${p.name}（${partnerCity}${p.category}）`),
  ];

  // Strictly use partner's imported Douyin city board & pinned items
  const pinnedHot = localIntel?.pinnedHotspots || [];
  const boardItems = (localIntel?.cityBoards?.[partnerCity]?.items || []).slice(0, 8).map((h) => h.title);
  const cityHotspots = Array.from(new Set([...pinnedHot, ...boardItems])).slice(0, 8);

  const myChanges = (myProfile.changeLog || []).slice(0, 5).map((c) => `[${c.time}] ${c.text}`);
  const partnerChanges = (partner.changeLog || []).slice(0, 8).map((c) => `[${c.time}] ${c.text}`);

  return {
    myCity,
    partnerCity,
    isCrossCity,
    myWeatherLine,
    partnerWeatherLine,
    contrastLine,
    verifiedPlaces,
    cityHotspots,
    myChanges,
    partnerChanges,
  };
}

export const SHUORENHUA_CHAT_RULES = `【说人话（shuorenhua v2.8.0）去 AI 味核心规范】
1. 先删包装再动笔：删掉纯招呼、空预告和AI开场套话（严禁出现“忽然好奇一个问题：”“对了，突然想起……”“刚看到一个挺有意思的事一下子想到你——”“不得不说”“值得一提的是”“其实说白了”）。
2. 禁用高频 AI 腔与文艺鸡汤：绝对不要出现“松弛感、氛围感、治愈、小确幸、仪式感、烟火气、双向奔赴、打工人的电量、拉满、天花板、破防、灵魂、回血”等模板词。
3. 去翻译腔与对称排比：不写“不仅……而且……”“不是……而是……”“与其……不如……”；把名词堆叠还原成日常动词，写手机单手就能发出的 1~2 句大白话。
4. 降夸饰、保事实、留口气：删掉“超级、特别、极其、完美、绝了”等空洞程度词；保留具体事实、数字、条件与时间，不替发消息的人强行装熟或过度热情。
5. 交稿前逐句默读：听着像真人在微信里随口打出来的才留，只要像公众号文案、客服话术或相亲教案，立刻重写。`;

export function buildShuorenhuaRewritePrompt({ text, tone, contextHint = '', previousVersion = '' }) {
  const toneName = TONE_LABELS[tone] || '温和真诚';
  const systemPrompt = `你是精通《说人话》（shuorenhua v2.8.0）的中文微信口语编辑。任务是把带“AI味/文案味”的开场白改成真人在微信里随手发出的 1~2 句大白话。
核心编辑规则：
1. 保留原文真实意思、时间地点事实、对象关系和原本的分寸，绝不凭空编造新经历、店名或事件。
2. 狠删空洞铺垫、预告语和套话（如“忽然好奇一个问题：”“对了，突然想起……”“顺口采访一下：”“不得不说”）。
3. 删掉 AI 高频词与夸饰副词（如“松弛感、氛围感、治愈、小确幸、仪式感、特别、超级、极其、完美”）。
4. 去掉工整排比和书面名词堆叠，保留“${toneName}”的真人微信说话语气，自然、短促、好接话（14~45字）。
5. 不判断“AI 含量”，不使用 Emoji，不要加引号，不输出任何解释或前缀，只直接输出改好后的纯文本一句或两句。`;

  const userPrompt = `原开场白：${text}
${contextHint ? `上下文线索：${contextHint}` : ''}
${previousVersion ? `上一版改写（请换一种更自然的口吻，不要重复）：${previousVersion}` : ''}
请按“说人话”规则直接输出改写后的微信开场白：`;

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
}

export function buildDailyTopicsPrompt({ myProfile, partner, localIntel, scope, tone, moodTags, customContext, excludeTitles = [] }) {
  const timeInfo = getTimeContext();
  const stageName = STAGE_LABELS[partner.stage] || '熟悉好感';
  const toneName = TONE_LABELS[tone] || '温和真诚';
  const ctx = formatContextSummary(myProfile, partner, localIntel);
  const pendingHooks = (partner.hooks || []).filter((h) => h.status === 'pending');

  const scopeRule =
    scope === 'local'
      ? `【范围倾向：贴近双方所在地】5 张卡片至少 4 张围绕「${ctx.partnerCity}天气 / ${ctx.partnerCity}市榜热点 / 双城温差对照」展开。${ctx.isCrossCity ? '注意双方异地：不要把我的天气当成她的天气，可自然用两地天气反差或关心她那边的天气与活动。' : ''}`
      : scope === 'universal'
        ? '【范围倾向：不限地域】5 张卡片聚焦小事回访、我的日常片段、共同兴趣与轻松问答，不硬扯天气或地点。'
        : `【范围倾向：智能混合】5 张卡片中：2 张结合${ctx.isCrossCity ? '双城温差或她所在市（' + ctx.partnerCity + '）天气与市榜热点' : '本地天气或' + ctx.partnerCity + '市榜热点'}，3 张围绕她的待回访小事、生活日常片段与兴趣共鸣。`;

  const systemPrompt = `你是一位懂分寸的中文聊天参谋。请严格按以下铁律撰写开场：
1. 【拒绝审讯式查户口】：不要连发“吃了吗/在干嘛/周末干嘛”式的问答。先说一件眼前的具体小事或见闻，再留一个好接话的口子。
2. 【双城差异意识】：如果本人与对象不在同一个城市，绝对不能混淆两地天气和热点。本人感受的是本城天气，关心她或聊本地活动时要围绕「她所在的市」。
3. 【敏感捕捉近期资料变化】：下方「近期资料变化」记录了用户刚刚修改的本人或对象信息。生成开场时务必自然体现新变化，切忌输出过期信息。
4. 【零虚构地点】：绝不编造店名，引用热榜话题时要像真人随口提起，不要像新闻播报。保持“${toneName}”的真人微信口吻（14~45 字，不使用 Emoji）。
5. ${SHUORENHUA_CHAT_RULES}
6. 【严格返回 JSON】：只输出合法 JSON 对象，字段尽量简练。`;

  const userPrompt = `请生成 5 个今天的微信开场建议。

【时间与双城气象】
- 时间：${timeInfo.dateStr} ${timeInfo.weekday} ${timeInfo.period}
- 我所在地：${ctx.myCity} ${myProfile.district || ''}｜天气：${ctx.myWeatherLine}
- 她所在地：${ctx.partnerCity} ${partner.district || ''}｜天气：${ctx.partnerWeatherLine}
- 双城对比：${ctx.contrastLine}
- 当下情境：${moodTags.length ? moodTags.join('、') : '日常闲聊'}
- 眼前背景：${customContext || '无'}

【我的近况】
- 状态：${myProfile.occupation || '正常上班'}
- 兴趣：${(myProfile.hobbies || []).join('、') || '散步、美食'}
- 沟通气质：${myProfile.vibe || '真实平实'}

【她的最新档案】
- 昵称：${partner.name}
- 当前阶段：${stageName}
- 职业作息：${partner.occupation || '未填写'}
- 口味喜好与忌口：${(partner.foodPrefs || []).join('、') || '暂无'}
- 兴趣标签：${(partner.interests || []).join('、') || '暂无'}
- 忌讳雷区（严禁触碰）：${(partner.taboos || []).join('、') || '无'}
- 备注：${partner.notes || '无'}
- 待回访小事：${pendingHooks.length ? pendingHooks.map((h) => `「${h.content}」(时机:${h.triggerHint || '随时'})`).join('；') : '暂无'}

【近期资料变化（生成时需重点照顾这些更新）】
- 我的变化：${ctx.myChanges.length ? ctx.myChanges.join('；') : '暂无新改动'}
- 她的变化：${ctx.partnerChanges.length ? ctx.partnerChanges.join('；') : '暂无新改动'}

【她所在市（${ctx.partnerCity}）参考】
- 已核实真实地点：${ctx.verifiedPlaces.length ? ctx.verifiedPlaces.join('、') : '暂无具体店名（勿编造）'}
- ${ctx.partnerCity}市榜热点：${ctx.cityHotspots.length ? ctx.cityHotspots.join(' | ') : '暂无'}

${excludeTitles.length ? `【避开上次标题与角度】\n请换新角度，不要重复以下主题：\n- ${excludeTitles.join('\n- ')}` : ''}

${scopeRule}

严格返回 JSON：
{
  "topics": [
    {
      "id": "t1",
      "category": "天气关怀 | 双城对比 | ${ctx.partnerCity}市榜 | 小事回访 | 日常片段 | 兴趣共鸣 | 轻松二选一",
      "isLocal": true,
      "title": "5到10字短标题",
      "opener": "14到45字真人微信开场白，无铺垫套话",
      "whyItWorks": "18字以内大白话点拨",
      "linkedHook": "关联的变化、小事或热榜词条，没有留空字符串",
      "riskGuard": {
        "level": "green",
        "tip": "15字以内分寸提醒"
      }
    }
  ]
}`;

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
}

export function buildTopicTreePrompt({ myProfile, partner, localIntel, topicTitle, extraContext, tone }) {
  const stageName = STAGE_LABELS[partner.stage] || '熟悉好感';
  const toneName = TONE_LABELS[tone] || '温和真诚';
  const ctx = formatContextSummary(myProfile, partner, localIntel);

  const systemPrompt = `你是一位懂分寸的中文聊天参谋。围绕一个切入点推演接话思路，包含两种开场、三种典型回应分支、收尾与轻邀约契机。
要求：
1. 注意本人（${ctx.myCity}）与对象（${ctx.partnerCity}）是否异地，异地时线下邀约要结合实际，别当成同城随时约晚饭。
2. 充分参考「近期资料变化」，顺应最新的阶段、口味、忌讳和城市变更。
3. ${SHUORENHUA_CHAT_RULES}
4. 不使用 Emoji，语言像真人微信打字，尽量精炼。只输出合法 JSON。`;

  const userPrompt = `围绕以下主题推演接话思路：
- 话题切入点：${topicTitle}
- 补充背景：${extraContext || '无'}
- 语感倾向：${toneName}
- 我（${ctx.myCity}，${ctx.myWeatherLine}）：${myProfile.occupation || '上班族'}，兴趣：${(myProfile.hobbies || []).join('、')}
- 她（${partner.name}，${stageName}，在 ${ctx.partnerCity}，${ctx.partnerWeatherLine}）：口味 ${(partner.foodPrefs || []).join('、') || '未知'}，兴趣 ${(partner.interests || []).join('、') || '未知'}，雷区 ${(partner.taboos || []).join('、') || '无'}
- 近期资料变化：${[...ctx.partnerChanges.slice(0, 4), ...ctx.myChanges.slice(0, 2)].join('；') || '无'}
- ${ctx.partnerCity}市榜热点：${ctx.cityHotspots.slice(0, 3).join('、') || '无'}

严格输出 JSON（每条回复控制在 15~45 字大白话，无套话）：
{
  "title": "主题标题",
  "summary": "25字以内推进思路",
  "openers": [
    { "style": "温和真诚", "text": "真人微信开场1", "note": "10字以内场景说明" },
    { "style": "轻松随意", "text": "真人微信开场2", "note": "10字以内场景说明" }
  ],
  "branches": [
    {
      "id": "b_positive",
      "type": "positive",
      "label": "她积极接茬（回得较长或分享细节）",
      "partnerExample": "她可能会回：……",
      "strategy": "18字以内应对思路",
      "replyOptions": ["接话1", "接话2"],
      "riskTip": "15字以内分寸提醒"
    },
    {
      "id": "b_brief",
      "type": "brief",
      "label": "她回得简短（如“哈哈是呀”“还好”）",
      "partnerExample": "她可能会回：哈哈是呀 / 刚忙完",
      "strategy": "18字以内应对思路",
      "replyOptions": ["短回复1", "短回复2"],
      "riskTip": "15字以内分寸提醒"
    },
    {
      "id": "b_reverse",
      "type": "reverse",
      "label": "她反问“你呢？”",
      "partnerExample": "她可能会回：我还行，你平时呢？",
      "strategy": "18字以内应对思路",
      "replyOptions": ["接话1", "接话2"],
      "riskTip": "15字以内分寸提醒"
    }
  ],
  "closingTip": "聊到气氛正好时怎么自然收尾（25字以内）",
  "inviteHook": "怎么自然带出线下见面契机（28字以内）"
}`;

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
}

export function buildExpandNodePrompt({ myProfile, partner, topicTitle, branchLabel, parentStrategy, actualReplyOrFocus, tone }) {
  const stageName = STAGE_LABELS[partner.stage] || '熟悉好感';
  const toneName = TONE_LABELS[tone] || '温和真诚';
  const latestChanges = (partner.changeLog || []).slice(0, 3).map((c) => c.text).join('；');

  const systemPrompt = `你是中文聊天参谋，帮用户沿着当前对话继续往下接一层。
${SHUORENHUA_CHAT_RULES}
不使用 Emoji，回复选项写 1~2 句手机打字的真人话，只输出合法 JSON。`;
  const userPrompt = `当前对话上下文：
- 主题：${topicTitle}
- 当前分支：${branchLabel}
- 上一步思路：${parentStrategy}
- 她刚回复的内容 / 想聊的方向：${actualReplyOrFocus || '请沿着当前分支自然推进一层'}
- 她：${partner.name}（${stageName}，在${partner.city || myProfile.city}，兴趣：${(partner.interests || []).join('、')}，雷区：${(partner.taboos || []).join('、') || '无'}）
- 近期资料变化：${latestChanges || '无'}
- 语感：${toneName}，我的背景：${myProfile.occupation || ''}（在${myProfile.city}）

输出 JSON：
{
  "nodeTitle": "本轮接话切口（8到14字）",
  "partnerContext": "对当下气氛的判断（18字以内）",
  "strategy": "这一轮怎么回（20字以内）",
  "replyOptions": ["自然回复1", "自然回复2"],
  "riskTip": "15字以内分寸提醒",
  "nextPivot": "下轮可顺势转向的方向（20字以内）"
}`;

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
}

export function buildExtractHooksPrompt({ partner, chatNotes }) {
  const systemPrompt = `你是对话记忆整理助手。从用户的聊后简短记录中，提炼出过几天值得自然回访的小事、新发现的饮食偏好或兴趣、以及需要注意的忌讳。只输出合法 JSON。`;
  const userPrompt = `对象：${partner.name}（${STAGE_LABELS[partner.stage] || partner.stage}）
已知兴趣：${(partner.interests || []).join('、') || '无'}
已知忌讳：${(partner.taboos || []).join('、') || '无'}

今天的聊后记录：
"""
${chatNotes}
"""

严格输出 JSON（没有新发现的字段返回空数组）：
{
  "hooks": [
    { "content": "后续可回访的具体小事", "triggerHint": "适合什么时候提起" }
  ],
  "newInterests": ["新发现的兴趣"],
  "newFoodPrefs": ["新发现的口味偏好或忌口"],
  "newTaboos": ["新发现的雷区"],
  "summaryTip": "一句简短实在的节奏建议"
}`;

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
}

/* ------------------ 离线示例兜底 ------------------ */

export function buildDemoDailyTopics({ myProfile, partner, localIntel, scope }) {
  const myCity = normalizeCityName(myProfile.city || '赣州');
  const partnerCity = normalizeCityName(partner.city || myCity);
  const isCrossCity = myCity !== partnerCity;

  const myW = localIntel?.myWeather;
  const partnerW = isCrossCity ? localIntel?.partnerWeather : myW;

  const weatherText = isCrossCity
    ? myW && partnerW
      ? `我这边${myCity}今天 ${myW.currentTemp}°C ${myW.currentDesc}，看你那边${partnerCity} ${partnerW.currentTemp}°C ${partnerW.currentDesc}`
      : `我看天气说${partnerCity}这两天早晚温差有点明显`
    : partnerW
      ? `${partnerCity}今天 ${partnerW.currentTemp}°C（${partnerW.currentDesc}）`
      : `${partnerCity}这几天早晚有点微凉`;

  const boardItems = localIntel?.cityBoards?.[partnerCity]?.items || [];
  const firstHotspot =
    localIntel?.pinnedHotspots?.[0] ||
    boardItems[0]?.title ||
    `${partnerCity}周末街区美食`;

  const pendingHook = (partner.hooks || []).find((h) => h.status === 'pending');
  const latestChange = partner.changeLog?.[0]?.text || myProfile.changeLog?.[0]?.text || '';
  const firstPlace = localIntel?.partnerPlaces?.[0]?.name || myProfile.savedSpots?.[0] || '';

  const localCards = [
    {
      id: 'demo_weather',
      category: isCrossCity ? '双城对比' : '天气关怀',
      isLocal: true,
      title: isCrossCity ? `${myCity}与${partnerCity}的温差` : `${partnerCity}天凉关心`,
      opener: isCrossCity
        ? `${weatherText}，感觉两地差得还挺多的。你出门记得看下温度，别穿少了。`
        : `刚出门发现${weatherText}，差点穿少了。你这两天早晚通勤记得多带件外套。`,
      whyItWorks: isCrossCity
        ? '先分享自己这边的体感，再自然带到她所在城市的天气，有真实的挂念感。'
        : '先说自己差点穿少的真实小事再关心她，没有说教感。',
      linkedHook: isCrossCity ? `${myCity} ↔ ${partnerCity}气象` : `${partnerCity}天气`,
      riskGuard: { level: 'green', tip: '点到为止即可，别连续追问穿了几件' },
    },
    {
      id: 'demo_city_board',
      category: `${partnerCity}市榜`,
      isLocal: true,
      title: `聊起「${firstHotspot.slice(0, 12)}」`,
      opener: `最近同城热榜上总看到「${firstHotspot}」，你平时周末去过那边吗，还是本地人一般都躲着人多去别处逛？`,
      whyItWorks: `借「${partnerCity}热榜」里的日常话题自然请教当地人的真实感受，轻松不生硬。`,
      linkedHook: firstHotspot,
      riskGuard: { level: 'green', tip: '保持随口一聊的语气，别像背新闻标题' },
    },
  ];

  const universalCards = [
    {
      id: 'demo_hook',
      category: latestChange ? '近况更新' : '小事回访',
      isLocal: false,
      title: latestChange ? '顺应近期新变化' : pendingHook ? '回访上次提到的小事' : '最近循环的歌',
      opener: latestChange
        ? `想起你最近${latestChange.replace(/^[^：]+：/, '')}，这方面平时你更看重哪一块？`
        : pendingHook
          ? `上次你说的「${pendingHook.content.replace(/^上次提到/, '')}」，后来去成没？`
          : '刚才单曲循环一首老歌才发现很久没听这首了，你平时走路听歌多还是听播客多？',
      whyItWorks: latestChange
        ? '刚改过的资料直接接进聊天，显得有把她说过的话记在心上。'
        : '记住对方随口提过的小事，比干问“在干嘛”更容易接下去。',
      linkedHook: latestChange || (pendingHook ? pendingHook.content : ''),
      riskGuard: { level: 'green', tip: '顺口问一句就行，别像核对清单一样追问细节' },
    },
    {
      id: 'demo_slice',
      category: '日常片段',
      isLocal: false,
      title: firstPlace ? `路过想到${firstPlace.slice(0, 8)}` : '下班后喘口气',
      opener: firstPlace
        ? `晚上出去吹了会儿风，路过${firstPlace}那边人不多。你今天手头事忙完了没？`
        : '刚把今天的事忙完，正给自己泡杯茶歇会儿。你今天加班多吗，还是已经收工了？',
      whyItWorks: '先说自己下班在干嘛，留个小口子给她接工作或下班状态。',
      linkedHook: firstPlace || '',
      riskGuard: { level: 'green', tip: '她说还在忙的话，叮嘱一句早点歇着就收住' },
    },
    {
      id: 'demo_fun',
      category: '周末闲聊',
      isLocal: false,
      title: '周末怎么歇',
      opener: '周末要是有整天空闲，你一般是出门晒太阳觅食，还是直接在家睡到自然醒？',
      whyItWorks: '几乎不用动脑的二选一，正好顺便摸一下她的周末作息。',
      linkedHook: '',
      riskGuard: { level: 'yellow', tip: '不管选哪边，顺着她平时的习惯往下问一句就好' },
    },
  ];

  if (scope === 'local') {
    return [localCards[0], localCards[1], { ...universalCards[1], isLocal: true }, universalCards[0], universalCards[2]];
  }
  if (scope === 'universal') {
    return [
      ...universalCards,
      {
        ...universalCards[1],
        id: 'demo_u4',
        title: '小时候爱买的小吃',
        opener: '刚才路过校门口看到炸串摊，想起以前放学总要买一串。你小时候有没有现在很少见的小零食？',
      },
      {
        ...universalCards[2],
        id: 'demo_u5',
        title: '下饭老电影',
        opener: '周末想找部不用费脑子的片子吃饭时看，你平时重刷过最多次的电影是哪部？',
      },
    ];
  }
  return [localCards[0], universalCards[0], localCards[1], universalCards[1], universalCards[2]];
}

export function buildDemoTopicTree({ topicTitle, myProfile, partner }) {
  const cleanTitle = topicTitle || '从日常小事聊到周末去处';
  const myCity = normalizeCityName(myProfile?.city || '赣州');
  const partnerCity = normalizeCityName(partner?.city || myCity);
  const isCrossCity = myCity !== partnerCity;

  return {
    title: cleanTitle,
    summary: '先用眼前一件小事开场，看她回得长短决定继续深聊还是及时收尾。',
    openers: [
      {
        style: '温和真诚',
        text: `这两天看大家都在说「${cleanTitle}」，你平时周末一般往哪边逛多一点？`,
        note: '适合熟悉初期，有具体话头',
      },
      {
        style: '轻松随意',
        text: `关于「${cleanTitle}」我也正好纠结过，你平时一般怎么选？`,
        note: '适合已经熟络、平时会互开玩笑的阶段',
      },
    ],
    branches: [
      {
        id: 'b_positive',
        type: 'positive',
        label: '她积极接茬（回得较长或主动分享细节）',
        partnerExample: '“哈哈我也挺喜欢的！上次去还遇到一件挺好玩的事……”',
        strategy: '先接住她提到的点，再补一段自己的真经历，换着讲故事。',
        replyOptions: [
          '居然这么巧，我上次过去也碰到过类似的事，当时也是吓一跳。',
          '听着就挺热闹的，不过那边晚上人多，下次去我倒想试下旁边那条安静点的小路。',
        ],
        riskTip: '别连问三个问题，讲完自己的事留点空让她接。',
      },
      {
        id: 'b_brief',
        type: 'brief',
        label: '她回得简短（如“哈哈是呀”“还好吧”）',
        partnerExample: '“哈哈是呀”“还好，刚忙完”',
        strategy: '绝不追问“为什么/怎么了”，顺手给个台阶让她先忙或歇着。',
        replyOptions: [
          '刚忙完先歇口气，晚点闲了再聊，不打扰你吃饭。',
          '懂，忙了一天估计也懒得捧着手机打字，今晚早点休息。',
        ],
        riskTip: '回得短大多是在忙或慢热，及时停手更体面。',
      },
      {
        id: 'b_reverse',
        type: 'reverse',
        label: '她反问“你呢？”',
        partnerExample: '“我还行，你平时下班一般怎么安排？”',
        strategy: '说一个具体细节 + 自己的真实看法 + 顺口问她一句。',
        replyOptions: [
          '我平时下班大多先去吃碗热汤，周末再找家附近没去过的小店转转，你那边平时有什么常去的地方？',
          '今天下班顺路走了二十分钟回家，吹完风人清醒不少。你平时晚饭后习惯散步吗？',
        ],
        riskTip: '两三句话说完就行，别写成自我介绍。',
      },
    ],
    closingTip: '聊到刚说完一个好玩的梗、气氛还不错的时候，主动说句“不耽误你早点休息，明儿聊”，比聊到没话干尬好得多。',
    inviteHook: isCrossCity
      ? `目前在${myCity}与${partnerCity}两地，可先轻约：“等后面忙完找个周末我去${partnerCity}逛逛，到时你当回向导带我转转？”`
      : '她要是顺着聊起哪条街或想吃的菜，顺口接一句：“那这周末天气还行，要不要一起去尝尝？”',
  };
}

export function buildDemoExpandedNode({ branchLabel, actualReplyOrFocus }) {
  const focus = (actualReplyOrFocus || branchLabel || '当前话题').slice(0, 14);
  return {
    nodeTitle: `顺着「${focus}」继续聊`,
    partnerContext: '当下聊得顺畅，适合从这件事转到各自的日常习惯。',
    strategy: '抓住她话里的一个具体的词追问感受，同时补一句自己的想法。',
    replyOptions: [
      '被你一说我也想去了，不过你一般挑这种地方最看重哪一点？',
      '我也差不多，平时宁愿多走两步找清静一点的地方坐着。',
    ],
    riskTip: '每轮发一两句短话就行，别写太长。',
    nextPivot: '要是她继续热聊，下轮就可以顺势带出下次见面的约法。',
  };
}

export function buildCityHotBoardPrompt({ myProfile, partner, localIntel, liveFeeds = null, searchMode = 'external_feeds', excludeTitles = [] }) {
  const timeInfo = getTimeContext();
  const ctx = formatContextSummary(myProfile, partner, localIntel);
  const officialSources = getTargetOfficialSources(ctx.partnerCity);

  const systemPrompt = `你是一位熟悉中国各地市井烟火与当代生活趋势的资深生活编辑。请以主流新闻机构公众号（${officialSources.national.join('、')}等）和目标城市当地政务/文旅公众号（${officialSources.local.join('、')}等）近期发布的公开推文为核心信源，辅以百度热搜、微博热搜、抖音热榜交叉印证，严格按规则编制 10 条客观、真实的今日热榜，由「5 条国内热榜」和「5 条目标城市当地热榜」共同组成。
核心铁律：
1. 【严格 10 条 · 双域五维均衡】：必须输出恰好 10 条互不重复的热榜（国内 5 条 + 当地城市 5 条），且两边各自完整覆盖以下 5 个维度（即每个维度恰好 2 条：国内 1 条、当地 1 条）：
   - 应季（结合当前月份、节气与实测天气/寒潮预警；国内聊全国范围的时令风物或南北温差，当地结合实测天气、本地花期/采摘或物候变化）
   - 寻味（国内聊当下流行的饮食热点、时令小吃或茶饮咖啡话题，当地结合文旅号推荐或本地真实特色菜系、夜宵美食节与应季风味，严禁虚构不存在的具体店名）
   - 街区（国内聊热门文旅街区、Citywalk 目的地或特色市集，当地结合文旅号动向与本地真实知名街区、江边、公园、新开步道的去处）
   - 共鸣（优先参考权威新闻号与当地政务号的民生实用动态及全网热搜；国内涵盖近期国内热点新闻、公共突发事件、社会热议民生新规或通勤日常共鸣，当地涵盖目标城市近期真实本地热点新闻、交通新线路/通车变化、惠民消费券、市政民生与突发动态）
   - 文娱（国内聊近期热映影视剧综、热门演唱会/音乐节话题、国民级文化现象或展览潮流；当地优先展示目标城市文旅/剧院公众号近期或即将举办的演唱会、音乐节、Livehouse、话剧/脱口秀、非遗灯会市集或景区免票活动，若无明确近期演出资讯再补充本地文化地标或展馆）
2. 【内容筛子铁律（重中之重）】：
   - 坚决过滤（严禁上榜）：领导会议报道、文件精神学习、人事任免公示、宏观工作总结、招商招标通稿、空泛口号、极端血腥负面或往年旧闻。
   - 优先提炼：从新闻/政务号只保留普通人真正关心且拿得出去聊的实用热点（城市交通新变化、民生便利新规、消费券/惠民福利、重大公共热议、天气寒潮提醒）；从文旅/本地号优先提取演唱会、音乐节、灯会市集、景区免票、新开公园、周末出游路线。
   - 标题去官腔：把公文式长标题改写成 10~20 字鲜活、客观、像热搜词条的日常说法，不带 Emoji、不写成政务简报或鸡汤。
3. 【真实性与防编造铁律】：严禁凭空捏造不存在的虚假新闻、虚假突发事件、虚假演唱会/音乐节日期、虚假明星场次、虚假网红店名或未经证实的谣言，同时剔除明显过时的往年旧闻。若某维度缺少实时资讯支撑，不得虚构具体事件与时间，应自动落脚到真实可核验的公共民生议题、季节变化或本地生活实况。
4. 【严格返回 JSON】：只输出合法 JSON 对象，不要附加解释。`;

  const baiduLine = (liveFeeds?.baidu || []).slice(0, 10).join('；') || '暂未获取到实时榜单';
  const weiboLine = (liveFeeds?.weibo || []).slice(0, 10).join('；') || '暂未获取到实时榜单';
  const douyinLine = (liveFeeds?.douyin || []).slice(0, 10).join('；') || '暂未获取到实时榜单';
  const cityNewsBlock = (liveFeeds?.cityNews || []).length
    ? liveFeeds.cityNews.map((x) => `- ${x}`).join('\n')
    : '- 暂未获取到近期本地新闻';
  const cityShowsBlock = (liveFeeds?.cityShows || []).length
    ? liveFeeds.cityShows.map((x) => `- ${x}`).join('\n')
    : '- 暂未获取到明确近期演出资讯（严禁虚构场次日期，可改写本地文化地标或周末逛街去处）';

  const localRetrievalSection =
    searchMode === 'native_search'
      ? `【当地实时联网检索任务（已开启多源联网搜索）】
- 请主动联网检索「${officialSources.local.join('、')}」等当地政务与文旅公众号近 15 天发布的公开推文与活动资讯（如本地文旅活动、演唱会/音乐节、景区惠民政策、交通新变化与本地民生热点）
- 请同时联网检索「${officialSources.national.join('、')}」等新闻机构公众号近 7 天高关注民生公共热点，结合上方百度/微博/抖音热榜交叉提炼国内 5 条
- 必须严格过一遍【内容筛子】：坚决剔除会议、文件、人事与招标通稿，当地「文娱」优先展示近期或即将举办的演唱会/音乐节/演出/灯会市集，当地「共鸣」提炼交通民生与本地热点
- 只采信近期或即将发生的真实资讯，严禁引用往年旧闻，也严禁编造未查证的日期或嘉宾`
      : `【${ctx.partnerCity}近期实时新闻参考】
${cityNewsBlock}

【${ctx.partnerCity}近期演唱会/音乐节/文旅演出资讯（当地文娱优先采用）】
${cityShowsBlock}`;

  const userPrompt = `请参考指定新闻机构与当地政务/文旅公众号近期动态，并结合百度热搜、微博热搜、抖音热榜，编制 10 条今日热榜：5 条国内热榜 + 5 条「${ctx.partnerCity}」当地热榜。

【时空与气象】
- 当前日期：${timeInfo.dateStr} ${timeInfo.weekday}（${timeInfo.month}月 · ${timeInfo.season}）
- 目标城市：${ctx.partnerCity} ${partner.district || ''}
- 该城实测天气：${ctx.partnerWeatherLine}

【定向参考公众号信源】
- 国内新闻机构：${officialSources.national.join('、')}
- 当地政务与文旅：${officialSources.local.join('、')}

【今日实时全网热榜参考】
- 百度热搜：${baiduLine}
- 微博热搜：${weiboLine}
- 抖音热榜：${douyinLine}

${localRetrievalSection}

【当地已核实真实地点】
- ${ctx.verifiedPlaces.length ? ctx.verifiedPlaces.join('、') : '暂无具体店名（严禁虚构，只聊真实街区或菜系品类）'}

${excludeTitles.length ? `【避免与上一批重复】\n请换新角度，不要重复以下标题：\n- ${excludeTitles.join('\n- ')}` : ''}

严格输出 JSON：
{
  "items": [
    {
      "scope": "国内 | 当地",
      "title": "10到20字热榜标题",
      "tag": "应季 | 寻味 | 街区 | 共鸣 | 文娱",
      "angle": "18字以内的客观亮点或看点说明"
    }
  ]
}`;

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
}

export function buildDemoCityHotBoard({ partnerCity = '赣州', weather }) {
  const city = normalizeCityName(partnerCity || '赣州');
  const now = new Date();
  const month = now.getMonth() + 1;
  const season = month >= 3 && month <= 5 ? '春天' : month >= 6 && month <= 8 ? '夏天' : month >= 9 && month <= 11 ? '秋天' : '冬天';
  const weatherDesc = weather ? `${weather.currentTemp}°C ${weather.currentDesc}` : `${season}早晚微凉`;
  const deltaSignal = (weather?.deltaSignals?.[0] || `${city}早晚温差渐显`).replace(/（[^）]*）/g, '');

  return [
    { scope: '国内', title: `${month}月南北温差拉大穿衣层次热议`, tag: '应季', angle: '换季早晚温差成全国日常焦点' },
    { scope: '国内', title: `${season}街头热饮与时令小吃风潮`, tag: '寻味', angle: '应季现做热食与低糖茶饮受关注' },
    { scope: '国内', title: '周末老城慢游与城市步道热度走高', tag: '街区', angle: '日常城市漫步成周末主流选择' },
    { scope: '国内', title: '近期民生出行与职场作息节奏热议', tag: '共鸣', angle: '公共出行效率与下班减压话题关注度高' },
    { scope: '国内', title: '近期院线口碑片与线下小剧场回暖', tag: '文娱', angle: '轻量文化消费与周末观演持续升温' },
    { scope: '当地', title: `${city}${weatherDesc}出行穿衣与体感提醒`, tag: '应季', angle: `${deltaSignal}` },
    { scope: '当地', title: `${city}入夜人气旺的特色小炒与热汤`, tag: '寻味', angle: '本地老饕常去的应季烟火风味' },
    { scope: '当地', title: `傍晚去${city}江边老街与公园散步`, tag: '街区', angle: '适合日常慢走放空的本地去处' },
    { scope: '当地', title: `${city}早晚高峰通勤体感与下班节奏`, tag: '共鸣', angle: '本地日常出行与城内民生关注点' },
    { scope: '当地', title: `${city}周末展馆市集与本地文化地标`, tag: '文娱', angle: '轻松好逛的本地休闲文化去处' },
  ];
}

