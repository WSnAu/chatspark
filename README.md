# 语桥 · 私人聊天手账

100% 运行在 **GitHub Pages** 上的纯前端相亲日常话题手账 PWA，无任何第三方后端或中转服务器。

## 核心设计

1. **零第三方托管，GitHub 直连主屏幕**
   - 推送至 `main` 分支后由 GitHub Actions 自动部署到 GitHub Pages（`https://wsnau.github.io/chatspark/`）。
   - 用 iPhone Safari 打开链接，点击「分享 → 添加到主屏幕」即可全屏使用。
2. **手机本地填 Key 直连**
   - 所有 API Key（默认支持 DeepSeek，同时支持 OpenRouter、硅基流动、阿里云百炼、Gemini 等接口）仅输入并保存在你手机本地浏览器的 `localStorage` 中，绝不上传仓库。
   - **关于浏览器直连跨域（CORS）的提示**：纯前端无中转时，部分大模型官方接口如果未开放浏览器跨域策略可能会被 Safari 拦截；设置页「测试本机直连」会明确给出诊断提示，若遇到拦截可切换至支持 CORS 的兼容网关或中转接口。
3. **抖音本地热点驱动**
   - GitHub Actions 每 3 小时自动抓取抖音热榜并按城市（默认优先**江西赣州**）归类输出到 `data/douyin-hot.json`；
   - 同城页面支持直接打开抖音查看实时本地热点，并可 1 秒粘贴刚刷到的同城视频文案，自动融入今日微信开场。
4. **温润纸墨手账风**
   - 素宣纸底色与松烟墨衬线排版，去除多余装饰元素与模板感，支持跟随系统深浅色切换与 JSON 本机导出备份。

## 本地预览（可选）

```bash
python .code/dev_server.py
```

运行冒烟测试：

```bash
python .code/verify_smoke.py
```
