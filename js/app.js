// 语桥 ChatSpark — 主交互控制器（双城气象 + 对象市榜 + 资料变更追踪 + 极简手账）
import {
  STAGE_LABELS,
  STAGE_ORDER,
  TONE_LABELS,
  createDefaultState,
  diffMyProfile,
  diffPartnerProfile,
  exportBackupJSON,
  generateId,
  getActiveProfile,
  loadState,
  parseBackupJSON,
  recordChangeLog,
  saveState,
} from './storage.js';
import {
  CHINA_PRESET_CITIES,
  buildDouyinSearchUrl,
  buildQuickSearchLinks,
  buildWeatherContrast,
  fetchLiveHotFeeds,
  fetchLocalWeatherDelta,
  geocodeCity,
  locateCurrentDevice,
  normalizeCityName,
  refreshFullLocalIntel,
  resolveCityCoords,
} from './local-intel.js';
import {
  buildCityHotBoardPrompt,
  buildDailyTopicsPrompt,
  buildDemoCityHotBoard,
  buildDemoDailyTopics,
  buildDemoExpandedNode,
  buildDemoTopicTree,
  buildExpandNodePrompt,
  buildExtractHooksPrompt,
  buildShuorenhuaRewritePrompt,
  buildTopicTreePrompt,
} from './prompts.js';
import {
  LLM_PROVIDERS,
  callLLM,
  extractCompleteJsonObjects,
  extractJsonStringField,
  getProviderConfig,
  resolveHotBoardStrategy,
  testConnection,
} from './llm.js';

const SCOPE_LABELS = {
  mixed: '智能混合',
  local: '贴近本地',
  universal: '不限地域',
};

let state = loadState();
let selectedMoods = new Set();
let expandedProfileId = null;
let toastTimer = null;

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msg, duration = 2400) {
  const el = document.getElementById('toast-bar');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), duration);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    showToast('已复制');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    showToast('已复制');
  }
}

function autoResizeTextarea(ta) {
  if (!ta) return;
  if (ta.offsetParent === null) {
    ta.style.height = '';
    ta.style.overflowY = '';
    return;
  }
  const minH = Number(ta.dataset.minHeight) || 46;
  const maxH = Number(ta.dataset.maxHeight) || 240;
  const prevScrollTop = ta.scrollTop;

  ta.style.minHeight = '0px';
  ta.style.height = '0px';

  const cs = window.getComputedStyle(ta);
  const borderY = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
  const needed = Math.ceil(ta.scrollHeight + borderY + 2);
  const clamped = Math.min(Math.max(needed, minH), maxH);

  ta.style.minHeight = `${minH}px`;
  ta.style.height = `${clamped}px`;
  ta.style.overflowY = needed > maxH ? 'auto' : 'hidden';
  if (needed > maxH) {
    ta.scrollTop = prevScrollTop;
  }
}

function initAutoGrow(root = document) {
  root.querySelectorAll('.auto-grow').forEach((ta) => {
    if (ta.dataset.singleline === '1' && /[\r\n]/.test(ta.value)) {
      ta.value = ta.value.replace(/[\r\n]+/g, '');
    }
    autoResizeTextarea(ta);
    if (!ta.dataset.autogrowBound) {
      ta.dataset.autogrowBound = '1';
      ta.addEventListener('input', () => {
        if (ta.dataset.singleline === '1' && /[\r\n]/.test(ta.value)) {
          const pos = ta.selectionStart || ta.value.length;
          ta.value = ta.value.replace(/[\r\n]+/g, '');
          try {
            ta.setSelectionRange(pos, pos);
          } catch {
            // Ignore
          }
        }
        autoResizeTextarea(ta);
      });
    }
  });
}

function markProfileMutated() {
  state.profileVersion = (Number(state.profileVersion) || 1) + 1;
}

function recordMyChange(entries) {
  if (recordChangeLog(state.myProfile, entries)) {
    markProfileMutated();
    saveState(state);
    renderStaleIndicator();
  }
}

function recordPartnerChange(partner, entries) {
  if (recordChangeLog(partner, entries)) {
    markProfileMutated();
    saveState(state);
    renderStaleIndicator();
  }
}

function hasApiKey() {
  return Boolean((state.settings.apiKey || '').trim());
}

function formatMastheadDate() {
  const now = new Date();
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return `${now.getMonth() + 1}月${now.getDate()}日 · ${weekdays[now.getDay()]}`;
}

function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.settings.theme || 'system');
}

function updateApiStatusUI() {
  const configured = hasApiKey();
  const provider = getProviderConfig(state.settings.provider);
  const keyDot = document.getElementById('nav-key-dot');
  const modeDot = document.getElementById('daily-mode-dot');
  const modeText = document.getElementById('daily-mode-text');

  if (configured) {
    keyDot.className = 'status-dot key-dot online';
    modeDot.className = 'status-dot online';
    modeText.textContent = provider.name;
  } else {
    keyDot.className = 'status-dot key-dot warn';
    modeDot.className = 'status-dot warn';
    modeText.textContent = '填 Key';
  }
}

function renderStaleIndicator() {
  const dot = document.getElementById('daily-stale-dot');
  if (!dot) return;
  const hasItems = (state.dailyTopics.items || []).length > 0;
  const isStale = hasItems && Number(state.dailyTopics.generatedAtProfileVersion) !== Number(state.profileVersion);
  dot.classList.toggle('hidden', !isStale);
}

/* ------------------ 抽屉弹窗 ------------------ */
function openSheet(title, renderFn) {
  const backdrop = document.getElementById('sheet-backdrop');
  const titleEl = document.getElementById('sheet-title');
  const body = document.getElementById('sheet-body');
  titleEl.textContent = title;
  body.innerHTML = '';
  renderFn(body);
  backdrop.classList.remove('hidden');
  backdrop.setAttribute('aria-hidden', 'false');
  initAutoGrow(body);
  requestAnimationFrame(() => initAutoGrow(body));
}

function closeSheet() {
  const backdrop = document.getElementById('sheet-backdrop');
  backdrop.classList.add('hidden');
  backdrop.setAttribute('aria-hidden', 'true');
}

/* ------------------ 今日视图 ------------------ */
function updateDailyPrefsSummary() {
  const el = document.getElementById('daily-prefs-summary');
  if (!el) return;
  const scopeLabel = SCOPE_LABELS[state.dailyTopics.scope] || '智能混合';
  const toneLabel = TONE_LABELS[state.dailyTopics.tone] || '温和真诚';
  const parts = [scopeLabel, toneLabel];
  if (selectedMoods.size > 0) parts.push(`${selectedMoods.size}情境`);
  if (document.getElementById('daily-custom-context')?.value?.trim()) parts.push('有背景');
  el.textContent = parts.join(' · ');

  document.querySelectorAll('#scope-tabs .text-tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-scope') === (state.dailyTopics.scope || 'mixed'));
  });
  document.querySelectorAll('#tone-tabs .text-tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-tone') === (state.dailyTopics.tone || 'warm'));
  });
}

function renderPartnerSummary() {
  const p = getActiveProfile(state);
  const initial = (p.name || '她').slice(0, 1);
  document.getElementById('nav-avatar-seal').textContent = initial;
  document.getElementById('nav-partner-name').textContent = p.name;
  document.getElementById('daily-partner-stage').textContent = STAGE_LABELS[p.stage] || '熟悉好感';
  document.getElementById('tree-partner-badge').textContent = p.name;

  const pendingCount = (p.hooks || []).filter((h) => h.status === 'pending').length;
  const pCity = normalizeCityName(p.city || state.myProfile.city || '赣州');
  document.getElementById('daily-partner-meta').textContent = `${pCity} · ${pendingCount} 待回访`;

  const tabooStrip = document.getElementById('daily-taboo-strip');
  if (p.taboos && p.taboos.length > 0) {
    tabooStrip.textContent = `忌讳：${p.taboos.join('、')}`;
    tabooStrip.classList.remove('hidden');
  } else {
    tabooStrip.classList.add('hidden');
  }
}

function renderDailyHeaderContext() {
  document.getElementById('masthead-date').textContent = formatMastheadDate();

  const p = getActiveProfile(state);
  const myCity = normalizeCityName(state.myProfile.city || '赣州');
  const partnerCity = normalizeCityName(p.city || myCity);
  const isCrossCity = myCity !== partnerCity;
  const intel = state.localIntelCache;
  const myW = intel?.myWeather;
  const partnerW = isCrossCity ? intel?.partnerWeather : myW;
  const briefEl = document.getElementById('daily-weather-brief');

  if (isCrossCity) {
    const t1 = myW ? `${myCity} ${myW.currentTemp}°C ${myW.currentDesc}` : myCity;
    const t2 = partnerW ? `${partnerCity} ${partnerW.currentTemp}°C ${partnerW.currentDesc}` : partnerCity;
    briefEl.textContent = `${t1} / ${t2}`;
  } else if (myW) {
    briefEl.textContent = `${myCity} ${myW.currentTemp}°C ${myW.currentDesc} · ${partnerCity}市榜`;
  } else {
    briefEl.textContent = `${myCity} · 点击同步天气与${partnerCity}市榜`;
  }
}

function renderDailyTopics() {
  const list = document.getElementById('daily-topics-list');
  const timeEl = document.getElementById('daily-results-time');
  const items = state.dailyTopics.items || [];

  if (items.length === 0) {
    timeEl.textContent = '';
    list.innerHTML = `<div class="paper-card empty-note">点「写 5 个开场」即可生成。</div>`;
    renderStaleIndicator();
    return;
  }

  timeEl.textContent = state.dailyTopics.updatedAt
    ? new Date(state.dailyTopics.updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    : '';

  const riskDot = { green: 'online', yellow: 'warn', red: 'danger' };

  list.innerHTML = items
    .map((item, idx) => {
      const num = String(idx + 1).padStart(2, '0');
      const level = item.riskGuard?.level || 'green';
      const hasDetail = Boolean(item.whyItWorks || item.linkedHook || item.riskGuard?.tip);
      return `
      <article class="note-card">
        <div class="note-card-head">
          <div class="note-card-meta-left">
            <span class="issue-num">${num}</span>
            <span class="note-category ${item.isLocal ? 'local' : ''}">${esc(item.category || '话题')}</span>
          </div>
          <span class="status-dot ${riskDot[level] || 'online'}" title="分寸参考"></span>
        </div>
        <h3 class="note-title">${esc(item.title)}</h3>
        <blockquote class="note-opener">${esc(item.opener)}</blockquote>
        ${
          hasDetail
            ? `<details class="note-details">
                <summary>思路</summary>
                <div class="note-details-body">
                  ${item.whyItWorks ? `<div>${esc(item.whyItWorks)}</div>` : ''}
                  ${item.linkedHook ? `<div class="note-hook-ref">线索：${esc(item.linkedHook)}</div>` : ''}
                  ${item.riskGuard?.tip ? `<div class="note-risk-tip">分寸：${esc(item.riskGuard.tip)}</div>` : ''}
                </div>
              </details>`
            : ''
        }
        <div class="note-actions">
          <button type="button" class="ghost-btn" data-copy-topic="${idx}">复制</button>
          <button type="button" class="ghost-btn" data-rewrite-topic="${idx}">说人话</button>
          <button type="button" class="ghost-btn accent" data-tree-topic="${idx}">接话推演 →</button>
        </div>
      </article>`;
    })
    .join('');

  list.querySelectorAll('[data-copy-topic]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-copy-topic'));
      if (items[idx]) copyText(items[idx].opener);
    });
  });

  list.querySelectorAll('[data-rewrite-topic]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-rewrite-topic'));
      handleRewriteDailyOpener(idx, btn);
    });
  });

  list.querySelectorAll('[data-tree-topic]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-tree-topic'));
      const item = items[idx];
      if (!item) return;
      const inp = document.getElementById('tree-topic-input');
      inp.value = `${item.title}：${item.opener}`;
      autoResizeTextarea(inp);
      switchTab('view-tree');
      handleGenerateTree(item.title, item.opener);
    });
  });

  renderStaleIndicator();
}

