// 语桥 ChatSpark — 主交互控制器（纯本地 BYOK · 温润纸墨手账版）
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
  buildDouyinSearchUrl,
  cleanPastedDouyinText,
  fetchDouyinLocalHotspots,
  fetchLocalWeatherDelta,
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
import {
  LLM_PROVIDERS,
  callLLM,
  getProviderConfig,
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
let activeDouyinTab = 'local'; // local | national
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

function hasApiKey() {
  return Boolean((state.settings.apiKey || '').trim());
}

function formatMastheadDate() {
  const now = new Date();
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const m = now.getMonth() + 1;
  const d = now.getDate();
  return `${m}月${d}日 · ${weekdays[now.getDay()]}`;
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
    modeText.textContent = `${provider.name} · 本机密钥已就绪`;
  } else {
    keyDot.className = 'status-dot key-dot warn';
    modeDot.className = 'status-dot warn';
    modeText.textContent = '点此填 DeepSeek Key（当前示例模式）';
  }
}

/* ------------------ 弹窗 / 抽屉辅助 ------------------ */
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

/* ------------------ 顶部与今日视图渲染 ------------------ */
function updateDailyPrefsSummary() {
  const el = document.getElementById('daily-prefs-summary');
  if (!el) return;
  const scopeLabel = SCOPE_LABELS[state.dailyTopics.scope] || '智能混合';
  const toneLabel = TONE_LABELS[state.dailyTopics.tone] || '温和真诚';
  const parts = [scopeLabel, toneLabel];
  if (selectedMoods.size > 0) parts.push(`${selectedMoods.size}个情境`);
  const ctxVal = document.getElementById('daily-custom-context')?.value?.trim();
  if (ctxVal) parts.push('有背景补充');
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
  document.getElementById('tree-partner-kicker').textContent = `对象：${p.name}（${STAGE_LABELS[p.stage] || ''}）`;

  const pendingCount = (p.hooks || []).filter((h) => h.status === 'pending').length;
  const loc = [p.city || state.myProfile.city, p.district].filter(Boolean).join('·');
  document.getElementById('daily-partner-meta').textContent = `${loc} · ${pendingCount} 条待回访`;

  const tabooStrip = document.getElementById('daily-taboo-strip');
  if (p.taboos && p.taboos.length > 0) {
    tabooStrip.textContent = `留意忌讳：${p.taboos.join('、')}`;
    tabooStrip.classList.remove('hidden');
  } else {
    tabooStrip.classList.add('hidden');
  }
}

function renderDailyHeaderContext() {
  const dateStr = formatMastheadDate();
  document.getElementById('masthead-date').textContent = dateStr;
  document.getElementById('daily-kicker').textContent = `${dateStr} · 私人话题手账`;

  const city = state.myProfile.city || '赣州';
  document.getElementById('daily-city-label').textContent = city;
  const intel = state.localIntelCache;
  const briefEl = document.getElementById('daily-weather-brief');

  const hotCount = (intel?.douyinLocal?.length || 0) + (intel?.customHotspots?.length || 0);
  if (intel && intel.weather) {
    const w = intel.weather;
    const hotNote = hotCount > 0 ? ` · ${hotCount}条抖音同城` : '';
    briefEl.textContent = `${w.currentTemp}°C ${w.currentDesc}${hotNote}`;
  } else if (hotCount > 0) {
    briefEl.textContent = `${hotCount}条抖音本地热点 · 点此查天气`;
  } else {
    briefEl.textContent = '点此刷新同城天气与抖音热点';
  }
}

