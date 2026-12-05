// 语桥 ChatSpark — 主交互控制器
import {
  STAGE_LABELS,
  STAGE_ORDER,
  createDefaultState,
  exportBackupJSON,
  generateId,
  getActiveProfile,
  loadState,
  parseBackupJSON,
  saveState,
} from './storage.js';
import {
  CHINA_PRESET_CITIES,
  geocodeCity,
  locateCurrentDevice,
  refreshFullLocalIntel,
} from './local-intel.js';
import {
  buildDailyTopicsPrompt,
  buildDemoDailyTopics,
  buildDemoExpandedNode,
  buildDemoTopicTree,
  buildExpandNodePrompt,
  buildExtractHooksPrompt,
  buildTopicTreePrompt,
} from './prompts.js';
import { callLLM, probeProxyStatus, testConnection } from './llm.js';

let state = loadState();
let serverStatus = {
  proxyAvailable: false,
  serverKeyConfigured: false,
  accessCodeRequired: false,
  amapConfigured: false,
  defaultModel: 'deepseek-chat',
};
let selectedMoods = new Set();
let toastTimer = null;

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msg, duration = 2400) {
  const el = document.getElementById('ios-toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), duration);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    showToast('已复制到剪贴板');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    showToast('已复制到剪贴板');
  }
}

function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.settings.theme || 'system');
  updateSegmentedUI('theme-segmented', 'theme-thumb', 'data-theme', state.settings.theme || 'system');
}

function updateSegmentedUI(containerId, thumbId, attrName, activeVal) {
  const container = document.getElementById(containerId);
  const thumb = document.getElementById(thumbId);
  if (!container || !thumb) return;
  const btns = Array.from(container.querySelectorAll('.segmented-btn'));
  const idx = Math.max(0, btns.findIndex((b) => b.getAttribute(attrName) === activeVal));
  btns.forEach((b, i) => {
    const isActive = i === idx;
    b.classList.toggle('active', isActive);
    b.setAttribute('aria-selected', isActive ? 'true' : 'false');
  });
  const count = btns.length || 1;
  thumb.style.width = `calc((100% - 6px) / ${count})`;
  thumb.style.transform = `translateX(${idx * 100}%)`;
}

function hasUsableLLM() {
  if (state.settings.connectionMode !== 'direct' && serverStatus.proxyAvailable && serverStatus.serverKeyConfigured) {
    return true;
  }
  return Boolean((state.settings.apiKey || '').trim());
}

function updateApiStatusBadges() {
  const badge = document.getElementById('daily-api-badge');
  const banner = document.getElementById('security-status-banner');
  const usingServerManaged =
    state.settings.connectionMode !== 'direct' &&
    serverStatus.proxyAvailable &&
    serverStatus.serverKeyConfigured;

  if (usingServerManaged) {
    badge.textContent = '服务端安全托管';
    badge.classList.add('secure');
    banner.className = 'card security-banner';
    banner.innerHTML = `
      <div class="headline">🔒 已启用零泄露服务端托管</div>
      <p class="subhead text-secondary" style="margin:6px 0 0;">
        你的 DeepSeek 密钥安全存放在服务端环境变量中，不会出现在 GitHub 或手机网络请求里。
        ${serverStatus.accessCodeRequired ? '当前已开启访问口令保护。' : '建议在部署平台配置 APP_ACCESS_CODE 口令防止他人访问。'}
      </p>`;
  } else if ((state.settings.apiKey || '').trim()) {
    badge.textContent = '本机密钥模式';
    badge.classList.add('secure');
    banner.className = 'card security-banner';
    banner.innerHTML = `
      <div class="headline">🔑 本机 BYOK 密钥模式</div>
      <p class="subhead text-secondary" style="margin:6px 0 0;">
        当前使用你在本机浏览器填写的 API Key，密钥仅存放在你的 iPhone 本地存储中。
      </p>`;
  } else {
    badge.textContent = '离线演示模式';
    badge.classList.remove('secure');
    banner.className = 'card security-banner warn';
    banner.innerHTML = `
      <div class="headline">✨ 当前处于离线体验模式</div>
      <p class="subhead text-secondary" style="margin:6px 0 0;">
        尚未连接 DeepSeek 密钥，生成按钮将展示内置精选示例。配置服务端环境变量或本机 Key 后即可启用实时 AI 军师。
      </p>`;
  }
}

/* ------------------ Bottom Sheet Helper ------------------ */
function openSheet(title, renderFn) {
  const backdrop = document.getElementById('sheet-backdrop');
  const titleEl = document.getElementById('sheet-title');
  const body = document.getElementById('sheet-body');
  titleEl.textContent = title;
  body.innerHTML = '';
  renderFn(body);
  backdrop.classList.remove('hidden');
  backdrop.setAttribute('aria-hidden', 'false');
}

function closeSheet() {
  const backdrop = document.getElementById('sheet-backdrop');
  backdrop.classList.add('hidden');
  backdrop.setAttribute('aria-hidden', 'true');
}

/* ------------------ Render: Top & Daily View ------------------ */
function renderPartnerSummary() {
  const p = getActiveProfile(state);
  const initial = (p.name || '她').slice(0, 1);
  document.getElementById('nav-avatar-dot').textContent = initial;
  document.getElementById('nav-partner-name').textContent = p.name;
  document.getElementById('daily-avatar').textContent = initial;
  document.getElementById('daily-partner-name').textContent = p.name;
  document.getElementById('daily-partner-stage').textContent = STAGE_LABELS[p.stage] || '熟悉好感';
  document.getElementById('tree-active-partner-tip').textContent = `针对：${p.name}（${STAGE_LABELS[p.stage] || ''}）`;

  const pendingCount = (p.hooks || []).filter((h) => h.status === 'pending').length;
  const loc = [p.city || state.myProfile.city, p.district].filter(Boolean).join('·');
  const occ = p.occupation ? p.occupation.split('·')[0].trim() : '未填职业';
  document.getElementById('daily-partner-meta').textContent = `${loc} · ${occ} · ${pendingCount} 个待回访细节`;

  const tabooStrip = document.getElementById('daily-taboo-strip');
  if (p.taboos && p.taboos.length > 0) {
    tabooStrip.textContent = `避雷提醒：${p.taboos.join(' · ')}`;
    tabooStrip.classList.remove('hidden');
  } else {
    tabooStrip.classList.add('hidden');
  }
}