/* ------------------ 接话推演视图 ------------------ */
function renderTreeChildren(children) {
  if (!children || children.length === 0) return '';
  return children
    .map(
      (child) => `
      <div class="child-branch-box">
        <div style="font-size:14px;font-weight:600;margin-bottom:4px;">${esc(child.nodeTitle)}</div>
        <div style="font-size:12px;color:var(--ink-secondary);margin-bottom:6px;">${esc(child.strategy)}</div>
        ${(child.replyOptions || [])
          .map(
            (rep) => `
          <div class="reply-option-row">
            <span>${esc(rep)}</span>
            <button type="button" class="ghost-btn accent" data-copy-text="${esc(rep)}">复制</button>
          </div>`
          )
          .join('')}
        ${child.nextPivot ? `<div style="font-size:12px;color:var(--ink-muted);margin-top:6px;">转向：${esc(child.nextPivot)}</div>` : ''}
      </div>`
    )
    .join('');
}

function renderTreeStage() {
  const stageEl = document.getElementById('tree-stage');
  const historyEl = document.getElementById('tree-history-list');
  const countEl = document.getElementById('tree-history-count');
  const activeTree = state.topicTrees.find((t) => t.id === state.activeTreeId) || state.topicTrees[0];

  if (!activeTree) {
    stageEl.innerHTML = `<div class="paper-card empty-note">输入一句话题或从「今日」点接话推演。</div>`;
  } else {
    const data = activeTree.tree;
    stageEl.innerHTML = `
      <div class="timeline-wrapper">
        <div class="timeline-block">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;">
            <span class="issue-num">开场</span>
            <span class="section-bar-meta">${esc(activeTree.partnerName || '')}</span>
          </div>
          <h3 style="margin:6px 0;font-family:var(--font-serif);font-size:19px;">${esc(data.title)}</h3>
          ${(data.openers || [])
            .map(
              (op) => `
            <div class="opener-variant">
              <div class="opener-variant-head">
                <span class="stage-tag">${esc(op.style)}</span>
                <button type="button" class="ghost-btn accent" data-copy-text="${esc(op.text)}">复制</button>
              </div>
              <div style="font-size:15px;line-height:1.55;">${esc(op.text)}</div>
            </div>`
            )
            .join('')}
        </div>

        ${(data.branches || [])
          .map(
            (br) => `
          <div class="timeline-block tone-${esc(br.type || 'reverse')}">
            <div style="font-size:15px;font-weight:600;">${esc(br.label)}</div>
            <div style="font-size:13px;color:var(--ink-muted);margin:4px 0 8px;">${esc(br.partnerExample)}</div>
            <div style="font-size:13px;color:var(--ink-secondary);margin-bottom:6px;">${esc(br.strategy)}</div>
            ${(br.replyOptions || [])
              .map(
                (rep) => `
              <div class="reply-option-row">
                <span>${esc(rep)}</span>
                <button type="button" class="ghost-btn accent" data-copy-text="${esc(rep)}">复制</button>
              </div>`
              )
              .join('')}
            ${renderTreeChildren(br.children)}
            <div style="margin-top:10px;">
              <button type="button" class="outline-btn" style="width:100%;" data-expand-branch="${esc(br.id)}">
                填入她的回复继续推演
              </button>
            </div>
          </div>`
          )
          .join('')}

        <div class="timeline-block">
          <div class="issue-num" style="margin-bottom:6px;">收尾与见面</div>
          <p style="margin:0 0 6px;font-size:14px;">${esc(data.closingTip)}</p>
          <p style="margin:0;font-size:14px;color:var(--ink-secondary);">${esc(data.inviteHook)}</p>
        </div>
      </div>`;

    stageEl.querySelectorAll('[data-copy-text]').forEach((btn) => {
      btn.addEventListener('click', () => copyText(btn.getAttribute('data-copy-text')));
    });

    stageEl.querySelectorAll('[data-expand-branch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const branchId = btn.getAttribute('data-expand-branch');
        const branch = (data.branches || []).find((b) => b.id === branchId);
        if (branch) openExpandNodeSheet(activeTree, branch);
      });
    });
  }

  countEl.textContent = `${state.topicTrees.length} 份`;
  if (state.topicTrees.length === 0) {
    historyEl.innerHTML = '<div class="empty-note">暂无记录</div>';
  } else {
    historyEl.innerHTML = state.topicTrees
      .map(
        (t) => `
      <div class="history-row">
        <button type="button" class="history-row-btn" data-select-tree="${esc(t.id)}">
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(t.tree.title)}</span>
          <span class="section-bar-meta">${esc(t.partnerName || '')}</span>
        </button>
        <button type="button" class="ghost-btn danger" data-del-tree="${esc(t.id)}">删除</button>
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
        if (state.activeTreeId === id) state.activeTreeId = state.topicTrees[0]?.id || '';
        saveState(state);
        renderTreeStage();
      });
    });
  }
}

function openExpandNodeSheet(treeSession, branch) {
  openSheet('继续往下接话', (body) => {
    body.innerHTML = `
      <div style="font-size:13px;color:var(--ink-secondary);">${esc(branch.label)}</div>
      <div>
        <label class="field-label" for="sheet-actual-reply">她的回复或想聊的方向</label>
        <textarea id="sheet-actual-reply" class="paper-textarea auto-grow" rows="2" placeholder="可留空自动推演"></textarea>
      </div>
      <button type="button" class="primary-btn" id="btn-confirm-expand">生成下一轮</button>
    `;
    document.getElementById('btn-confirm-expand').addEventListener('click', async () => {
      const btn = document.getElementById('btn-confirm-expand');
      const actualReplyOrFocus = document.getElementById('sheet-actual-reply').value.trim();
      btn.disabled = true;
      btn.textContent = '推演中...';
      try {
        const partner = getActiveProfile(state);
        let childNode;
        if (hasApiKey()) {
          const messages = buildExpandNodePrompt({
            myProfile: state.myProfile,
            partner,
            topicTitle: treeSession.tree.title,
            branchLabel: branch.label,
            parentStrategy: branch.strategy,
            actualReplyOrFocus,
            tone: state.dailyTopics.tone || state.myProfile.defaultTone,
          });
          childNode = await callLLM({ messages, settings: state.settings, temperature: 0.75, maxTokens: 520 });
        } else {
          childNode = buildDemoExpandedNode({ branchLabel: branch.label, actualReplyOrFocus });
        }
        branch.children = branch.children || [];
        branch.children.push(childNode);
        saveState(state);
        closeSheet();
        renderTreeStage();
      } catch (err) {
        showToast(err.message || '生成失败', 3400);
        btn.disabled = false;
        btn.textContent = '生成下一轮';
      }
    });
  });
}

/* ------------------ 她的档案视图 ------------------ */
function renderProfilesView() {
  const container = document.getElementById('profile-list-container');
  const activeId = getActiveProfile(state).id;
  if (expandedProfileId && !state.profiles.some((p) => p.id === expandedProfileId)) {
    expandedProfileId = null;
  }

  container.innerHTML = state.profiles
    .map((p) => {
      const isExpanded = p.id === expandedProfileId;
      const isActive = p.id === activeId;
      const hooks = p.hooks || [];
      const pendingCount = hooks.filter((h) => h.status === 'pending').length;
      const pCity = normalizeCityName(p.city || state.myProfile.city);
      const loc = [pCity, p.district].filter(Boolean).join('·');
      const occ = p.occupation ? p.occupation.split('·')[0].trim() : '未填职业';
      const initial = (p.name || '她').slice(0, 1);
      const logs = p.changeLog || [];

      return `
      <div class="dossier-card ${isActive ? 'active-target' : ''}">
        <button type="button" class="dossier-summary-btn" data-toggle-profile="${esc(p.id)}" aria-expanded="${isExpanded ? 'true' : 'false'}">
          <div class="dossier-left">
            <div class="dossier-avatar">${esc(initial)}</div>
            <div style="min-width:0;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span style="font-size:16px;font-weight:600;">${esc(p.name)}</span>
                <span class="stage-tag">${esc(STAGE_LABELS[p.stage] || '初识')}</span>
                ${isActive ? '<span style="font-size:11px;color:var(--accent);font-weight:600;">当前</span>' : ''}
              </div>
              <div style="font-size:12px;color:var(--ink-muted);margin-top:2px;">
                ${esc(loc)} · ${esc(occ)} · ${pendingCount} 待回访
              </div>
            </div>
          </div>
          <svg class="line-icon sm" viewBox="0 0 20 20" aria-hidden="true" style="transform:${isExpanded ? 'rotate(180deg)' : 'none'}">
            <path d="M5.5 7.75L10 12.25L14.5 7.75"/>
          </svg>
        </button>

        ${
          isExpanded
            ? `
          <div class="dossier-body">
            <div style="display:flex;flex-wrap:wrap;gap:8px;padding:12px 0;">
              ${!isActive ? `<button type="button" class="outline-btn" data-activate-profile="${esc(p.id)}">设为当前</button>` : ''}
              <button type="button" class="outline-btn" data-edit-profile="${esc(p.id)}">编辑资料</button>
              ${state.profiles.length > 1 ? `<button type="button" class="ghost-btn danger" data-delete-profile="${esc(p.id)}">删除</button>` : ''}
            </div>

            <div style="margin-bottom:12px;">
              <span class="field-label">阶段</span>
              <div class="stage-ruler">
                ${STAGE_ORDER.map(
                  (st) => `
                  <button type="button" class="stage-cell ${p.stage === st ? 'active' : ''}" data-set-stage="${st}" data-stage-profile="${esc(p.id)}">
                    ${esc(STAGE_LABELS[st])}
                  </button>`
                ).join('')}
              </div>
              ${p.notes ? `<div style="font-size:13px;color:var(--ink-secondary);margin-top:8px;">备注：${esc(p.notes)}</div>` : ''}
            </div>

            <div style="padding:10px 0;border-top:1px dashed var(--hairline-strong);display:flex;flex-direction:column;gap:6px;font-size:13px;">
              <div><span style="color:var(--ink-muted);margin-right:6px;">口味</span>${esc((p.foodPrefs || []).join('、') || '暂无')}</div>
              <div><span style="color:var(--ink-muted);margin-right:6px;">兴趣</span>${esc((p.interests || []).join('、') || '暂无')}</div>
              <div><span style="color:var(--danger);margin-right:6px;">忌讳</span><span style="color:var(--danger);">${esc((p.taboos || []).join('、') || '无')}</span></div>
            </div>

            <div style="padding-top:12px;border-top:1px dashed var(--hairline-strong);">
              <span class="field-label">备忘小事（${pendingCount}）</span>
              <textarea id="hook-content-${esc(p.id)}" rows="1" class="paper-textarea auto-grow" placeholder="她提过的小事" style="margin-bottom:8px;"></textarea>
              <div class="inline-row align-end" style="margin-bottom:10px;">
                <textarea id="hook-hint-${esc(p.id)}" rows="1" class="paper-textarea auto-grow" placeholder="回访时机（选填）"></textarea>
                <button type="button" class="outline-btn" data-add-hook="${esc(p.id)}">记下</button>
              </div>
              ${
                hooks.length === 0
                  ? ''
                  : hooks
                      .map(
                        (h) => `
                  <div class="hook-item ${h.status === 'used' ? 'used' : ''}">
                    <button type="button" class="hook-check" data-toggle-hook="${esc(h.id)}" data-hook-profile="${esc(p.id)}" aria-label="切换状态">
                      <span class="hook-box">${h.status === 'used' ? '✓' : ''}</span>
                    </button>
                    <div style="flex:1;min-width:0;">
                      <div class="hook-text" style="font-size:14px;">${esc(h.content)}</div>
                      ${h.triggerHint ? `<div style="font-size:12px;color:var(--ink-muted);">${esc(h.triggerHint)}</div>` : ''}
                    </div>
                    <button type="button" class="ghost-btn danger" data-del-hook="${esc(h.id)}" data-hook-profile="${esc(p.id)}">删除</button>
                  </div>`
                      )
                      .join('')
              }
            </div>

            <div style="padding-top:12px;margin-top:8px;border-top:1px dashed var(--hairline-strong);">
              <span class="field-label">聊后速记</span>
              <textarea id="recap-notes-${esc(p.id)}" class="paper-textarea auto-grow" rows="2" placeholder="贴两句今天聊到的内容，自动提炼记忆点"></textarea>
              <div style="display:flex;justify-content:flex-end;margin-top:8px;">
                <button type="button" class="primary-btn compact" data-extract-hooks="${esc(p.id)}">提炼入库</button>
              </div>
            </div>

            ${
              logs.length > 0
                ? `<details class="changelog-details">
                    <summary>近期变动（${logs.length}）</summary>
                    <div class="changelog-list">
                      ${logs
                        .slice(0, 8)
                        .map(
                          (item) => `
                        <div class="changelog-item">
                          <span class="changelog-time">${esc(item.time)}</span>
                          <span>${esc(item.text)}</span>
                        </div>`
                        )
                        .join('')}
                    </div>
                  </details>`
                : ''
            }
          </div>`
            : ''
        }
      </div>`;
    })
    .join('');

  initAutoGrow(container);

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
      refreshPartnerBoardAndWeather();
      showToast(`已切换为「${getActiveProfile(state).name}」`);
    });
  });

  container.querySelectorAll('[data-edit-profile]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = state.profiles.find((p) => p.id === btn.getAttribute('data-edit-profile'));
      if (target) openProfileEditorSheet(target);
    });
  });

  container.querySelectorAll('[data-delete-profile]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-delete-profile');
      state.profiles = state.profiles.filter((p) => p.id !== id);
      if (state.activeProfileId === id) state.activeProfileId = state.profiles[0].id;
      if (expandedProfileId === id) expandedProfileId = null;
      markProfileMutated();
      saveState(state);
      renderAll();
      showToast('已删除');
    });
  });

  container.querySelectorAll('[data-set-stage]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = state.profiles.find((p) => p.id === btn.getAttribute('data-stage-profile'));
      if (!target) return;
      const before = { ...target };
      target.stage = btn.getAttribute('data-set-stage');
      const changes = diffPartnerProfile(before, target);
      recordPartnerChange(target, changes);
      renderAll();
      showToast(`已调整为「${STAGE_LABELS[target.stage]}」`);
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
        showToast('请先写下小事');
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
      recordPartnerChange(target, [`新增备忘小事：${content}`]);
      renderAll();
      showToast('已记下');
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
        if (h.status === 'used') {
          recordPartnerChange(target, [`已回访小事：${h.content}`]);
        } else {
          markProfileMutated();
          saveState(state);
        }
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
      markProfileMutated();
      saveState(state);
      renderAll();
    });
  });

  container.querySelectorAll('[data-extract-hooks]').forEach((btn) => {
    btn.addEventListener('click', () => {
      handleExtractHooks(btn.getAttribute('data-extract-hooks'), btn);
    });
  });
}

function openProfileEditorSheet(profileOrNull) {
  const isNew = !profileOrNull;
  const target = profileOrNull || {
    name: '',
    city: state.myProfile.city || '赣州',
    district: state.myProfile.district || '章贡区',
    occupation: '',
    foodPrefs: [],
    interests: [],
    taboos: [],
    notes: '',
  };

  openSheet(isNew ? '记下新对象' : `编辑「${target.name}」`, (body) => {
    body.innerHTML = `
      <div>
        <label class="field-label" for="ep-name">称呼</label>
        <input id="ep-name" class="paper-input" value="${esc(target.name)}" placeholder="例如：小满">
      </div>
      <div class="inline-row">
        <div style="flex:1;min-width:0;">
          <label class="field-label" for="ep-city">所在市</label>
          <input id="ep-city" class="paper-input" value="${esc(target.city)}" placeholder="赣州">
        </div>
        <div style="flex:1;min-width:0;">
          <label class="field-label" for="ep-district">区县</label>
          <textarea id="ep-district" rows="1" class="paper-textarea auto-grow" placeholder="章贡区">${esc(target.district)}</textarea>
        </div>
      </div>
      <div>
        <label class="field-label" for="ep-occ">职业作息</label>
        <textarea id="ep-occ" rows="1" class="paper-textarea auto-grow" placeholder="例如：老师，周末双休">${esc(target.occupation)}</textarea>
      </div>
      <div>
        <label class="field-label" for="ep-food">口味偏好</label>
        <textarea id="ep-food" rows="1" class="paper-textarea auto-grow" placeholder="逗号分隔">${esc((target.foodPrefs || []).join(', '))}</textarea>
      </div>
      <div>
        <label class="field-label" for="ep-interests">兴趣爱好</label>
        <textarea id="ep-interests" rows="1" class="paper-textarea auto-grow" placeholder="逗号分隔">${esc((target.interests || []).join(', '))}</textarea>
      </div>
      <div>
        <label class="field-label" for="ep-taboos">忌讳雷区</label>
        <textarea id="ep-taboos" rows="1" class="paper-textarea auto-grow" placeholder="逗号分隔">${esc((target.taboos || []).join(', '))}</textarea>
      </div>
      <div>
        <label class="field-label" for="ep-notes">备注</label>
        <textarea id="ep-notes" class="paper-textarea auto-grow" rows="2">${esc(target.notes)}</textarea>
      </div>
      <button type="button" class="primary-btn" id="btn-save-profile-sheet">保存</button>
    `;

    document.getElementById('btn-save-profile-sheet').addEventListener('click', async () => {
      const name = document.getElementById('ep-name').value.trim();
      if (!name) {
        showToast('请填写称呼');
        return;
      }
      const splitList = (val) =>
        val
          .split(/[,，、]/)
          .map((s) => s.trim())
          .filter(Boolean);

      const cityName = normalizeCityName(document.getElementById('ep-city').value || state.myProfile.city || '赣州');
      let coords = resolveCityCoords(cityName);
      if (!coords && cityName !== normalizeCityName(target.city)) {
        try {
          const geo = await geocodeCity(cityName);
          if (geo[0]) coords = { lat: geo[0].lat, lon: geo[0].lon };
        } catch {
          // Keep fallback
        }
      }

      const updated = {
        ...target,
        name,
        city: cityName,
        district: document.getElementById('ep-district').value.trim(),
        lat: coords ? coords.lat : target.lat || state.myProfile.lat,
        lon: coords ? coords.lon : target.lon || state.myProfile.lon,
        occupation: document.getElementById('ep-occ').value.trim(),
        foodPrefs: splitList(document.getElementById('ep-food').value),
        interests: splitList(document.getElementById('ep-interests').value),
        taboos: splitList(document.getElementById('ep-taboos').value),
        notes: document.getElementById('ep-notes').value.trim(),
      };

      const cityChanged = normalizeCityName(target.city) !== cityName;

      if (isNew) {
        updated.id = generateId('prof');
        updated.stage = 'icebreak';
        updated.hooks = [];
        updated.changeLog = [];
        recordPartnerChange(updated, [`新建对象档案（${cityName}）`]);
        state.profiles.unshift(updated);
        state.activeProfileId = updated.id;
        expandedProfileId = updated.id;
      } else {
        const changes = diffPartnerProfile(target, updated);
        const idx = state.profiles.findIndex((p) => p.id === target.id);
        if (idx !== -1) state.profiles[idx] = updated;
        if (changes.length > 0) recordPartnerChange(updated, changes);
      }

      saveState(state);
      closeSheet();
      renderAll();
      if (cityChanged || isNew) {
        refreshPartnerBoardAndWeather();
      }
      showToast('已保存');
    });
  });
}

/* ------------------ 同城视图（双城位置 + 对象市榜） ------------------ */
function openCityPickerSheet(role = 'me') {
  const partner = getActiveProfile(state);
  const currentCity = role === 'partner' ? normalizeCityName(partner.city || state.myProfile.city) : normalizeCityName(state.myProfile.city);
  const currentDistrict = role === 'partner' ? partner.district || '' : state.myProfile.district || '';
  const sheetTitle = role === 'partner' ? `设置${partner.name}所在市` : '设置我的所在地';

  openSheet(sheetTitle, (body) => {
    body.innerHTML = `
      <div>
        <label class="field-label" for="sheet-city-search-input">搜索市名</label>
        <div class="inline-row">
          <input type="text" id="sheet-city-search-input" class="paper-input" placeholder="如：赣州、南昌、杭州、深圳">
          <button type="button" class="outline-btn" id="btn-sheet-search-city">搜索</button>
        </div>
        <div id="sheet-city-results" class="hidden" style="margin-top:8px;display:flex;flex-direction:column;gap:6px;"></div>
      </div>

      <div>
        <span class="field-label">常用城市</span>
        <div class="chip-flow">
          ${CHINA_PRESET_CITIES.slice(0, 18)
            .map(
              (c) => `
            <button type="button" class="ink-chip ${currentCity === c.name ? 'active' : ''}" data-pick-city="${esc(c.name)}">
              ${esc(c.name)}
            </button>`
            )
            .join('')}
        </div>
      </div>

      <div>
        <label class="field-label" for="sheet-district-input">区县补充</label>
        <div class="inline-row align-end">
          <textarea id="sheet-district-input" rows="1" class="paper-textarea auto-grow" placeholder="如：章贡区、西湖区">${esc(currentDistrict)}</textarea>
          <button type="button" class="outline-btn" id="btn-sheet-save-district">保存</button>
        </div>
      </div>
    `;

    body.querySelectorAll('[data-pick-city]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const picked = CHINA_PRESET_CITIES.find((c) => c.name === btn.getAttribute('data-pick-city'));
        if (picked) {
          closeSheet();
          applyCityForRole(role, picked, true);
        }
      });
    });

    document.getElementById('btn-sheet-search-city').addEventListener('click', async () => {
      const q = document.getElementById('sheet-city-search-input').value.trim();
      const resBox = document.getElementById('sheet-city-results');
      const results = await geocodeCity(q);
      if (results.length === 0) {
        resBox.innerHTML = '<div style="font-size:13px;color:var(--ink-muted);">未找到匹配城市</div>';
        resBox.classList.remove('hidden');
        return;
      }
      resBox.innerHTML = results
        .map(
          (r, idx) => `
        <button type="button" class="outline-btn" style="justify-content:space-between;width:100%;" data-city-idx="${idx}">
          <span>${esc(r.label)}</span>
          <span style="color:var(--accent);">选用</span>
        </button>`
        )
        .join('');
      resBox.classList.remove('hidden');
      resBox.querySelectorAll('[data-city-idx]').forEach((b) => {
        b.addEventListener('click', () => {
          const picked = results[Number(b.getAttribute('data-city-idx'))];
          closeSheet();
          applyCityForRole(role, picked, true);
        });
      });
    });

    document.getElementById('btn-sheet-save-district').addEventListener('click', () => {
      const nextDist = document.getElementById('sheet-district-input').value.trim();
      if (role === 'partner') {
        const before = { ...partner };
        partner.district = nextDist;
        recordPartnerChange(partner, diffPartnerProfile(before, partner));
      } else {
        const before = { ...state.myProfile };
        state.myProfile.district = nextDist;
        recordMyChange(diffMyProfile(before, state.myProfile));
      }
      saveState(state);
      closeSheet();
      renderAll();
      showToast('已保存');
    });
  });
}

function renderLocalView() {
  const partner = getActiveProfile(state);
  const myCity = normalizeCityName(state.myProfile.city || '赣州');
  const partnerCity = normalizeCityName(partner.city || myCity);
  const isCrossCity = myCity !== partnerCity;
  const intel = state.localIntelCache;

  // Dual-city display
  document.getElementById('local-my-city').textContent = [myCity, state.myProfile.district].filter(Boolean).join(' · ');
  document.getElementById('local-partner-label').textContent = `${partner.name}所在市`;
  document.getElementById('local-partner-city').textContent = [partnerCity, partner.district].filter(Boolean).join(' · ');

  const myW = intel?.myWeather;
  const partnerW = isCrossCity ? intel?.partnerWeather : myW;

  document.getElementById('local-my-weather').textContent = myW
    ? `${myW.currentTemp}°C ${myW.currentDesc} · ${(myW.deltaSignals || [])[0] || ''}`
    : '点刷新获取气象';

  document.getElementById('local-partner-weather').textContent = !isCrossCity
    ? '与我同城'
    : partnerW
      ? `${partnerW.currentTemp}°C ${partnerW.currentDesc} · ${(partnerW.deltaSignals || [])[0] || ''}`
      : '点刷新获取气象';

  const contrastEl = document.getElementById('local-weather-contrast');
  const contrastText = buildWeatherContrast(myCity, myW, partnerCity, partnerW);
  if (isCrossCity && contrastText) {
    contrastEl.textContent = contrastText;
    contrastEl.classList.remove('hidden');
  } else {
    contrastEl.classList.add('hidden');
  }

  // AI-curated city hot board (10 items per manual refresh)
  document.getElementById('city-board-heading').textContent = `${partnerCity}热榜`;

  const board = intel?.cityBoards?.[partnerCity] || { updatedAt: '', items: [] };
  const boardItems = Array.isArray(board.items) ? board.items : [];
  let timeTip = '';
  if (board.updatedAt) {
    const dt = new Date(board.updatedAt);
    if (Number.isFinite(dt.getTime())) {
      const mm = String(dt.getMonth() + 1).padStart(2, '0');
      const dd = String(dt.getDate()).padStart(2, '0');
      const hh = String(dt.getHours()).padStart(2, '0');
      const mi = String(dt.getMinutes()).padStart(2, '0');
      timeTip = `${mm}-${dd} ${hh}:${mi}`;
    }
  }
  document.getElementById('city-board-time').textContent = timeTip
    ? `${board.mode === 'native_search' ? '联网 · ' : ''}${timeTip}`
    : '';

  const pinnedList = intel?.pinnedHotspots || [];
  const hotContainer = document.getElementById('city-hot-list');

  if (boardItems.length === 0) {
    hotContainer.innerHTML = `
      <div style="padding:10px 0;font-size:13px;color:var(--ink-muted);line-height:1.55;">
        点右上「刷新热榜」，整理 10 条国内与${esc(partnerCity)}热榜。
      </div>`;
  } else {
    hotContainer.innerHTML = boardItems
      .slice(0, 10)
      .map((item, idx) => {
        const rank = String(idx + 1).padStart(2, '0');
        const isPinned = pinnedList.includes(item.title);
        const isNational = item.scope === '国内' || item.scope === '全国';
        const badgeClass = isNational ? 'accent' : 'city';
        const scopePrefix = isNational ? '国内' : item.scope ? partnerCity : '';
        const badgeText = scopePrefix && item.tag ? `${scopePrefix}·${item.tag}` : scopePrefix || item.tag || '';
        return `
        <div class="hot-list-row">
          <span class="hot-rank-num ${idx < 3 ? 'top' : ''}">${rank}</span>
          <div class="hot-row-main">
            <button type="button" class="hot-row-title-btn" data-open-sources="${idx}">
              ${esc(item.title)}
            </button>
            <div class="hot-row-meta">
              ${badgeText ? `<span class="hot-badge ${badgeClass}">${esc(badgeText)}</span>` : ''}
              ${item.angle ? `<span>${esc(item.angle)}</span>` : ''}
              ${item.sources?.length ? `<span class="hot-source-count">${item.sources.length} 条来源</span>` : ''}
            </div>
          </div>
          <div class="hot-row-actions">
            <button type="button" class="mini-pill-btn ${isPinned ? 'selected' : ''}" data-pin-hotspot="${esc(item.title)}">${isPinned ? '已选' : '选用'}</button>
            <button type="button" class="mini-pill-btn" data-chat-hotspot="${idx}">去聊</button>
          </div>
        </div>`;
      })
      .join('');

    hotContainer.querySelectorAll('[data-open-sources]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-open-sources'));
        const item = boardItems[idx];
        if (item) openHotSourcesSheet(item, board, partnerCity);
      });
    });

    hotContainer.querySelectorAll('[data-pin-hotspot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const title = btn.getAttribute('data-pin-hotspot');
        const list = state.localIntelCache.pinnedHotspots || [];
        const idx = list.indexOf(title);
        if (idx === -1) list.push(title);
        else list.splice(idx, 1);
        state.localIntelCache.pinnedHotspots = list;
        saveState(state);
        renderLocalView();
      });
    });

    hotContainer.querySelectorAll('[data-chat-hotspot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-chat-hotspot'));
        const item = boardItems[idx];
        if (!item) return;
        const inp = document.getElementById('tree-topic-input');
        inp.value = item.title;
        autoResizeTextarea(inp);
        switchTab('view-tree');
        const scopeLabel = item.scope === '国内' || item.scope === '全国' ? '国内热榜' : `${partnerCity}热榜`;
        handleGenerateTree(`${scopeLabel}：${item.title}`, item.angle || `围绕「${item.title}」自然展开微信聊天`);
      });
    });
  }

  // Nearby real OSM places (partner city)
  document.getElementById('local-places-heading').textContent = `${partnerCity}去处与私藏`;
  const placesEl = document.getElementById('local-places-body');
  if (intel?.partnerPlaces && intel.partnerPlaces.length > 0) {
    placesEl.innerHTML = `
      <div class="chip-flow">
        ${intel.partnerPlaces.slice(0, 8).map((pl) => `<span class="hot-badge" style="padding:4px 8px;font-size:12px;">${esc(pl.name)} · ${esc(pl.category)}</span>`).join('')}
      </div>`;
  } else {
    placesEl.innerHTML = '<div style="font-size:13px;color:var(--ink-muted);">点刷新加载周边真实地点</div>';
  }

  // Saved spots
  const spotsEl = document.getElementById('custom-spots-list');
  spotsEl.innerHTML = (state.myProfile.savedSpots || [])
    .map((sp, idx) => `<button type="button" class="ink-chip" data-del-spot="${idx}">${esc(sp)} ×</button>`)
    .join('');
  spotsEl.querySelectorAll('[data-del-spot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const before = { ...state.myProfile, savedSpots: [...(state.myProfile.savedSpots || [])] };
      const idx = Number(btn.getAttribute('data-del-spot'));
      state.myProfile.savedSpots.splice(idx, 1);
      recordMyChange(diffMyProfile(before, state.myProfile));
      saveState(state);
      renderLocalView();
    });
  });
}

/* ------------------ 设置抽屉 ------------------ */
function openSettingsSheet() {
  openSheet('设置', (body) => {
    const providerCfg = getProviderConfig(state.settings.provider);
    const myLogs = state.myProfile.changeLog || [];

    body.innerHTML = `
      <div class="settings-group">
        <div style="font-weight:600;font-size:15px;">本机模型连接</div>

        <div>
          <label class="field-label" for="set-provider">服务商</label>
          <select id="set-provider" class="paper-select">
            ${LLM_PROVIDERS.map((p) => `<option value="${esc(p.id)}" ${p.id === state.settings.provider ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
          </select>
        </div>

        <div>
          <label class="field-label" for="set-api-key">API Key</label>
          <div class="inline-row align-end">
            <input type="password" id="set-api-key" class="paper-input" value="${esc(state.settings.apiKey || '')}" placeholder="输入 sk-... 密钥">
            <textarea id="set-api-key-plain" rows="1" class="paper-textarea auto-grow mono-field hidden" data-singleline="1" placeholder="输入 sk-... 密钥">${esc(state.settings.apiKey || '')}</textarea>
            <button type="button" class="outline-btn" id="btn-toggle-key-vis">显示</button>
          </div>
        </div>

        <div>
          <label class="field-label" for="set-model">模型</label>
          <textarea id="set-model" rows="1" class="paper-textarea auto-grow" data-singleline="1" placeholder="deepseek-chat">${esc(state.settings.model || providerCfg.defaultModel)}</textarea>
          <div class="chip-flow" id="set-model-presets" style="margin-top:8px;"></div>
        </div>

        <div>
          <label class="field-label" for="set-api-base">接口地址</label>
          <textarea id="set-api-base" rows="1" class="paper-textarea auto-grow mono-field" data-singleline="1" placeholder="https://api.deepseek.com/chat/completions">${esc(state.settings.apiBaseUrl || providerCfg.defaultBaseUrl)}</textarea>
        </div>

        <button type="button" class="primary-btn" id="btn-test-direct">测试直连</button>
        <div class="settings-diag hidden" id="set-diag-box"></div>
      </div>

      <div class="settings-group">
        <div style="display:flex;align-items:center;justify-content:space-between;">
          <span style="font-weight:600;font-size:15px;">我的资料</span>
          <button type="button" class="ghost-btn accent" id="btn-settings-my-city">${esc(state.myProfile.city || '赣州')} · 换城市</button>
        </div>
        <div>
          <label class="field-label" for="set-my-occ">日常状态</label>
          <textarea id="set-my-occ" rows="1" class="paper-textarea auto-grow">${esc(state.myProfile.occupation || '')}</textarea>
        </div>
        <div>
          <label class="field-label" for="set-my-hobbies">我的兴趣</label>
          <textarea id="set-my-hobbies" rows="1" class="paper-textarea auto-grow">${esc((state.myProfile.hobbies || []).join(', '))}</textarea>
        </div>
        <div>
          <label class="field-label" for="set-my-vibe">沟通气质</label>
          <textarea id="set-my-vibe" rows="1" class="paper-textarea auto-grow">${esc(state.myProfile.vibe || '')}</textarea>
        </div>
        ${
          myLogs.length > 0
            ? `<details class="changelog-details">
                <summary>我的变动记录（${myLogs.length}）</summary>
                <div class="changelog-list">
                  ${myLogs
                    .slice(0, 6)
                    .map(
                      (item) => `
                    <div class="changelog-item">
                      <span class="changelog-time">${esc(item.time)}</span>
                      <span>${esc(item.text)}</span>
                    </div>`
                    )
                    .join('')}
                </div>
              </details>`
            : ''
        }
      </div>

      <div class="settings-group">
        <div style="font-weight:600;font-size:15px;">外观与备份</div>
        <div class="text-tab-row" id="set-theme-tabs">
          <button type="button" class="text-tab-btn ${state.settings.theme === 'system' ? 'active' : ''}" data-set-theme="system">跟随系统</button>
          <button type="button" class="text-tab-btn ${state.settings.theme === 'light' ? 'active' : ''}" data-set-theme="light">素宣浅色</button>
          <button type="button" class="text-tab-btn ${state.settings.theme === 'dark' ? 'active' : ''}" data-set-theme="dark">炭墨深色</button>
        </div>
        <div class="inline-row" style="flex-wrap:wrap;">
          <button type="button" class="outline-btn" id="btn-export-backup" style="flex:1;">导出备份</button>
          <label class="outline-btn" for="input-import-backup" style="flex:1;cursor:pointer;">
            导入备份
            <input type="file" id="input-import-backup" accept=".json,application/json" class="hidden">
          </label>
        </div>
        <button type="button" class="ghost-btn danger" id="btn-reset-demo" style="align-self:flex-start;">恢复初始示例</button>
      </div>
    `;

    initAutoGrow(body);

    const keyPwd = document.getElementById('set-api-key');
    const keyPlain = document.getElementById('set-api-key-plain');
    const modelEl = document.getElementById('set-model');
    const baseEl = document.getElementById('set-api-base');

    const syncSettings = () => {
      state.settings.provider = document.getElementById('set-provider').value;
      const activeKeyVal = keyPlain.classList.contains('hidden') ? keyPwd.value : keyPlain.value;
      state.settings.apiKey = activeKeyVal.trim();
      state.settings.model = modelEl.value.trim() || 'deepseek-chat';
      state.settings.apiBaseUrl = baseEl.value.trim();
      saveState(state);
      updateApiStatusUI();
    };

    const renderModelPresets = (cfg) => {
      const box = document.getElementById('set-model-presets');
      box.innerHTML = cfg.models
        .map((m) => `<button type="button" class="ink-chip ${state.settings.model === m ? 'active' : ''}" data-preset-model="${esc(m)}">${esc(m)}</button>`)
        .join('');
      box.querySelectorAll('[data-preset-model]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const m = btn.getAttribute('data-preset-model');
          modelEl.value = m;
          autoResizeTextarea(modelEl);
          syncSettings();
          renderModelPresets(cfg);
        });
      });
    };

    document.getElementById('set-provider').addEventListener('change', (e) => {
      const cfg = getProviderConfig(e.target.value);
      state.settings.provider = cfg.id;
      state.settings.apiBaseUrl = cfg.defaultBaseUrl;
      state.settings.model = cfg.defaultModel;
      baseEl.value = cfg.defaultBaseUrl;
      modelEl.value = cfg.defaultModel;
      autoResizeTextarea(baseEl);
      autoResizeTextarea(modelEl);
      saveState(state);
      updateApiStatusUI();
      renderModelPresets(cfg);
    });

    renderModelPresets(providerCfg);

    keyPwd.addEventListener('input', () => {
      keyPlain.value = keyPwd.value;
      syncSettings();
    });
    keyPwd.addEventListener('change', () => {
      keyPlain.value = keyPwd.value;
      syncSettings();
    });
    keyPlain.addEventListener('input', () => {
      keyPwd.value = keyPlain.value;
      syncSettings();
    });
    keyPlain.addEventListener('change', () => {
      keyPwd.value = keyPlain.value;
      syncSettings();
    });

    [modelEl, baseEl].forEach((el) => {
      el.addEventListener('input', syncSettings);
      el.addEventListener('change', syncSettings);
    });

    document.getElementById('btn-toggle-key-vis').addEventListener('click', (e) => {
      const showingPlain = !keyPlain.classList.contains('hidden');
      if (showingPlain) {
        keyPwd.value = keyPlain.value;
        keyPlain.classList.add('hidden');
        keyPwd.classList.remove('hidden');
        e.currentTarget.textContent = '显示';
      } else {
        keyPlain.value = keyPwd.value;
        keyPwd.classList.add('hidden');
        keyPlain.classList.remove('hidden');
        autoResizeTextarea(keyPlain);
        requestAnimationFrame(() => autoResizeTextarea(keyPlain));
        e.currentTarget.textContent = '隐藏';
      }
    });

    document.getElementById('btn-test-direct').addEventListener('click', async () => {
      syncSettings();
      const btn = document.getElementById('btn-test-direct');
      const diag = document.getElementById('set-diag-box');
      btn.disabled = true;
      btn.textContent = '测试中...';
      diag.className = 'settings-diag hidden';
      try {
        const res = await testConnection(state.settings);
        diag.className = 'settings-diag ok';
        diag.textContent = `连接正常（${res.latencyMs}ms）：${res.reply}`;
      } catch (err) {
        diag.className = 'settings-diag err';
        diag.textContent = err.message || '直连失败';
      } finally {
        btn.disabled = false;
        btn.textContent = '测试直连';
      }
    });

    document.getElementById('btn-settings-my-city').addEventListener('click', () => openCityPickerSheet('me'));

    const commitMyProfileFields = () => {
      const before = { ...state.myProfile, hobbies: [...(state.myProfile.hobbies || [])] };
      const occ = document.getElementById('set-my-occ').value.trim();
      const hobbies = document.getElementById('set-my-hobbies').value
        .split(/[,，、]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const vibe = document.getElementById('set-my-vibe').value.trim();
      state.myProfile.occupation = occ;
      state.myProfile.hobbies = hobbies;
      state.myProfile.vibe = vibe;
      const changes = diffMyProfile(before, state.myProfile);
      if (changes.length > 0) {
        recordMyChange(changes);
      } else {
        saveState(state);
      }
    };

    ['set-my-occ', 'set-my-hobbies', 'set-my-vibe'].forEach((id) => {
      document.getElementById(id).addEventListener('change', commitMyProfileFields);
    });

    body.querySelectorAll('[data-set-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.settings.theme = btn.getAttribute('data-set-theme');
        saveState(state);
        applyTheme();
        body.querySelectorAll('[data-set-theme]').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
      });
    });

    document.getElementById('btn-export-backup').addEventListener('click', () => {
      exportBackupJSON(state);
      showToast('已导出备份');
    });

    document.getElementById('input-import-backup').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        state = parseBackupJSON(text);
        saveState(state);
        closeSheet();
        renderAll();
        showToast('备份已恢复');
      } catch (err) {
        showToast(err.message || '备份格式有误');
      } finally {
        e.target.value = '';
      }
    });

    document.getElementById('btn-reset-demo').addEventListener('click', () => {
      if (!window.confirm('确定恢复初始示例？（已填的 API Key 会保留）')) return;
      const keepSettings = { ...state.settings };
      state = createDefaultState();
      state.settings = keepSettings;
      saveState(state);
      closeSheet();
      renderAll();
      showToast('已恢复');
    });
  });
}