function renderDailyTopics() {
  const list = document.getElementById('daily-topics-list');
  const timeEl = document.getElementById('daily-results-time');
  const items = state.dailyTopics.items || [];

  if (items.length === 0) {
    timeEl.textContent = '';
    list.innerHTML = `
      <div class="paper-card empty-note">
        点上方「写 5 个今日开场」，<br>
        会结合 ${esc(getActiveProfile(state).name)} 的近况小事、${esc(state.myProfile.city || '赣州')}天气与抖音本地热点为你写几句自然的微信开场。
      </div>`;
    return;
  }

  timeEl.textContent = state.dailyTopics.updatedAt
    ? new Date(state.dailyTopics.updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    : '';

  const riskLabel = { green: '自然安全', yellow: '注意分寸', red: '谨慎试探' };
  const riskDot = { green: 'online', yellow: 'warn', red: 'danger' };

  list.innerHTML = items
    .map((item, idx) => {
      const num = String(idx + 1).padStart(2, '0');
      const level = item.riskGuard?.level || 'green';
      return `
      <article class="note-card">
        <div class="note-card-head">
          <div class="note-card-meta-left">
            <span class="issue-num">${num}</span>
            <span class="note-category ${item.isLocal ? 'local' : ''}">${esc(item.category || '话题')}</span>
          </div>
          <span class="risk-indicator">
            <span class="status-dot ${riskDot[level] || 'online'}"></span>
            <span>${esc(riskLabel[level] || '自然安全')}</span>
          </span>
        </div>
        <h3 class="note-title">${esc(item.title)}</h3>
        <blockquote class="note-opener">${esc(item.opener)}</blockquote>
        <div class="note-insight-box">
          <div>${esc(item.whyItWorks)}</div>
          ${item.linkedHook ? `<div class="note-hook-ref">线索：${esc(item.linkedHook)}</div>` : ''}
          ${item.riskGuard?.tip ? `<div class="note-risk-tip">分寸提醒：${esc(item.riskGuard.tip)}</div>` : ''}
        </div>
        <div class="note-actions">
          <button type="button" class="ghost-btn" data-copy-topic="${idx}">复制这句</button>
          <button type="button" class="ghost-btn accent" data-tree-topic="${idx}">展开接话推演 →</button>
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

/* ------------------ 接话推演视图 ------------------ */
function renderTreeChildren(children) {
  if (!children || children.length === 0) return '';
  return children
    .map(
      (child) => `
      <div class="child-branch-box">
        <div style="font-size:14px;font-weight:600;margin-bottom:4px;">再往下：${esc(child.nodeTitle)}</div>
        <div style="font-size:12px;color:var(--ink-secondary);margin-bottom:6px;">${esc(child.partnerContext)} · ${esc(child.strategy)}</div>
        ${(child.replyOptions || [])
          .map(
            (rep) => `
          <div class="reply-option-row">
            <span>${esc(rep)}</span>
            <button type="button" class="ghost-btn accent" data-copy-text="${esc(rep)}">复制</button>
          </div>`
          )
          .join('')}
        ${child.nextPivot ? `<div style="font-size:12px;color:var(--ink-muted);margin-top:6px;">顺势转向：${esc(child.nextPivot)}</div>` : ''}
        ${child.riskTip ? `<div style="font-size:12px;color:var(--ink-muted);margin-top:2px;">提醒：${esc(child.riskTip)}</div>` : ''}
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
    stageEl.innerHTML = `
      <div class="paper-card empty-note">
        在上方输入一句话，或从「今日」点击任意信笺的「展开接话推演」，即可推演她的三种反应与后续接话。
      </div>`;
  } else {
    const data = activeTree.tree;
    stageEl.innerHTML = `
      <div class="timeline-wrapper">
        <div class="timeline-block">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;">
            <span class="issue-num">开场</span>
            <span class="section-bar-meta">${esc(activeTree.partnerName || '')}</span>
          </div>
          <h3 style="margin:6px 0;font-family:var(--font-serif);font-size:20px;">${esc(data.title)}</h3>
          <p style="margin:0 0 10px;font-size:14px;color:var(--ink-secondary);">${esc(data.summary)}</p>
          ${(data.openers || [])
            .map(
              (op) => `
            <div class="opener-variant">
              <div class="opener-variant-head">
                <span class="stage-tag">${esc(op.style)}</span>
                <button type="button" class="ghost-btn accent" data-copy-text="${esc(op.text)}">复制</button>
              </div>
              <div style="font-size:15px;line-height:1.55;">${esc(op.text)}</div>
              <div style="font-size:12px;color:var(--ink-muted);margin-top:4px;">${esc(op.note)}</div>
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
            <div style="font-size:14px;margin-bottom:6px;"><strong>应对思路：</strong>${esc(br.strategy)}</div>
            ${(br.replyOptions || [])
              .map(
                (rep) => `
              <div class="reply-option-row">
                <span>${esc(rep)}</span>
                <button type="button" class="ghost-btn accent" data-copy-text="${esc(rep)}">复制</button>
              </div>`
              )
              .join('')}
            ${br.riskTip ? `<div style="font-size:12px;color:var(--ink-muted);margin-top:8px;">避坑：${esc(br.riskTip)}</div>` : ''}
            ${renderTreeChildren(br.children)}
            <div style="margin-top:10px;">
              <button type="button" class="outline-btn" style="width:100%;" data-expand-branch="${esc(br.id)}">
                填入她的实际回复，继续往下推演
              </button>
            </div>
          </div>`
          )
          .join('')}

        <div class="timeline-block">
          <div class="issue-num" style="margin-bottom:6px;">收尾与见面</div>
          <p style="margin:0 0 8px;font-size:14px;"><strong>见好就收：</strong>${esc(data.closingTip)}</p>
          <p style="margin:0;font-size:14px;color:var(--ink-secondary);"><strong>轻邀约时机：</strong>${esc(data.inviteHook)}</p>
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
    historyEl.innerHTML = '<div class="empty-note">暂无推演记录</div>';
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
      <div style="font-size:13px;color:var(--ink-secondary);">当前分支：${esc(branch.label)}</div>
      <div>
        <label class="field-label" for="sheet-actual-reply">她实际回复了什么，或你想往哪聊？（可留空自动延伸）</label>
        <textarea id="sheet-actual-reply" class="paper-textarea" rows="3" placeholder="例如：她说自己也去过郁孤台那边，或者只回了一个表情"></textarea>
      </div>
      <button type="button" class="primary-btn" id="btn-confirm-expand">生成下一轮回复建议</button>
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
          childNode = await callLLM({ messages, settings: state.settings, temperature: 0.78 });
        } else {
          childNode = buildDemoExpandedNode({ branchLabel: branch.label, actualReplyOrFocus });
          showToast('示例模式：已生成下一轮思路');
        }
        branch.children = branch.children || [];
        branch.children.push(childNode);
        saveState(state);
        closeSheet();
        renderTreeStage();
      } catch (err) {
        showToast(err.message || '生成失败', 3400);
        btn.disabled = false;
        btn.textContent = '生成下一轮回复建议';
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
      const loc = [p.city || state.myProfile.city, p.district].filter(Boolean).join('·');
      const occ = p.occupation ? p.occupation.split('·')[0].trim() : '未填职业';
      const initial = (p.name || '她').slice(0, 1);

      return `
      <div class="dossier-card ${isActive ? 'active-target' : ''}">
        <button type="button" class="dossier-summary-btn" data-toggle-profile="${esc(p.id)}" aria-expanded="${isExpanded ? 'true' : 'false'}">
          <div class="dossier-left">
            <div class="dossier-avatar">${esc(initial)}</div>
            <div style="min-width:0;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span style="font-size:16px;font-weight:600;">${esc(p.name)}</span>
                <span class="stage-tag">${esc(STAGE_LABELS[p.stage] || '初识')}</span>
                ${isActive ? '<span style="font-size:11px;color:var(--accent);font-weight:600;">当前对话</span>' : ''}
              </div>
              <div style="font-size:12px;color:var(--ink-muted);margin-top:2px;">
                ${esc(loc)} · ${esc(occ)} · ${pendingCount} 条待回访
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
              ${!isActive ? `<button type="button" class="outline-btn" data-activate-profile="${esc(p.id)}">设为当前对象</button>` : ''}
              <button type="button" class="outline-btn" data-edit-profile="${esc(p.id)}">编辑资料</button>
              ${state.profiles.length > 1 ? `<button type="button" class="ghost-btn danger" data-delete-profile="${esc(p.id)}">删除</button>` : ''}
            </div>

            <div style="margin-bottom:12px;">
              <span class="field-label">关系节奏</span>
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

            <div style="padding:12px 0;border-top:1px dashed var(--hairline-strong);display:flex;flex-direction:column;gap:8px;">
              <div><span class="field-label" style="display:inline;margin-right:6px;">口味偏好</span><span style="font-size:13px;">${esc((p.foodPrefs || []).join('、') || '暂无')}</span></div>
              <div><span class="field-label" style="display:inline;margin-right:6px;">兴趣标签</span><span style="font-size:13px;">${esc((p.interests || []).join('、') || '暂无')}</span></div>
              <div><span class="field-label" style="display:inline;margin-right:6px;color:var(--danger);">留意忌讳</span><span style="font-size:13px;color:var(--danger);">${esc((p.taboos || []).join('、') || '无')}</span></div>
            </div>

            <div style="padding-top:12px;border-top:1px dashed var(--hairline-strong);">
              <span class="field-label">记下她提过的小事（${pendingCount} 条待回访）</span>
              <input type="text" id="hook-content-${esc(p.id)}" class="paper-input" placeholder="例如：周六要去拔智齿 / 想买新耳机" style="margin-bottom:8px;">
              <div class="inline-row" style="margin-bottom:10px;">
                <input type="text" id="hook-hint-${esc(p.id)}" class="paper-input" placeholder="什么时候提起合适（选填）">
                <button type="button" class="outline-btn" data-add-hook="${esc(p.id)}">记下</button>
              </div>
              ${
                hooks.length === 0
                  ? '<div style="font-size:13px;color:var(--ink-muted);padding:6px 0;">暂无记录</div>'
                  : hooks
                      .map(
                        (h) => `
                  <div class="hook-item ${h.status === 'used' ? 'used' : ''}">
                    <button type="button" class="hook-check" data-toggle-hook="${esc(h.id)}" data-hook-profile="${esc(p.id)}" aria-label="标记状态">
                      <span class="hook-box">${h.status === 'used' ? '✓' : ''}</span>
                    </button>
                    <div style="flex:1;min-width:0;">
                      <div class="hook-text" style="font-size:14px;">${esc(h.content)}</div>
                      ${h.triggerHint ? `<div style="font-size:12px;color:var(--ink-muted);">时机：${esc(h.triggerHint)}</div>` : ''}
                    </div>
                    <button type="button" class="ghost-btn danger" data-del-hook="${esc(h.id)}" data-hook-profile="${esc(p.id)}">删除</button>
                  </div>`
                      )
                      .join('')
              }
            </div>

            <div style="padding-top:12px;margin-top:8px;border-top:1px dashed var(--hairline-strong);">
              <span class="field-label">聊后速记（自动抽取小事与口味）</span>
              <textarea id="recap-notes-${esc(p.id)}" class="paper-textarea" rows="2" placeholder="贴两句今天聊到的内容，自动提炼记忆点..."></textarea>
              <div style="display:flex;justify-content:flex-end;margin-top:8px;">
                <button type="button" class="primary-btn compact" data-extract-hooks="${esc(p.id)}">提炼记入档案</button>
              </div>
            </div>
          </div>`
            : ''
        }
      </div>`;
    })
    .join('');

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
      saveState(state);
      renderAll();
      showToast('已删除该档案');
    });
  });

  container.querySelectorAll('[data-set-stage]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = state.profiles.find((p) => p.id === btn.getAttribute('data-stage-profile'));
      if (!target) return;
      target.stage = btn.getAttribute('data-set-stage');
      saveState(state);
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
        showToast('请先写下她提过的小事');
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
      showToast('已记入备忘小事');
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
        <label class="field-label" for="ep-name">称呼 / 昵称</label>
        <input id="ep-name" class="paper-input" value="${esc(target.name)}" placeholder="例如：小满">
      </div>
      <div class="inline-row">
        <div style="flex:1;">
          <label class="field-label" for="ep-city">所在城市</label>
          <input id="ep-city" class="paper-input" value="${esc(target.city)}" placeholder="赣州">
        </div>
        <div style="flex:1;">
          <label class="field-label" for="ep-district">区域 / 商圈</label>
          <input id="ep-district" class="paper-input" value="${esc(target.district)}" placeholder="章贡区">
        </div>
      </div>
      <div>
        <label class="field-label" for="ep-occ">职业与作息</label>
        <input id="ep-occ" class="paper-input" value="${esc(target.occupation)}" placeholder="例如：老师，周末双休">
      </div>
      <div>
        <label class="field-label" for="ep-food">口味喜好与忌口（逗号分隔）</label>
        <input id="ep-food" class="paper-input" value="${esc((target.foodPrefs || []).join(', '))}" placeholder="例如：不吃香菜, 微辣, 热拿铁">
      </div>
      <div>
        <label class="field-label" for="ep-interests">兴趣爱好（逗号分隔）</label>
        <input id="ep-interests" class="paper-input" value="${esc((target.interests || []).join(', '))}" placeholder="例如：看展, 小猫, 散步">
      </div>
      <div>
        <label class="field-label" for="ep-taboos">绝对忌讳（逗号分隔）</label>
        <input id="ep-taboos" class="paper-input" value="${esc((target.taboos || []).join(', '))}" placeholder="例如：别提年龄催婚, 不聊前任">
      </div>
      <div>
        <label class="field-label" for="ep-notes">备注</label>
        <textarea id="ep-notes" class="paper-textarea" rows="2">${esc(target.notes)}</textarea>
      </div>
      <button type="button" class="primary-btn" id="btn-save-profile-sheet">保存档案</button>
    `;

    document.getElementById('btn-save-profile-sheet').addEventListener('click', () => {
      const name = document.getElementById('ep-name').value.trim();
      if (!name) {
        showToast('请填写对方称呼');
        return;
      }
      const splitList = (val) =>
        val
          .split(/[,，、]/)
          .map((s) => s.trim())
          .filter(Boolean);

      const cityName = document.getElementById('ep-city').value.trim().replace(/市$/, '') || state.myProfile.city;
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
      showToast('档案已保存');
    });
  });
}

/* ------------------ 同城视图（天气 + 抖音本地热点 + 去处） ------------------ */
function openCityPickerSheet() {
  openSheet('选择所在城市', (body) => {
    body.innerHTML = `
      <div>
        <label class="field-label" for="sheet-city-search-input">搜索城市名</label>
        <div class="inline-row">
          <input type="text" id="sheet-city-search-input" class="paper-input" placeholder="如：赣州、南昌、杭州、深圳">
          <button type="button" class="outline-btn" id="btn-sheet-search-city">搜索</button>
        </div>
        <div id="sheet-city-results" class="hidden" style="margin-top:8px;display:flex;flex-direction:column;gap:6px;"></div>
      </div>

      <div>
        <span class="field-label">常用城市快速切换</span>
        <div class="chip-flow">
          ${CHINA_PRESET_CITIES.slice(0, 16)
            .map(
              (c) => `
            <button type="button" class="ink-chip ${state.myProfile.city === c.name ? 'active' : ''}" data-pick-city="${esc(c.name)}">
              ${esc(c.name)}
            </button>`
            )
            .join('')}
        </div>
      </div>

      <div>
        <label class="field-label" for="sheet-district-input">常驻区县 / 商圈补充</label>
        <div class="inline-row">
          <input type="text" id="sheet-district-input" class="paper-input" value="${esc(state.myProfile.district || '')}" placeholder="如：章贡区、开发区">
          <button type="button" class="outline-btn" id="btn-sheet-save-district">保存</button>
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
        resBox.innerHTML = '<div style="font-size:13px;color:var(--ink-muted);">未找到匹配城市，请换个名称试试</div>';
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
          applySelectedCity(picked, true);
        });
      });
    });

    document.getElementById('btn-sheet-save-district').addEventListener('click', () => {
      state.myProfile.district = document.getElementById('sheet-district-input').value.trim();
      saveState(state);
      closeSheet();
      renderAll();
      showToast('区域信息已更新');
    });
  });
}

