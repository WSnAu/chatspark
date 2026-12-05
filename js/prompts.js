// 语桥 ChatSpark — 中文相亲结构化 Prompt 引擎（融合 qingsheng-skill / Monica / DMAssistant / Prompt-Map）
import { STAGE_LABELS, TONE_LABELS } from './storage.js';

function getTimeContext() {
  const now = new Date();
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const hour = now.getHours();
  let period = '白天';
  if (hour < 9) period = '早安通勤前';
  else if (hour < 12) period = '上午工作时段';
  else if (hour < 14) period = '午休饭点';
  else if (hour < 18) period = '下午茶时段';
  else if (hour < 21) period = '晚饭后放松时段';
  else period = '睡前松弛时段';
  return {
    dateStr: now.toLocaleDateString('zh-CN'),
    weekday: weekdays[now.getDay()],
    hour,
    period,
  };
}

function formatLocalIntelSummary(myProfile, partner, localIntel) {
  const isCrossCity = partner.city && myProfile.city && partner.city !== myProfile.city;
  const weather = localIntel?.weather;
  const weatherLine = weather
    ? `当前 ${myProfile.city || '本地'} ${weather.currentTemp}°C（${weather.currentDesc}）；变化信号：${(weather.deltaSignals || []).join('；')}`
    : '暂无实时天气数据';

  const verifiedPlaces = [
    ...(myProfile.savedSpots || []).map((s) => `${s}（用户私藏真实地点）`),
    ...(localIntel?.places || []).slice(0, 8).map((p) => `${p.name}（${p.category}）`),
  ];

  const pinnedNews = localIntel?.pinnedNewsTitles?.length
    ? localIntel.pinnedNewsTitles
    : (localIntel?.news || []).slice(0, 4).map((n) => n.title);

  return {
    isCrossCity,
    weatherLine,
    verifiedPlaces,
    pinnedNews,
  };
}

