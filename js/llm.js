// 语桥 ChatSpark — 纯前端本机 API Key 直连客户端（零第三方服务器中转）

export const LLM_PROVIDERS = [
  {
    id: 'deepseek',
    name: 'DeepSeek 官方（国内直连）',
    protocol: 'openai',
    defaultBaseUrl: 'https://api.deepseek.com/chat/completions',
    defaultModel: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    note: '使用你在 DeepSeek 开放平台申请的 API Key，仅保存在本机。',
  },
  {
    id: 'dashscope',
    name: '阿里云百炼（国内直连）',
    protocol: 'openai',
    defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    defaultModel: 'deepseek-v3',
    models: ['deepseek-v3', 'qwen-plus', 'qwen-turbo', 'qwen-max'],
    note: '阿里云百炼 OpenAI 兼容模式，主聊天可用 DeepSeek，刷热榜自动切千问联网。',
  },
  {
    id: 'zhipu',
    name: '智谱 GLM（国内直连）',
    protocol: 'openai',
    defaultBaseUrl: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    defaultModel: 'glm-4-flash',
    models: ['glm-4-flash', 'glm-4-plus'],
    note: '智谱开放平台对话接口，国内低延迟直连。',
  },
  {
    id: 'moonshot',
    name: 'Kimi / Moonshot（国内直连）',
    protocol: 'openai',
    defaultBaseUrl: 'https://api.moonshot.cn/v1/chat/completions',
    defaultModel: 'moonshot-v1-8k',
    models: ['moonshot-v1-8k', 'moonshot-v1-32k'],
    note: '月之暗面 OpenAI 兼容接口。',
  },
  {
    id: 'siliconflow',
    name: '硅基流动 SiliconFlow（国内直连）',
    protocol: 'openai',
    defaultBaseUrl: 'https://api.siliconflow.cn/v1/chat/completions',
    defaultModel: 'deepseek-ai/DeepSeek-V3',
    models: ['deepseek-ai/DeepSeek-V3', 'deepseek-ai/DeepSeek-R1', 'Qwen/Qwen2.5-72B-Instruct'],
    note: '国内节点可充值的 DeepSeek 模型接口。',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter（需海外网络）',
    protocol: 'openai',
    defaultBaseUrl: 'https://openrouter.ai/api/v1/chat/completions',
    defaultModel: 'deepseek/deepseek-chat',
    models: ['deepseek/deepseek-chat', 'deepseek/deepseek-r1', 'google/gemini-2.5-flash'],
    note: '支持浏览器直连调用多种模型，部分地区访问可能较慢。',
  },
  {
    id: 'gemini',
    name: 'Google Gemini（需海外网络）',
    protocol: 'gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
    note: '使用 Google AI Studio API Key，中国大陆网络通常无法直连。',
  },
  {
    id: 'custom',
    name: '自定义兼容接口',
    protocol: 'openai',
    defaultBaseUrl: 'https://api.deepseek.com/chat/completions',
    defaultModel: 'deepseek-chat',
    models: ['deepseek-chat'],
    note: '填写任意支持浏览器 CORS 的 OpenAI 兼容接口或中转地址。',
  },
];

export function getProviderConfig(providerId) {
  return LLM_PROVIDERS.find((p) => p.id === providerId) || LLM_PROVIDERS[0];
}

export function normalizeChatEndpoint(rawUrl) {
  const clean = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!clean) return 'https://api.deepseek.com/chat/completions';
  if (/\/chat\/completions$/i.test(clean)) return clean;
  if (/\/v1$/i.test(clean)) return `${clean}/chat/completions`;
  // e.g. https://api.deepseek.com -> https://api.deepseek.com/chat/completions
  try {
    const u = new URL(clean);
    if (!u.pathname || u.pathname === '/') {
      return `${clean}/chat/completions`;
    }
  } catch {
    return clean;
  }
  return clean;
}