function renderLocalView() {
  const city = state.myProfile.city || '赣州';
  const district = state.myProfile.district || '';
  document.getElementById('local-city-heading').textContent = [city, district].filter(Boolean).join(' · ');

  const intel = state.localIntelCache;
  const weatherHeadline = document.getElementById('local-weather-headline');
  const weatherCard = document.getElementById('local-weather-card');

  if (!intel || !intel.weather) {
    weatherHeadline.textContent = '尚未拉取最新气象';
    weatherCard.innerHTML = '<div style="font-size:13px;color:var(--ink-muted);">点击右上角「定位」或「刷新」即可获取温度与降水趋势。</div>';
  } else {
    const w = intel.weather;
    weatherHeadline.textContent = `当前 ${w.currentTemp}°C · ${w.currentDesc} · 体感 ${w.apparentTemp}°C`;
    weatherCard.innerHTML = `
      <div style="font-size:14px;font-weight:500;margin-bottom:8px;">${esc((w.deltaSignals || []).join('；'))}</div>
      <div class="chip-flow">
        ${(w.forecastDays || [])
          .map(
            (d) => `<span class="hot-badge tabular-nums" style="padding:4px 8px;font-size:12px;">${esc(d.date.slice(5))} ${esc(d.text)} ${d.min}~${d.max}°C</span>`
          )
          .join('')}
      </div>`;
  }

  // Douyin Local + National Hotspots
  document.getElementById('douyin-search-city-name').textContent = city;
  document.getElementById('link-open-douyin-city').href = buildDouyinSearchUrl(`${city}本地热点`);

  document.querySelectorAll('#douyin-scope-tabs .text-tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-hot-tab') === activeDouyinTab);
  });

  const douyinMeta = document.getElementById('douyin-meta-line');
  const timeTip = intel?.douyinUpdatedAt ? intel.douyinUpdatedAt.replace('T', ' ').slice(0, 16) : '初始快照';
  douyinMeta.textContent = `${intel?.douyinSource || '抖音热榜'} · ${timeTip}`;

  const localItems = intel?.douyinLocal || [];
  const nationalItems = intel?.douyinNational || [];
  const displayList = activeDouyinTab === 'local' ? localItems : nationalItems;
  const pinnedList = intel?.pinnedHotspots || [];
  const hotContainer = document.getElementById('douyin-hot-list');

  if (displayList.length === 0) {
    hotContainer.innerHTML = `
      <div style="padding:14px 0;font-size:13px;color:var(--ink-muted);line-height:1.6;">
        当前全站榜单中暂未出现「${esc(city)}」关键词热词。可点上方「全站」浏览全国热议，或点下方直接打开抖音搜「${esc(city)}本地热点」并贴入一条刚刷到的同城动态。
      </div>`;
  } else {
    hotContainer.innerHTML = displayList
      .slice(0, 10)
      .map((item, idx) => {
        const rank = String(idx + 1).padStart(2, '0');
        const isPinned = pinnedList.includes(item.title);
        const isCity = item.tag === '同城';
        return `
        <div class="hot-list-row">
          <span class="hot-rank-num ${idx < 3 ? 'top' : ''}">${rank}</span>
          <div class="hot-row-main">
            <a class="hot-row-title" href="${esc(item.url || buildDouyinSearchUrl(item.title))}" target="_blank" rel="noopener noreferrer">
              ${esc(item.title)}
            </a>
            <div class="hot-row-meta">
              ${item.tag ? `<span class="hot-badge ${isCity ? 'city' : 'accent'}">${esc(item.tag)}</span>` : ''}
              ${item.hotValue ? `<span class="tabular-nums">${esc(item.hotValue)}</span>` : ''}
              ${item.source ? `<span>${esc(item.source)}</span>` : ''}
            </div>
          </div>
          <div class="hot-row-actions">
            <button type="button" class="mini-pill-btn ${isPinned ? 'selected' : ''}" data-pin-hotspot="${esc(item.title)}">${isPinned ? '已选' : '选用'}</button>
            <button type="button" class="mini-pill-btn" data-chat-hotspot="${esc(item.title)}">去聊</button>
          </div>
        </div>`;
      })
      .join('');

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
        const title = btn.getAttribute('data-chat-hotspot');
        document.getElementById('tree-topic-input').value = `在抖音刷到「${title}」，自然分享给${getActiveProfile(state).name}聊聊看法`;
        switchTab('view-tree');
        handleGenerateTree(`抖音热梗：${title}`, `用“昨晚刷抖音看到”的轻松微信口吻自然切入，不要像新闻播报`);
      });
    });
  }

  // Custom noted Douyin hotspots
  const customHotEl = document.getElementById('custom-hotspot-chips');
  customHotEl.innerHTML = (intel?.customHotspots || [])
    .map(
      (txt, idx) => `
    <button type="button" class="ink-chip active" data-del-custom-hot="${idx}">${esc(txt)} ×</button>`
    )
    .join('');
  customHotEl.querySelectorAll('[data-del-custom-hot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-del-custom-hot'));
      state.localIntelCache.customHotspots.splice(idx, 1);
      saveState(state);
      renderLocalView();
      renderDailyHeaderContext();
    });
  });

  // Nearby real OSM places
  const placesEl = document.getElementById('local-places-body');
  if (intel?.places && intel.places.length > 0) {
    placesEl.innerHTML = `
      <div style="font-size:12px;color:var(--ink-muted);margin-bottom:8px;">${esc(intel.placesSource || '周边地点')}</div>
      <div class="chip-flow">
        ${intel.places.slice(0, 8).map((pl) => `<span class="hot-badge" style="padding:4px 8px;font-size:12px;">${esc(pl.name)} · ${esc(pl.category)}</span>`).join('')}
      </div>`;
  } else {
    placesEl.innerHTML = '<div style="font-size:13px;color:var(--ink-muted);">点上方「刷新」可加载附近真实餐厅、咖啡馆与公园。</div>';
  }

  // Saved spots
  const spotsEl = document.getElementById('custom-spots-list');
  spotsEl.innerHTML = (state.myProfile.savedSpots || [])
    .map((sp, idx) => `<button type="button" class="ink-chip" data-del-spot="${idx}">${esc(sp)} ×</button>`)
    .join('');
  spotsEl.querySelectorAll('[data-del-spot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-del-spot'));
      state.myProfile.savedSpots.splice(idx, 1);
      saveState(state);
      renderLocalView();
    });
  });
}