/* ------------------ 异步业务操作 ------------------ */
async function applyCityForRole(role, cityObj, manual = true) {
  const cleanName = normalizeCityName(cityObj.name);
  if (role === 'partner') {
    const partner = getActiveProfile(state);
    const before = { ...partner };
    partner.city = cleanName;
    if (cityObj.district !== undefined) partner.district = cityObj.district || '';
    partner.lat = cityObj.lat;
    partner.lon = cityObj.lon;
    const changes = diffPartnerProfile(before, partner);
    recordPartnerChange(partner, changes);
    saveState(state);
    renderAll();
    await handleRefreshIntel({ skipAutoLocate: true });
    showToast(`${partner.name}所在市已改为 ${cleanName}`);
    return;
  }

  const before = { ...state.myProfile };
  state.myProfile.city = cleanName;
  if (cityObj.province) state.myProfile.province = cityObj.province;
  if (cityObj.district !== undefined) state.myProfile.district = cityObj.district || '';
  state.myProfile.lat = cityObj.lat;
  state.myProfile.lon = cityObj.lon;
  state.myProfile.cityManuallyPicked = manual;
  recordMyChange(diffMyProfile(before, state.myProfile));
  saveState(state);
  renderAll();
  await handleRefreshIntel({ skipAutoLocate: true });
}