export function parseStrictJSON(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('模型返回内容为空');
  }
  let cleaned = rawText.trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }
  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const firstBracket = cleaned.indexOf('[');
    let start = -1;
    let end = -1;
    if (firstBrace !== -1 && (firstBracket === -1 || firstBrace < firstBracket)) {
      start = firstBrace;
      end = cleaned.lastIndexOf('}');
    } else if (firstBracket !== -1) {
      start = firstBracket;
      end = cleaned.lastIndexOf(']');
    }
    if (start !== -1 && end > start) {
      const slice = cleaned.slice(start, end + 1).replace(/,\s*([}\]])/g, '$1');
      return JSON.parse(slice);
    }
    throw new Error('模型返回格式异常，请点按钮重试一次');
  }
}

export function resolveHotBoardStrategy(settings) {
  const providerId = settings?.provider || 'deepseek';
  const baseUrl = settings?.apiBaseUrl || '';
  const model = String(settings?.model || '').trim();

  if (providerId === 'dashscope' || /dashscope\.aliyuncs\.com/i.test(baseUrl)) {
    const useModel = /^qwen/i.test(model) && !/qwen-long/i.test(model) ? model : 'qwen-plus';
    return {
      mode: 'native_search',
      searchType: 'dashscope',
      effectiveSettings: { ...settings, model: useModel },
      label: useModel === model ? `${useModel} 联网` : `百炼 ${useModel} 联网`,
    };
  }
  if (providerId === 'gemini' || /generativelanguage\.googleapis\.com/i.test(baseUrl)) {
    return {
      mode: 'native_search',
      searchType: 'gemini',
      effectiveSettings: settings,
      label: 'Gemini 联网',
    };
  }
  if (providerId === 'zhipu' || /open\.bigmodel\.cn/i.test(baseUrl)) {
    return {
      mode: 'native_search',
      searchType: 'zhipu',
      effectiveSettings: settings,
      label: '智谱 GLM 联网',
    };
  }
  if ((providerId === 'openrouter' || /openrouter\.ai/i.test(baseUrl)) && /:online$/i.test(model)) {
    return {
      mode: 'native_search',
      searchType: 'openrouter_online',
      effectiveSettings: settings,
      label: `${model} 联网`,
    };
  }
  return {
    mode: 'external_feeds',
    searchType: 'none',
    effectiveSettings: settings,
    label: model || 'DeepSeek',
  };
}

