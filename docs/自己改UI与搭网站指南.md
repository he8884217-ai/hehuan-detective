# 自己改「侦探所」UI & 从零搭一个类似小网站 —— 新手指南

> 给合欢歡的实操手册。建议边看边做，每一步都先备份、再动手、再刷新看效果。

---

## 一、先认清你手里这个项目

项目位置：`C:\Users\ZhuanZ1\Downloads\hehuan-detective`
本地网址：`http://127.0.0.1:4180/`（需要后台的 `server.mjs` 在运行）

### 文件地图（改 UI 只需要看前三个）

| 文件 | 管什么 | 你什么时候会动它 |
|---|---|---|
| `public/index.html` | 页面骨架与固定文案：首页、搜索框、示例按钮、加载页、各视图容器 | 换首页文字、加按钮、改示例公司 |
| `public/styles.css` | 所有颜色、字号、间距、圆角、动画（约 900 行） | 改配色、改动画、改布局 |
| `public/app.js` | 页面逻辑：搜索结果、初查/复查/复核、结案总结都是它渲染的 | 改动态文案、加新交互、改流程 |
| `server.mjs` | 本机服务器：静态文件 + 接口（/api/search、/api/lookup、/api/second…） | 加后端接口、改端口 |
| `ai.mjs` | AI 设置读取 + 提示词 + 调模型 | 换模型、改提示词 |
| `research.mjs` | 搜索、抓取、字段解析、风险信号 | 改搜索来源、改字段识别 |
| `background.mjs` / `first-level.mjs` / `second-level.mjs` / `jobcopy.mjs` | 初查、复查、招聘文案的判定与文案 | 改规则/改判定文案 |
| `public/assets/avatars/` | 四张圆头像：`master.jpg` `gemini.jpg` `glm.jpg` `dsh.jpg` | 换头像（同名覆盖即可） |
| `public/assets/stickers/` | 像素贴纸：`heart` `star` `note` `cat` | 换表情包（同名覆盖即可） |
| `.data/ai-settings.json` | 你保存的 AI Key（**不要发给别人、不要截图**） | 只在设置页改 |
| `backups/` | 完整备份 zip，可回滚 | 改坏了用它恢复 |
| `scripts/e2e-*.mjs`、`tests/` | 自动测试，改完可跑一下确认没改坏 | 改逻辑后 |

**一句话原则**：想改“长什么样、写什么字” → HTML/CSS/JS 的字符串；想改“怎么判断、查什么” → 后端的 .mjs。先别碰 .mjs。

---

## 二、怎么把它跑起来

### 现在（最简单）
直接让 Detective 预览服务开着：地址 `http://127.0.0.1:4180/`。DSH 关掉，服务就停。

### 自己独立跑（脱离 DSH）
1. 安装 Node.js LTS：https://nodejs.org/zh-cn （一路下一步）。
2. 打开 PowerShell，进入项目：
   ```powershell
   cd C:\Users\ZhuanZ1\Downloads\hehuan-detective
   node server.mjs
   ```
3. 浏览器打开 `http://127.0.0.1:4180/`。看到“合欢歡の侦探所 已启动”就是成功。窗口别关，Ctrl+C 停止。

> 也可以 `npm start`（package.json 里已写好 `node server.mjs`）。

---

## 三、自己优化 UI 的最短路径（推荐按这个顺序）

### 第 1 步：先备份（每次大改前）
已有 `backups/` 里的 zip。自己再备份一份更安心：
```powershell
Copy-Item public "public-backup-$(Get-Date -Format yyyyMMdd-HHmm)"
```
要回滚：把备份的 `public` 覆盖回来，或解压 `backups/` 里的 zip 覆盖项目。
（改坏了别慌，旧文件还在。）

### 第 2 步：用浏览器“所见即所得”试颜色（不改代码）
1. 页面按 `F12` 打开开发者工具。
2. 点左上角“选择元素”箭头，点你想改的地方（比如按钮）。
3. 右侧 Styles 里改 `background`、`color`、`font-size`……页面立刻变。
4. 满意后，把改好的值写进 `public/styles.css` 对应规则里。
> F12 里的修改是临时的，刷新就没了；写进 CSS 才永久生效。
> 改完刷新页面如果没变化：`Ctrl+F5` 强制刷新（CSS 有 5 分钟缓存）。

### 第 3 步：改配色（最大气的改动）
- `public/styles.css` 最顶部 `:root` 里是一组变量：
  `--paper`（页面底色）、`--card`（卡片底色）、`--ink`（正文色）、`--gold`、`--green`、`--red`……
  改这几个就能整体换肤。
- 注意：主题里还有很多直接写死的粉色（如 `#e05a92`、`#d15880`、`#f6d9e3`）。要整体换色，用编辑器“查找替换”批量换，比如把所有 `#e05a92` 换成新的主色。
- 推荐：一次只换 1 个主色 + 1 个底色，先看协调不协调，再慢慢加。