async function handleLocateAndRefresh() {
  const icon = document.getElementById('icon-refresh-intel');
  icon?.classList.add('spin');
  try {
    showToast('定位中...');
    const loc = await locateCurrentDevice();
    const before = { ...state.myProfile };
    state.myProfile.city = normalizeCityName(loc.city);
    state.myProfile.province = loc.province || state.myProfile.province;
    state.myProfile.district = loc.district || '';
    state.myProfile.lat = loc.lat;
    state.myProfile.lon = loc.lon;
    state.myProfile.cityManuallyPicked = false;
    recordMyChange(diffMyProfile(before, state.myProfile));
    saveState(state);
    renderAll();
    await handleRefreshIntel({ skipAutoLocate: true });
    showToast(`已定位到 ${state.myProfile.city}`);
  } catch (err) {
    showToast(err.message || '定位失败', 3200);
    icon?.classList.remove('spin');
  }
}

async function refreshPartnerBoardAndWeather() {
  const partner = getActiveProfile(state);
  const partnerCity = normalizeCityName(partner.city || state.myProfile.city || '赣州');
  renderDailyHeaderContext();
  renderLocalView();

  if (partnerCity !== normalizeCityName(state.myProfile.city)) {
    const coords = partner.lat && partner.lon ? { lat: partner.lat, lon: partner.lon } : resolveCityCoords(partnerCity);
    if (coords) {
      try {
        const w = await fetchLocalWeatherDelta(coords.lat, coords.lon, partnerCity);
        state.localIntelCache.partnerWeather = w;
        state.localIntelCache.partnerWeatherCityKey = `${partnerCity}_${coords.lat}_${coords.lon}`;
        saveState(state);
        renderDailyHeaderContext();
        renderLocalView();
      } catch {
        // Ignore silently
      }
    }
  }
}