async function callGeminiDirect({ messages, settings, temperature, maxTokens, enableWebSearch = false }) {
  const apiKey = (settings.apiKey || '').trim();
  const base = (settings.apiBaseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
  const model = (settings.model || 'gemini-2.5-flash').trim();
  const endpoint = `${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const systemParts = messages
    .filter((m) => m.role === 'system')
    .map((m) => ({ text: m.content }));
  const contents = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

  const payload = {
    contents,
    generationConfig: {
      temperature,
      maxOutputTokens: maxTokens,
    },
  };
  if (systemParts.length > 0) {
    payload.systemInstruction = { parts: systemParts };
  }
  if (enableWebSearch) {
    payload.tools = [{ google_search: {} }];
  }

  let res;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(enableWebSearch ? 75000 : 45000),
    });
  } catch (err) {
    if (err.name === 'TimeoutError') throw new Error('请求超时，请检查手机网络后再试');
    throw new Error('无法直连 Gemini 接口，请确认网络环境可达');
  }

  const rawText = await res.text();
  let data = {};
  try {
    data = JSON.parse(rawText);
  } catch {
    // keep empty
  }

  if (!res.ok) {
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      throw new Error(data.error?.message || `Gemini 密钥或权限校验未通过（${res.status}）`);
    }
    if (res.status === 429) {
      throw new Error('请求过于频繁（429），请稍等几秒再试');
    }
    throw new Error(data.error?.message || `请求失败（HTTP ${res.status}）`);
  }

  const parts = data?.candidates?.[0]?.content?.parts || [];
  const text = parts.map((p) => p.text || '').join('').trim();
  if (!text) throw new Error('模型未返回有效文本');
  const groundingChunks = data?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  const searchResults = groundingChunks
    .map((c) => c?.web)
    .filter((w) => w && /^https?:\/\//i.test(w.uri || ''))
    .map((w) => ({ title: String(w.title || '').trim(), url: String(w.uri || '').trim(), site: '' }));
  return { content: text, searchResults };
}

export function extractCompleteJsonObjects(rawText, arrayKey) {
  const s = String(rawText || '');
  const keyMatch = new RegExp(`"${arrayKey}"\\s*:\\s*\\[`).exec(s);
  if (!keyMatch) return [];
  let i = keyMatch.index + keyMatch[0].length;
  const out = [];
  let inString = false;
  let escape = false;
  let depth = 0;
  let objStart = -1;

  for (; i < s.length; i++) {
    const ch = s[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (inString) {
      if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) objStart = i;
      depth++;
    } else if (ch === '}') {
      if (depth > 0) {
        depth--;
        if (depth === 0 && objStart !== -1) {
          try {
            out.push(JSON.parse(s.slice(objStart, i + 1)));
          } catch {
            // Skip malformed partial chunk
          }
          objStart = -1;
        }
      }
    } else if (ch === ']' && depth === 0) {
      break;
    }
  }
  return out;
}

export function extractJsonStringField(rawText, fieldName) {
  const s = String(rawText || '');
  const re = new RegExp(`"${fieldName}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`);
  const m = re.exec(s);
  if (!m) return '';
  try {
    return JSON.parse(`"${m[1]}"`);
  } catch {
    return m[1];
  }
}

async function readOpenAISSEStream(res, onPartialText) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullContent = '';
  let searchResults = [];
  let lastEmit = 0;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const dataStr = line.slice(5).trim();
      if (!dataStr || dataStr === '[DONE]') continue;
      try {
        const chunk = JSON.parse(dataStr);
        const sr =
          chunk?.search_info?.search_results ||
          chunk?.choices?.[0]?.delta?.search_info?.search_results ||
          chunk?.choices?.[0]?.message?.search_info?.search_results;
        if (Array.isArray(sr) && sr.length > 0) {
          searchResults = sr;
        }
        const delta = chunk?.choices?.[0]?.delta?.content ?? chunk?.choices?.[0]?.message?.content;
        if (typeof delta === 'string' && delta) {
          fullContent += delta;
          const now = Date.now();
          if (typeof onPartialText === 'function' && now - lastEmit >= 80) {
            lastEmit = now;
            onPartialText(fullContent);
          }
        }
      } catch {
        // Ignore keepalive or partial SSE lines
      }
    }
  }
  if (typeof onPartialText === 'function' && fullContent) {
    onPartialText(fullContent);
  }
  return { content: fullContent, searchResults };
}

