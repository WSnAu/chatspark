# 语桥 ChatSpark

面向 **iPhone 全屏 PWA** 的相亲日常聊天话题推荐与交互式延伸军师，可零成本托管在 GitHub 上使用。

## 核心特性

1. **Apple Design Skill 原生质感 UI**：严格遵循 Apple Human Interface Guidelines 与 Liquid Glass 视觉层级（SF Pro / 苹方字体阶梯、自动浅色/深色模式、灵动岛与底部安全区 `env(safe-area-inset-*)` 适配、全交互控件 `44×44` 点击热区）。
2. **地区实时雷达 + 跨地域通用双引擎**：
   - 🌤️ 自动捕获所在城市**气温骤变、降雨概率与周末晴雨信号**（基于免 Key 的 Open-Meteo 中国气象局模型）。
   - 🍜 检索周边**真实餐厅、咖啡馆、展馆**（OpenStreetMap Overpass 免 Key + 可选高德地图增强），严格执行“零编造”铁律。
   - 📰 抓取**同城新鲜事**，并可在首页一键切换 **「智能混合 / 聚焦本地 / 跨地域通用」**，绝不局限于本地。
3. **交互式话题延伸树**：预判对方「积极接茬 / 简短敷衍救场 / 反问“你呢”」3 条反应分支，支持随时填入她的真实回复继续向下生长下一层思路，附带高点收尾与顺势约见面契机。
4. **对象档案与记忆钩子池**：记录她的 5 阶段推进状态、饮食偏好与忌口、绝对雷区、待回访细节，支持「聊后 30 秒复盘」自动抽取记忆点。
5. **DeepSeek API 零泄露架构**：真实密钥只存在你自己的 Vercel / Cloudflare 服务端加密环境变量（或本地被忽略的 `.env.local`）中，配合私人访问口令 `APP_ACCESS_CODE` 防盗刷，**GitHub 仓库与网页代码 100% 不含任何密钥**。

---

## 开源设计致谢

本项目在产品逻辑与交互上充分借鉴了 GitHub 优秀开源社区实践：
- [tomwong001/qingsheng-skill](https://github.com/tomwong001/qingsheng-skill)：分阶段推进、生活切片反查户口、零编造原则
- [monicahq/monica](https://github.com/monicahq/monica) & [naiba/bonds](https://github.com/naiba/bonds)：Personal CRM 关系档案与待回访记忆模型
- [HrStamm/DatingAssistant](https://github.com/HrStamm/DatingAssistant) & [heyjishh/DMAssistant](https://github.com/heyjishh/DMAssistant)：多语感切换与红绿灯风险提示
- [Kripu77/prompt-map](https://github.com/Kripu77/prompt-map)：可点击递归延伸的话题导图交互
- [dickwu/apple-design-skill](https://github.com/dickwu/apple-design-skill) & [aronsommer/pwa-template](https://github.com/aronsommer/pwa-template)：iOS 全屏 PWA 与 Apple HIG 设计规范

---

## 零泄露上线部署指南

### 方案一：Cloudflare Pages 一站式部署（推荐，免风控）

项目已内置 `functions/api/proxy.js` 与 `_headers`，导入 GitHub 仓库即可同时托管静态 PWA 与 `/api/proxy` 安全代理：

1. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com) → **Workers & Pages → Create → Pages → Connect to Git** → 选择你的仓库。
2. 构建设置保持全空（Framework preset：`None`，Build command：留空，Build output directory：`/` 或留空）。
3. 展开 **Environment variables (advanced)** 添加环境变量：
   - `DEEPSEEK_API_KEY`：你的 DeepSeek 密钥（`sk-...`）
   - `APP_ACCESS_CODE`：设置一个只有你自己知道的访问口令（强烈推荐，防止他人刷额度）
   - `DEFAULT_MODEL`：`deepseek-chat`
   - `AMAP_WEB_KEY`：（选填）高德 Web 服务 Key
4. 点击 **Save and Deploy**，部署完成后即可获得 `https://xxx.pages.dev` 专属 HTTPS 网址。

### 方案二：Vercel + GitHub 部署

1. 在 GitHub 创建一个新仓库，将本项目推送到 `main` 分支（`.gitignore` 已屏蔽 `.env.local`）。
2. 登录 [Vercel](https://vercel.com) → **Add New Project** → 导入你的仓库。
3. 在 Vercel 项目的 **Settings → Environment Variables** 中添加上述相同环境变量（`DEEPSEEK_API_KEY`、`APP_ACCESS_CODE`、`DEFAULT_MODEL`、`AMAP_WEB_KEY`）。
4. 点击 **Deploy**，几秒钟后获得专属 HTTPS 网址。

> 若仅使用 **GitHub Pages**（可通过仓库 `.github/workflows/deploy-pages.yml` 手动触发部署），可将 `worker/cloudflare-worker.js` 部署到免费的 Cloudflare Workers 并配置上述 Secrets，再在手机端「本地雷达 → 连接模式」选择 Cloudflare Worker 即可。

---

## iPhone 安装到主屏幕步骤

1. 用 iPhone **Safari** 打开你的线上网址。
2. 点击底部工具栏中央的 **「分享」按钮**。
3. 向下滑动选择 **「添加到主屏幕」**，确认名称为「语桥」并点击添加。
4. 回到桌面打开「语桥」图标，进入底部 **「本地雷达」** 标签页输入你设置的 `APP_ACCESS_CODE`，点击 **「测试安全连接」** 即可随时随地使用！

---

## 本地电脑调试（可选）

复制 `.env.example` 为 `.env.local` 并填入你的 `DEEPSEEK_API_KEY` 与 `APP_ACCESS_CODE`，然后运行：

```bash
python .code/dev_server.py
```

终端会打印电脑地址与局域网手机地址，同一 Wi-Fi 下 iPhone Safari 也可直接预览。
