// 语桥 ChatSpark — 主交互控制器
import {
  STAGE_LABELS,
  STAGE_ORDER,
  TONE_LABELS,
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

const SCOPE_LABELS = {
  mixed: '智能混合',
  local: '聚焦本地',
  universal: '跨地域通用',
};

let state = loadState();
let serverStatus = {
  proxyAvailable: false,
  serverKeyConfigured: false,
  accessCodeRequired: false,
  amapConfigured: false,
  defaultModel: 'deepseek-chat',
};
let selectedMoods = new Set();
let expandedProfileId = null;
let activeRadarSubtab = 'intel';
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
function updateDailyPrefsSummary() {
  const summaryEl = document.getElementById('daily-prefs-summary');
  if (!summaryEl) return;
  const scopeLabel = SCOPE_LABELS[state.dailyTopics.scope] || '智能混合';
  const toneLabel = TONE_LABELS[state.dailyTopics.tone] || '温和真诚';
  const parts = [scopeLabel, toneLabel];
  if (selectedMoods.size > 0) parts.push(`${selectedMoods.size}个情境`);
  const ctxVal = document.getElementById('daily-custom-context')?.value?.trim();
  if (ctxVal) parts.push('有背景补充');
  summaryEl.textContent = parts.join(' · ');
}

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
  document.getElementById('daily-partner-meta').textContent = `${loc} · ${occ} · ${pendingCount}待回访`;

  const tabooStrip = document.getElementById('daily-taboo-strip');
  if (p.taboos && p.taboos.length > 0) {
    tabooStrip.textContent = `避雷：${p.taboos.join(' · ')}`;
    tabooStrip.classList.remove('hidden');
  } else {
    tabooStrip.classList.add('hidden');
  }
}

