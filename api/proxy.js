// 语桥 ChatSpark — Vercel Serverless 零泄露安全代理网关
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

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Access-Code, X-Amap-Key');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const action = req.query?.action || '';

  // Safe capability check — never leaks any secret values
  if (req.method === 'GET' && action === 'status') {
    return res.status(200).json({
      proxyAvailable: true,
      serverKeyConfigured: Boolean(process.env.DEEPSEEK_API_KEY),
      accessCodeRequired: Boolean(process.env.APP_ACCESS_CODE),
      amapConfigured: Boolean(process.env.AMAP_WEB_KEY),
      defaultModel: process.env.DEFAULT_MODEL || 'deepseek-chat',
    });
  }

  // Enforce private access code when configured
  const expectedCode = process.env.APP_ACCESS_CODE;
  if (expectedCode) {
    const providedCode = req.headers['x-access-code'] || '';
    if (providedCode !== expectedCode) {
      return res.status(401).json({ error: '私人访问口令无效或未填写（401）' });
    }
  }

  // Action: Local News RSS
  if (req.method === 'GET' && action === 'news') {
    const city = String(req.query?.city || '').trim();
    if (!city) return res.status(200).json({ items: [] });
    try {
      const q = encodeURIComponent(`${city} 美食 OR 展览 OR 活动 OR 新鲜事`);
      const rssUrl = `https://news.google.com/rss/search?q=${q}&hl=zh-CN&gl=CN&ceid=CN:zh-Hans`;
      const upstream = await fetch(rssUrl, { headers: { 'User-Agent': 'ChatSpark-Bot/2.0' } });
      if (!upstream.ok) return res.status(200).json({ items: [] });
      const xmlText = await upstream.text();
      return res.status(200).json({ items: parseRssItems(xmlText) });
    } catch {
      return res.status(200).json({ items: [] });
    }
  }

  // Action: Optional Amap POI Search
  if (req.method === 'GET' && action === 'amap') {
    const amapKey = req.headers['x-amap-key'] || process.env.AMAP_WEB_KEY;
    if (!amapKey) {
      return res.status(200).json({ places: [], note: '未配置高德 Key，前端将自动使用免 Key 雷达' });
    }
    const lat = req.query?.lat || '';
    const lon = req.query?.lon || '';
    const keywords = req.query?.keywords || '美食|咖啡馆';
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
      return res.status(200).json({ places });
    } catch {
      return res.status(200).json({ places: [] });
    }
  }

  // Action: LLM Relay
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const targetUrl = body.targetUrl || 'https://api.deepseek.com/chat/completions';

  let parsedUrl;
  try {
    parsedUrl = new URL(targetUrl);
  } catch {
    return res.status(400).json({ error: '无效的目标接口 URL' });
  }

  if (parsedUrl.protocol !== 'https:' || !ALLOWED_LLM_HOSTS.has(parsedUrl.hostname)) {
    return res.status(403).json({ error: `目标域名未在安全白名单内: ${parsedUrl.hostname}` });
  }

  // Inject server-side DeepSeek key if client did not provide one
  let authHeader = req.headers['authorization'] || '';
  if (!authHeader && process.env.DEEPSEEK_API_KEY && parsedUrl.hostname === 'api.deepseek.com') {
    authHeader = `Bearer ${process.env.DEEPSEEK_API_KEY}`;
  }
  if (!authHeader) {
    return res.status(401).json({ error: '未检测到有效 API Key（服务端未配置且请求未携带）' });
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
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(upstream.status).send(text);
  } catch (err) {
    return res.status(502).json({ error: `上游模型服务连接失败: ${err.message}` });
  }
};