function renderLocalIntelStrip() {
  const p = getActiveProfile(state);
  const activeCity = p.city || state.myProfile.city || '杭州';
  document.getElementById('daily-city-label').textContent = activeCity;

  const intel = state.localIntelCache;
  const tempEl = document.getElementById('daily-weather-temp');
  const descEl = document.getElementById('daily-weather-desc');
  const signalsRow = document.getElementById('daily-intel-signals');

  if (intel && intel.weather) {
    tempEl.textContent = `${intel.weather.currentTemp}°C`;
    descEl.textContent = `${intel.weather.currentDesc} · 体感 ${intel.weather.apparentTemp}°C`;
    const chips = [];
    if (intel.weather.deltaSignals?.[0]) {
      chips.push(`<span class="intel-signal-tag highlight">${esc(intel.weather.deltaSignals[0])}</span>`);
    }
    if (intel.places && intel.places.length > 0) {
      chips.push(`<span class="intel-signal-tag">周边好去处 ${intel.places.length} 家</span>`);
    }
    if (intel.news && intel.news.length > 0) {
      chips.push(`<span class="intel-signal-tag">同城热讯 ${intel.news.length} 条</span>`);
    }
    signalsRow.innerHTML = chips.join('');
  } else {
    tempEl.textContent = '--°C';
    descEl.textContent = '点击右侧刷新按钮拉取实时天气与本地餐厅';
    signalsRow.innerHTML = '';
  }
}

function renderDailyTopics() {
  const list = document.getElementById('daily-topics-list');
  const timeEl = document.getElementById('daily-results-time');
  const items = state.dailyTopics.items || [];

  if (items.length === 0) {
    timeEl.textContent = '';
    list.innerHTML = `
      <div class="card empty-state">
        点击上方「生成 5 个今日话题灵感」<br>
        <span class="footnote">会结合 ${esc(getActiveProfile(state).name)} 的记忆钩子与本地实时天气美食为你定制</span>
      </div>`;
    return;
  }

  timeEl.textContent = state.dailyTopics.updatedAt
    ? new Date(state.dailyTopics.updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    : '';

  const riskLabel = { green: '🟢 舒适安全', yellow: '🟡 注意分寸', red: '🔴 谨慎试探' };

  list.innerHTML = items
    .map(
      (item, idx) => `
    <article class="topic-card">
      <div class="topic-card-meta">
        <span class="category-badge ${item.isLocal ? 'local' : ''}">
          ${item.isLocal ? '📍 ' : '✨ '}${esc(item.category || '话题灵感')}
        </span>
        <span class="risk-pill ${esc(item.riskGuard?.level || 'green')}">
          ${esc(riskLabel[item.riskGuard?.level] || '🟢 舒适安全')}
        </span>
      </div>
      <div class="headline">${esc(item.title)}</div>
      <div class="opener-quote">${esc(item.opener)}</div>
      <div class="topic-insight">${esc(item.whyItWorks)}</div>
      ${item.linkedHook ? `<div class="hook-ref-tag">关联线索：${esc(item.linkedHook)}</div>` : ''}
      ${item.riskGuard?.tip ? `<div class="footnote text-secondary">风控提示：${esc(item.riskGuard.tip)}</div>` : ''}
      <div class="card-action-row">
        <button type="button" class="ios-btn-secondary" data-copy-topic="${idx}">复制开场白</button>
        <button type="button" class="ios-btn-tinted" data-tree-topic="${idx}">展开延伸思路 →</button>
      </div>
    </article>`
    )
    .join('');

  list.querySelectorAll('[data-copy-topic]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-copy-topic'));
      if (items[idx]) copyText(items[idx].opener);
    });
  });

  list.querySelectorAll('[data-tree-topic]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-tree-topic'));
      const item = items[idx];
      if (!item) return;
      document.getElementById('tree-topic-input').value = `${item.title}：${item.opener}`;
      switchTab('view-tree');
      handleGenerateTree(item.title, item.opener);
    });
  });
}

/* ------------------ Render: Interactive Topic Tree View ------------------ */
function renderTreeChildren(children, treeId, branchId) {
  if (!children || children.length === 0) return '';
  return `
    <div class="branch-children">
      ${children
        .map(
          (child, cIdx) => `
        <div class="child-node-card">
          <div class="headline" style="font-size:15px;">↳ ${esc(child.nodeTitle)}</div>
          <div class="footnote text-secondary" style="margin:4px 0 8px;">${esc(child.partnerContext)} · ${esc(child.strategy)}</div>
          ${(child.replyOptions || [])
            .map(
              (rep) => `
            <div class="branch-reply-pill">
              <span class="branch-reply-text">${esc(rep)}</span>
              <button type="button" class="ghost-btn-44" data-copy-text="${esc(rep)}">复制</button>
            </div>`
            )
            .join('')}
          ${child.nextPivot ? `<div class="footnote text-secondary">下一步转折：${esc(child.nextPivot)}</div>` : ''}
          ${child.riskTip ? `<div class="footnote text-secondary">提醒：${esc(child.riskTip)}</div>` : ''}
        </div>`
        )
        .join('')}
    </div>`;
}