function renderLocalIntelStrip() {
  const activeCity = state.myProfile.city || '杭州';
  document.getElementById('daily-city-label').textContent = activeCity;

  const intel = state.localIntelCache;
  const tempEl = document.getElementById('daily-weather-temp');
  const descEl = document.getElementById('daily-weather-desc');
  const signalsRow = document.getElementById('daily-intel-signals');

  if (intel && intel.weather) {
    tempEl.textContent = `${intel.weather.currentTemp}°C`;
    descEl.textContent = `${intel.weather.currentDesc} · 体感${intel.weather.apparentTemp}°`;
    signalsRow.textContent = intel.weather.deltaSignals?.[0] || '';
  } else {
    tempEl.textContent = '--°C';
    descEl.textContent = '点上方定位或刷新';
    signalsRow.textContent = '';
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
function renderTreeChildren(children) {
  if (!children || children.length === 0) return '';
  return `
    <div class="branch-children">
      ${children
        .map(
          (child) => `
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
          ${renderTreeChildren(br.children)}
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

/* ------------------ Render: Profiles Accordion List View ------------------ */
function renderProfilesView() {
  const container = document.getElementById('profile-list-container');
  const activeId = getActiveProfile(state).id;

  if (expandedProfileId && !state.profiles.some((p) => p.id === expandedProfileId)) {
    expandedProfileId = null;
  }

  container.innerHTML = `
    <div class="inset-group profile-accordion-group">
      ${state.profiles
        .map((p) => {
          const isExpanded = p.id === expandedProfileId;
          const isActive = p.id === activeId;
          const hooks = p.hooks || [];
          const pendingCount = hooks.filter((h) => h.status === 'pending').length;
          const loc = [p.city || state.myProfile.city, p.district].filter(Boolean).join('·');
          const occ = p.occupation ? p.occupation.split('·')[0].trim() : '未填职业';
          const initial = (p.name || '她').slice(0, 1);

          return `
          <div class="profile-accordion-item ${isExpanded ? 'expanded' : ''}" data-profile-id="${esc(p.id)}">
            <button type="button" class="profile-list-row" data-toggle-profile="${esc(p.id)}" aria-expanded="${isExpanded ? 'true' : 'false'}">
              <div class="profile-list-left">
                <div class="avatar-circle small">${esc(initial)}</div>
                <div class="profile-list-main">
                  <div class="partner-name-line">
                    <span class="headline" style="font-size:16px;">${esc(p.name)}</span>
                    <span class="stage-pill">${esc(STAGE_LABELS[p.stage] || '初识')}</span>
                    ${isActive ? '<span class="active-badge-mini">当前</span>' : ''}
                  </div>
                  <div class="footnote text-secondary" style="margin-top:2px;">
                    ${esc(loc)} · ${esc(occ)} · ${pendingCount} 条待回访
                  </div>
                </div>
              </div>
              <svg class="sf-icon sf-icon-sm profile-row-chevron" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M5.5 7.75L10 12.25L14.5 7.75" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </button>

            ${
              isExpanded
                ? `
              <div class="profile-accordion-body">
                <div class="profile-action-strip">
                  ${
                    !isActive
                      ? `<button type="button" class="ios-btn-tinted small" data-activate-profile="${esc(p.id)}">设为当前对象</button>`
                      : ''
                  }
                  <button type="button" class="ios-btn-secondary small" data-edit-profile="${esc(p.id)}">编辑基本资料</button>
                  ${
                    state.profiles.length > 1
                      ? `<button type="button" class="ios-btn-secondary small" data-delete-profile="${esc(p.id)}" style="color:var(--sys-red);">删除</button>`
                      : ''
                  }
                </div>

                <div class="composer-label" style="margin-bottom:6px;">关系推进阶段</div>
                <div class="stage-track">
                  ${STAGE_ORDER.map(
                    (st) => `
                    <button type="button" class="stage-step-btn ${p.stage === st ? 'active' : ''}" data-set-stage="${st}" data-stage-profile="${esc(p.id)}">
                      ${esc(STAGE_LABELS[st])}
                    </button>`
                  ).join('')}
                </div>
                ${p.notes ? `<div class="footnote text-secondary" style="margin-top:8px;">备忘：${esc(p.notes)}</div>` : ''}

                <div class="composer-separator"></div>
                <div class="composer-group">
                  <div class="composer-label">饮食喜好与忌口</div>
                  <div class="chip-wrap">
                    ${(p.foodPrefs || []).map((f) => `<span class="intel-signal-tag">${esc(f)}</span>`).join('') || '<span class="footnote text-secondary">暂无</span>'}
                  </div>
                  <div class="composer-label" style="margin-top:4px;">兴趣标签</div>
                  <div class="chip-wrap">
                    ${(p.interests || []).map((i) => `<span class="intel-signal-tag">${esc(i)}</span>`).join('') || '<span class="footnote text-secondary">暂无</span>'}
                  </div>
                  <div class="composer-label" style="margin-top:4px;color:var(--sys-red);">绝对雷区</div>
                  <div class="chip-wrap">
                    ${(p.taboos || []).map((t) => `<span class="risk-pill red">${esc(t)}</span>`).join('') || '<span class="footnote text-secondary">暂无</span>'}
                  </div>
                </div>

                <div class="composer-separator"></div>
                <div class="composer-group">
                  <div class="composer-label">待回访记忆钩子池（${pendingCount} 条待回访）</div>
                  <input type="text" id="hook-content-${esc(p.id)}" class="ios-input" placeholder="记下她提过的小事（如：周六要去拔智齿）">
                  <div class="inline-search-row">
                    <input type="text" id="hook-hint-${esc(p.id)}" class="ios-input" placeholder="建议回访时机（选填）">
                    <button type="button" class="ios-btn-tinted small" data-add-hook="${esc(p.id)}">添加钩子</button>
                  </div>
                </div>
                ${
                  hooks.length === 0
                    ? '<div class="footnote text-secondary" style="padding:10px 0;">暂无记忆钩子</div>'
                    : hooks
                        .map(
                          (h) => `
                    <div class="hook-row ${h.status === 'used' ? 'used' : ''}" style="padding-left:0;padding-right:0;">
                      <button type="button" class="hook-check-btn" data-toggle-hook="${esc(h.id)}" data-hook-profile="${esc(p.id)}" aria-label="切换回访状态">
                        <span class="hook-circle">${h.status === 'used' ? '✓' : ''}</span>
                      </button>
                      <div style="flex:1;min-width:0;">
                        <div class="hook-text subhead">${esc(h.content)}</div>
                        ${h.triggerHint ? `<div class="footnote text-secondary">时机：${esc(h.triggerHint)}</div>` : ''}
                      </div>
                      <button type="button" class="ghost-btn-44" data-del-hook="${esc(h.id)}" data-hook-profile="${esc(p.id)}" style="color:var(--sys-red);">删除</button>
                    </div>`
                        )
                        .join('')
                }

                <div class="composer-separator"></div>
                <div class="composer-group">
                  <div class="composer-label">聊后 30 秒复盘（AI 自动提炼新钩子）</div>
                  <textarea id="recap-notes-${esc(p.id)}" class="ios-textarea" rows="2" placeholder="输入今天聊天的一两句摘要，AI 自动提炼记忆点..."></textarea>
                  <div style="display:flex;justify-content:flex-end;">
                    <button type="button" class="ios-btn-primary compact" data-extract-hooks="${esc(p.id)}">自动提炼并入库</button>
                  </div>
                </div>
              </div>`
                : ''
            }
          </div>`;
        })
        .join('')}
    </div>
    <p class="footer-caption">点击列表中的任意一行，即可展开或收起她的详细档案与记忆钩子</p>
  `;

  container.querySelectorAll('[data-toggle-profile]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-toggle-profile');
      expandedProfileId = expandedProfileId === id ? null : id;
      renderProfilesView();
    });
  });

  container.querySelectorAll('[data-activate-profile]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeProfileId = btn.getAttribute('data-activate-profile');
      saveState(state);
      renderAll();
      showToast(`已将「${getActiveProfile(state).name}」设为当前对话对象`);
    });
  });

  container.querySelectorAll('[data-edit-profile]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-edit-profile');
      const target = state.profiles.find((p) => p.id === id);
      if (target) openProfileEditorSheet(target);
    });
  });

  container.querySelectorAll('[data-delete-profile]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-delete-profile');
      state.profiles = state.profiles.filter((p) => p.id !== id);
      if (state.activeProfileId === id) state.activeProfileId = state.profiles[0].id;
      if (expandedProfileId === id) expandedProfileId = null;
      saveState(state);
      renderAll();
      showToast('已删除对象档案');
    });
  });

  container.querySelectorAll('[data-set-stage]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-stage-profile');
      const target = state.profiles.find((p) => p.id === id);
      if (!target) return;
      target.stage = btn.getAttribute('data-set-stage');
      saveState(state);
      renderAll();
      showToast(`已切换至「${STAGE_LABELS[target.stage]}」`);
    });
  });

  container.querySelectorAll('[data-add-hook]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-add-hook');
      const target = state.profiles.find((p) => p.id === id);
      if (!target) return;
      const content = document.getElementById(`hook-content-${id}`)?.value?.trim() || '';
      const triggerHint = document.getElementById(`hook-hint-${id}`)?.value?.trim() || '';
      if (!content) {
        showToast('请先填写她提过的小细节');
        return;
      }
      target.hooks = target.hooks || [];
      target.hooks.unshift({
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
  });

  container.querySelectorAll('[data-toggle-hook]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pid = btn.getAttribute('data-hook-profile');
      const hid = btn.getAttribute('data-toggle-hook');
      const target = state.profiles.find((p) => p.id === pid);
      const h = target?.hooks?.find((item) => item.id === hid);
      if (h) {
        h.status = h.status === 'used' ? 'pending' : 'used';
        saveState(state);
        renderAll();
      }
    });
  });

  container.querySelectorAll('[data-del-hook]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pid = btn.getAttribute('data-hook-profile');
      const hid = btn.getAttribute('data-del-hook');
      const target = state.profiles.find((p) => p.id === pid);
      if (!target) return;
      target.hooks = (target.hooks || []).filter((item) => item.id !== hid);
      saveState(state);
      renderAll();
    });
  });

  container.querySelectorAll('[data-extract-hooks]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pid = btn.getAttribute('data-extract-hooks');
      handleExtractHooks(pid, btn);
    });
  });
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
        expandedProfileId = updated.id;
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
function switchRadarSubtab(subtab) {
  activeRadarSubtab = subtab || 'intel';
  document.getElementById('radar-panel-intel').classList.toggle('hidden', activeRadarSubtab !== 'intel');
  document.getElementById('radar-panel-persona').classList.toggle('hidden', activeRadarSubtab !== 'persona');
  document.getElementById('radar-panel-settings').classList.toggle('hidden', activeRadarSubtab !== 'settings');
  requestAnimationFrame(() => {
    updateSegmentedUI('radar-subtab-segmented', 'radar-subtab-thumb', 'data-radar-tab', activeRadarSubtab);
    if (activeRadarSubtab === 'settings') {
      updateSegmentedUI('theme-segmented', 'theme-thumb', 'data-theme', state.settings.theme || 'system');
    }
  });
}

