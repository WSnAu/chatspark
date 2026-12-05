// 语桥 ChatSpark — Cloudflare Workers 一站式部署与零泄露安全代理
// 在 Cloudflare Workers 控制台 Settings -> Variables and Secrets 配置:
// DEEPSEEK_API_KEY (Secret), APP_ACCESS_CODE (Secret), DEFAULT_MODEL (Text), AMAP_WEB_KEY (可选 Secret)

const ALLOWED_LLM_HOSTS = new Set([
  'api.deepseek.com',
  'api.siliconflow.cn',
  'dashscope.aliyuncs.com',
  'openrouter.ai',
  'api.openai.com',
  'generativelanguage.googleapis.com',
  'api.moonshot.cn',
  'open.bigmodel.cn',
]);

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Access-Code, X-Amap-Key',
};

function jsonResp(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS },
  });
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function parseRssItems(xmlText) {
  const items = [];
  const matches = xmlText.matchAll(/<item>([\s\S]*?)<\/item>/g);
  for (const m of matches) {
    const block = m[1];
    const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/);
    const dateMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
    const sourceMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/);
    if (titleMatch) {
      items.push({
        title: decodeXmlEntities(titleMatch[1]).replace(/\s+-\s+[^-]+$/, ''),
        pubDate: dateMatch ? dateMatch[1].trim() : '',
        source: sourceMatch ? decodeXmlEntities(sourceMatch[1]) : '同城资讯',
      });
    }
    if (items.length >= 6) break;
  }
  return items;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Serve static PWA assets when Workers Static Assets binding is present
    if (env.ASSETS && !url.pathname.startsWith('/api/proxy')) {
      return env.ASSETS.fetch(request);
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const action = url.searchParams.get('action') || '';

    // Safe capability check — never leaks any secret values
    if (request.method === 'GET' && action === 'status') {
      return jsonResp({
        proxyAvailable: true,
        serverKeyConfigured: Boolean(env.DEEPSEEK_API_KEY),
        accessCodeRequired: Boolean(env.APP_ACCESS_CODE),
        amapConfigured: Boolean(env.AMAP_WEB_KEY),
        defaultModel: env.DEFAULT_MODEL || 'deepseek-chat',
      });
    }

    // Enforce private access code when configured
    if (env.APP_ACCESS_CODE) {
      const provided = request.headers.get('X-Access-Code') || '';
      if (provided !== env.APP_ACCESS_CODE) {
        return jsonResp({ error: '私人访问口令无效或未填写（401）' }, 401);
      }
    }

    // Action: Local News RSS
    if (request.method === 'GET' && action === 'news') {
      const city = String(url.searchParams.get('city') || '').trim();
      if (!city) return jsonResp({ items: [] });
      try {
        const q = encodeURIComponent(`${city} 美食 OR 展览 OR 活动 OR 新鲜事`);
        const upstream = await fetch(`https://news.google.com/rss/search?q=${q}&hl=zh-CN&gl=CN&ceid=CN:zh-Hans`, {
          headers: { 'User-Agent': 'ChatSpark-Bot/2.0' },
        });
        if (!upstream.ok) return jsonResp({ items: [] });
        const xmlText = await upstream.text();
        return jsonResp({ items: parseRssItems(xmlText) });
      } catch {
        return jsonResp({ items: [] });
      }
    }

    // Action: Optional Amap POI Search
    if (request.method === 'GET' && action === 'amap') {
      const amapKey = request.headers.get('X-Amap-Key') || env.AMAP_WEB_KEY;
      if (!amapKey) {
        return jsonResp({ places: [], note: '未配置高德 Key，前端将自动使用免 Key 雷达' });
      }
      const lat = url.searchParams.get('lat') || '';
      const lon = url.searchParams.get('lon') || '';
      const keywords = url.searchParams.get('keywords') || '美食|咖啡馆';
      try {
        const amapUrl = `https://restapi.amap.com/v3/place/around?key=${encodeURIComponent(
          amapKey
        )}&location=${encodeURIComponent(`${lon},${lat}`)}&keywords=${encodeURIComponent(
          keywords
        )}&radius=4000&offset=12&extensions=base`;
        const upstream = await fetch(amapUrl);
        const data = await upstream.json();
        const places = (data.pois || []).map((p) => ({
          name: p.name,
          category: (p.type || '').split(';')[1] || '精选去处',
          address: p.address || '',
        }));
        return jsonResp({ places });
      } catch {
        return jsonResp({ places: [] });
      }
    }

    // Action: LLM Relay
    if (request.method !== 'POST') {
      return jsonResp({ error: 'Method not allowed' }, 405);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResp({ error: '请求体 JSON 格式无效' }, 400);
    }

    const targetUrl = (body && body.targetUrl) || 'https://api.deepseek.com/chat/completions';
    let parsedUrl;
    try {
      parsedUrl = new URL(targetUrl);
    } catch {
      return jsonResp({ error: '无效的目标接口 URL' }, 400);
    }

    if (parsedUrl.protocol !== 'https:' || !ALLOWED_LLM_HOSTS.has(parsedUrl.hostname)) {
      return jsonResp({ error: `目标域名未在安全白名单内: ${parsedUrl.hostname}` }, 403);
    }

    // Inject server-side DeepSeek key if client did not provide one
    let authHeader = request.headers.get('Authorization') || '';
    if (!authHeader && env.DEEPSEEK_API_KEY && parsedUrl.hostname === 'api.deepseek.com') {
      authHeader = `Bearer ${env.DEEPSEEK_API_KEY}`;
    }
    if (!authHeader) {
      return jsonResp({ error: '未检测到有效 API Key（服务端未配置且请求未携带）' }, 401);
    }

    const forwardPayload = { ...body };
    delete forwardPayload.targetUrl;

    try {
      const upstream = await fetch(parsedUrl.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: authHeader,
        },
        body: JSON.stringify(forwardPayload),
      });
      const text = await upstream.text();
      return new Response(text, {
        status: upstream.status,
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS },
      });
    } catch (err) {
      return jsonResp({ error: `上游模型服务连接失败: ${err.message}` }, 502);
    }
  },
};