async function handleRefreshIntel(options = {}) {
  const { silent = false } = options;
  const icon = document.getElementById('icon-refresh-intel');
  icon?.classList.add('spin');
  try {
    const partner = getActiveProfile(state);
    const myCity = normalizeCityName(state.myProfile.city || '赣州');
    const partnerCity = normalizeCityName(partner.city || myCity);
    const partnerPreset = resolveCityCoords(partnerCity);

    const myLoc = {
      city: myCity,
      lat: state.myProfile.lat || 25.8318,
      lon: state.myProfile.lon || 114.9336,
    };
    const partnerLoc = {
      city: partnerCity,
      lat: partner.lat || partnerPreset?.lat || myLoc.lat,
      lon: partner.lon || partnerPreset?.lon || myLoc.lon,
    };

    const fresh = await refreshFullLocalIntel({ myLoc, partnerLoc });
    state.localIntelCache = {
      ...state.localIntelCache,
      ...fresh,
      cityBoards: state.localIntelCache.cityBoards || {},
      pinnedHotspots: state.localIntelCache.pinnedHotspots || [],
    };
    saveState(state);
    renderDailyHeaderContext();
    renderLocalView();
    if (!silent) showToast('已刷新');
  } catch (err) {
    if (!silent) showToast(err.message || '刷新失败');
  } finally {
    icon?.classList.remove('spin');
  }
}