function renderTreeStage() {
  const stageEl = document.getElementById('tree-stage');
  const historyEl = document.getElementById('tree-history-list');
  const countEl = document.getElementById('tree-history-count');
  const activeTree = state.topicTrees.find((t) => t.id === state.activeTreeId) || state.topicTrees[0];

  if (!activeTree) {
    stageEl.innerHTML = `
      <div class="card empty-state">
        在上方输入一个话题，或从「今日灵感」卡片点击「展开延伸思路」，即可推演她不同反应下的接话分支。
      </div>`;
  } else {
    const data = activeTree.tree;
    stageEl.innerHTML = `
      <div class="card">
        <div class="topic-card-meta">
          <span class="category-badge">🌿 交互式延伸树</span>
          <span class="footnote text-secondary">${esc(activeTree.partnerName || '')}</span>
        </div>
        <h2 class="title-3" style="margin-top:8px;">${esc(data.title)}</h2>
        <p class="subhead text-secondary" style="margin:6px 0 0;">${esc(data.summary)}</p>
        ${(data.openers || [])
          .map(
            (op) => `
          <div class="tree-opener-box">
            <div class="tree-opener-head">
              <span class="stage-pill">${esc(op.style)}</span>
              <button type="button" class="ghost-btn-44" data-copy-text="${esc(op.text)}">复制</button>
            </div>
            <div style="font-size:16px;line-height:1.45;">${esc(op.text)}</div>
            <div class="footnote text-secondary" style="margin-top:4px;">${esc(op.note)}</div>
          </div>`
          )
          .join('')}
      </div>

      ${(data.branches || [])
        .map(
          (br) => `
        <div class="branch-card type-${esc(br.type || 'reverse')}">
          <div class="headline">${esc(br.label)}</div>
          <div class="footnote text-secondary" style="margin:4px 0 8px;">${esc(br.partnerExample)}</div>
          <div class="subhead" style="margin-bottom:8px;"><strong>策略：</strong>${esc(br.strategy)}</div>
          ${(br.replyOptions || [])
            .map(
              (rep) => `
            <div class="branch-reply-pill">
              <span class="branch-reply-text">${esc(rep)}</span>
              <button type="button" class="ghost-btn-44" data-copy-text="${esc(rep)}">复制</button>
            </div>`
            )
            .join('')}
          ${br.riskTip ? `<div class="footnote text-secondary">避坑：${esc(br.riskTip)}</div>` : ''}
          ${renderTreeChildren(br.children, activeTree.id, br.id)}
          <button type="button" class="ios-btn-tinted tree-expand-btn" data-expand-branch="${esc(br.id)}">
            继续往下延伸（或填入她的真实回复）
          </button>
        </div>`
        )
        .join('')}

      <div class="card">
        <div class="headline">🎯 收尾与邀约锦囊</div>
        <p class="subhead" style="margin:8px 0 6px;"><strong>高点收尾：</strong>${esc(data.closingTip)}</p>
        <p class="subhead text-secondary" style="margin:0;"><strong>转线下邀约契机：</strong>${esc(data.inviteHook)}</p>
      </div>`;

    stageEl.querySelectorAll('[data-copy-text]').forEach((btn) => {
      btn.addEventListener('click', () => copyText(btn.getAttribute('data-copy-text')));
    });

    stageEl.querySelectorAll('[data-expand-branch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const branchId = btn.getAttribute('data-expand-branch');
        const branch = (data.branches || []).find((b) => b.id === branchId);
        if (!branch) return;
        openExpandNodeSheet(activeTree, branch);
      });
    });
  }

  countEl.textContent = `${state.topicTrees.length} 条记录`;
  if (state.topicTrees.length === 0) {
    historyEl.innerHTML = '<div class="empty-state">暂无历史延伸树</div>';
  } else {
    historyEl.innerHTML = state.topicTrees
      .map(
        (t) => `
      <div class="group-row">
        <button type="button" class="row-action-btn" data-select-tree="${esc(t.id)}" style="color:var(--label-primary);justify-content:space-between;">
          <span>${esc(t.tree.title)}</span>
          <span class="footnote text-secondary">${esc(t.partnerName || '')}</span>
        </button>
        <button type="button" class="ghost-btn-44" data-del-tree="${esc(t.id)}" style="color:var(--sys-red);">删除</button>
      </div>`
      )
      .join('');

    historyEl.querySelectorAll('[data-select-tree]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeTreeId = btn.getAttribute('data-select-tree');
        saveState(state);
        renderTreeStage();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    historyEl.querySelectorAll('[data-del-tree]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-del-tree');
        state.topicTrees = state.topicTrees.filter((t) => t.id !== id);
        if (state.activeTreeId === id) {
          state.activeTreeId = state.topicTrees[0]?.id || '';
        }
        saveState(state);
        renderTreeStage();
      });
    });
  }
}

function openExpandNodeSheet(treeSession, branch) {
  openSheet('继续往下延伸话题', (body) => {
    body.innerHTML = `
      <div class="subhead text-secondary">当前分支：${esc(branch.label)}</div>
      <label class="composer-label" for="sheet-actual-reply">她实际回复了什么，或你想往哪个方向延展？（可留空自动推演）</label>
      <textarea id="sheet-actual-reply" class="ios-textarea" rows="3" placeholder="例如：她说自己也超爱去海边，或者她只回了个表情包"></textarea>
      <button type="button" class="ios-btn-primary" id="btn-confirm-expand">生成下一层接话思路</button>
    `;
    document.getElementById('btn-confirm-expand').addEventListener('click', async () => {
      const btn = document.getElementById('btn-confirm-expand');
      const actualReplyOrFocus = document.getElementById('sheet-actual-reply').value.trim();
      btn.disabled = true;
      btn.textContent = '推演中...';
      try {
        const partner = getActiveProfile(state);
        let childNode;
        if (hasUsableLLM()) {
          const messages = buildExpandNodePrompt({
            myProfile: state.myProfile,
            partner,
            topicTitle: treeSession.tree.title,
            branchLabel: branch.label,
            parentStrategy: branch.strategy,
            actualReplyOrFocus,
            tone: state.dailyTopics.tone || state.myProfile.defaultTone,
          });
          childNode = await callLLM({ messages, settings: state.settings, temperature: 0.78 });
        } else {
          childNode = buildDemoExpandedNode({ branchLabel: branch.label, actualReplyOrFocus });
          showToast('离线演示：已模拟下一层分支');
        }
        branch.children = branch.children || [];
        branch.children.push(childNode);
        saveState(state);
        closeSheet();
        renderTreeStage();
      } catch (err) {
        showToast(err.message || '生成失败', 3200);
        btn.disabled = false;
        btn.textContent = '生成下一层接话思路';
      }
    });
  });
}

