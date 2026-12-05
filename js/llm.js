// 语桥 ChatSpark — 大模型客户端（支持零泄露服务端托管模式 / Worker / 直连）

export function resolveEndpointUrl(settings) {
  if (settings.connectionMode === 'worker' && settings.proxyUrl) {
    return settings.proxyUrl.replace(/\/+$/, '');
  }
  if (settings.connectionMode === 'same-origin') {
    return '/api/proxy';
  }
  return settings.apiBaseUrl || 'https://api.deepseek.com/chat/completions';
}

export async function probeProxyStatus(settings) {
  if (settings.connectionMode === 'direct') {
    return {
      proxyAvailable: false,
      serverKeyConfigured: false,
      accessCodeRequired: false,
      amapConfigured: false,
      defaultModel: settings.model || 'deepseek-chat',
    };
  }
  const base = resolveEndpointUrl(settings);
  try {
    const res = await fetch(`${base}?action=status`, { signal: AbortSignal.timeout(4500) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return {
      proxyAvailable: true,
      serverKeyConfigured: Boolean(data.serverKeyConfigured),
      accessCodeRequired: Boolean(data.accessCodeRequired),
      amapConfigured: Boolean(data.amapConfigured),
      defaultModel: data.defaultModel || 'deepseek-chat',
    };
  } catch {
    return {
      proxyAvailable: false,
      serverKeyConfigured: false,
      accessCodeRequired: false,
      amapConfigured: false,
      defaultModel: settings.model || 'deepseek-chat',
    };
  }
}

export function parseStrictJSON(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('模型返回内容为空');
  }
  let cleaned = rawText.trim();
  // Strip ```json ... ``` fences
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }
  try {
    return JSON.parse(cleaned);
  } catch {
    // Extract outermost JSON object or array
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
    throw new Error('模型返回非合法 JSON 格式，请重试');
  }
}

export async function callLLM({ messages, settings, temperature = 0.8, maxTokens = 1800, expectJson = true }) {
  const endpoint = resolveEndpointUrl(settings);
  const isDirect = settings.connectionMode === 'direct';
  const targetUrl = settings.apiBaseUrl || 'https://api.deepseek.com/chat/completions';

  const headers = {
    'Content-Type': 'application/json',
  };
  if (settings.accessCode && !isDirect) {
    headers['X-Access-Code'] = settings.accessCode;
  }
  // In server-managed mode, apiKey can stay blank so ZERO secrets ever cross the browser!
  if (settings.apiKey && settings.apiKey.trim()) {
    headers['Authorization'] = `Bearer ${settings.apiKey.trim()}`;
  }

  const payload = {
    model: settings.model || 'deepseek-chat',
    messages,
    temperature,
    max_tokens: maxTokens,
  };
  if (!isDirect) {
    payload.targetUrl = targetUrl;
  }

  let res;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(45000),
    });
  } catch (err) {
    if (err.name === 'TimeoutError') {
      throw new Error('请求超时，请检查网络或稍后再试');
    }
    throw new Error('网络或跨域连接被拦截：建议在设置中使用同域安全代理或 Cloudflare Worker');
  }

  const rawBody = await res.text();
  let data = {};
  try {
    data = JSON.parse(rawBody);
  } catch {
    // Keep empty
  }

  if (!res.ok) {
    if (res.status === 401) {
      throw new Error(data.error || '访问口令或 API Key 无效（401），请在「本地与设置」核对');
    }
    if (res.status === 402) {
      throw new Error('DeepSeek 账户余额不足（402），请检查额度');
    }
    if (res.status === 429) {
      throw new Error('请求过于频繁（429），请稍等几秒再试');
    }
    throw new Error(data.error?.message || data.error || `请求失败（HTTP ${res.status}）`);
  }

  const content = data?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('模型未返回有效文本');
  }
  return expectJson ? parseStrictJSON(content) : content;
}

export async function testConnection(settings) {
  const status = await probeProxyStatus(settings);
  if (settings.connectionMode !== 'direct' && !status.proxyAvailable) {
    throw new Error('未能连接到代理网关（当前若为纯 GitHub Pages 静态页，请切换并配置 Cloudflare Worker 地址）');
  }
  if (!status.serverKeyConfigured && !(settings.apiKey || '').trim()) {
    throw new Error('服务端未配置环境变量密钥，且本地也未填写 API Key');
  }
  const reply = await callLLM({
    settings,
    expectJson: false,
    temperature: 0.2,
    maxTokens: 20,
    messages: [
      { role: 'system', content: '你是一个连接测试助手。' },
      { role: 'user', content: '请只回复“连接正常”四个字。' },
    ],
  });
  return { status, reply: reply.trim() };
}