/* ------------------ 接话分支与信息来源辅助 ------------------ */
const BRANCH_DEFAULTS = {
  positive: { id: 'b_positive', label: '她积极接茬（回得较长或分享细节）' },
  brief: { id: 'b_brief', label: '她回得简短（如“哈哈是呀”“还好吧”）' },
  reverse: { id: 'b_reverse', label: '她反问“你呢？”' },
};

function normalizeTreeBranches(tree) {
  if (!tree || typeof tree !== 'object') return tree;
  const branches = Array.isArray(tree.branches) ? tree.branches : [];
  return {
    ...tree,
    branches: branches.map((br, idx) => {
      const def = BRANCH_DEFAULTS[br?.type] || {};
      return {
        ...br,
        id: br?.id || def.id || `b_${idx}`,
        type: br?.type || (idx === 0 ? 'positive' : idx === 1 ? 'brief' : 'reverse'),
        label: br?.label || def.label || '对方回应分支',
        replyOptions: Array.isArray(br?.replyOptions) ? br.replyOptions : [],
      };
    }),
  };
}

function extractSiteLabel(url, rawSite = '') {
  if (rawSite) return rawSite;
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    if (/mp\.weixin\.qq\.com/i.test(host)) return '微信公众号';
    if (/baidu\.com|baijiahao/i.test(host)) return '百度/百家号';
    if (/weibo\.com/i.test(host)) return '微博';
    if (/douyin\.com/i.test(host)) return '抖音';
    if (/thepaper\.cn/i.test(host)) return '澎湃新闻';
    if (/people\.com\.cn/i.test(host)) return '人民网';
    if (/news\.cn|xinhuanet\.com/i.test(host)) return '新华网';
    if (/cctv\.com/i.test(host)) return '央视网';
    if (/damai\.cn/i.test(host)) return '大麦演出';
    if (/gov\.cn/i.test(host)) return '政务官网';
    return host;
  } catch {
    return '网页来源';
  }
}

function normalizeSearchSources(searchResults) {
  const seen = new Set();
  const list = [];
  for (const r of searchResults || []) {
    const url = String(r?.url || '').trim();
    if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    list.push({
      title: String(r?.title || r?.site_name || url).trim(),
      url,
      site: extractSiteLabel(url, String(r?.site_name || r?.site || '').trim()),
      snippet: String(r?.snippet || '').trim(),
    });
  }
  return list;
}

const SOURCE_STOP_BIGRAMS = new Set([
  '中国', '全国', '国内', '今日', '今天', '近期', '最新', '发布', '官方',
  '热搜', '热榜', '消息', '新闻', '热议', '关注', '网友', '本地', '城市',
  '市民', '大家', '生活', '周末', '天气', '温度', '气温', '出门', '日常',
  '活动', '演出', '文化', '指南', '攻略', '提醒', '体验', '感受', '变化',
]);

function computeSourceRelevance(itemText, sourceTitle, sourceSnippet = '', cityName = '') {
  const cleanItem = String(itemText || '');
  const titleHay = String(sourceTitle || '').toLowerCase();
  const snippetHay = String(sourceSnippet || '').toLowerCase();
  const fullHay = `${titleHay} ${snippetHay}`;
  let score = 0;

  const alphaNums = cleanItem.match(/[a-zA-Z0-9]{2,}/g) || [];
  const seenTokens = new Set();
  for (const rawTok of alphaNums) {
    const tok = rawTok.toLowerCase();
    if (/^\d{1,2}$/.test(tok) || /^(202[0-9])$/.test(tok) || seenTokens.has(tok)) continue;
    seenTokens.add(tok);
    if (fullHay.includes(tok)) {
      score += tok.length >= 3 ? 5 : 2;
    }
  }

  const cleanCity = normalizeCityName(cityName || '');
  const zhChunks = cleanItem.match(/[\u4e00-\u9fa5]{2,}/g) || [];
  const seenBigrams = new Set();
  for (const chunk of zhChunks) {
    for (let i = 0; i < chunk.length - 1; i++) {
      const bg = chunk.slice(i, i + 2);
      if (SOURCE_STOP_BIGRAMS.has(bg) || seenBigrams.has(bg)) continue;
      if (cleanCity && (bg === cleanCity || cleanCity.includes(bg))) continue;
      seenBigrams.add(bg);
      if (titleHay.includes(bg)) score += 2;
      else if (snippetHay.includes(bg)) score += 1;
    }
  }

  return score;
}

function matchSourcesForHotItem(item, sourceMap = {}, normalizedSearchSources = [], partnerCity = '') {
  const seen = new Set();
  const sources = [];
  const itemText = `${item.title || ''} ${item.angle || ''}`;

  const pushSource = (src) => {
    if (!src?.url || !/^https?:\/\//i.test(src.url) || seen.has(src.url)) return;
    seen.add(src.url);
    sources.push({
      title: String(src.title || src.url).trim(),
      url: src.url,
      site: extractSiteLabel(src.url, src.site || ''),
    });
  };

  for (const sid of Array.isArray(item.sourceIds) ? item.sourceIds : []) {
    const mapped = sourceMap[String(sid || '').trim()];
    if (!mapped) continue;
    if (computeSourceRelevance(itemText, mapped.title, '', partnerCity) >= 2) {
      pushSource(mapped);
    }
  }

  if (normalizedSearchSources.length > 0) {
    const scored = normalizedSearchSources
      .map((sr) => ({
        sr,
        score: computeSourceRelevance(itemText, sr.title, sr.snippet, partnerCity),
      }))
      .filter((x) => x.score >= 2)
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);

    for (const { sr } of scored) {
      pushSource(sr);
    }
  }

  const feedValues = Object.values(sourceMap);
  if (feedValues.length > 0 && sources.length < 3) {
    const extraFeed = feedValues
      .map((src) => ({
        src,
        score: computeSourceRelevance(itemText, src.title, '', partnerCity),
      }))
      .filter((x) => x.score >= 4)
      .sort((a, b) => b.score - a.score)
      .slice(0, 2);

    for (const { src } of extraFeed) {
      pushSource(src);
    }
  }

  return sources.slice(0, 6);
}

function openHotSourcesSheet(item, board, partnerCity) {
  const isNational = item.scope === '国内' || item.scope === '全国';
  const badgeClass = isNational ? 'accent' : 'city';
  const scopePrefix = isNational ? '国内' : item.scope ? partnerCity : '';
  const badgeText = scopePrefix && item.tag ? `${scopePrefix}·${item.tag}` : scopePrefix || item.tag || '';
  const itemSources = Array.isArray(item.sources) ? item.sources : [];
  const shownUrls = new Set(itemSources.map((s) => s.url));
  const extraSearchSources = (board?.allSearchSources || []).filter((s) => s?.url && !shownUrls.has(s.url));
  const quickLinks = buildQuickSearchLinks(item.title);

  openSheet('信息来源与原文', (body) => {
    body.innerHTML = `
      <div class="source-sheet-head">
        ${badgeText ? `<span class="hot-badge ${badgeClass}">${esc(badgeText)}</span>` : ''}
        <h3 class="source-sheet-title">${esc(item.title)}</h3>
        ${item.angle ? `<div class="source-sheet-angle">${esc(item.angle)}</div>` : ''}
      </div>

      <div>
        <span class="field-label">本条对应信源链接</span>
        ${
          itemSources.length > 0
            ? `<div class="source-link-list">
                ${itemSources
                  .map(
                    (s) => `
                  <a class="source-link-item" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">
                    <span class="source-site-tag">${esc(s.site || '来源')}</span>
                    <span class="source-link-text">${esc(s.title)}</span>
                  </a>`
                  )
                  .join('')}
              </div>`
            : `<div class="empty-note" style="padding:10px 12px;font-size:13px;">
                该条由时令天气与本地概况归纳生成，无单一原文链接，可用下方入口检索核对。
              </div>`
        }
      </div>

      ${
        extraSearchSources.length > 0
          ? `<details class="changelog-details" style="margin-top:4px;">
              <summary>本次联网检索到的其他参考链接（${extraSearchSources.length}）</summary>
              <div class="source-link-list" style="margin-top:8px;">
                ${extraSearchSources
                  .map(
                    (s) => `
                  <a class="source-link-item" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">
                    <span class="source-site-tag">${esc(s.site || '网页')}</span>
                    <span class="source-link-text">${esc(s.title)}</span>
                  </a>`
                  )
                  .join('')}
              </div>
            </details>`
          : ''
      }

      <div>
        <span class="field-label">在热榜平台继续查证</span>
        <div class="source-quick-row">
          ${quickLinks
            .map(
              (q) => `<a class="outline-btn" style="text-decoration:none;" href="${esc(q.url)}" target="_blank" rel="noopener noreferrer">${esc(q.site)}</a>`
            )
            .join('')}
        </div>
      </div>

      <button type="button" class="primary-btn" id="btn-source-sheet-chat">围绕这条推演接话 →</button>
    `;

    document.getElementById('btn-source-sheet-chat').addEventListener('click', () => {
      closeSheet();
      const inp = document.getElementById('tree-topic-input');
      inp.value = item.title;
      autoResizeTextarea(inp);
      switchTab('view-tree');
      const scopeLabel = isNational ? '国内热榜' : `${partnerCity}热榜`;
      handleGenerateTree(`${scopeLabel}：${item.title}`, item.angle || `围绕「${item.title}」自然展开微信聊天`);
    });
  });
}