/* ------------------ 独立设置与本机 API Key 抽屉 ------------------ */
function openSettingsSheet() {
  openSheet('本机连接与个人设置', (body) => {
    const providerCfg = getProviderConfig(state.settings.provider);
    body.innerHTML = `
      <div class="settings-group">
        <div style="font-weight:600;font-size:15px;">大模型 API Key（仅存本机浏览器）</div>
        <div style="font-size:12px;color:var(--ink-secondary);line-height:1.5;">
          零第三方服务器托管。你在手机上输入的密钥只保存在本机 localStorage，不会上传至 GitHub。
        </div>

        <div>
          <label class="field-label" for="set-provider">接口服务商</label>
          <select id="set-provider" class="paper-select">
            ${LLM_PROVIDERS.map((p) => `<option value="${esc(p.id)}" ${p.id === state.settings.provider ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
          </select>
          <div id="set-provider-note" style="font-size:12px;color:var(--ink-muted);margin-top:4px;">${esc(providerCfg.note)}</div>
        </div>

        <div>
          <label class="field-label" for="set-api-key">API Key</label>
          <div class="inline-row">
            <input type="password" id="set-api-key" class="paper-input" value="${esc(state.settings.apiKey || '')}" placeholder="输入 sk-... 密钥">
            <button type="button" class="outline-btn" id="btn-toggle-key-vis">显示</button>
          </div>
        </div>

        <div>
          <label class="field-label" for="set-model">模型名称</label>
          <input type="text" id="set-model" class="paper-input" value="${esc(state.settings.model || providerCfg.defaultModel)}" placeholder="deepseek-chat">
          <div class="chip-flow" id="set-model-presets" style="margin-top:8px;">
            ${providerCfg.models.map((m) => `<button type="button" class="ink-chip ${state.settings.model === m ? 'active' : ''}" data-preset-model="${esc(m)}">${esc(m)}</button>`).join('')}
          </div>
        </div>

        <div>
          <label class="field-label" for="set-api-base">接口地址（API Base URL）</label>
          <input type="url" id="set-api-base" class="paper-input" value="${esc(state.settings.apiBaseUrl || providerCfg.defaultBaseUrl)}" placeholder="https://api.deepseek.com/chat/completions">
        </div>

        <button type="button" class="primary-btn" id="btn-test-direct">测试本机直连</button>
        <div class="settings-diag hidden" id="set-diag-box"></div>
      </div>

      <div class="settings-group">
        <div style="font-weight:600;font-size:15px;">我的个人简介</div>
        <div>
          <label class="field-label" for="set-my-occ">职业与日常状态</label>
          <input type="text" id="set-my-occ" class="paper-input" value="${esc(state.myProfile.occupation || '')}" placeholder="例如：工程与技术工作，作息规律">
        </div>
        <div>
          <label class="field-label" for="set-my-hobbies">我的真实兴趣（逗号分隔）</label>
          <input type="text" id="set-my-hobbies" class="paper-input" value="${esc((state.myProfile.hobbies || []).join(', '))}" placeholder="例如：寻味小吃, 羽毛球, 散步">
        </div>
        <div>
          <label class="field-label" for="set-my-vibe">沟通气质</label>
          <input type="text" id="set-my-vibe" class="paper-input" value="${esc(state.myProfile.vibe || '')}" placeholder="例如：真诚松弛、不油腻">
        </div>
      </div>

      <div class="settings-group">
        <div style="font-weight:600;font-size:15px;">外观与本机备份</div>
        <div>
          <span class="field-label">纸墨外观</span>
          <div class="text-tab-row" id="set-theme-tabs">
            <button type="button" class="text-tab-btn ${state.settings.theme === 'system' ? 'active' : ''}" data-set-theme="system">跟随系统</button>
            <button type="button" class="text-tab-btn ${state.settings.theme === 'light' ? 'active' : ''}" data-set-theme="light">素宣浅色</button>
            <button type="button" class="text-tab-btn ${state.settings.theme === 'dark' ? 'active' : ''}" data-set-theme="dark">炭墨深色</button>
          </div>
        </div>
        <div class="inline-row" style="flex-wrap:wrap;">
          <button type="button" class="outline-btn" id="btn-export-backup" style="flex:1;">导出 JSON 备份</button>
          <label class="outline-btn" for="input-import-backup" style="flex:1;cursor:pointer;">
            导入恢复备份
            <input type="file" id="input-import-backup" accept=".json,application/json" class="hidden">
          </label>
        </div>
        <button type="button" class="ghost-btn danger" id="btn-reset-demo" style="align-self:flex-start;">恢复初始示例档案</button>
      </div>
    `;

    const syncInputs = () => {
      state.settings.provider = document.getElementById('set-provider').value;
      state.settings.apiKey = document.getElementById('set-api-key').value.trim();
      state.settings.model = document.getElementById('set-model').value.trim() || 'deepseek-chat';
      state.settings.apiBaseUrl = document.getElementById('set-api-base').value.trim();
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
          document.getElementById('set-model').value = m;
          syncInputs();
          renderModelPresets(cfg);
        });
      });
    };

    document.getElementById('set-provider').addEventListener('change', (e) => {
      const cfg = getProviderConfig(e.target.value);
      state.settings.provider = cfg.id;
      state.settings.apiBaseUrl = cfg.defaultBaseUrl;
      state.settings.model = cfg.defaultModel;
      document.getElementById('set-api-base').value = cfg.defaultBaseUrl;
      document.getElementById('set-model').value = cfg.defaultModel;
      document.getElementById('set-provider-note').textContent = cfg.note;
      saveState(state);
      updateApiStatusUI();
      renderModelPresets(cfg);
    });

    renderModelPresets(providerCfg);

    ['set-api-key', 'set-model', 'set-api-base'].forEach((id) => {
      const el = document.getElementById(id);
      el.addEventListener('input', syncInputs);
      el.addEventListener('change', syncInputs);
    });

    document.getElementById('btn-toggle-key-vis').addEventListener('click', (e) => {
      const inp = document.getElementById('set-api-key');
      const isPwd = inp.type === 'password';
      inp.type = isPwd ? 'text' : 'password';
      e.currentTarget.textContent = isPwd ? '隐藏' : '显示';
    });

    document.getElementById('btn-test-direct').addEventListener('click', async () => {
      syncInputs();
      const btn = document.getElementById('btn-test-direct');
      const diag = document.getElementById('set-diag-box');
      btn.disabled = true;
      btn.textContent = '正在直连测试...';
      diag.className = 'settings-diag hidden';
      try {
        const res = await testConnection(state.settings);
        diag.className = 'settings-diag ok';
        diag.textContent = `直连成功（${res.latencyMs}ms），模型回复：${res.reply}`;
      } catch (err) {
        diag.className = 'settings-diag err';
        diag.textContent = err.message || '直连失败';
      } finally {
        btn.disabled = false;
        btn.textContent = '测试本机直连';
      }
    });

    document.getElementById('set-my-occ').addEventListener('change', (e) => {
      state.myProfile.occupation = e.target.value.trim();
      saveState(state);
    });
    document.getElementById('set-my-hobbies').addEventListener('change', (e) => {
      state.myProfile.hobbies = e.target.value
        .split(/[,，、]/)
        .map((s) => s.trim())
        .filter(Boolean);
      saveState(state);
    });
    document.getElementById('set-my-vibe').addEventListener('change', (e) => {
      state.myProfile.vibe = e.target.value.trim();
      saveState(state);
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
      showToast('已导出 JSON 备份文件');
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
        showToast(err.message || '备份文件格式有误');
      } finally {
        e.target.value = '';
      }
    });

    document.getElementById('btn-reset-demo').addEventListener('click', () => {
      if (!window.confirm('确定恢复初始演示档案？（你在手机上已填写的 API Key 将会保留）')) return;
      const keepSettings = { ...state.settings };
      state = createDefaultState();
      state.settings = keepSettings;
      saveState(state);
      closeSheet();
      renderAll();
      showToast('已恢复初始示例档案');
    });
  });
}

/* ------------------ 异步业务操作 ------------------ */
async function applySelectedCity(cityObj, manual = true) {
  state.myProfile.city = cityObj.name;
  if (cityObj.province) state.myProfile.province = cityObj.province;
  if (cityObj.district !== undefined) state.myProfile.district = cityObj.district || '';
  state.myProfile.lat = cityObj.lat;
  state.myProfile.lon = cityObj.lon;
  state.myProfile.cityManuallyPicked = manual;
  saveState(state);
  renderAll();
  await handleRefreshIntel({ skipAutoLocate: true });
}

async function handleLocateAndRefresh() {
  const icon = document.getElementById('icon-refresh-intel');
  icon?.classList.add('spin');
  try {
    showToast('正在定位当前城市...');
    const loc = await locateCurrentDevice();
    state.myProfile.city = loc.city;
    state.myProfile.province = loc.province || state.myProfile.province;
    state.myProfile.district = loc.district || '';
    state.myProfile.lat = loc.lat;
    state.myProfile.lon = loc.lon;
    state.myProfile.cityManuallyPicked = false;
    saveState(state);
    renderAll();
    await handleRefreshIntel({ skipAutoLocate: true, locationSource: loc.source });
  } catch (err) {
    showToast(err.message || '定位失败，请手动选城市', 3200);
    icon?.classList.remove('spin');
  }
}

async function handleRefreshIntel(options = {}) {
  const { skipAutoLocate = true, locationSource = '', silent = false } = options;
  const icon = document.getElementById('icon-refresh-intel');
  icon?.classList.add('spin');
  try {
    if (!skipAutoLocate && !state.myProfile.cityManuallyPicked) {
      try {
        const loc = await locateCurrentDevice();
        if (loc?.city) {
          state.myProfile.city = loc.city;
          state.myProfile.province = loc.province || state.myProfile.province;
          state.myProfile.district = loc.district || '';
          state.myProfile.lat = loc.lat;
          state.myProfile.lon = loc.lon;
          saveState(state);
        }
      } catch {
        // Keep current city silently
      }
    }

    const cityObj = {
      city: state.myProfile.city || '赣州',
      province: state.myProfile.province || '江西',
      lat: state.myProfile.lat || 25.8318,
      lon: state.myProfile.lon || 114.9336,
    };
    const fresh = await refreshFullLocalIntel(cityObj);
    state.localIntelCache = {
      ...state.localIntelCache,
      ...fresh,
      // Keep cached hotspots if offline fetch returned empty
      douyinLocal: fresh.douyinLocal.length > 0 ? fresh.douyinLocal : state.localIntelCache.douyinLocal || [],
      douyinNational: fresh.douyinNational.length > 0 ? fresh.douyinNational : state.localIntelCache.douyinNational || [],
      pinnedHotspots: state.localIntelCache.pinnedHotspots || [],
      customHotspots: state.localIntelCache.customHotspots || [],
    };
    saveState(state);
    renderDailyHeaderContext();
    renderLocalView();
    if (!silent) {
      const note = locationSource ? `（${locationSource}）` : '';
      showToast(`${cityObj.city} 天气与抖音热点已更新${note}`);
    }
  } catch (err) {
    if (!silent) showToast(err.message || '刷新失败');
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
  btn.querySelector('span').textContent = '正在结合近况与抖音同城构思...';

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
      });
      const res = await callLLM({ messages, settings: state.settings, temperature: 0.85, maxTokens: 2000 });
      topics = Array.isArray(res.topics) ? res.topics : [];
      if (topics.length === 0) throw new Error('模型返回结果为空，请重试');
    } else {
      topics = buildDemoDailyTopics({
        myProfile: state.myProfile,
        partner,
        localIntel: state.localIntelCache,
        scope,
      });
      showToast('未填 API Key：当前展示示例灵感，点右上角设置可填 DeepSeek Key');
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
    showToast(err.message || '生成失败', 3800);
  } finally {
    btn.disabled = false;
    btn.querySelector('span').textContent = '写 5 个今日开场';
  }
}

async function handleGenerateTree(explicitTitle, explicitContext) {
  const input = document.getElementById('tree-topic-input');
  const topicTitle = explicitTitle || input.value.trim();
  if (!topicTitle) {
    showToast('请先输入一句想聊的话题');
    return;
  }
  const btn = document.getElementById('btn-generate-tree');
  btn.disabled = true;
  btn.textContent = '正在推演...';

  try {
    const partner = getActiveProfile(state);
    const tone = state.dailyTopics.tone || state.myProfile.defaultTone || 'warm';
    let tree;
    if (hasApiKey()) {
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
      showToast('未填 API Key：当前展示示例接话手稿');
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
    showToast(err.message || '推演失败', 3800);
  } finally {
    btn.disabled = false;
    btn.textContent = '推演接话手稿';
  }
}

async function handleExtractHooks(profileId, triggerBtn) {
  const partner = state.profiles.find((p) => p.id === profileId) || getActiveProfile(state);
  const ta = document.getElementById(`recap-notes-${partner.id}`);
  const notes = ta ? ta.value.trim() : '';
  if (!notes) {
    showToast('请先输入今天的聊天简短记录');
    return;
  }
  if (!hasApiKey()) {
    showToast('请先点右上角设置输入 API Key', 3000);
    return;
  }
  if (triggerBtn) {
    triggerBtn.disabled = true;
    triggerBtn.textContent = '整理中...';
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
    showToast(`已记入 ${addedCount} 条小事。${res.summaryTip || ''}`, 3500);
  } catch (err) {
    showToast(err.message || '提炼失败', 3400);
  } finally {
    if (triggerBtn) {
      triggerBtn.disabled = false;
      triggerBtn.textContent = '提炼记入档案';
    }
  }
}

/* ------------------ 导航与事件绑定 ------------------ */
function switchTab(tabId) {
  document.querySelectorAll('.view-pane').forEach((sec) => {
    sec.classList.toggle('active', sec.id === tabId);
  });
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-tab') === tabId);
  });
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
}

function bindEvents() {
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab')));
  });

  document.getElementById('btn-open-settings').addEventListener('click', openSettingsSheet);
  document.getElementById('btn-daily-mode-pill').addEventListener('click', openSettingsSheet);
  document.getElementById('btn-daily-weather-jump').addEventListener('click', () => switchTab('view-local'));

  document.getElementById('btn-nav-partner').addEventListener('click', () => {
    openSheet('切换对话对象', (body) => {
      body.innerHTML = `
        <div class="settings-group" style="padding:4px 12px;gap:0;">
          ${state.profiles
            .map(
              (p) => `
            <div class="history-row" style="padding:4px 0;">
              <button type="button" class="history-row-btn" data-choose-p="${esc(p.id)}">
                <span>${esc(p.name)}（${esc(p.city || '')} · ${esc(STAGE_LABELS[p.stage] || '')}）</span>
                <span style="color:var(--accent);">${p.id === state.activeProfileId ? '当前' : ''}</span>
              </button>
            </div>`
            )
            .join('')}
        </div>
        <button type="button" class="outline-btn" id="btn-sheet-new-partner">+ 记下新对象</button>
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
  });

  document.getElementById('btn-sheet-close').addEventListener('click', closeSheet);
  document.getElementById('sheet-backdrop').addEventListener('click', (e) => {
    if (e.target.id === 'sheet-backdrop') closeSheet();
  });

  // Preferences toggle
  const prefsBtn = document.getElementById('btn-toggle-prefs');
  const prefsBody = document.getElementById('daily-prefs-body');
  prefsBtn.addEventListener('click', () => {
    const isHidden = prefsBody.classList.toggle('hidden');
    prefsBtn.setAttribute('aria-expanded', isHidden ? 'false' : 'true');
    document.getElementById('prefs-chevron').style.transform = isHidden ? 'none' : 'rotate(180deg)';
  });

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
  document.getElementById('btn-open-city-picker').addEventListener('click', openCityPickerSheet);
  document.getElementById('btn-refresh-intel').addEventListener('click', () => handleRefreshIntel({ skipAutoLocate: true }));

  document.querySelectorAll('#douyin-scope-tabs .text-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeDouyinTab = btn.getAttribute('data-hot-tab');
      renderLocalView();
    });
  });

  document.getElementById('btn-add-custom-hotspot').addEventListener('click', () => {
    const inp = document.getElementById('custom-hotspot-input');
    const cleaned = cleanPastedDouyinText(inp.value);
    if (!cleaned) {
      showToast('请先贴入刚刷到的抖音同城热词');
      return;
    }
    state.localIntelCache.customHotspots = state.localIntelCache.customHotspots || [];
    if (!state.localIntelCache.customHotspots.includes(cleaned)) {
      state.localIntelCache.customHotspots.unshift(cleaned);
    }
    inp.value = '';
    saveState(state);
    renderLocalView();
    renderDailyHeaderContext();
    showToast('已记入本城抖音热点，生成开场时会优先参考');
  });

  document.getElementById('btn-add-custom-spot').addEventListener('click', () => {
    const inp = document.getElementById('custom-spot-input');
    const val = inp.value.trim();
    if (!val) return;
    state.myProfile.savedSpots = state.myProfile.savedSpots || [];
    if (!state.myProfile.savedSpots.includes(val)) {
      state.myProfile.savedSpots.unshift(val);
    }
    inp.value = '';
    saveState(state);
    renderLocalView();
    showToast('已加入私藏去处');
  });
}