export function buildDailyTopicsPrompt({ myProfile, partner, localIntel, scope, tone, moodTags, customContext }) {
  const timeInfo = getTimeContext();
  const stageName = STAGE_LABELS[partner.stage] || '熟悉好感';
  const toneName = TONE_LABELS[tone] || '温和真诚';
  const intel = formatLocalIntelSummary(myProfile, partner, localIntel);
  const pendingHooks = (partner.hooks || []).filter((h) => h.status === 'pending');

  const scopeRule =
    scope === 'local'
      ? '【范围要求：聚焦本地】5张卡片中至少4张紧密结合当地天气变化、真实本地美食/探店或同城新鲜事，自然贴近同城生活（若双方异地则结合双城对比）。'
      : scope === 'universal'
        ? '【范围要求：跨地域通用】不要局限于当地天气或餐厅，5张卡片全部聚焦记忆钩子回访、我的真实生活切片、兴趣共鸣、轻幽默脑洞与价值观轻聊。'
        : '【范围要求：智能混合（必须兼顾本地与跨地域）】5张卡片严格配比：2张结合当地（如天气变化关怀 / 真实本地美食探店或同城新鲜事），3张为不限地区的通用高质量话题（如记忆钩子回访、生活切片分享、兴趣共鸣或轻幽默二选一）。';

  const systemPrompt = `你是一位深谙中文相亲沟通心理学的实战军师，吸收了以下沟通铁律：
1. 【反查户口与生活切片】：绝对禁止连续审讯式提问（如“吃了吗/在干嘛/周末干嘛去”）。优先采用“先给一个具体的生活切片或有趣观察 + 留出低压力接话口”。
2. 【零编造本地铁律】：如果涉及推荐具体餐厅或地点，**只能**引用下方「已核实真实地点列表」中的名字，严禁自行编造不存在的店名！如果列表为空或不符合她的口味，请聊具体的菜系/商圈氛围，并把“有没有私藏小店”作为请教她的钩子。
3. 【真诚不油腻】：拒绝油腻土味情话和 PUA 套路，符合“${toneName}”的自然真人微信语感，字数精炼（每条开场白 18~65 字为宜），方便直接发送或微调。
4. 【红绿灯风控】：每条话题必须检查是否触碰对方雷区，并附带一条简短风险提示。
5. 【严格输出 JSON】：只输出合法 JSON 对象，不要附加 markdown 解释文字。`;

  const userPrompt = `请为阿金生成 5 张今日相亲微信开场话题卡片。

【当前时空与情境】
- 时间：${timeInfo.dateStr} ${timeInfo.weekday} ${timeInfo.period}
- 我方地区：${myProfile.city || '未设置'} ${myProfile.district || ''}
- 对方地区：${partner.city || myProfile.city || '未设置'} ${partner.district || ''} ${intel.isCrossCity ? '（注：双方当前异地）' : '（同城）'}
- 当下情境标签：${moodTags.length ? moodTags.join('、') : '日常问候'}
- 补充背景：${customContext || '无'}

【我方人设（分享型话题须贴合此人设）】
- 职业状态：${myProfile.occupation || '普通上班族'}
- 兴趣爱好：${(myProfile.hobbies || []).join('、') || '美食、散步'}
- 沟通风格：${myProfile.vibe || '真诚松弛'}

【相亲对象档案】
- 昵称：${partner.name}
- 当前关系阶段：${stageName}
- 职业作息：${partner.occupation || '未填写'}
- 饮食喜好与忌口：${(partner.foodPrefs || []).join('、') || '暂无记录'}
- 兴趣标签：${(partner.interests || []).join('、') || '暂无记录'}
- 绝对雷区（严禁触碰）：${(partner.taboos || []).join('、') || '无'}
- 备注：${partner.notes || '无'}
- 待回访记忆钩子：${pendingHooks.length ? pendingHooks.map((h) => `「${h.content}」(建议:${h.triggerHint || '随时'})`).join('；') : '暂无'}

【本地实时雷达情报】
- 天气趋势：${intel.weatherLine}
- 已核实真实地点列表：${intel.verifiedPlaces.length ? intel.verifiedPlaces.join('、') : '暂无具体店名（请聊菜系品类或请教她的私藏店，切勿编造店名）'}
- 娱乐热榜与同城新鲜事参考：${intel.pinnedNews.length ? intel.pinnedNews.join(' | ') : '暂无'}

${scopeRule}

请输出如下严格 JSON 格式：
{
  "topics": [
    {
      "id": "t1",
      "category": "天气关怀 | 本地探店 | 同城新鲜事 | 记忆回访 | 生活切片 | 兴趣共鸣 | 趣味脑洞",
      "isLocal": true,
      "title": "简短话题标题（6-12字）",
      "opener": "可直接发送或微调的自然微信开场白",
      "whyItWorks": "一句心理学或沟通逻辑点拨（为什么她愿意接这个话茬）",
      "linkedHook": "若关联了记忆钩子或本地天气/店名，写出名称；否则为空字符串",
      "riskGuard": {
        "level": "green",
        "tip": "一句话边界/避坑提醒"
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
  const intel = formatLocalIntelSummary(myProfile, partner, localIntel);

  const systemPrompt = `你是一位相亲沟通军师。你的任务不是只给一句话，而是围绕一个聊天切入点，帮用户推演出一棵「交互式话题延伸树」——包括开场方式、预判对方 3 种典型反馈的接话逻辑、以及高点收尾/顺势邀约策略。
要求：
1. 拒绝油腻和审讯式连环提问；对方冷淡简短时要用“零压力接话或换画面”救场，绝不强行追问。
2. 若涉及本地餐厅或地点，严禁编造虚假店名，只能用已核实列表中的真实地点或泛指品类。
3. 只输出合法 JSON，不要多余文本。`;

  const userPrompt = `围绕以下话题生成交互式延伸树：
- 话题主题：${topicTitle}
- 补充背景/开场参考：${extraContext || '无'}
- 表达语感：${toneName}
- 对方档案：${partner.name}（阶段：${stageName}，地区：${partner.city || myProfile.city}，饮食偏好：${(partner.foodPrefs || []).join('、') || '未知'}，兴趣：${(partner.interests || []).join('、') || '未知'}，雷区：${(partner.taboos || []).join('、') || '无'}）
- 我方人设：${myProfile.occupation || '上班族'}，兴趣：${(myProfile.hobbies || []).join('、')}
- 本地线索：${intel.weatherLine}；真实地点：${intel.verifiedPlaces.slice(0, 5).join('、') || '无'}

请严格输出如下 JSON：
{
  "title": "话题树标题",
  "summary": "一句话核心推进思路（如何从这个话题拉近距离）",
  "openers": [
    { "style": "温和真诚版", "text": "开场示例1", "note": "适用场景说明" },
    { "style": "轻松俏皮版", "text": "开场示例2", "note": "适用场景说明" }
  ],
  "branches": [
    {
      "id": "b_positive",
      "type": "positive",
      "label": "如果她积极接茬（回复较长/分享细节）",
      "partnerExample": "她可能会回：……",
      "strategy": "接话核心思路：共鸣确认 + 适度自我暴露",
      "replyOptions": ["自然接话示例1", "自然接话示例2"],
      "riskTip": "注意不要只顾着夸她而忘了分享自己的故事",
      "followUpPromptHint": "如何顺着往下聊生活观或周末去处"
    },
    {
      "id": "b_brief",
      "type": "brief",
      "label": "如果她回复简短（例如：哈哈是呀 / 还好吧）",
      "partnerExample": "她可能会回：哈哈还好 / 是呀",
      "strategy": "零压力救场思路：给一个轻量台阶或视觉化画面，不审讯追问",
      "replyOptions": ["松弛接话示例1", "趣味转折示例2"],
      "riskTip": "对方回得短可能是工作忙或慢热，切忌连续发问",
      "followUpPromptHint": "把话题轻巧转到她喜欢的轻松领域"
    },
    {
      "id": "b_reverse",
      "type": "reverse",
      "label": "如果她反问“你呢？”",
      "partnerExample": "她可能会回：还行，你呢平时怎么安排？",
      "strategy": "有画面感的回答 + 顺手埋入下一个记忆钩子",
      "replyOptions": ["有细节的回答示例1", "带轻邀约暗示的回答示例2"],
      "riskTip": "避免流水账汇报，留一点好奇心",
      "followUpPromptHint": "借机邀请她评价或分享她的习惯"
    }
  ],
  "closingTip": "聊到情绪高点时如何体面收尾（见好就收原则）",
  "inviteHook": "如果聊得投机，如何自然过渡到线下见面/约饭/喝咖啡（若不适合强约请注明耐心沉淀）"
}`;

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
}

export function buildExpandNodePrompt({ myProfile, partner, topicTitle, branchLabel, parentStrategy, actualReplyOrFocus, tone }) {
  const stageName = STAGE_LABELS[partner.stage] || '熟悉好感';
  const toneName = TONE_LABELS[tone] || '温和真诚';

  const systemPrompt = `你是相亲沟通军师，正在帮用户把「交互式话题延伸树」继续往下延伸一层。只输出严格 JSON。`;
  const userPrompt = `当前对话上下文：
- 话题主题：${topicTitle}
- 当前分支场景：${branchLabel}
- 上一步策略：${parentStrategy}
- 对方真实最新回复 / 用户想延展的方向：${actualReplyOrFocus || '请沿着当前分支继续自然深挖 1 层'}
- 对象：${partner.name}（${stageName}，兴趣：${(partner.interests || []).join('、')}，雷区：${(partner.taboos || []).join('、') || '无'}）
- 语感：${toneName}，我方背景：${myProfile.occupation || ''}

请生成下一层延伸节点 JSON：
{
  "nodeTitle": "本层延展切口（8-14字）",
  "partnerContext": "针对当前状态的局势判断（1句话）",
  "strategy": "下一步沟通策略（共鸣/延展/埋钩子/轻推升温）",
  "replyOptions": ["高情商自然回复1", "轻松延展回复2"],
  "riskTip": "本轮注意事项",
  "nextPivot": "如果继续聊下去，下一步可以自然转去哪个新话题或轻邀约"
}`;

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
}

export function buildExtractHooksPrompt({ partner, chatNotes }) {
  const systemPrompt = `你是一个精明的 Personal CRM 记忆提取助手，专门从用户寥寥几句相亲聊后复盘中，提炼出值得过几天回访的“记忆钩子”、新发现的饮食偏好/兴趣、以及避雷点。只输出合法 JSON。`;
  const userPrompt = `相亲对象：${partner.name}（当前阶段：${STAGE_LABELS[partner.stage] || partner.stage}）
已知兴趣：${(partner.interests || []).join('、') || '无'}
已知雷区：${(partner.taboos || []).join('、') || '无'}

用户聊后复盘笔记或聊天片段：
"""
${chatNotes}
"""

请严格输出以下 JSON（没有新发现的字段返回空数组）：
{
  "hooks": [
    { "content": "值得后续回访的具体小事", "triggerHint": "建议何时/如何提起" }
  ],
  "newInterests": ["新发现的兴趣标签"],
  "newFoodPrefs": ["新发现的饮食喜好或忌口"],
  "newTaboos": ["新发现的反感点或雷区"],
  "summaryTip": "一句简短积极的复盘鼓励与节奏建议"
}`;

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
}

/* ------------------ 离线演示内置引擎（无 Key 也能体验完整流程） ------------------ */

export function buildDemoDailyTopics({ myProfile, partner, localIntel, scope }) {
  const city = partner.city || myProfile.city || '杭州';
  const weather = localIntel?.weather;
  const firstDelta = weather?.deltaSignals?.[0] || `${city}这几天早晚温差有点明显`;
  const firstPlace = localIntel?.places?.[0]?.name || myProfile.savedSpots?.[0] || '';
  const pendingHook = (partner.hooks || []).find((h) => h.status === 'pending');

  const localCards = [
    {
      id: 'demo_weather',
      category: '天气关怀',
      isLocal: true,
      title: `${city}天气变化切片`,
      opener: `刚看天气预报说${firstDelta.replace(/，.*$/, '')}，我今天出门差点穿薄了。你这两天通勤路上注意别着凉呀～`,
      whyItWorks: '先分享自己的小糗事再顺带关心，不带“多喝热水”式的说教感，对方只需回一个表情或穿衣吐槽就能接上。',
      linkedHook: `${city}实时天气雷达`,
      riskGuard: { level: 'green', tip: '轻关心即可，不追问“穿了几件”' },
    },
    {
      id: 'demo_food',
      category: '本地探店',
      isLocal: true,
      title: firstPlace ? `顺带聊聊「${firstPlace}」` : `${city}宝藏小店互换`,
      opener: firstPlace
        ? `路过${firstPlace}附近突然想起你好像挺喜欢这类味道，你之前去过这家吗？还是你有更私藏的宝藏小店？`
        : `这周好想找家安静点、${partner.foodPrefs?.[0] || '口味清淡'}的小店吃一顿，你在${city}平时嘴馋了一般会去哪片觅食？`,
      whyItWorks: '把“推荐店”换成“请教她的私藏清单”，天然让对方有分享欲，也为后续顺势约饭提前探明口味。',
      linkedHook: firstPlace ? `雷达真实地点：${firstPlace}` : '饮食偏好联动',
      riskGuard: { level: 'green', tip: '只聊品类或真实地点，绝不虚构没听过的网红店' },
    },
  ];

  const universalCards = [
    {
      id: 'demo_hook',
      category: '记忆回访',
      isLocal: false,
      title: pendingHook ? '回访她提过的小事' : '音乐/展览小切片',
      opener: pendingHook
        ? `对了，突然想到你上次提过「${pendingHook.content}」，后来进展怎么样呀？我今天正好也刷到一个相关的小事。`
        : `刚刚单曲循环了一首老歌突然想到你，你平时看展或者散步的时候一般会听偏安静一点的歌吗？`,
      whyItWorks: '精准记住对方几天前随口一说的小细节，是相亲中拉开好感度的最高效方式，比问十句“在干嘛”都管用。',
      linkedHook: pendingHook ? pendingHook.content : '',
      riskGuard: { level: 'green', tip: '自然提起即可，切忌像背简历一样罗列细节' },
    },
    {
      id: 'demo_slice',
      category: '生活切片',
      isLocal: false,
      title: '低压力日常小确幸',
      opener: `刚忙完手头这一小段，发现今天状态居然还不错，奖赏自己点了一杯热饮。你今天工作节奏还算顺心吗？`,
      whyItWorks: '先报备自己的松弛瞬间，给对方留出“吐槽工作”或“分享下班小事”的安全空间。',
      linkedHook: '',
      riskGuard: { level: 'green', tip: '若对方回复忙或累，先共情安慰再见好就收' },
    },
    {
      id: 'demo_fun',
      category: '趣味脑洞',
      isLocal: false,
      title: '轻松二选一破冰',
      opener: `忽然好奇一个问题：如果周末突然多出一整天完全属于自己的空闲，你是“出门找太阳散步派”，还是“在家拉窗帘补觉追剧派”？`,
      whyItWorks: '低成本选择题几乎零思考门槛，既能打破沉默，又能顺势摸清她的周末作息习惯。',
      linkedHook: '',
      riskGuard: { level: 'yellow', tip: '不要评判对方的选择，顺着她的选项夸一句有共鸣' },
    },
  ];

  if (scope === 'local') {
    return [...localCards, { ...universalCards[0], isLocal: true, category: '同城日常' }, { ...universalCards[1], isLocal: true, title: `${city}下班后去处` }, universalCards[2]];
  }
  if (scope === 'universal') {
    return [...universalCards, { ...universalCards[1], id: 'demo_u4', title: '童年美食小回忆', opener: '突然想起小时候放学最爱买的小零食，你记忆里有没有那种现在很少见但超怀念的味道？' }, { ...universalCards[2], id: 'demo_u5', title: '最近看过最解压的电影', opener: '最近想找部不用动脑子又很治愈的片子下饭，你心目中能反复重刷的电影是哪部呀？' }];
  }
  return [localCards[0], universalCards[0], localCards[1], universalCards[1], universalCards[2]];
}

export function buildDemoTopicTree({ topicTitle }) {
  return {
    title: topicTitle || '从日常切片自然聊到周末好去处',
    summary: '先用低压力生活感受开场，再根据对方回应热度决定是深挖故事还是轻巧换图景，不强行延长对话。',
    openers: [
      {
        style: '温和真诚版',
        text: `刚看到一个挺有意思的事一下子想到你——围绕「${topicTitle || '这个周末'}」，你平时一般更偏爱哪种节奏？`,
        note: '适合熟悉初期，礼貌又有具体锚点',
      },
      {
        style: '轻松俏皮版',
        text: `紧急采访一下：关于「${topicTitle || '今天的小事'}」，你会打几分？我今天差点翻车哈哈。`,
        note: '适合已经熟络、平时会互开玩笑的阶段',
      },
    ],
    branches: [
      {
        id: 'b_positive',
        type: 'positive',
        label: '🟢 积极接茬（她主动分享细节或情绪）',
        partnerExample: '“哈哈哈我也超喜欢！上次我跟朋友去的时候还遇到一件特别好笑的事……”',
        strategy: '先肯定她的感受点，再补充一个你自己的真实同类小故事，形成“双向故事交换”。',
        replyOptions: [
          '居然这么巧！你描述得太有画面感了，我上次遇到类似情况时反应跟你一模一样。',
          '听起来氛围就很棒，那你下次要是再去，感觉可以顺便试试旁边的招牌甜品/小路。',
        ],
        riskTip: '别急着接连追问三个问题，分享完自己的体验后把球轻抛回去。',
        followUpPromptHint: '可顺势问她的偏好细节，或为下次见面埋一个伏笔',
      },
      {
        id: 'b_brief',
        type: 'brief',
        label: '🟡 礼貌简短 / 慢热敷衍（如“哈哈是呀 / 还好吧”）',
        partnerExample: '“哈哈是呀”“还好，刚忙完”',
        strategy: '绝对不要继续追问“为什么/怎么了”。给一个松弛的台阶和视觉化小分享，保留体面与舒适感。',
        replyOptions: [
          '哈哈感觉你刚忙完应该挺需要放空一下的，先喘口气～我这边正好拍了张晚霞/美食图发你图个乐。',
          '懂！打工人的电量到傍晚都只剩 15% 了，不打扰你休息，晚点慢慢聊～',
        ],
        riskTip: '对方回复简短往往只是此刻没空或没找到共鸣点，及时收手反而显情商高。',
        followUpPromptHint: '换个时间点用视觉图片或美食碎片轻重启',
      },
      {
        id: 'b_reverse',
        type: 'reverse',
        label: '🔵 反问“你呢？”',
        partnerExample: '“我还行呀，你呢？平时怎么安排的？”',
        strategy: '用“1个具体细节 + 1个有趣感受 + 1个轻钩子”回答，避免干巴巴报流水账。',
        replyOptions: [
          '我属于典型的“表面佛系但心里有小清单”那种，最近刚好在物色一家口碑不错的小馆子，等你哪天有空也可以参谋一下～',
          '我刚才下班顺路去散了会儿步，吹着风感觉一天的班味都散了一半，你平时下班有什么快速回血的小习惯吗？',
        ],
        riskTip: '回答保持在 2~3 句话内，留白感更吸引她继续问下去。',
        followUpPromptHint: '把话题引向共同兴趣或轻松约饭契机',
      },
    ],
    closingTip: '当对方回复热情最高、刚互相笑完一个梗时，主动说一句“不耽误你早点休息，明天聊”，比聊到没话硬找话好十倍。',
    inviteHook: '如果对方主动顺着聊起某家店或周末空闲，可以自然接一句：“那正好，这周末天气不错，要不要一起去打卡试试？”',
  };
}

export function buildDemoExpandedNode({ branchLabel, actualReplyOrFocus }) {
  return {
    nodeTitle: `顺接「${(actualReplyOrFocus || branchLabel).slice(0, 12)}」再深挖`,
    partnerContext: '当前气氛自然顺畅，适合从表面事件切入到个人小偏好或情绪共鸣。',
    strategy: '用轻微的好奇心接住她话里的关键字，同时给出自己的态度共振，不要切换太生硬的新话题。',
    replyOptions: [
      `听你这么说我瞬间被种草了！不过话说回来，你最看重这种体验里的哪一点呀？`,
      `我懂这种感觉，有时候细节对了真的能开心好几天～我最近也在收集这种让人放松的小去处。`,
    ],
    riskTip: '保持轻松节奏，每轮回复控制在两三句以内，别变成小作文。',
    nextPivot: '如果她继续热聊，可以顺势抛出“下次一起去实地验证一下”的轻邀约。',
  };
}