async function handleRewriteDailyOpener(idx, btn) {
  const item = state.dailyTopics.items?.[idx];
  if (!item || !item.opener) return;
  if (!hasApiKey()) {
    showToast('请先在设置中填写 API Key', 2600);
    return;
  }

  btn.disabled = true;
  const oldLabel = btn.textContent;
  btn.textContent = '改写中...';
  try {
    const tone = state.dailyTopics.tone || state.myProfile.defaultTone || 'warm';
    const messages = buildShuorenhuaRewritePrompt({
      text: item.opener,
      tone,
      contextHint: [item.category, item.title, item.linkedHook].filter(Boolean).join(' · '),
      previousVersion: item.lastOpenerBeforeRewrite ? item.opener : '',
    });
    const raw = await callLLM({
      messages,
      settings: state.settings,
      temperature: 0.72,
      maxTokens: 160,
      expectJson: false,
    });
    const clean = String(raw || '')
      .trim()
      .replace(/^["'“”「」]+|["'“”「」]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean) throw new Error('改写结果为空，请重试');
    item.lastOpenerBeforeRewrite = item.opener;
    item.opener = clean;
    saveState(state);
    const card = btn.closest('.note-card');
    const quoteEl = card?.querySelector('.note-opener');
    if (quoteEl) quoteEl.textContent = clean;
    showToast('已按说人话重写');
  } catch (err) {
    showToast(err.message || '重写失败', 3200);
  } finally {
    btn.disabled = false;
    btn.textContent = oldLabel;
  }
}

async function handleGenerateDaily() {
  const btn = document.getElementById('btn-generate-daily');
  const partner = getActiveProfile(state);
  const scope = state.dailyTopics.scope || 'mixed';
  const tone = state.dailyTopics.tone || 'warm';
  const customContext = document.getElementById('daily-custom-context').value.trim();
  const excludeTitles = (state.dailyTopics.items || []).map((x) => x.title).filter(Boolean);

  btn.disabled = true;
  btn.querySelector('span:last-child').textContent = '构思中...';

  try {
    let topics;
    if (hasApiKey()) {
      const messages = buildDailyTopicsPrompt({
        myProfile: state.myProfile,
        partner,
        localIntel: state.localIntelCache,
        scope,
        tone,
        moodTags: Array.from(selectedMoods),
        customContext,
        excludeTitles,
      });
      let streamedCount = 0;
      const res = await callLLM({
        messages,
        settings: state.settings,
        temperature: 0.8,
        maxTokens: 1200,
        stream: true,
        onPartialText: (partial) => {
          const ready = extractCompleteJsonObjects(partial, 'topics');
          if (ready.length > streamedCount) {
            streamedCount = ready.length;
            state.dailyTopics = {
              updatedAt: new Date().toISOString(),
              generatedAtProfileVersion: Number(state.profileVersion) || 1,
              scope,
              tone,
              items: ready,
            };
            renderDailyTopics();
          }
        },
      });
      topics = Array.isArray(res.topics) ? res.topics : [];
      if (topics.length === 0) throw new Error('模型返回空列表，请重试');
    } else {
      topics = buildDemoDailyTopics({
        myProfile: state.myProfile,
        partner,
        localIntel: state.localIntelCache,
        scope,
      });
      showToast('未填 Key，当前为示例开场');
    }

    state.dailyTopics = {
      updatedAt: new Date().toISOString(),
      generatedAtProfileVersion: Number(state.profileVersion) || 1,
      scope,
      tone,
      items: topics,
    };
    saveState(state);
    renderDailyTopics();
  } catch (err) {
    showToast(err.message || '生成失败', 3800);
  } finally {
    btn.disabled = false;
    btn.querySelector('span:last-child').textContent = '写 5 个开场';
  }
}

async function handleGenerateTree(explicitTitle, explicitContext) {
  const input = document.getElementById('tree-topic-input');
  const topicTitle = explicitTitle || input.value.trim();
  if (!topicTitle) {
    showToast('请先输入话题');
    return;
  }
  const btn = document.getElementById('btn-generate-tree');
  btn.disabled = true;
  btn.textContent = '推演中...';

  try {
    const partner = getActiveProfile(state);
    const tone = state.dailyTopics.tone || state.myProfile.defaultTone || 'warm';
    let tree;
    const sessionId = generateId('tree');
    let tentativeInserted = false;

    if (hasApiKey()) {
      const messages = buildTopicTreePrompt({
        myProfile: state.myProfile,
        partner,
        localIntel: state.localIntelCache,
        topicTitle,
        extraContext: explicitContext || '',
        tone,
      });
      let lastSignature = '';
      tree = await callLLM({
        messages,
        settings: state.settings,
        temperature: 0.75,
        maxTokens: 1300,
        stream: true,
        onPartialText: (partial) => {
          const openers = extractCompleteJsonObjects(partial, 'openers');
          const branches = extractCompleteJsonObjects(partial, 'branches');
          if (openers.length === 0 && branches.length === 0) return;
          const sig = `${openers.length}_${branches.length}`;
          if (sig === lastSignature) return;
          lastSignature = sig;
          const partialTree = normalizeTreeBranches({
            title: extractJsonStringField(partial, 'title') || topicTitle,
            summary: extractJsonStringField(partial, 'summary') || '推演中...',
            openers,
            branches,
            closingTip: extractJsonStringField(partial, 'closingTip') || '生成收尾建议中...',
            inviteHook: extractJsonStringField(partial, 'inviteHook') || '',
          });
          const liveSession = {
            id: sessionId,
            partnerId: partner.id,
            partnerName: partner.name,
            createdAt: new Date().toISOString(),
            tree: partialTree,
          };
          if (!tentativeInserted) {
            tentativeInserted = true;
            state.topicTrees.unshift(liveSession);
            state.activeTreeId = sessionId;
          } else {
            const idx = state.topicTrees.findIndex((t) => t.id === sessionId);
            if (idx !== -1) state.topicTrees[idx] = liveSession;
          }
          renderTreeStage();
        },
      });
      tree = normalizeTreeBranches(tree);
    } else {
      tree = buildDemoTopicTree({ topicTitle, myProfile: state.myProfile, partner });
      showToast('未填 Key，当前为示例推演');
    }

    const session = {
      id: sessionId,
      partnerId: partner.id,
      partnerName: partner.name,
      createdAt: new Date().toISOString(),
      tree,
    };
    const existingIdx = state.topicTrees.findIndex((t) => t.id === sessionId);
    if (existingIdx !== -1) {
      state.topicTrees[existingIdx] = session;
    } else {
      state.topicTrees.unshift(session);
    }
    if (state.topicTrees.length > 20) state.topicTrees = state.topicTrees.slice(0, 20);
    state.activeTreeId = session.id;
    saveState(state);
    renderTreeStage();
  } catch (err) {
    showToast(err.message || '推演失败', 3800);
  } finally {
    btn.disabled = false;
    btn.textContent = '推演接话';
  }
}

async function handleExtractHooks(profileId, triggerBtn) {
  const partner = state.profiles.find((p) => p.id === profileId) || getActiveProfile(state);
  const ta = document.getElementById(`recap-notes-${partner.id}`);
  const notes = ta ? ta.value.trim() : '';
  if (!notes) {
    showToast('请先输入聊天记录');
    return;
  }
  if (!hasApiKey()) {
    showToast('请先在设置中填写 API Key', 3000);
    return;
  }
  if (triggerBtn) {
    triggerBtn.disabled = true;
    triggerBtn.textContent = '提炼中...';
  }
  try {
    const before = {
      ...partner,
      interests: [...(partner.interests || [])],
      foodPrefs: [...(partner.foodPrefs || [])],
      taboos: [...(partner.taboos || [])],
    };
    const messages = buildExtractHooksPrompt({ partner, chatNotes: notes });
    const res = await callLLM({ messages, settings: state.settings, temperature: 0.4, maxTokens: 1000 });

    let addedCount = 0;
    const hookChanges = [];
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
        hookChanges.push(`提炼小事：${h.content}`);
        addedCount++;
      }
    }
    const mergeUnique = (arr, extra) => Array.from(new Set([...(arr || []), ...(extra || []).filter(Boolean)]));
    partner.interests = mergeUnique(partner.interests, res.newInterests);
    partner.foodPrefs = mergeUnique(partner.foodPrefs, res.newFoodPrefs);
    partner.taboos = mergeUnique(partner.taboos, res.newTaboos);

    const fieldChanges = diffPartnerProfile(before, partner);
    recordPartnerChange(partner, [...hookChanges, ...fieldChanges]);

    if (ta) {
      ta.value = '';
      autoResizeTextarea(ta);
    }
    saveState(state);
    renderAll();
    showToast(`已入库 ${addedCount} 条。${res.summaryTip || ''}`, 3500);
  } catch (err) {
    showToast(err.message || '提炼失败', 3400);
  } finally {
    if (triggerBtn) {
      triggerBtn.disabled = false;
      triggerBtn.textContent = '提炼入库';
    }
  }
}

/* ------------------ 导航与初始化 ------------------ */
function switchTab(tabId) {
  document.querySelectorAll('.view-pane').forEach((sec) => {
    sec.classList.toggle('active', sec.id === tabId);
  });
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-tab') === tabId);
  });
  const pane = document.getElementById(tabId) || document;
  initAutoGrow(pane);
  requestAnimationFrame(() => initAutoGrow(pane));
  window.scrollTo({ top: 0, behavior: 'instant' });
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
  updateApiStatusUI();
  renderPartnerSummary();
  renderDailyHeaderContext();
  updateDailyPrefsSummary();
  renderDailyTopics();
  renderTreeStage();
  renderProfilesView();
  renderLocalView();
  initAutoGrow(document);
}