function openCityPickerSheet() {
  openSheet('选择或搜索城市', (body) => {
    body.innerHTML = `
      <div class="composer-group">
        <label class="composer-label" for="sheet-city-search-input">搜索城市</label>
        <div class="inline-search-row">
          <input type="text" id="sheet-city-search-input" class="ios-input" placeholder="输入城市名（如：上海、成都、南山区）">
          <button type="button" class="ios-btn-tinted small" id="btn-sheet-search-city">搜索</button>
        </div>
        <div class="city-search-results hidden" id="sheet-city-results"></div>
      </div>

      <div class="composer-group">
        <div class="composer-label">常用城市快速切换</div>
        <div class="chip-wrap" id="sheet-quick-cities">
          ${CHINA_PRESET_CITIES.slice(0, 16)
            .map(
              (c) => `
            <button type="button" class="pill-chip ${state.myProfile.city === c.name ? 'active' : ''}" data-pick-city="${esc(c.name)}">
              ${esc(c.name)}
            </button>`
            )
            .join('')}
        </div>
      </div>

      <div class="composer-group">
        <label class="composer-label" for="sheet-district-input">常驻区域 / 商圈补充（选填）</label>
        <div class="inline-search-row">
          <input type="text" id="sheet-district-input" class="ios-input" value="${esc(state.myProfile.district || '')}" placeholder="如：西湖区、南山海岸城、朝阳区">
          <button type="button" class="ios-btn-secondary small" id="btn-sheet-save-district">保存区域</button>
        </div>
      </div>
    `;

    body.querySelectorAll('[data-pick-city]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const picked = CHINA_PRESET_CITIES.find((c) => c.name === btn.getAttribute('data-pick-city'));
        if (picked) {
          closeSheet();
          applySelectedCity(picked, true);
        }
      });
    });

    document.getElementById('btn-sheet-search-city').addEventListener('click', async () => {
      const q = document.getElementById('sheet-city-search-input').value.trim();
      const resBox = document.getElementById('sheet-city-results');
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
          closeSheet();
          applySelectedCity(picked, true);
        });
      });
    });

    document.getElementById('btn-sheet-save-district').addEventListener('click', () => {
      state.myProfile.district = document.getElementById('sheet-district-input').value.trim();
      saveState(state);
      closeSheet();
      renderAll();
      showToast('区域信息已保存');
    });
  });
}

