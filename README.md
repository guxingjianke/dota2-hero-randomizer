# 英雄命运轮盘 · Dota 2 随机英雄

一个纯前端的 Dota 2 小工具：主界面展示全部 **128 位英雄**的在线头像，点击按钮即可随机抽取一位，并查看它的主属性、定位、难度与基础属性。

在线访问：<https://guxingjianke.github.io/dota2-hero-randomizer/>

## 功能

- **全英雄图鉴**：128 位英雄头像与中英文名，按官方界面的属性分组排列——力量 → 敏捷 → 智力 → 全才，组内保持官方英雄列表顺序；点击任意头像可直接选定。
- **随机抽取**：金色按钮或按空格，约 2 秒轮盘滚动后揭晓，带闪光与粒子效果，选中头像会在图鉴中高亮。
- **本轮不重复**：仅统计随机抽取，128 位全部抽完前不会重复；抽完自动开启新一轮，也可随时手动重置。
- **无限 Ban 位**：每张英雄卡片左上角的 ⊘ 按钮可把不想抽到的英雄加入 ban 位，数量不限（0～128 位都行）。被 ban 的英雄会压暗并盖上 BANNED 印章，不参与随机抽取与轮盘预览，也不能被选定；图鉴上方的「BAN 位」面板会列出全部被 ban 的英雄，点小头像即可单个解除，也可一键「全部解 ban」。ban 位保存在浏览器本地，刷新后依然保留。
- **英雄详情**：中文名 / 英文名、主属性、攻击类型、官方难度（1–3 星）、定位标签，以及力量 / 敏捷 / 智力 / 移速 / 射程。
- **搜索与筛选**：支持中文名、英文名、常见俗称（如 `pa`、`冰女`、`jugg`）、定位（如 `辅助`）、属性（如 `全才`）；可按力量 / 敏捷 / 智力 / 全才筛选。
- **响应式**：桌面端左侧面板吸顶；手机端展示两列大图，下滑到图鉴深处时出现底部悬浮抽取按钮，回到面板区域自动收起。
- **稳定的图片加载**：头像来自 Steam 官方 CDN，主源失败时依次回退到 Akamai 与旧版 Steam CDN；全部失败时（如完全离线）仍可抽取与浏览，卡片会以属性底色和名字占位，不出现破图。
- **细节**：支持 `prefers-reduced-motion`（减少动态效果时直接揭晓）、键盘操作、`aria-live` 结果播报；省流模式下不后台预载全部头像。

## 使用

直接双击打开 `index.html` 即可（英雄头像是线上图片，需要联网）。

如果想通过本地服务器访问：

```bash
cd dota2-hero-randomizer
python -m http.server 8000
# 打开 http://127.0.0.1:8000
```

### 快捷键

| 按键 | 作用 |
| --- | --- |
| `空格` | 随机抽取（焦点在输入框时正常输入；焦点在其他按钮上时触发该按钮） |
| `B` | 将当前选中的英雄加入 / 移出 ban 位 |
| `/` | 聚焦搜索框 |
| `Esc` | 清空搜索；搜索框为空时退出搜索 |

## 部署（GitHub Pages）

站点通过 `gh-pages` 分支发布（内容与 `main` 保持一致），由 GitHub Pages 直接托管仓库根目录。

改完代码后，把 `main` 和 `gh-pages` 一起推送即可自动重新发布：

```bash
git push origin main
git push origin main:gh-pages
```

## 文件结构

```text
dota2-hero-randomizer/
├─ index.html                 页面结构
├─ assets/
│  ├─ css/style.css           主题、布局、动画与响应式
│  └─ js/
│     ├─ heroes.js            128 位英雄数据（自动生成）
│     └─ app.js               抽取、筛选、搜索、降级等交互逻辑
├─ tools/build_heroes.py      英雄数据生成脚本
└─ README.md
```

## 数据说明与更新

英雄数据截至 **2026-12-31**，共 128 位（包含百戏大王、凯、贝格至友、朗戈等新英雄）。

- 中文名、官方英文名、主属性、难度：Dota 2 官网中文英雄列表  
  `https://www.dota2.com/datafeed/herolist?language=schinese`
- 头像文件名、攻击类型、定位、基础属性：OpenDota 维护的 `dotaconstants`  
  `https://github.com/odota/dotaconstants`
- 头像：`https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/<文件名>`
- 排列顺序：在 `tools/build_heroes.py` 中按 力量 → 敏捷 → 智力 → 全才 分组，组内沿用官网 herolist 的先后顺序

有新英雄或版本改动后，在项目目录运行以下命令即可重新生成 `assets/js/heroes.js`（需要 Python 3.9+ 与网络）：

```bash
python tools/build_heroes.py
```

也可以先下载两份 JSON 再离线生成：

```bash
python tools/build_heroes.py --zh-json herolist.json --raw-json heroes.json
```

常见中文俗称与搜索缩写维护在 `tools/build_heroes.py` 的 `SEARCH_ALIASES` 中，只影响搜索，不影响界面展示。

## 自定义

- 主题色、圆角、字体、布局断点：`assets/css/style.css` 顶部的 `:root` 变量与各媒体查询。
- 抽取节奏：`assets/js/app.js` 中的 `ROLL_DELAYS`（默认约 1.96 秒）。
- 属性配色：`assets/js/app.js` 的 `ATTRS` 与 `assets/css/style.css` 中的 `--attr-*` 变量。

## 声明

非官方粉丝作品，与 Valve Corporation 无关联。Dota 2 英雄头像与相关数据版权归 Valve Corporation 所有。