### 第 4 步：改文案
- 首页固定文字、示例、小抄：`public/index.html`（直接在文件里搜原文，比如“合欢歡”）。
- 各流程里的动态文案：`public/app.js`（搜“待核对”“初查”“复查”等关键字）。
- 判定结论文案：`first-level.mjs`、`second-level.mjs`。
- 改文案不会影响判定逻辑；但搜的时候注意别把代码变量名改了。
- **原则：一句一句改**，改完刷新看效果。

### 第 5 步：换头像 / 贴纸
- 头像：把你想要的图裁成正方形，导出 jpg，命名为 `master.jpg`（合欢歡）、`gemini.jpg`、`glm.jpg`、`dsh.jpg`，覆盖 `public/assets/avatars/` 里同名文件。页面自动变圆。
- 贴纸：覆盖 `public/assets/stickers/` 里的 `heart.svg` / `star.svg` / `note.svg` / `cat.svg`；换成 png 的话记得把引用也改（`index.html` 和 `app.js` 里搜 `assets/stickers/`）。

### 第 6 步：加一点动效（参考你之前发的按钮手感）
`public/styles.css` 末尾已经有：按压回弹 `.primary-btn:active { transform: scale(.94) }`、悬停浮起 `.candidate-card:hover`、依次出场 `@keyframes rise-in`。
想再加：
- 让某个元素动 → 复制 `@keyframes rise-in` 的写法，然后给元素加 `animation: rise-in .4s ease both;`。
- 不要一次加十个，容易乱；一个页面 1–2 个动效最舒服。

### 第 7 步：用 AI 帮你改的正确姿势
可以直接让我改，也可以把需求写成这样的提示词：
> “只改 `public/styles.css` 和 `public/index.html`：把首页主按钮从粉色改成奶茶色，其它不要动。先备份，改完告诉我改了哪些地方、怎么验证。”

要点：
1. **一次只改一件小事**（一次改 5 处，出问题难定位）。
2. **说清楚改哪个文件、动什么、不动什么**。
3. 要求“先备份 / 改完跑测试 / 给我截图”。
4. 改完自己 `Ctrl+F5` 刷新看一眼，再点一遍主流程。

### 第 8 步：改完自检
- 刷新页面 → 看效果；
- 按 F12 → Console 看有没有红字报错；
- 点一遍：首页 → 搜京东 → 初查 → 复查 → 复核 → 结案总结；
- 有 `tests/` 的话跑：`node --test tests/*.test.mjs`（应该 56 项全过）。

---

## 四、从零做一个“类似的小网址”要几步？

### 先想清楚：你的网站需要后端吗？
| 类型 | 例子 | 需要服务器吗 |
|---|---|---|
| 纯展示：介绍页、简历、作品集、工具计算器 | 个人主页 | 不需要，纯 HTML/CSS/JS 即可 |
| 要调 AI / 不能把 API Key 放到前端的 | 侦探所这种 | 需要（Node / 云函数） |
| 要爬取搜索页面的 | 侦探所这种 | 需要（浏览器有跨域限制，前端直接抓会被拦） |

**侦探所属于第三种**：所以它有 `server.mjs`。

### 学习路线（最少够用版）
1. **HTML**：标签、结构、文字、图片、表单。约 3 天。
2. **CSS**：选择器、盒模型、flex/grid、颜色变量、@media 响应式、animation。约 5–7 天。
3. **JavaScript**：变量、函数、数组、对象、事件、fetch 请求接口、DOM 增删改。约 1–2 周。
4. **Node.js 基础**：起一个 http 服务、读文件、调外部 API。约 2–3 天。
5. **部署**：把项目放到云上，拿到公网地址。1 天。

资源建议：MDN 官方教程（中文）、freeCodeCamp 中文、B 站实战课。**不要先看一堆理论**——直接复制这个项目，改出一个自己的版本，学得最快。

### 最快路径：直接拿侦探所当模板
1. 整个文件夹复制一份，改名 `my-site`。
2. 按上面第三节的方法换配色、换文案、删掉不需要的关卡。
3. 换掉 `ai.mjs` 里的提示词和 `research.mjs` 的查询内容，变成别的主题（比如查电影、查租车、查二手手机）。
4. 这样你已经有 80% 的骨架：搜索、加载、结果、本地保存、AI 设置页、导出导入。

### 具体 8 步 Roadmap
| 步骤 | 做什么 | 做完的标准 |
|---|---|---|
| 1 | 装 Node.js + VS Code，建空文件夹放一个 `index.html` | 浏览器能打开、看到标题 |
| 2 | 写首页 HTML + CSS（先不改颜色，先摆布局） | 有标题、输入框、按钮 |
| 3 | 写 JS：点按钮读出输入框内容、显示在页面 | 不刷新页面能出结果 |
| 4 | 写 `server.mjs`：静态文件 + 一个 `/api/hello` 接口 | `fetch('/api/hello')` 能拿到 JSON |
| 5 | 接第一个 AI 接口（Key 放服务端 .env / 设置页） | 页面能显示 AI 返回的一句话 |
| 6 | 用 localStorage 存历史记录 + 导出/导入 JSON | 刷新不丢记录 |
| 7 | 部署到云（见下一节），拿到 `https://xxx.onrender.com` | 手机 4G 能打开 |
| 8 | 手机浏览器“添加到主屏幕”+ 小改迭代 | 像 App 一样从桌面打开 |