/* ------------------ Render: Profiles & Hooks View ------------------ */
function renderProfilesView() {
  const chipRow = document.getElementById('profiles-chip-row');
  const container = document.getElementById('profile-detail-container');
  const active = getActiveProfile(state);

  chipRow.innerHTML = state.profiles
    .map(
      (p) => `
    <button type="button" class="pill-chip ${p.id === active.id ? 'active' : ''}" data-pick-profile="${esc(p.id)}">
      ${esc(p.name)} · ${esc(STAGE_LABELS[p.stage] || '初识')}
    </button>`
    )
    .join('');

  chipRow.querySelectorAll('[data-pick-profile]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeProfileId = btn.getAttribute('data-pick-profile');
      saveState(state);
      renderAll();
    });
  });

  const hooks = active.hooks || [];
  container.innerHTML = `
    <div class="section-label-grouped">关系推进阶段（借鉴 qingsheng-skill）</div>
    <div class="card">
      <div class="partner-summary-top">
        <div>
          <div class="headline">${esc(active.name)} · ${esc(active.city || state.myProfile.city)} ${esc(active.district || '')}</div>
          <div class="footnote text-secondary">${esc(active.occupation || '暂无职业描述')}</div>
        </div>
        <button type="button" class="ios-btn-tinted small" id="btn-edit-active-profile">编辑档案</button>
      </div>
      <div class="stage-track">
        ${STAGE_ORDER.map(
          (st) => `
          <button type="button" class="stage-step-btn ${active.stage === st ? 'active' : ''}" data-set-stage="${st}">
            ${esc(STAGE_LABELS[st])}
          </button>`
        ).join('')}
      </div>
      ${
        active.notes
          ? `<div class="footnote text-secondary" style="margin-top:10px;">备忘：${esc(active.notes)}</div>`
          : ''
      }
    </div>

    <div class="section-label-grouped">喜好与避雷（Monica CRM 饮食联动）</div>
    <div class="inset-group">
      <div class="group-row stack">
        <div class="row-label">饮食偏好与忌口（联动本地探店）</div>
        <div class="chip-wrap">
          ${(active.foodPrefs || []).map((f) => `<span class="intel-signal-tag">${esc(f)}</span>`).join('') || '<span class="footnote text-secondary">点击上方「编辑档案」添加</span>'}
        </div>
      </div>
      <div class="group-row stack">
        <div class="row-label">兴趣标签</div>
        <div class="chip-wrap">
          ${(active.interests || []).map((i) => `<span class="intel-signal-tag">${esc(i)}</span>`).join('') || '<span class="footnote text-secondary">暂无</span>'}
        </div>
      </div>
      <div class="group-row stack">
        <div class="row-label" style="color:var(--sys-red);">绝对雷区（严禁触碰）</div>
        <div class="chip-wrap">
          ${(active.taboos || []).map((t) => `<span class="risk-pill red">${esc(t)}</span>`).join('') || '<span class="footnote text-secondary">暂无</span>'}
        </div>
      </div>
    </div>

    <div class="section-label-grouped">待回访记忆钩子池（${hooks.filter((h) => h.status === 'pending').length} 条待回访）</div>
    <div class="inset-group">
      <div class="group-row stack">
        <input type="text" id="new-hook-content" class="ios-input" placeholder="记下她提过的小事（如：周六要去拔智齿 / 喜欢桂花拿铁）">
        <div class="inline-search-row">
          <input type="text" id="new-hook-hint" class="ios-input" placeholder="建议回访时机（选填，如：周日关心恢复情况）">
          <button type="button" class="ios-btn-tinted" id="btn-add-hook">添加钩子</button>
        </div>
      </div>
      ${
        hooks.length === 0
          ? '<div class="empty-state">暂无记忆钩子，随时记下她说过的小细节吧</div>'
          : hooks
              .map(
                (h) => `
          <div class="hook-row ${h.status === 'used' ? 'used' : ''}">
            <button type="button" class="hook-check-btn" data-toggle-hook="${esc(h.id)}" aria-label="切换回访状态">
              <span class="hook-circle">${h.status === 'used' ? '✓' : ''}</span>
            </button>
            <div style="flex:1;min-width:0;">
              <div class="hook-text subhead">${esc(h.content)}</div>
              ${h.triggerHint ? `<div class="footnote text-secondary">时机：${esc(h.triggerHint)}</div>` : ''}
            </div>
            <button type="button" class="ghost-btn-44" data-del-hook="${esc(h.id)}" style="color:var(--sys-red);">删除</button>
          </div>`
              )
              .join('')
      }
    </div>

    <div class="section-label-grouped">聊后 30 秒复盘（AI 自动提炼新钩子与喜好）</div>
    <div class="card">
      <textarea id="recap-chat-notes" class="ios-textarea" rows="3" placeholder="输入今天聊天的一两句摘要或粘贴片段，例如：今天聊到她最近工作换项目有点忙，周末想去吃潮汕牛肉火锅，不喜欢太吵的酒吧。"></textarea>
      <div style="margin-top:10px;display:flex;justify-content:flex-end;">
        <button type="button" class="ios-btn-primary compact" id="btn-extract-hooks">自动提炼记忆点并入库</button>
      </div>
    </div>

    ${
      state.profiles.length > 1
        ? `<div style="margin-top:12px;"><button type="button" class="ios-btn-secondary" id="btn-delete-profile" style="width:100%;color:var(--sys-red);">删除当前对象档案</button></div>`
        : ''
    }
  `;

  container.querySelectorAll('[data-set-stage]').forEach((btn) => {
    btn.addEventListener('click', () => {
      active.stage = btn.getAttribute('data-set-stage');
      saveState(state);
      renderAll();
      showToast(`已切换至「${STAGE_LABELS[active.stage]}」`);
    });
  });

  document.getElementById('btn-edit-active-profile').addEventListener('click', () => openProfileEditorSheet(active));

  document.getElementById('btn-add-hook').addEventListener('click', () => {
    const content = document.getElementById('new-hook-content').value.trim();
    const triggerHint = document.getElementById('new-hook-hint').value.trim();
    if (!content) {
      showToast('请先填写她提过的小细节');
      return;
    }
    active.hooks.unshift({
      id: generateId('hook'),
      content,
      triggerHint,
      status: 'pending',
      createdAt: new Date().toISOString(),
    });
    saveState(state);
    renderAll();
    showToast('已存入待回访钩子池');
  });

  container.querySelectorAll('[data-toggle-hook]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-toggle-hook');
      const h = active.hooks.find((item) => item.id === id);
      if (h) {
        h.status = h.status === 'used' ? 'pending' : 'used';
        saveState(state);
        renderAll();
      }
    });
  });

  container.querySelectorAll('[data-del-hook]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-del-hook');
      active.hooks = active.hooks.filter((item) => item.id !== id);
      saveState(state);
      renderAll();
    });
  });

  document.getElementById('btn-extract-hooks').addEventListener('click', handleExtractHooks);

  const delBtn = document.getElementById('btn-delete-profile');
  if (delBtn) {
    delBtn.addEventListener('click', () => {
      state.profiles = state.profiles.filter((p) => p.id !== active.id);
      state.activeProfileId = state.profiles[0].id;
      saveState(state);
      renderAll();
      showToast('已删除对象档案');
    });
  }
}