async function callOpenAIDirect({
  messages,
  settings,
  temperature,
  maxTokens,
  searchType = 'none',
  expectJson = true,
  stream = false,
  onPartialText = null,
}) {
  const apiKey = (settings.apiKey || '').trim();
  const endpoint = normalizeChatEndpoint(settings.apiBaseUrl);
  const model = (settings.model || 'deepseek-chat').trim();

  const payload = {
    model,
    messages,
    max_tokens: maxTokens,
  };
  // deepseek-reasoner ignores/rejects temperature in some versions
  if (!/reasoner/i.test(model)) {
    payload.temperature = temperature;
  }
  if (expectJson && searchType === 'none' && !/reasoner/i.test(model)) {
    payload.response_format = { type: 'json_object' };
  }
  if (stream && typeof onPartialText === 'function') {
    payload.stream = true;
  }
  if (searchType === 'dashscope') {
    payload.enable_search = true;
    payload.search_options = {
      forced_search: true,
      search_strategy: 'turbo',
      enable_source: true,
    };
  } else if (searchType === 'zhipu') {
    payload.tools = [{ type: 'web_search', web_search: { enable: true, search_result: false } }];
  }

  const sendRequest = async (bodyObj) => {
    let res;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(bodyObj),
        signal: AbortSignal.timeout(searchType !== 'none' ? 75000 : 45000),
      });
    } catch (err) {
      if (err.name === 'TimeoutError') {
        throw new Error('请求超时，请检查手机网络或稍后再试');
      }
      throw new Error(
        '浏览器直连被当前接口的跨域策略（CORS）或网络拦截。国内网络推荐在设置里使用 DeepSeek 官方或阿里云百炼，如用中转站请确认支持 CORS。'
      );
    }

    if (res.ok && bodyObj.stream && res.body && typeof res.body.getReader === 'function') {
      const contentType = String(res.headers.get('content-type') || '');
      if (contentType.includes('text/event-stream') || !contentType.includes('application/json')) {
        const streamed = await readOpenAISSEStream(res, onPartialText);
        return { res, isStreamed: true, streamed, data: {} };
      }
    }

    const rawText = await res.text();
    let data = {};
    try {
      data = JSON.parse(rawText);
    } catch {
      // keep empty
    }
    return { res, isStreamed: false, data };
  };

  let result = await sendRequest(payload);
  if (!result.res.ok && result.res.status === 400 && payload.response_format) {
    const errMsg = String(result.data.error?.message || result.data.message || '');
    if (/response_format|json_object/i.test(errMsg)) {
      const retryPayload = { ...payload };
      delete retryPayload.response_format;
      result = await sendRequest(retryPayload);
    }
  }

  const { res, data, isStreamed, streamed } = result;
  if (!res.ok) {
    if (res.status === 401) {
      throw new Error('API Key 无效或已过期（401），请核对后重试');
    }
    if (res.status === 402) {
      throw new Error('账户余额不足（402），请检查 DeepSeek 或对应平台额度');
    }
    if (res.status === 429) {
      throw new Error('请求过于频繁（429），请稍等几秒再试');
    }
    throw new Error(data.error?.message || data.message || `请求失败（HTTP ${res.status}）`);
  }

  if (isStreamed) {
    if (!streamed?.content) throw new Error('模型未返回有效文本');
    return streamed;
  }

  const content = data?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('模型未返回有效文本');
  }
  const searchResults =
    data?.search_info?.search_results || data?.choices?.[0]?.message?.search_info?.search_results || [];
  return { content, searchResults: Array.isArray(searchResults) ? searchResults : [] };
}