function renderRadarAndSettings() {
  document.getElementById('settings-city-display').textContent =
    [state.myProfile.city, state.myProfile.district].filter(Boolean).join(' · ') || '杭州';

  const intel = state.localIntelCache;
  const heroSub = document.getElementById('radar-hero-sub');
  const weatherBody = document.getElementById('radar-weather-body');

  if (!intel || !intel.weather) {
    heroSub.textContent = '点击定位或刷新获取实时气象';
    weatherBody.innerHTML = '<div class="footnote text-secondary">暂无气象数据，点击右上角「定位」或「刷新」即可拉取。</div>';
  } else {
    const w = intel.weather;
    heroSub.textContent = `当前 ${w.currentTemp}°C · ${w.currentDesc} · 体感 ${w.apparentTemp}°C`;
    weatherBody.innerHTML = `
      <div class="chip-wrap" style="margin-bottom:8px;">
        ${(w.deltaSignals || []).map((s) => `<span class="intel-signal-tag highlight">${esc(s)}</span>`).join('')}
      </div>
      <div class="chip-scroll">
        ${(w.forecastDays || [])
          .map(
            (d) => `<span class="intel-signal-tag tabular-nums">${esc(d.date.slice(5))} ${esc(d.text)} ${d.min}~${d.max}°C</span>`
          )
          .join('')}
      </div>`;
  }

  // Entertainment Hot List Card (Douyin-style)
  const hotCard = document.getElementById('radar-hotlist-card');
  const newsItems = intel?.news || [];
  const sourceName = newsItems[0]?.source || '实时娱乐热榜';
  if (newsItems.length === 0) {
    hotCard.innerHTML = `
      <div class="hotlist-header">
        <div class="headline">🔥 娱乐热榜 · 同城新鲜事</div>
        <span class="status-badge">待刷新</span>
      </div>
      <div class="footnote text-secondary">点击上方「刷新」获取抖音热榜 / 娱乐影视综艺热议话题，直接作为聊天破冰素材。</div>`;
  } else {
    hotCard.innerHTML = `
      <div class="hotlist-header">
        <div class="headline">🔥 娱乐热榜 · 同城新鲜事</div>
        <span class="status-badge">${esc(sourceName)}</span>
      </div>
      <div class="hotlist-rows">
        ${newsItems
          .map((n, idx) => {
            const rank = idx + 1;
            const rankClass = rank <= 3 ? `top${rank}` : '';
            const pinned = (intel.pinnedNewsTitles || []).includes(n.title);
            const tag = n.tag || '';
            const tagClass = tag === '爆' || tag === '热' ? 'hot-tag-boom' : tag === '同城' ? 'hot-tag-city' : '';
            return `
            <div class="hot-row ${pinned ? 'pinned' : ''}">
              <span class="hot-rank ${rankClass}">${rank}</span>
              <div class="hot-main">
                <div class="hot-title">${esc(n.title)}</div>
                <div class="hot-meta">
                  ${tag ? `<span class="hot-tag ${tagClass}">${esc(tag)}</span>` : ''}
                  ${n.hotValue ? `<span class="tabular-nums">热度 ${esc(n.hotValue)}</span>` : ''}
                  ${n.source ? `<span>${esc(n.source)}</span>` : ''}
                </div>
              </div>
              <div class="hot-actions">
                <button type="button" class="hot-mini-btn" data-pin-news="${esc(n.title)}">${pinned ? '✓已选' : '选用'}</button>
                <button type="button" class="hot-mini-btn secondary" data-chat-hotspot="${esc(n.title)}">去聊</button>
              </div>
            </div>`;
          })
          .join('')}
      </div>`;

    hotCard.querySelectorAll('[data-pin-news]').forEach((btn) => {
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

    hotCard.querySelectorAll('[data-chat-hotspot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const title = btn.getAttribute('data-chat-hotspot');
        document.getElementById('tree-topic-input').value = `聊聊最近大家都在刷的「${title}」，自然引出她的看法或周末安利`;
        switchTab('view-tree');
        handleGenerateTree(`热点闲聊：${title}`, `结合最新娱乐热点「${title}」，给一个轻松不尴尬的微信开场与延伸思路`);
      });
    });
  }

  // Nearby real places
  const placesBody = document.getElementById('radar-places-body');
  if (intel?.places && intel.places.length > 0) {
    placesBody.innerHTML = `
      <div class="composer-label" style="margin-bottom:8px;">周边真实餐厅与去处（${esc(intel.placesSource || '雷达')}）</div>
      <div class="chip-wrap">
        ${intel.places
          .slice(0, 8)
          .map((pl) => `<span class="intel-signal-tag">${esc(pl.name)} · ${esc(pl.category)}</span>`)
          .join('')}
      </div>`;
  } else {
    placesBody.innerHTML = '<div class="footnote text-secondary">暂未检索到周边 POI，可在下方维护你的私藏真实好店。</div>';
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

async function applySelectedCity(cityObj, manual = true) {
  state.myProfile.city = cityObj.name;
  if (cityObj.district !== undefined) state.myProfile.district = cityObj.district || '';
  state.myProfile.lat = cityObj.lat;
  state.myProfile.lon = cityObj.lon;
  state.myProfile.cityManuallyPicked = manual;
  saveState(state);
  renderAll();
  await handleRefreshIntel({ skipAutoLocate: true });
}

/* ------------------ Async Action Handlers ------------------ */
async function handleLocateAndRefresh() {
  const icon = document.getElementById('icon-refresh-intel');
  icon?.classList.add('spin');
  try {
    showToast('正在定位当前位置...');
    const loc = await locateCurrentDevice(state.settings);
    state.myProfile.city = loc.city;
    state.myProfile.district = loc.district || '';
    state.myProfile.lat = loc.lat;
    state.myProfile.lon = loc.lon;
    state.myProfile.cityManuallyPicked = false;
    saveState(state);
    renderAll();
    await handleRefreshIntel({ skipAutoLocate: true, locationSource: loc.source });
  } catch (err) {
    showToast(err.message || '自动定位失败，请点击「切换城市」', 3200);
    icon?.classList.remove('spin');
  }
}

async function handleRefreshIntel(options = {}) {
  const { skipAutoLocate = false, locationSource = '' } = options;
  const icon = document.getElementById('icon-refresh-intel');
  icon?.classList.add('spin');
  try {
    if (!skipAutoLocate && !state.myProfile.cityManuallyPicked) {
      try {
        const loc = await locateCurrentDevice(state.settings);
        if (loc && loc.city) {
          state.myProfile.city = loc.city;
          state.myProfile.district = loc.district || '';
          state.myProfile.lat = loc.lat;
          state.myProfile.lon = loc.lon;
          saveState(state);
        }
      } catch {
        // Silent fallback to current saved city
      }
    }

    const partner = getActiveProfile(state);
    const cityObj = {
      city: state.myProfile.city || '杭州',
      lat: state.myProfile.lat || 30.2741,
      lon: state.myProfile.lon || 120.1551,
    };
    const intel = await refreshFullLocalIntel(cityObj, partner.foodPrefs || [], state.settings);
    state.localIntelCache = {
      ...intel,
      pinnedNewsTitles: state.localIntelCache.pinnedNewsTitles || [],
    };
    saveState(state);
    renderLocalIntelStrip();
    renderRadarAndSettings();
    const srcNote = locationSource ? `（${locationSource}）` : '';
    showToast(`${cityObj.city} 本地雷达已更新${srcNote}`);
  } catch (err) {
    showToast(err.message || '本地雷达刷新失败');
  } finally {
    icon?.classList.remove('spin');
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

async function handleExtractHooks(profileId, triggerBtn) {
  const partner = state.profiles.find((p) => p.id === profileId) || getActiveProfile(state);
  const ta = document.getElementById(`recap-notes-${partner.id}`);
  const notes = ta ? ta.value.trim() : '';
  if (!notes) {
    showToast('请先输入今天的聊天摘要或片段');
    return;
  }
  if (!hasUsableLLM()) {
    showToast('请先在「本地雷达 → 连接与数据」配置 DeepSeek 连接', 3000);
    return;
  }
  if (triggerBtn) {
    triggerBtn.disabled = true;
    triggerBtn.textContent = '提炼中...';
  }
  try {
    const messages = buildExtractHooksPrompt({ partner, chatNotes: notes });
    const res = await callLLM({ messages, settings: state.settings, temperature: 0.4, maxTokens: 1000 });

    let addedCount = 0;
    partner.hooks = partner.hooks || [];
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

    if (ta) ta.value = '';
    saveState(state);
    renderAll();
    showToast(`已入库 ${addedCount} 条记忆钩子！${res.summaryTip || ''}`, 3500);
  } catch (err) {
    showToast(err.message || '提炼失败', 3200);
  } finally {
    if (triggerBtn) {
      triggerBtn.disabled = false;
      triggerBtn.textContent = '自动提炼并入库';
    }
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
  requestAnimationFrame(() => {
    updateSegmentedUI('scope-segmented', 'scope-thumb', 'data-scope', state.dailyTopics.scope || 'mixed');
    updateSegmentedUI('radar-subtab-segmented', 'radar-subtab-thumb', 'data-radar-tab', activeRadarSubtab);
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
  updateDailyPrefsSummary();
  renderDailyTopics();
  renderTreeStage();
  renderProfilesView();
  renderRadarAndSettings();
  updateSegmentedUI('scope-segmented', 'scope-thumb', 'data-scope', state.dailyTopics.scope || 'mixed');
  updateSegmentedUI('radar-subtab-segmented', 'radar-subtab-thumb', 'data-radar-tab', activeRadarSubtab);
}

function syncSettingsFromDOM() {
  state.settings.connectionMode = document.getElementById('setting-conn-mode').value;
  state.settings.proxyUrl = document.getElementById('setting-worker-url').value.trim();
  state.settings.accessCode = document.getElementById('setting-access-code').value.trim();
  state.settings.model = document.getElementById('setting-model').value.trim() || 'deepseek-chat';
  state.settings.apiBaseUrl = document.getElementById('setting-api-base').value.trim();
  state.settings.apiKey = document.getElementById('setting-api-key').value.trim();
  state.settings.amapKey = document.getElementById('setting-amap-key').value.trim();
}

function bindEvents() {
  // Solid sticky header state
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
  document.getElementById('btn-nav-settings').addEventListener('click', () => {
    switchTab('view-radar');
    switchRadarSubtab('settings');
  });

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

  // Daily Preferences Dropdown toggle
  const prefsToggleBtn = document.getElementById('btn-toggle-daily-prefs');
  const prefsPanel = document.getElementById('daily-prefs-panel');
  prefsToggleBtn.addEventListener('click', () => {
    const isHidden = prefsPanel.classList.toggle('hidden');
    prefsToggleBtn.setAttribute('aria-expanded', isHidden ? 'false' : 'true');
    if (!isHidden) {
      requestAnimationFrame(() => {
        updateSegmentedUI('scope-segmented', 'scope-thumb', 'data-scope', state.dailyTopics.scope || 'mixed');
      });
    }
  });

  // Scope segmented control
  document.getElementById('scope-segmented').querySelectorAll('.segmented-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.dailyTopics.scope = btn.getAttribute('data-scope');
      saveState(state);
      updateSegmentedUI('scope-segmented', 'scope-thumb', 'data-scope', state.dailyTopics.scope);
      updateDailyPrefsSummary();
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
      updateDailyPrefsSummary();
    });
  });

  // Mood chips
  document.getElementById('mood-chips').querySelectorAll('.pill-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mood = btn.getAttribute('data-mood');
      if (selectedMoods.has(mood)) selectedMoods.delete(mood);
      else selectedMoods.add(mood);
      btn.classList.toggle('active', selectedMoods.has(mood));
      updateDailyPrefsSummary();
    });
  });

  document.getElementById('daily-custom-context').addEventListener('input', updateDailyPrefsSummary);

  // Radar sub-tabs
  document.getElementById('radar-subtab-segmented').querySelectorAll('.segmented-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchRadarSubtab(btn.getAttribute('data-radar-tab')));
  });

  // Theme segmented control
  document.getElementById('theme-segmented').querySelectorAll('.segmented-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.theme = btn.getAttribute('data-theme');
      saveState(state);
      applyTheme();
    });
  });

  // Primary daily & tree & profile & radar actions
  document.getElementById('btn-daily-locate').addEventListener('click', handleLocateAndRefresh);
  document.getElementById('btn-gps-locate').addEventListener('click', handleLocateAndRefresh);
  document.getElementById('btn-refresh-intel').addEventListener('click', () => handleRefreshIntel());
  document.getElementById('btn-radar-refresh-all').addEventListener('click', () => handleRefreshIntel());
  document.getElementById('btn-open-city-picker').addEventListener('click', openCityPickerSheet);
  document.getElementById('btn-generate-daily').addEventListener('click', handleGenerateDaily);
  document.getElementById('btn-generate-tree').addEventListener('click', () => handleGenerateTree());
  document.getElementById('btn-new-profile').addEventListener('click', () => openProfileEditorSheet(null));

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

  // Settings auto-save bindings (both input and change so nothing is missed)
  document.getElementById('setting-conn-mode').addEventListener('change', async (e) => {
    state.settings.connectionMode = e.target.value;
    saveState(state);
    renderRadarAndSettings();
    serverStatus = await probeProxyStatus(state.settings);
    updateApiStatusBadges();
  });

  const workerInp = document.getElementById('setting-worker-url');
  workerInp.addEventListener('input', (e) => {
    state.settings.proxyUrl = e.target.value.trim();
    saveState(state);
  });
  workerInp.addEventListener('change', async (e) => {
    state.settings.proxyUrl = e.target.value.trim();
    saveState(state);
    serverStatus = await probeProxyStatus(state.settings);
    updateApiStatusBadges();
  });

  const codeInp = document.getElementById('setting-access-code');
  const onCodeEdit = (e) => {
    state.settings.accessCode = e.target.value.trim();
    saveState(state);
  };
  codeInp.addEventListener('input', onCodeEdit);
  codeInp.addEventListener('change', onCodeEdit);

  const modelInp = document.getElementById('setting-model');
  modelInp.addEventListener('input', (e) => {
    state.settings.model = e.target.value.trim() || 'deepseek-chat';
    saveState(state);
  });
  modelInp.addEventListener('change', (e) => {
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

  const apiBaseInp = document.getElementById('setting-api-base');
  const onApiBaseEdit = (e) => {
    state.settings.apiBaseUrl = e.target.value.trim();
    saveState(state);
  };
  apiBaseInp.addEventListener('input', onApiBaseEdit);
  apiBaseInp.addEventListener('change', onApiBaseEdit);

  const apiKeyInp = document.getElementById('setting-api-key');
  const onApiKeyEdit = (e) => {
    state.settings.apiKey = e.target.value.trim();
    saveState(state);
    updateApiStatusBadges();
  };
  apiKeyInp.addEventListener('input', onApiKeyEdit);
  apiKeyInp.addEventListener('change', onApiKeyEdit);

  const amapInp = document.getElementById('setting-amap-key');
  const onAmapEdit = (e) => {
    state.settings.amapKey = e.target.value.trim();
    saveState(state);
  };
  amapInp.addEventListener('input', onAmapEdit);
  amapInp.addEventListener('change', onAmapEdit);

  document.getElementById('btn-test-connection').addEventListener('click', async () => {
    syncSettingsFromDOM();
    saveState(state);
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
    expandedProfileId = null;
    saveState(state);
    renderAll();
    showToast('已重置为初始演示数据');
  });
}

async function init() {
  bindEvents();
  setupIOSInstallBanner();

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

  const updatedMs = state.localIntelCache.updatedAt ? Date.parse(state.localIntelCache.updatedAt) : 0;
  if (!state.localIntelCache.weather || Date.now() - updatedMs > 2 * 3600 * 1000) {
    handleRefreshIntel();
  }
}

init();