function openProfileEditorSheet(profileOrNull) {
  const isNew = !profileOrNull;
  const target = profileOrNull || {
    name: '',
    city: state.myProfile.city,
    district: state.myProfile.district,
    occupation: '',
    foodPrefs: [],
    interests: [],
    taboos: [],
    notes: '',
  };

  openSheet(isNew ? '新建相亲对象' : `编辑「${target.name}」`, (body) => {
    body.innerHTML = `
      <div class="composer-group">
        <label class="composer-label" for="ep-name">昵称 / 称呼</label>
        <input id="ep-name" class="ios-input" value="${esc(target.name)}" placeholder="例如：小满">
      </div>
      <div class="composer-group">
        <label class="composer-label" for="ep-city">她的所在城市（支持异地对比）</label>
        <input id="ep-city" class="ios-input" value="${esc(target.city)}" placeholder="例如：杭州">
      </div>
      <div class="composer-group">
        <label class="composer-label" for="ep-district">常驻区域 / 商圈</label>
        <input id="ep-district" class="ios-input" value="${esc(target.district)}" placeholder="例如：西湖区">
      </div>
      <div class="composer-group">
        <label class="composer-label" for="ep-occ">职业与作息特点</label>
        <input id="ep-occ" class="ios-input" value="${esc(target.occupation)}" placeholder="例如：互联网运营，周末双休">
      </div>
      <div class="composer-group">
        <label class="composer-label" for="ep-food">饮食喜好与忌口（逗号分隔）</label>
        <input id="ep-food" class="ios-input" value="${esc((target.foodPrefs || []).join(', '))}" placeholder="例如：不吃香菜, 爱吃火锅, 桂花拿铁">
      </div>
      <div class="composer-group">
        <label class="composer-label" for="ep-interests">兴趣爱好（逗号分隔）</label>
        <input id="ep-interests" class="ios-input" value="${esc((target.interests || []).join(', '))}" placeholder="例如：看展, 猫咪, 羽毛球">
      </div>
      <div class="composer-group">
        <label class="composer-label" for="ep-taboos">绝对雷区（逗号分隔）</label>
        <input id="ep-taboos" class="ios-input" value="${esc((target.taboos || []).join(', '))}" placeholder="例如：别提年龄催婚, 不聊前任">
      </div>
      <div class="composer-group">
        <label class="composer-label" for="ep-notes">备注</label>
        <textarea id="ep-notes" class="ios-textarea" rows="2">${esc(target.notes)}</textarea>
      </div>
      <button type="button" class="ios-btn-primary" id="btn-save-profile-sheet">保存档案</button>
    `;

    document.getElementById('btn-save-profile-sheet').addEventListener('click', () => {
      const name = document.getElementById('ep-name').value.trim();
      if (!name) {
        showToast('请填写对象昵称');
        return;
      }
      const splitList = (val) =>
        val
          .split(/[,，、]/)
          .map((s) => s.trim())
          .filter(Boolean);

      const cityName = document.getElementById('ep-city').value.trim() || state.myProfile.city;
      const matchedCity = CHINA_PRESET_CITIES.find((c) => c.name === cityName);

      const updated = {
        ...target,
        name,
        city: cityName,
        district: document.getElementById('ep-district').value.trim(),
        lat: matchedCity ? matchedCity.lat : target.lat || state.myProfile.lat,
        lon: matchedCity ? matchedCity.lon : target.lon || state.myProfile.lon,
        occupation: document.getElementById('ep-occ').value.trim(),
        foodPrefs: splitList(document.getElementById('ep-food').value),
        interests: splitList(document.getElementById('ep-interests').value),
        taboos: splitList(document.getElementById('ep-taboos').value),
        notes: document.getElementById('ep-notes').value.trim(),
      };

      if (isNew) {
        updated.id = generateId('prof');
        updated.stage = 'icebreak';
        updated.hooks = [];
        state.profiles.unshift(updated);
        state.activeProfileId = updated.id;
      } else {
        const idx = state.profiles.findIndex((p) => p.id === target.id);
        if (idx !== -1) state.profiles[idx] = updated;
      }
      saveState(state);
      closeSheet();
      renderAll();
      showToast('对象档案已保存');
    });
  });
}

/* ------------------ Render: Radar & Settings View ------------------ */
function renderRadarAndSettings() {
  document.getElementById('settings-city-display').textContent = [state.myProfile.city, state.myProfile.district]
    .filter(Boolean)
    .join(' · ');
  document.getElementById('my-district-input').value = state.myProfile.district || '';

  // Quick cities
  const quickCitiesEl = document.getElementById('quick-city-chips');
  quickCitiesEl.innerHTML = CHINA_PRESET_CITIES.slice(0, 12)
    .map(
      (c) => `
    <button type="button" class="pill-chip ${state.myProfile.city === c.name ? 'active' : ''}" data-quick-city="${esc(c.name)}">
      ${esc(c.name)}
    </button>`
    )
    .join('');
  quickCitiesEl.querySelectorAll('[data-quick-city]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cityObj = CHINA_PRESET_CITIES.find((c) => c.name === btn.getAttribute('data-quick-city'));
      if (cityObj) applySelectedCity(cityObj);
    });
  });

  // Radar live preview
  const preview = document.getElementById('radar-preview-card');
  const intel = state.localIntelCache;
  if (!intel || (!intel.weather && (!intel.places || intel.places.length === 0))) {
    preview.innerHTML = `<div class="empty-state">尚未刷新地区情报，点击右上角「立即刷新」获取天气变化、周边餐厅与同城新鲜事。</div>`;
  } else {
    const w = intel.weather;
    const forecastHtml = w
      ? `
      <div class="headline">${esc(state.myProfile.city)} 当前 ${w.currentTemp}°C · ${esc(w.currentDesc)}</div>
      <div class="chip-wrap" style="margin:8px 0;">
        ${(w.deltaSignals || []).map((s) => `<span class="intel-signal-tag highlight">${esc(s)}</span>`).join('')}
      </div>
      <div class="chip-scroll" style="margin-bottom:10px;">
        ${(w.forecastDays || [])
          .map(
            (d) => `<span class="intel-signal-tag tabular-nums">${esc(d.date.slice(5))} ${esc(d.text)} ${d.min}~${d.max}°C</span>`
          )
          .join('')}
      </div>`
      : '<div class="footnote text-secondary">暂无天气数据</div>';

    const placesHtml =
      intel.places && intel.places.length > 0
        ? `<div class="composer-label" style="margin-top:8px;">周边真实餐厅与去处（${esc(intel.placesSource || '雷达')}）</div>
           <div class="chip-wrap" style="margin-top:6px;">
             ${intel.places
               .slice(0, 8)
               .map((pl) => `<span class="intel-signal-tag">${esc(pl.name)} · ${esc(pl.category)}</span>`)
               .join('')}
           </div>`
        : '<div class="footnote text-secondary" style="margin-top:8px;">暂未检索到周边 POI，可在下方手动添加你的私藏真实好店。</div>';

    const newsHtml =
      intel.news && intel.news.length > 0
        ? `<div class="composer-label" style="margin-top:12px;">同城新鲜事（点击可置顶融入今日话题）</div>
           <div style="display:flex;flex-direction:column;gap:6px;margin-top:6px;">
             ${intel.news
               .map((n) => {
                 const pinned = (intel.pinnedNewsTitles || []).includes(n.title);
                 return `
                 <button type="button" class="news-check-chip ${pinned ? 'pinned' : ''}" data-pin-news="${esc(n.title)}">
                   <span>${esc(n.title)}</span>
                   <span>${pinned ? '✓ 已置顶' : '选用'}</span>
                 </button>`;
               })
               .join('')}
           </div>`
        : '';

    preview.innerHTML = forecastHtml + placesHtml + newsHtml;
    preview.querySelectorAll('[data-pin-news]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const title = btn.getAttribute('data-pin-news');
        const list = state.localIntelCache.pinnedNewsTitles || [];
        const idx = list.indexOf(title);
        if (idx === -1) list.push(title);
        else list.splice(idx, 1);
        state.localIntelCache.pinnedNewsTitles = list;
        saveState(state);
        renderRadarAndSettings();
      });
    });
  }

  // Saved spots
  const spotsEl = document.getElementById('custom-spots-list');
  spotsEl.innerHTML = (state.myProfile.savedSpots || [])
    .map(
      (sp, idx) => `
    <button type="button" class="pill-chip" data-del-spot="${idx}">${esc(sp)} ✕</button>`
    )
    .join('');
  spotsEl.querySelectorAll('[data-del-spot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-del-spot'));
      state.myProfile.savedSpots.splice(idx, 1);
      saveState(state);
      renderRadarAndSettings();
    });
  });

  // Settings values
  document.getElementById('setting-conn-mode').value = state.settings.connectionMode || 'same-origin';
  document.getElementById('row-worker-url').classList.toggle('hidden', state.settings.connectionMode !== 'worker');
  document.getElementById('row-access-code').classList.toggle('hidden', state.settings.connectionMode === 'direct');
  document.getElementById('setting-worker-url').value = state.settings.proxyUrl || '';
  document.getElementById('setting-access-code').value = state.settings.accessCode || '';
  document.getElementById('setting-model').value = state.settings.model || 'deepseek-chat';
  document.getElementById('setting-api-base').value = state.settings.apiBaseUrl || '';
  document.getElementById('setting-api-key').value = state.settings.apiKey || '';
  document.getElementById('setting-amap-key').value = state.settings.amapKey || '';

  document.getElementById('model-preset-chips').querySelectorAll('[data-model]').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-model') === state.settings.model);
  });

  document.getElementById('my-occupation-input').value = state.myProfile.occupation || '';
  document.getElementById('my-hobbies-input').value = (state.myProfile.hobbies || []).join(', ');
  document.getElementById('my-vibe-input').value = state.myProfile.vibe || '';
}