function bindEvents() {
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab')));
  });

  document.getElementById('btn-open-settings').addEventListener('click', openSettingsSheet);
  document.getElementById('btn-daily-mode-pill').addEventListener('click', openSettingsSheet);
  document.getElementById('btn-daily-weather-jump').addEventListener('click', () => switchTab('view-local'));

  document.getElementById('btn-nav-partner').addEventListener('click', () => {
    openSheet('切换对象', (body) => {
      body.innerHTML = `
        <div class="settings-group" style="padding:4px 12px;gap:0;">
          ${state.profiles
            .map(
              (p) => `
            <div class="history-row" style="padding:4px 0;">
              <button type="button" class="history-row-btn" data-choose-p="${esc(p.id)}">
                <span>${esc(p.name)}（${esc(normalizeCityName(p.city || ''))} · ${esc(STAGE_LABELS[p.stage] || '')}）</span>
                <span style="color:var(--accent);">${p.id === state.activeProfileId ? '当前' : ''}</span>
              </button>
            </div>`
            )
            .join('')}
        </div>
        <button type="button" class="outline-btn" id="btn-sheet-new-partner">+ 新对象</button>
      `;
      body.querySelectorAll('[data-choose-p]').forEach((b) => {
        b.addEventListener('click', () => {
          state.activeProfileId = b.getAttribute('data-choose-p');
          saveState(state);
          closeSheet();
          renderAll();
          refreshPartnerBoardAndWeather();
        });
      });
      document.getElementById('btn-sheet-new-partner').addEventListener('click', () => openProfileEditorSheet(null));
    });
  });

  document.getElementById('btn-sheet-close').addEventListener('click', closeSheet);
  document.getElementById('sheet-backdrop').addEventListener('click', (e) => {
    if (e.target.id === 'sheet-backdrop') closeSheet();
  });

  const prefsBtn = document.getElementById('btn-toggle-prefs');
  const prefsBody = document.getElementById('daily-prefs-body');
  prefsBtn.addEventListener('click', () => {
    const isHidden = prefsBody.classList.toggle('hidden');
    prefsBtn.setAttribute('aria-expanded', isHidden ? 'false' : 'true');
    document.getElementById('prefs-chevron').style.transform = isHidden ? 'none' : 'rotate(180deg)';
    if (!isHidden) {
      initAutoGrow(prefsBody);
      requestAnimationFrame(() => initAutoGrow(prefsBody));
    }
  });

  window.addEventListener('resize', () => initAutoGrow(document), { passive: true });

  document.querySelectorAll('#scope-tabs .text-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.dailyTopics.scope = btn.getAttribute('data-scope');
      saveState(state);
      updateDailyPrefsSummary();
    });
  });

  document.querySelectorAll('#tone-tabs .text-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tone = btn.getAttribute('data-tone');
      state.dailyTopics.tone = tone;
      state.myProfile.defaultTone = tone;
      saveState(state);
      updateDailyPrefsSummary();
    });
  });

  document.querySelectorAll('#mood-chips .ink-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mood = btn.getAttribute('data-mood');
      if (selectedMoods.has(mood)) selectedMoods.delete(mood);
      else selectedMoods.add(mood);
      btn.classList.toggle('active', selectedMoods.has(mood));
      updateDailyPrefsSummary();
    });
  });

  document.getElementById('daily-custom-context').addEventListener('input', updateDailyPrefsSummary);

  document.getElementById('btn-generate-daily').addEventListener('click', handleGenerateDaily);
  document.getElementById('btn-generate-tree').addEventListener('click', () => handleGenerateTree());
  document.getElementById('btn-new-profile').addEventListener('click', () => openProfileEditorSheet(null));

  document.getElementById('btn-gps-locate').addEventListener('click', handleLocateAndRefresh);
  document.getElementById('btn-pick-my-city').addEventListener('click', () => openCityPickerSheet('me'));
  document.getElementById('btn-pick-partner-city').addEventListener('click', () => openCityPickerSheet('partner'));
  document.getElementById('btn-refresh-intel').addEventListener('click', () => handleRefreshIntel());

async function handleRefreshCityBoard() {
  const btn = document.getElementById('btn-refresh-city-board');
  const icon = document.getElementById('icon-refresh-board');
  const label = btn?.querySelector('span');
  const partner = getActiveProfile(state);
  const myCity = normalizeCityName(state.myProfile.city || '赣州');
  const partnerCity = normalizeCityName(partner.city || myCity);
  const existing = state.localIntelCache.cityBoards?.[partnerCity]?.items || [];
  const excludeTitles = existing.map((x) => x.title).filter(Boolean);

  if (btn) btn.disabled = true;
  if (label) label.textContent = '整理中...';
  icon?.classList.add('spin');

  try {
    let items;
    let allSearchSources = [];
    const strategy = resolveHotBoardStrategy(state.settings);
    let usedMode = strategy.mode;
    let usedLabel = strategy.label;

    const sanitizeBoardItems = (rawList, sourceMap = {}, searchResults = []) => {
      const seen = new Set();
      return (Array.isArray(rawList) ? rawList : [])
        .map((it) => ({
          scope: String(it?.scope || '').trim(),
          title: String(it?.title || '').trim(),
          tag: String(it?.tag || '').trim(),
          angle: String(it?.angle || '').trim(),
          sourceIds: Array.isArray(it?.sourceIds) ? it.sourceIds : [],
        }))
        .filter((it) => {
          if (!it.title || seen.has(it.title)) return false;
          seen.add(it.title);
          return true;
        })
        .slice(0, 10)
        .map((it) => ({
          ...it,
          sources: matchSourcesForHotItem(it, sourceMap, searchResults, partnerCity),
        }));
    };

    if (hasApiKey()) {
      let metaRes;
      let activeSourceMap = {};

      const streamToView = (modeTag, sourceMap) => {
        let lastStreamCount = 0;
        return (partial) => {
          const ready = extractCompleteJsonObjects(partial, 'items');
          if (ready.length > lastStreamCount) {
            lastStreamCount = ready.length;
            state.localIntelCache.cityBoards = state.localIntelCache.cityBoards || {};
            state.localIntelCache.cityBoards[partnerCity] = {
              updatedAt: new Date().toISOString(),
              mode: modeTag,
              items: sanitizeBoardItems(ready, sourceMap, []),
            };
            renderLocalView();
          }
        };
      };

      if (strategy.mode === 'native_search') {
        if (label) label.textContent = '抓取热榜...';
        const nationalFeeds = await fetchLiveHotFeeds(partnerCity, { includeCityNews: false });
        activeSourceMap = nationalFeeds.sourceMap || {};
        if (label) label.textContent = '联网整理中...';
        const messages = buildCityHotBoardPrompt({
          myProfile: state.myProfile,
          partner,
          localIntel: state.localIntelCache,
          liveFeeds: nationalFeeds,
          searchMode: 'native_search',
          excludeTitles,
        });
        try {
          metaRes = await callLLM({
            messages,
            settings: strategy.effectiveSettings,
            searchType: strategy.searchType,
            temperature: 0.7,
            maxTokens: 1600,
            stream: true,
            onPartialText: streamToView('native_search', activeSourceMap),
            returnMeta: true,
          });
        } catch (searchErr) {
          if (/(401|402|429|API Key|余额|密钥|权限)/i.test(searchErr?.message || '')) {
            throw searchErr;
          }
          usedMode = 'external_feeds';
          usedLabel = state.settings.model || 'DeepSeek';
          if (label) label.textContent = '降级整理中...';
          const fallbackFeeds = await fetchLiveHotFeeds(partnerCity, { includeCityNews: true });
          activeSourceMap = fallbackFeeds.sourceMap || {};
          const fallbackMessages = buildCityHotBoardPrompt({
            myProfile: state.myProfile,
            partner,
            localIntel: state.localIntelCache,
            liveFeeds: fallbackFeeds,
            searchMode: 'external_feeds',
            excludeTitles,
          });
          metaRes = await callLLM({
            messages: fallbackMessages,
            settings: state.settings,
            searchType: 'none',
            temperature: 0.7,
            maxTokens: 1600,
            stream: true,
            onPartialText: streamToView('external_feeds', activeSourceMap),
            returnMeta: true,
          });
        }
      } else {
        if (label) label.textContent = '抓取热榜...';
        const liveFeeds = await fetchLiveHotFeeds(partnerCity, { includeCityNews: true });
        activeSourceMap = liveFeeds.sourceMap || {};
        if (label) label.textContent = '整理中...';
        const messages = buildCityHotBoardPrompt({
          myProfile: state.myProfile,
          partner,
          localIntel: state.localIntelCache,
          liveFeeds,
          searchMode: 'external_feeds',
          excludeTitles,
        });
        metaRes = await callLLM({
          messages,
          settings: state.settings,
          searchType: 'none',
          temperature: 0.7,
          maxTokens: 1600,
          stream: true,
          onPartialText: streamToView('external_feeds', activeSourceMap),
          returnMeta: true,
        });
      }

      const rawItems = Array.isArray(metaRes?.data?.items) ? metaRes.data.items : [];
      const normalizedSearchSources = normalizeSearchSources(metaRes?.searchResults || []);
      allSearchSources = normalizedSearchSources.map(({ title, url, site }) => ({ title, url, site })).slice(0, 15);
      items = sanitizeBoardItems(rawItems, activeSourceMap, normalizedSearchSources);
      if (items.length === 0) throw new Error('模型未返回有效热榜，请重试');
      showToast(
        usedMode === 'native_search'
          ? `${usedLabel}已整理 ${items.length} 条热榜`
          : `实时热榜 + ${usedLabel} 已整理 ${items.length} 条热榜`
      );
    } else {
      const partnerWeather =
        partnerCity === myCity ? state.localIntelCache.myWeather : state.localIntelCache.partnerWeather;
      items = buildDemoCityHotBoard({ partnerCity, weather: partnerWeather });
      showToast('未填 Key，当前为示例热榜');
    }

    state.localIntelCache.cityBoards = state.localIntelCache.cityBoards || {};
    state.localIntelCache.cityBoards[partnerCity] = {
      updatedAt: new Date().toISOString(),
      mode: hasApiKey() ? usedMode : 'demo',
      items,
      allSearchSources,
    };
    markProfileMutated();
    saveState(state);
    renderLocalView();
    renderStaleIndicator();
  } catch (err) {
    showToast(err.message || '整理热榜失败', 3600);
  } finally {
    if (btn) btn.disabled = false;
    if (label) label.textContent = '刷新热榜';
    icon?.classList.remove('spin');
  }
}

  document.getElementById('btn-refresh-city-board').addEventListener('click', handleRefreshCityBoard);

  document.getElementById('btn-add-custom-spot').addEventListener('click', () => {
    const inp = document.getElementById('custom-spot-input');
    const val = inp.value.trim();
    if (!val) return;
    const before = { ...state.myProfile, savedSpots: [...(state.myProfile.savedSpots || [])] };
    state.myProfile.savedSpots = state.myProfile.savedSpots || [];
    if (!state.myProfile.savedSpots.includes(val)) {
      state.myProfile.savedSpots.unshift(val);
      recordMyChange(diffMyProfile(before, state.myProfile));
    }
    inp.value = '';
    autoResizeTextarea(inp);
    saveState(state);
    renderLocalView();
    showToast('已添加');
  });
}

async function silentBootstrapIntel() {
  await handleRefreshIntel({ silent: true });
}

function registerSW() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  setupIOSInstallBanner();
  bindEvents();
  renderAll();
  registerSW();
  silentBootstrapIntel();
});