async function callDashScopeNativeDirect({
  messages,
  settings,
  temperature,
  maxTokens,
  stream = false,
  onPartialText = null,
}) {
  const apiKey = (settings.apiKey || '').trim();
  const model = (settings.model || 'qwen-plus').trim();
  const isStreaming = Boolean(stream && typeof onPartialText === 'function');
  const endpoint = 'https://dashscope.aliyuncs.com/api/v1/services/aigc/text-generation/generation';

  const payload = {
    model,
    input: { messages },
    parameters: {
      result_format: 'message',
      incremental_output: isStreaming,
      temperature,
      max_tokens: maxTokens,
      enable_search: true,
      search_options: {
        forced_search: true,
        search_strategy: 'turbo',
        enable_source: true,
      },
    },
  };

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };
  if (isStreaming) {
    headers['X-DashScope-SSE'] = 'enable';
  }

  let res;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(75000),
    });
  } catch (err) {
    if (err.name === 'TimeoutError') {
      throw new Error('请求超时，请检查手机网络或稍后再试');
    }
    throw new Error('无法连接阿里云百炼联网接口，请检查网络后再试');
  }

  if (res.ok && isStreaming && res.body && typeof res.body.getReader === 'function') {
    const contentType = String(res.headers.get('content-type') || '');
    if (contentType.includes('text/event-stream') || !contentType.includes('application/json')) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let fullContent = '';
      let searchResults = [];
      let lastEmit = 0;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const dataStr = line.slice(5).trim();
          if (!dataStr || dataStr === '[DONE]') continue;
          try {
            const chunk = JSON.parse(dataStr);
            const sr = chunk?.output?.search_info?.search_results;
            if (Array.isArray(sr) && sr.length > 0) {
              searchResults = sr;
            }
            const delta = chunk?.output?.choices?.[0]?.message?.content;
            if (typeof delta === 'string' && delta) {
              fullContent += delta;
              const now = Date.now();
              if (now - lastEmit >= 80) {
                lastEmit = now;
                onPartialText(fullContent);
              }
            }
          } catch {
            // Ignore partial SSE lines
          }
        }
      }
      if (fullContent) onPartialText(fullContent);
      if (!fullContent) throw new Error('模型未返回有效文本');
      return { content: fullContent, searchResults };
    }
  }

  const rawText = await res.text();
  let data = {};
  try {
    data = JSON.parse(rawText);
  } catch {
    // keep empty
  }
  if (!res.ok) {
    if (res.status === 401) {
      throw new Error('API Key 无效或已过期（401），请核对后重试');
    }
    if (res.status === 402 || res.status === 403) {
      throw new Error(data.message || `阿里云百炼账户或模型权限异常（${res.status}）`);
    }
    if (res.status === 429) {
      throw new Error('请求过于频繁（429），请稍等几秒再试');
    }
    throw new Error(data.message || `百炼请求失败（HTTP ${res.status}）`);
  }

  const content = data?.output?.choices?.[0]?.message?.content;
  if (!content) throw new Error('模型未返回有效文本');
  const searchResults = data?.output?.search_info?.search_results || [];
  return { content, searchResults: Array.isArray(searchResults) ? searchResults : [] };
}

export async function callLLM({
  messages,
  settings,
  temperature = 0.8,
  maxTokens = 1800,
  expectJson = true,
  searchType = 'none',
  stream = false,
  onPartialText = null,
  returnMeta = false,
}) {
  const apiKey = (settings.apiKey || '').trim();
  if (!apiKey) {
    throw new Error('请先在右上角设置中输入你的 API Key');
  }
  const provider = getProviderConfig(settings.provider);
  const isGemini = provider.protocol === 'gemini' || /generativelanguage\.googleapis\.com/i.test(settings.apiBaseUrl || '');
  const useDashScopeNative =
    !isGemini &&
    searchType === 'dashscope' &&
    (!settings.apiBaseUrl || /dashscope\.aliyuncs\.com/i.test(settings.apiBaseUrl));

  let result;
  if (isGemini) {
    result = await callGeminiDirect({ messages, settings, temperature, maxTokens, enableWebSearch: searchType === 'gemini' });
  } else if (useDashScopeNative) {
    try {
      result = await callDashScopeNativeDirect({ messages, settings, temperature, maxTokens, stream, onPartialText });
    } catch (nativeErr) {
      if (/(401|402|429|API Key|余额|密钥|权限)/i.test(nativeErr?.message || '')) {
        throw nativeErr;
      }
      result = await callOpenAIDirect({ messages, settings, temperature, maxTokens, searchType, expectJson, stream, onPartialText });
    }
  } else {
    result = await callOpenAIDirect({ messages, settings, temperature, maxTokens, searchType, expectJson, stream, onPartialText });
  }

  const parsed = expectJson ? parseStrictJSON(result.content) : result.content;
  if (returnMeta) {
    return { data: parsed, searchResults: result.searchResults || [] };
  }
  return parsed;
}

export async function testConnection(settings) {
  if (!(settings.apiKey || '').trim()) {
    throw new Error('请先输入你的 API Key');
  }
  const t0 = performance.now();
  const reply = await callLLM({
    settings,
    expectJson: false,
    temperature: 0.2,
    maxTokens: 24,
    messages: [
      { role: 'system', content: '你是一个连接测试助手。' },
      { role: 'user', content: '请只回复“连接正常”四个字。' },
    ],
  });
  const latencyMs = Math.round(performance.now() - t0);
  return { reply: reply.trim(), latencyMs };
}