async function applySelectedCity(cityObj) {
  state.myProfile.city = cityObj.name;
  if (cityObj.district) state.myProfile.district = cityObj.district;
  state.myProfile.lat = cityObj.lat;
  state.myProfile.lon = cityObj.lon;
  saveState(state);
  renderAll();
  await handleRefreshIntel();
}

/* ------------------ Async Action Handlers ------------------ */
async function handleRefreshIntel() {
  const icon = document.getElementById('icon-refresh-intel');
  icon.classList.add('spin');
  try {
    const partner = getActiveProfile(state);
    const cityObj = {
      city: state.myProfile.city || partner.city || '杭州',
      lat: state.myProfile.lat || partner.lat || 30.2741,
      lon: state.myProfile.lon || partner.lon || 120.1551,
    };
    const intel = await refreshFullLocalIntel(cityObj, partner.foodPrefs || [], state.settings);
    state.localIntelCache = {
      ...intel,
      pinnedNewsTitles: state.localIntelCache.pinnedNewsTitles || [],
    };
    saveState(state);
    renderLocalIntelStrip();
    renderRadarAndSettings();
    showToast(`${cityObj.city} 本地雷达已更新`);
  } catch (err) {
    showToast(err.message || '本地雷达刷新失败');
  } finally {
    icon.classList.remove('spin');
  }
}

async function handleGenerateDaily() {
  const btn = document.getElementById('btn-generate-daily');
  const partner = getActiveProfile(state);
  const scope = state.dailyTopics.scope || 'mixed';
  const tone = state.dailyTopics.tone || 'warm';
  const customContext = document.getElementById('daily-custom-context').value.trim();

  btn.disabled = true;
  btn.querySelector('span').textContent = '正在结合地区与画像构思...';

  try {
    let topics;
    if (hasUsableLLM()) {
      const messages = buildDailyTopicsPrompt({
        myProfile: state.myProfile,
        partner,
        localIntel: state.localIntelCache,
        scope,
        tone,
        moodTags: Array.from(selectedMoods),
        customContext,
      });
      const res = await callLLM({ messages, settings: state.settings, temperature: 0.85, maxTokens: 2000 });
      topics = Array.isArray(res.topics) ? res.topics : [];
      if (topics.length === 0) throw new Error('模型返回话题列表为空，请重试');
    } else {
      topics = buildDemoDailyTopics({
        myProfile: state.myProfile,
        partner,
        localIntel: state.localIntelCache,
        scope,
      });
      showToast('当前为离线演示模式（配置 DeepSeek 后即开启实时 AI）');
    }

    state.dailyTopics = {
      updatedAt: new Date().toISOString(),
      scope,
      tone,
      items: topics,
    };
    saveState(state);
    renderDailyTopics();
  } catch (err) {
    showToast(err.message || '生成失败', 3500);
  } finally {
    btn.disabled = false;
    btn.querySelector('span').textContent = '生成 5 个今日话题灵感';
  }
}

async function handleGenerateTree(explicitTitle, explicitContext) {
  const input = document.getElementById('tree-topic-input');
  const topicTitle = explicitTitle || input.value.trim();
  if (!topicTitle) {
    showToast('请先输入一个想聊的切入点');
    return;
  }
  const btn = document.getElementById('btn-generate-tree');
  btn.disabled = true;
  btn.textContent = '推演分支中...';

  try {
    const partner = getActiveProfile(state);
    const tone = state.dailyTopics.tone || state.myProfile.defaultTone || 'warm';
    let tree;
    if (hasUsableLLM()) {
      const messages = buildTopicTreePrompt({
        myProfile: state.myProfile,
        partner,
        localIntel: state.localIntelCache,
        topicTitle,
        extraContext: explicitContext || '',
        tone,
      });
      tree = await callLLM({ messages, settings: state.settings, temperature: 0.8, maxTokens: 2200 });
    } else {
      tree = buildDemoTopicTree({ topicTitle });
      showToast('离线演示：已生成交互式分支树示例');
    }

    const session = {
      id: generateId('tree'),
      partnerId: partner.id,
      partnerName: partner.name,
      createdAt: new Date().toISOString(),
      tree,
    };
    state.topicTrees.unshift(session);
    if (state.topicTrees.length > 20) state.topicTrees = state.topicTrees.slice(0, 20);
    state.activeTreeId = session.id;
    saveState(state);
    renderTreeStage();
  } catch (err) {
    showToast(err.message || '延伸树生成失败', 3500);
  } finally {
    btn.disabled = false;
    btn.textContent = '生成延伸分支树';
  }
}