async function silentBootstrapIntel() {
  const city = state.myProfile.city || '赣州';
  const province = state.myProfile.province || '江西';
  // Always load latest static Douyin hotspots silently on launch
  try {
    const douyin = await fetchDouyinLocalHotspots(city, province);
    if (douyin.localItems.length > 0 || douyin.nationalItems.length > 0) {
      state.localIntelCache.douyinUpdatedAt = douyin.updatedAt;
      state.localIntelCache.douyinSource = douyin.source;
      state.localIntelCache.douyinLocal = douyin.localItems;
      state.localIntelCache.douyinNational = douyin.nationalItems;
      saveState(state);
      renderDailyHeaderContext();
      renderLocalView();
    }
  } catch {
    // Ignore silently
  }

  // Load weather silently if never fetched or stale (> 1 hour)
  const updatedMs = state.localIntelCache.updatedAt ? Date.parse(state.localIntelCache.updatedAt) : 0;
  if (!state.localIntelCache.weather || Date.now() - updatedMs > 3600000) {
    try {
      const w = await fetchLocalWeatherDelta(state.myProfile.lat || 25.8318, state.myProfile.lon || 114.9336);
      state.localIntelCache.weather = w;
      state.localIntelCache.updatedAt = new Date().toISOString();
      saveState(state);
      renderDailyHeaderContext();
      renderLocalView();
    } catch {
      // Ignore silently
    }
  }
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
