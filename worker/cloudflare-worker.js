// 语桥 ChatSpark — Cloudflare Worker 单文件安全代理（纯 GitHub Pages 部署方案配套）
// 在 Cloudflare Workers 后台 Secrets 配置: DEEPSEEK_API_KEY, APP_ACCESS_CODE, DEFAULT_MODEL, AMAP_WEB_KEY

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

function parseRssItems(xmlText) {
  const items = [];
  const matches = xmlText.matchAll(/<item>([\s\S]*?)<\/item>/g);
  for (const m of matches) {
    const block = m[1];
    const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/);
    const dateMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
    if (titleMatch) {
      items.push({
        title: titleMatch[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/\s+-\s+[^-]+$/, '').trim(),
        pubDate: dateMatch ? dateMatch[1].trim() : '',
        source: '同城资讯',
      });
    }
    if (items.length >= 6) break;
  }
  return items;
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const action = url.searchParams.get('action') || '';

    if (request.method === 'GET' && action === 'status') {
      return jsonResp({
        proxyAvailable: true,
        serverKeyConfigured: Boolean(env.DEEPSEEK_API_KEY),
        accessCodeRequired: Boolean(env.APP_ACCESS_CODE),
        amapConfigured: Boolean(env.AMAP_WEB_KEY),
        defaultModel: env.DEFAULT_MODEL || 'deepseek-chat',
      });
    }

    if (env.APP_ACCESS_CODE) {
      const provided = request.headers.get('X-Access-Code') || '';
      if (provided !== env.APP_ACCESS_CODE) {
        return jsonResp({ error: '私人访问口令无效或未填写（401）' }, 401);
      }
    }

    if (request.method === 'GET' && action === 'news') {
      const city = (url.searchParams.get('city') || '').trim();
      if (!city) return jsonResp({ items: [] });
      try {
        const q = encodeURIComponent(`${city} 美食 OR 展览 OR 活动 OR 新鲜事`);
        const upstream = await fetch(`https://news.google.com/rss/search?q=${q}&hl=zh-CN&gl=CN&ceid=CN:zh-Hans`);
        const xmlText = await upstream.text();
        return jsonResp({ items: parseRssItems(xmlText) });
      } catch {
        return jsonResp({ items: [] });
      }
    }

    if (request.method === 'GET' && action === 'amap') {
      const amapKey = request.headers.get('X-Amap-Key') || env.AMAP_WEB_KEY;
      if (!amapKey) return jsonResp({ places: [] });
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

    if (request.method !== 'POST') {
      return jsonResp({ error: 'Method not allowed' }, 405);
    }

    const body = await request.json();
    const targetUrl = body.targetUrl || 'https://api.deepseek.com/chat/completions';
    let parsedUrl;
    try {
      parsedUrl = new URL(targetUrl);
    } catch {
      return jsonResp({ error: '无效的目标接口 URL' }, 400);
    }

    if (parsedUrl.protocol !== 'https:' || !ALLOWED_LLM_HOSTS.has(parsedUrl.hostname)) {
      return jsonResp({ error: `目标域名未在安全白名单内: ${parsedUrl.hostname}` }, 403);
    }

    let authHeader = request.headers.get('Authorization') || '';
    if (!authHeader && env.DEEPSEEK_API_KEY && parsedUrl.hostname === 'api.deepseek.com') {
      authHeader = `Bearer ${env.DEEPSEEK_API_KEY}`;
    }
    if (!authHeader) {
      return jsonResp({ error: '未检测到有效 API Key' }, 401);
    }

    const forwardPayload = { ...body };
    delete forwardPayload.targetUrl;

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
  },
};