async function handleExtractHooks() {
  const ta = document.getElementById('recap-chat-notes');
  const notes = ta.value.trim();
  if (!notes) {
    showToast('请先输入今天的聊天摘要或片段');
    return;
  }
  if (!hasUsableLLM()) {
    showToast('请先在「本地雷达」配置 DeepSeek 连接以启用自动提炼', 3000);
    return;
  }
  const btn = document.getElementById('btn-extract-hooks');
  btn.disabled = true;
  btn.textContent = '提炼中...';
  try {
    const partner = getActiveProfile(state);
    const messages = buildExtractHooksPrompt({ partner, chatNotes: notes });
    const res = await callLLM({ messages, settings: state.settings, temperature: 0.4, maxTokens: 1000 });

    let addedCount = 0;
    for (const h of res.hooks || []) {
      if (h.content) {
        partner.hooks.unshift({
          id: generateId('hook'),
          content: h.content,
          triggerHint: h.triggerHint || '',
          status: 'pending',
          createdAt: new Date().toISOString(),
        });
        addedCount++;
      }
    }
    const mergeUnique = (arr, extra) => Array.from(new Set([...(arr || []), ...(extra || []).filter(Boolean)]));
    partner.interests = mergeUnique(partner.interests, res.newInterests);
    partner.foodPrefs = mergeUnique(partner.foodPrefs, res.newFoodPrefs);
    partner.taboos = mergeUnique(partner.taboos, res.newTaboos);

    ta.value = '';
    saveState(state);
    renderAll();
    showToast(`已入库 ${addedCount} 条记忆钩子！${res.summaryTip || ''}`, 3500);
  } catch (err) {
    showToast(err.message || '提炼失败', 3200);
  } finally {
    btn.disabled = false;
    btn.textContent = '自动提炼记忆点并入库';
  }
}

/* ------------------ Navigation & Event Wiring ------------------ */
function switchTab(tabId) {
  document.querySelectorAll('.view-section').forEach((sec) => {
    sec.classList.toggle('active', sec.id === tabId);
  });
  document.querySelectorAll('.tab-item').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-tab') === tabId);
  });
  const activeSec = document.getElementById(tabId);
  if (activeSec) {
    document.getElementById('nav-compact-title').textContent = activeSec.getAttribute('data-title') || '语桥';
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
  // Recalculate segmented control thumb positions when view becomes visible
  requestAnimationFrame(() => {
    updateSegmentedUI('scope-segmented', 'scope-thumb', 'data-scope', state.dailyTopics.scope || 'mixed');
    updateSegmentedUI('theme-segmented', 'theme-thumb', 'data-theme', state.settings.theme || 'system');
  });
}

function setupIOSInstallBanner() {
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  if (isIOS && !isStandalone && !state.settings.dismissedInstallBanner) {
    document.getElementById('ios-install-banner').classList.remove('hidden');
  }
  document.getElementById('btn-dismiss-install').addEventListener('click', () => {
    state.settings.dismissedInstallBanner = true;
    saveState(state);
    document.getElementById('ios-install-banner').classList.add('hidden');
  });
}

function renderAll() {
  applyTheme();
  updateApiStatusBadges();
  renderPartnerSummary();
  renderLocalIntelStrip();
  renderDailyTopics();
  renderTreeStage();
  renderProfilesView();
  renderRadarAndSettings();
  updateSegmentedUI('scope-segmented', 'scope-thumb', 'data-scope', state.dailyTopics.scope || 'mixed');
}