---

## 五、让手机、电脑都能用，并且关机后也能访问（固定网址）

### 关键事实
- 手机和电脑都可以开同一个网址（页面是响应式的，手机自动变窄排版）。
- 只要服务在**你自己的电脑**上，电脑关机/休眠就会断。
- 想“电脑关机手机也能用”：必须把服务放到**云托管**（别人 24 小时开着的机器）上。

### 三个档位（按省事排序）
**方案 A：Node 云托管（最省事，基本不用改代码）**
- 平台：Render（免费 web service）、Zeabur、Railway、Fly.io 等。
- 步骤（以 Render 为例）：
  1. 注册 Render，登录；把项目代码放到 GitHub（或 Render 支持直接上传）。
  2. 新建 **Web Service** → 选仓库。
  3. Build Command 留空；Start Command：`npm start`。
  4. 环境变量加：`HOST=0.0.0.0`（必加！）、`AI_API_KEY`、`AI_BASE_URL=https://api.deepseek.com`、`AI_MODEL=deepseek-flash`。
  5. Deploy → 拿到 `https://xxx.onrender.com` → 手机和电脑都能开。
  6. 注意：免费档空闲会休眠，首次打开要等 30 秒左右；商用或高频建议付费最低档。
- 这个项目的 `server.mjs` 已经支持 `PORT`、`HOST` 环境变量，AI 也支持环境变量，所以基本即插即用。

**方案 B：Serverless（Vercel / Cloudflare）**
- 更省资源，但需要把 `server.mjs` 改写成一个函数入口，且本地文件缓存/设置文件要改存 KV 或环境变量；比方案 A 多一步改造。如果只是自己用，不必要。

**方案 C：自己的 VPS（阿里云/腾讯云轻量）**
- 买一台最便宜的小机器，装 Node，用 `pm2` 或 `systemd` 常驻，Nginx 反代 + 域名 + HTTPS。
- 优点：最稳、国内访问快；缺点：要花钱、要配服务器；如果用中国大陆服务器 + 自定义域名，需要 ICP 备案。

**手机端体验**：同一网址在手机浏览器打开后，选择“添加到主屏幕”，就会以独立窗口打开，像 App。真做原生 APK 需要 Android SDK + 打包工具，成本高、不推荐先做。

### 上线前必须注意
- **API Key 永远不要放进前端 HTML/JS**，只放服务端 `.data/ai-settings.json` 或云平台环境变量。
- 公网网址一旦公开，任何人打开都能用你的 Key 额度——加访问口令或限流（后续我可以加）。
- `.data/ai-settings.json` 是本机文件，部署到云后建议改用平台环境变量；否则重新部署会丢。
- 免费托管有冷启动和额度限制；搜索源（360/百度/头条）本身可能限频，公网多人用更明显。

---

## 六、立刻可以练手的 10 分钟三连（从最小改动开始）

1. **换首页小抄**：在 `public/index.html` 搜“侦探小抄”，改成你想说的话 → Ctrl+F5 看效果。
2. **换主按钮颜色**：在 `public/styles.css` 搜 `linear-gradient(135deg, #f27ba3, #e05a92)`，改成两个你喜欢的颜色 → 刷新。
3. **换一个示例公司**：`public/index.html` 搜“京东”，改成别的公司名 + 全称 → 刷新点一下。

做完这三件，你就已经能独立改 UI 了。改坏了：从 `backups/` 解压覆盖，或找我回滚。

---

## 七、常见坑

- **改了没变化**：`Ctrl+F5`；确认改的是 `public/` 下的文件（不是根目录备份）；确认服务在跑。
- **页面白屏**：F12 → Console 看红字，多半是 JS 语法错误（少了一个引号/括号）。回滚或把报错发我。
- **改了 CSS 但手机端乱**：检查 `@media (max-width: 860px/460px)` 断点里的规则。
- **找不到文案在哪**：全局搜索原文；可能藏在 `app.js` 的模板字符串里。
- **别把 `.data/ai-settings.json` 和 `backups/` 发给别人**（里面可能有 Key 历史/本机路径）。
- **改动前备份**，尤其是 `.mjs` 逻辑文件；UI 文件错了刷新就能看出来，逻辑文件错了可能静默算错。

---

*本指南对应项目：合欢歡の侦探所（2026-12-21）。需要我实际带你改某一步，直接说“帮我改 XX”。*