function bindEvents() {
  // Sticky translucent scroll header
  window.addEventListener(
    'scroll',
    () => {
      document.getElementById('top-nav').classList.toggle('scrolled', window.scrollY > 18);
    },
    { passive: true }
  );

  // Bottom Tab Bar
  document.querySelectorAll('.tab-item').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab')));
  });

  // Top nav buttons
  document.getElementById('btn-nav-settings').addEventListener('click', () => switchTab('view-radar'));
  const openPartnerPicker = () => {
    openSheet('切换相亲对象', (body) => {
      body.innerHTML = `
        <div class="inset-group" style="margin-bottom:0;">
          ${state.profiles
            .map(
              (p) => `
            <div class="group-row">
              <button type="button" class="row-action-btn" data-choose-p="${esc(p.id)}" style="justify-content:space-between;color:var(--label-primary);">
                <span>${esc(p.name)}（${esc(p.city || '')} · ${esc(STAGE_LABELS[p.stage] || '')}）</span>
                <span>${p.id === state.activeProfileId ? '✓' : ''}</span>
              </button>
            </div>`
            )
            .join('')}
        </div>
        <button type="button" class="ios-btn-tinted" id="btn-sheet-new-partner">+ 新建相亲对象</button>
      `;
      body.querySelectorAll('[data-choose-p]').forEach((b) => {
        b.addEventListener('click', () => {
          state.activeProfileId = b.getAttribute('data-choose-p');
          saveState(state);
          closeSheet();
          renderAll();
        });
      });
      document.getElementById('btn-sheet-new-partner').addEventListener('click', () => openProfileEditorSheet(null));
    });
  };
  document.getElementById('btn-nav-partner').addEventListener('click', openPartnerPicker);
  document.getElementById('btn-switch-partner').addEventListener('click', openPartnerPicker);

  // Sheet close
  document.getElementById('btn-sheet-close').addEventListener('click', closeSheet);
  document.getElementById('sheet-backdrop').addEventListener('click', (e) => {
    if (e.target.id === 'sheet-backdrop') closeSheet();
  });

  // Scope segmented control
  document.getElementById('scope-segmented').querySelectorAll('.segmented-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.dailyTopics.scope = btn.getAttribute('data-scope');
      saveState(state);
      updateSegmentedUI('scope-segmented', 'scope-thumb', 'data-scope', state.dailyTopics.scope);
    });
  });

  // Theme segmented control
  document.getElementById('theme-segmented').querySelectorAll('.segmented-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.theme = btn.getAttribute('data-theme');
      saveState(state);
      applyTheme();
    });
  });

  // Tone chips
  document.getElementById('tone-chips').querySelectorAll('.pill-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tone = btn.getAttribute('data-tone');
      state.dailyTopics.tone = tone;
      state.myProfile.defaultTone = tone;
      saveState(state);
      document.getElementById('tone-chips').querySelectorAll('.pill-chip').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
    });
  });

  // Mood chips
  document.getElementById('mood-chips').querySelectorAll('.pill-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mood = btn.getAttribute('data-mood');
      if (selectedMoods.has(mood)) selectedMoods.delete(mood);
      else selectedMoods.add(mood);
      btn.classList.toggle('active', selectedMoods.has(mood));
    });
  });

  // Primary daily & tree & profile actions
  document.getElementById('btn-refresh-intel').addEventListener('click', handleRefreshIntel);
  document.getElementById('btn-radar-refresh-all').addEventListener('click', handleRefreshIntel);
  document.getElementById('btn-generate-daily').addEventListener('click', handleGenerateDaily);
  document.getElementById('btn-generate-tree').addEventListener('click', () => handleGenerateTree());
  document.getElementById('btn-new-profile').addEventListener('click', () => openProfileEditorSheet(null));

  // City search & GPS
  document.getElementById('btn-search-city').addEventListener('click', async () => {
    const q = document.getElementById('city-search-input').value.trim();
    const resBox = document.getElementById('city-search-results');
    const results = await geocodeCity(q);
    if (results.length === 0) {
      resBox.innerHTML = '<div class="footnote text-secondary">未找到匹配城市，请尝试输入中文城市名</div>';
      resBox.classList.remove('hidden');
      return;
    }
    resBox.innerHTML = results
      .map(
        (r, idx) => `
      <button type="button" class="city-result-item" data-city-idx="${idx}">
        <span>${esc(r.label)}</span>
        <span class="footnote" style="color:var(--tint);">选择</span>
      </button>`
      )
      .join('');
    resBox.classList.remove('hidden');
    resBox.querySelectorAll('[data-city-idx]').forEach((b) => {
      b.addEventListener('click', () => {
        const picked = results[Number(b.getAttribute('data-city-idx'))];
        resBox.classList.add('hidden');
        applySelectedCity(picked);
      });
    });
  });

  document.getElementById('btn-gps-locate').addEventListener('click', async () => {
    try {
      showToast('正在获取当前位置...');
      const loc = await locateCurrentDevice();
      await applySelectedCity({ name: loc.city, district: loc.district, lat: loc.lat, lon: loc.lon });
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('my-district-input').addEventListener('change', (e) => {
    state.myProfile.district = e.target.value.trim();
    saveState(state);
    renderPartnerSummary();
    renderRadarAndSettings();
  });

  document.getElementById('btn-add-custom-spot').addEventListener('click', () => {
    const inp = document.getElementById('custom-spot-input');
    const val = inp.value.trim();
    if (!val) return;
    state.myProfile.savedSpots = state.myProfile.savedSpots || [];
    state.myProfile.savedSpots.unshift(val);
    inp.value = '';
    saveState(state);
    renderRadarAndSettings();
    showToast('已加入私藏好店');
  });

  // Settings auto-save bindings
  document.getElementById('setting-conn-mode').addEventListener('change', async (e) => {
    state.settings.connectionMode = e.target.value;
    saveState(state);
    renderRadarAndSettings();
    serverStatus = await probeProxyStatus(state.settings);
    updateApiStatusBadges();
  });
  document.getElementById('setting-worker-url').addEventListener('change', async (e) => {
    state.settings.proxyUrl = e.target.value.trim();
    saveState(state);
    serverStatus = await probeProxyStatus(state.settings);
    updateApiStatusBadges();
  });
  document.getElementById('setting-access-code').addEventListener('change', (e) => {
    state.settings.accessCode = e.target.value.trim();
    saveState(state);
  });
  document.getElementById('setting-model').addEventListener('change', (e) => {
    state.settings.model = e.target.value.trim() || 'deepseek-chat';
    saveState(state);
    renderRadarAndSettings();
  });
  document.getElementById('model-preset-chips').querySelectorAll('[data-model]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.model = btn.getAttribute('data-model');
      saveState(state);
      renderRadarAndSettings();
    });
  });
  document.getElementById('setting-api-base').addEventListener('change', (e) => {
    state.settings.apiBaseUrl = e.target.value.trim();
    saveState(state);
  });
  document.getElementById('setting-api-key').addEventListener('change', (e) => {
    state.settings.apiKey = e.target.value.trim();
    saveState(state);
    updateApiStatusBadges();
  });
  document.getElementById('setting-amap-key').addEventListener('change', (e) => {
    state.settings.amapKey = e.target.value.trim();
    saveState(state);
  });

  document.getElementById('btn-test-connection').addEventListener('click', async () => {
    const btn = document.getElementById('btn-test-connection');
    btn.disabled = true;
    btn.textContent = '正在测试安全通道...';
    try {
      const res = await testConnection(state.settings);
      serverStatus = res.status;
      updateApiStatusBadges();
      showToast(`连接成功！模型回复：${res.reply}`, 3200);
    } catch (err) {
      showToast(err.message || '连接测试失败', 3600);
    } finally {
      btn.disabled = false;
      btn.textContent = '测试安全连接';
    }
  });

  // My persona inputs
  document.getElementById('my-occupation-input').addEventListener('change', (e) => {
    state.myProfile.occupation = e.target.value.trim();
    saveState(state);
  });
  document.getElementById('my-hobbies-input').addEventListener('change', (e) => {
    state.myProfile.hobbies = e.target.value
      .split(/[,，、]/)
      .map((s) => s.trim())
      .filter(Boolean);
    saveState(state);
  });
  document.getElementById('my-vibe-input').addEventListener('change', (e) => {
    state.myProfile.vibe = e.target.value.trim();
    saveState(state);
  });

  // Backup Export / Import / Reset
  document.getElementById('btn-export-backup').addEventListener('click', () => {
    exportBackupJSON(state);
    showToast('已导出 JSON 备份文件');
  });
  document.getElementById('input-import-backup').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      state = parseBackupJSON(text);
      saveState(state);
      renderAll();
      showToast('已成功恢复备份数据');
    } catch (err) {
      showToast(err.message || '备份文件解析失败');
    }
    e.target.value = '';
  });
  document.getElementById('btn-reset-demo').addEventListener('click', () => {
    state = createDefaultState();
    saveState(state);
    renderAll();
    showToast('已重置为初始演示数据');
  });
}

async function init() {
  bindEvents();
  setupIOSInstallBanner();

  // Sync tone chip active state
  const initTone = state.dailyTopics.tone || state.myProfile.defaultTone || 'warm';
  document.getElementById('tone-chips').querySelectorAll('.pill-chip').forEach((b) => {
    b.classList.toggle('active', b.getAttribute('data-tone') === initTone);
  });

  renderAll();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  serverStatus = await probeProxyStatus(state.settings);
  if (serverStatus.proxyAvailable && serverStatus.defaultModel && !localStorage.getItem('chatspark_state_v2')) {
    state.settings.model = serverStatus.defaultModel;
  }
  updateApiStatusBadges();

  // Auto-refresh weather if cache is empty or older than 2 hours
  const updatedMs = state.localIntelCache.updatedAt ? Date.parse(state.localIntelCache.updatedAt) : 0;
  if (!state.localIntelCache.weather || Date.now() - updatedMs > 2 * 3600 * 1000) {
    handleRefreshIntel();
  }
}

init();
