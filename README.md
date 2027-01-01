# 卡门线突围 Karman Breach — 免费在线纵版弹幕射击游戏

> **卡门线突围（Karman Breach）** 是一款开源、免费、无需下载的纵版弹幕射击游戏（STG / Shoot 'em up）。玩家驾驶战机从地表起飞，一路突破荒漠、雨林、基地、海洋、极地、火山、都市、近地轨道直至深空，在 15 分钟以上的长局多幕战斗中构筑强化流派、躲避高密度弹幕并击败 9 大关卡首领。支持桌面键盘与手机触屏，打开浏览器即可开始，并支持 PWA 离线游玩。

[![立即在线试玩](https://img.shields.io/badge/在线试玩-免费开玩-4ff3ff?style=for-the-badge)](https://peteliao.github.io/karman-breach/)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)
![Phaser](https://img.shields.io/badge/Phaser-4.3-0088CC?logo=phaser&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-7-646CFF?logo=vite&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-离线可玩-0EA5E9)
![License](https://img.shields.io/badge/License-GPL--3.0-blue)

![卡门线突围 游戏预览：穿越大气层，冲破最后一道防线](public/share-og.png)

**在线试玩地址：** <https://peteliao.github.io/karman-breach/> · **开源协议：** [GNU GPL-3.0](LICENSE) · **运行平台：** 桌面浏览器、iOS、Android

---

## 目录

- [在线试玩](#在线试玩)
- [游戏概览](#游戏概览)
- [核心玩法与系统设计](#核心玩法与系统设计)
- [操作指南](#操作指南)
- [九大关卡与首领](#九大关卡与首领)
- [技术架构](#技术架构)
- [本地运行与构建](#本地运行与构建)
- [部署与分享配置](#部署与分享配置)
- [常见问题](#常见问题)
- [参与贡献](#参与贡献)
- [协议与版权](#协议与版权)

---

## 在线试玩

无需注册、无需安装，点击即可进入游戏：

**<https://peteliao.github.io/karman-breach/>**

进入官网后点击「进入游戏」按钮即可起飞；官网同时提供一键分享图标，可生成带预览图的分享链接并跳转到 X、微博、微信、QQ、Telegram、Facebook 等平台。直接使用带 `?play=1` 的链接可以跳过官网进入游戏标题页。

推荐环境：Chrome、Edge、Firefox、Safari 等现代浏览器；手机端建议使用竖屏全屏游玩。首次访问后资源会被缓存，断网状态下依然可以继续战斗。

---

## 游戏概览

| 项目 | 说明 |
| --- | --- |
| 中文名 / 英文名 | 卡门线突围 / Karman Breach |
| 游戏类型 | 纵版弹幕射击、街机清版射击（Vertical Scrolling Shoot 'em up / STG） |
| 游玩方式 | 浏览器直接运行，免费，无广告、无内购 |
| 目标时长 | 15 分钟、20 分钟、25 分钟、无限延战四种预设 |
| 关卡数量 | 9 个战场，每关独立环境、波次与首领 |
| 关卡结构 | 每 3 分钟为一幕，侦察 → 战术混战 → 精英与天气暴走 → 中 Boss |
| 成长系统 | 18 张可叠加强化卡（普通 / 稀有 / 史诗）+ 武器觉醒 MK-I ~ MK-III |
| 智能辅助 | AI 动态难度导演、AI 镜像副驾、AI 主动托管芯片、EVO 敌军同步进化、LOCK_ON 反挂机点名 |
| 续战机制 | 本地检查点（幕开始 / 决战前），阵亡可从检查点重启 |
| 适配范围 | 桌面键盘与手机触屏，竖屏 540 × 960 逻辑分辨率自适应 |
| 离线能力 | PWA Service Worker 预缓存，断网可玩，版本更新需玩家确认 |
| 技术栈 | Phaser 4、TypeScript、Vite、vite-plugin-pwa |
| 美术与音频 | 程序化生成为底 + 维护者高清素材包（v1.8 起内置，缺失自动回退程序化贴图） |
| 开源协议 | GNU General Public License v3.0 |

**一句话定位：** 面向喜欢弹幕射击、街机闯关与长局构筑的玩家，卡门线突围把「高密度弹幕」与「可被读取、可被应对的公平节奏」结合起来，让一局 15 分钟以上的战斗既有压力，也有持续成长的空间。

---

## 核心玩法与系统设计

### 长局多幕与无限延战

游戏取消短关设计，单关保底 15 分钟起步。玩家可在标题页选择 15 / 20 / 25 分钟或无限延战，目标时长决定关卡保底幕数（分别对应 5 / 7 / 9 幕及无限延长）。每幕固定 3 分钟，按侦察铺垫、战术混战、精英压制与天气暴走、中 Boss 的顺序推进；在达成目标幕数后，玩家可选择直接迎战终极首领，或继续深潜进入延战幕（OVERTIME），延战每幕额外增加 0.5× 积分倍率并出现黑曜赏金舰与更高稀有度强化卡。

### 动态 AI 导演与公平弹幕

`AIDirector` 持续记录玩家的移动、擦弹、受击、火力输出与首领战表现，按幕预算和分钟预算动态调节敌机组合、弹幕密度与掉落配额。系统内置配额与稀缺机制：EASY / NORMAL 受压时提供 1UP / 副驾 / 托管补给，HARD 关闭无条件救场；高压阶段敌弹设有全局软上限（EASY 50 / NORMAL 82 / HARD 128）与攻击喘息窗口，弹体判定点小于视觉白芯（0.90× 实心核心），保证「看得清、躲得开」。

### AI 镜像副驾与主动托管

- **AI COPILOT（镜像副驾）**：按难度提供 20 / 16 / 12 秒的伴随支援，具备势场避弹、协同火力、代拾光束与 3 次格挡能力。
- **AI AUTOPILOT（主动托管）**：以可消耗芯片形式提供 12 / 9 / 6 秒主动避险，玩家手动操作 0.25 秒即可随时接管，首领血量低于 10% 时自动交还控制权。

两个系统都基于零 GC 的势场避弹算法 `TacticalPilot`，并按难度限制整局配额，既降低门槛，又不替代玩家的核心操作。

### 强化卡构筑与机体觉醒

击破中 Boss 后从 3 张不重复强化卡中三选一，共 18 张可叠加卡牌，覆盖伤害、射速、弹体尺寸、穿透、侧翼弹、导弹、连锁电弧、暴击、擦弹与金币等方向；延战幕提升稀有与史诗卡出现权重。武器满 Lv.6 后继续收集同色水晶可触发充能觉醒，解锁 MK-I ~ MK-III 形态，获得更高火力、弹道变化与金色流光特效。

### 检查点与阵亡续战

开局自动写入幕开始检查点，击破中 Boss 与进入决战前也会更新检查点，数据保存在浏览器 `localStorage`。同一关首次阵亡可消耗 25% 积分从检查点重启，保留已获得的强化、觉醒与进度；再次阵亡则进入结算页面。

---

## 操作指南

| 平台 | 操作 | 功能 |
| --- | --- | --- |
| 桌面端 | `WASD` / `↑ ↓ ← →` | 移动战机 |
| 桌面端 | `空格` / `X` / 右下 `BOMB` 按钮 | 释放炸弹，清除屏内敌弹并造成范围伤害 |
| 桌面端 | `E` / `AI AUTO` 按钮 | 启动 AI 主动托管 |
| 桌面端 | `P` / `ESC` | 暂停游戏 |
| 桌面端 | `M` | 静音切换 |
| 桌面端 | `F9` | 切换物理碰撞调试视图（开发者） |
| 手机与平板 | 单指拖动 | 在屏幕任意位置操控战机 |
| 手机与平板 | 右下 `BOMB` / `AI AUTO` | 触屏技能按钮 |
| 手机与平板 | 竖屏全屏 | 自动适配屏幕与安全区 |

标题页可选择起点关卡、AI 难度与目标时长；有检查点时会出现「继续上次战役」入口。

---

## 九大关卡与首领

| 序号 | 战场 | 关底首领 |
| --- | --- | --- |
| 01 | 烈日荒漠前线 | 沙暴巨蝎 |
| 02 | 翡翠雨林遗迹 | 遗迹守卫·双翼机 |
| 03 | 钢铁军事基地 | 铁幕陆地战列舰 |
| 04 | 雷暴海峡舰队 | 海神级核动力航母 |
| 05 | 极地冰原裂谷 | 霜牙破冰要塞 |
| 06 | 熔岩地心工厂 | 熔核巨型钻机 |
| 07 | 霓虹都市 & 轨道电梯 | 天穹防卫环 |
| 08 | 近地轨道 & 深空母舰 | 欧米伽星核母舰 |
| EX | 古代浮空圣殿 | 炽天使无人机中枢 |

每个战场包含独立的视差背景、地表纹理、天气效果与配色演化；首领具备多阶段形态、实时锚定炮口与部位破坏机制。

---

## 技术架构

项目使用 Vite 7 构建，TypeScript 严格类型检查，Phaser 4 负责渲染与 Arcade 物理，游戏逻辑按职责拆分为场景、实体、系统与配置四层：

```text
karman-breach/
├── index.html                 # 自适应官网 + 游戏容器 + 社交分享卡片元信息
├── public/
│   └── share-og.png           # 1200×630 分享预览图
├── src/
│   ├── game.ts                # 游戏懒加载入口（点击官网按钮后启动）
│   ├── pwa.ts                 # 离线缓存、离线徽标与手动确认更新
│   ├── config/                # 关卡、敌机、武器、强化卡、时长预设配置
│   ├── core/                  # 程序化纹理、背景美术、物理生命周期、map/ 环境事件导演
│   ├── entities/              # Player、Enemy、Boss、Bullet、Pickup 等
│   ├── pools/                 # 子弹与掉落物对象池
│   ├── scenes/                # Boot / Preload / Title / Game / HUD
│   ├── systems/               # AI 导演、战利品、天气、音效、检查点、强化等
│   │   ├── weapons/           # 数据驱动武器视觉 Profile 与六阶段视觉管线
│   │   └── boss/              # Boss 分层死亡演出导演
│   └── site/                  # 官网页面、分享图标、来源统计与配置
└── scripts/
    ├── generate-share-image.mjs  # 生成分享预览图
    ├── generate-pwa-icons.mjs    # 生成 PWA 图标
    ├── qa_site.mjs               # 官网与分享流程自动化验收
    └── qa_longrun.mjs            # 长局战斗与压力自动化验收
```

**性能与资源设计：** 所有贴图、粒子与音效在无外置素材时由运行时程序化生成；v1.8 起内置维护者高清素材包（33 项 WebP 漫射 + Sobel 法线，按关运行时缓存、不进首屏预缓存，缺失或解码失败自动回退程序化贴图）。子弹与拾取物走对象池复用，纹理与浮字池设有上限，首屏官网仅加载约 15 KB 脚本与 23 KB 样式，Phaser 引擎在点击「进入游戏」后才按需加载。

### Phaser 4 旗舰渲染管线与高清素材热插拔（v1.6+）

- **三档画质**（标题页 / 暂停页可切换，持久化到 `localStorage`，亦可用 `?quality=flagship|balanced|saver` 强制指定）：
  - **旗舰**：12 路对象池动态光源 + 自阴影 + 程序化法线贴图 + Mesh2D 丝带拖尾 + 相机冲击波/云墙转场 + 色温分级 + 核心发光滤镜 + 卷积混响；
  - **均衡**：6 路精简光源（引擎 / 枪口 / 2 路爆炸 / Boss 核心 / 场景特色光）+ 丝带拖尾 + 色温分级 + 云墙转场，关闭全屏扭曲与发光滤镜；
  - **省电**：关闭全部动态光照与复杂滤镜，任何设备稳跑 60fps。
- **动态光照**：`LightRig` 复用固定数量 `Light`（显式 `z` 高度），仅对地形主层、敌机、玩家、Boss 及其炮塔开启 `setLighting(true)` / `setSelfShadow()`；UI、子弹、粒子保持不受光，继续合批且保持锐利。
- **自动法线贴图**：`NormalMapGen.ts` 用 Sobel 把程序化贴图的亮度转成切线空间法线并挂到 `Texture#setDataSource`，开箱即得金属接缝与沙丘棱角反光。
- **外置高清素材热插拔**：把高清 WebP + `_n.webp` 法线图放进 `public/assets/hd/` 并在 `manifest.json` 登记即可无缝切换；缺失 / 失败静默回退、零报错。`assets/hd/**` **不会**进入首屏预缓存，而是由 Workbox `runtimeCaching` 按 `CacheFirst`（60 条 / 90 天）按关离线缓存。完整生图铁律、主角机 / 9 大 Boss / 9 关无缝地形提示词库见 [`public/assets/hd/PROMPTS.md`](./public/assets/hd/PROMPTS.md)；`npm run hd:pipeline` 可一键完成纯黑底抠图、炮口居中裁切、Sobel 法线烘焙、WebP 压缩（diffuse q82 / normal q90）与 `manifest.json` 同步。
- **音频升级**：Web Audio 合成器新增 120→35 Hz Sub-bass 冲击层、0.35 s 程序化卷积混响与动态低通（受击 / 子弹时间压暗高频）；`manifest.json` 登记 CC0 OGG 采样后自动优先播放真实采样。
- **许可合规**：程序化资产与外置素材的署名规范见 [`ASSETS_LICENSE.md`](./ASSETS_LICENSE.md)，外置素材投放说明见 [`public/assets/hd/README.md`](./public/assets/hd/README.md)。

### 战斗公平性与难度重构（v1.9+）

- **碰撞根治**：修复中 Boss 击破后 `999999ms` 无敌残留（改为有限过场保护，切关统一 `resetInvincible`）；新增 `setWorldCircleBody` 修正 HD 皮肤缩放下 Arcade 圆 body 的半径/圆心（世界半径精确：玩家核心 6.5px、HARD 7.0px；敌弹 0.90× 白芯），近弹时白芯高亮。
- **爆率稀缺化**：每幕配额砍 65~70%（HARD weapon/sustain/shard/bomb/support 仅 2/1/1/1/1），普通杂兵掉率 0.015~0.055，精英必掉 45%（HARD 38%）、双掉落 10%，RELAX 赏金期只给勋章 + 最多 1 件补给；HARD 关闭随机 1UP 与随机托管（Boss 击破 12% 极低概率 1UP）；延战预算不再放大。
- **EVO 敌军同步进化**：每选 1 张强化卡即触发对应反制（装甲 +12% / 精英能量护盾概率 / 突袭频率与 T2·T3 晋升概率），EVO 0→I→…→V 阶梯，HARD 每卡 ×1.25 速度；选卡弹窗底部红字「⚠ 敌军同步：…」，HUD 与 F9 实时显示 EVO LV；主武器增幅 +10%（上限 3）、暴击 +8%（上限 3）、自动护盾 75s 且 HARD 上限 1 层。
- **LOCK_ON 反挂机点名**：连续 2.5s 几乎静止（含无操作时的沙暴阵风漂移容忍）即触发红色收缩准星 + 锁定音，敌方狙击散偏归 0° 并派出高速突袭机 / 激光发射器 / 带提前量的点名齐射；轻推走位立即解除。
- **HARD 压迫感重标定**：受击无敌 1.4s（HARD 1.0s）、护盾破碎保护 0.8s；Boss 喘息 NORMAL 1.0~1.4s / HARD 0.6~0.95s，HARD 攻击间隔 ×0.88；ringGap 安全缺口 82° / 68° / 58°；Boss 战保留常规敌机骚扰火力；HARD 射速/弹速上限 1.32 / 1.24。
- **自动化验收**：`npm run qa:v19`（46 项断言：11 弹种碰撞必掉血、爆率统计、EVO 联动、AFK 必死测试、缺口与幽灵圈校验）。

### 维护者高清素材包（v1.8+）

v1.8 首次内置真实外置素材（登记见 [`ASSETS_LICENSE.md`](./ASSETS_LICENSE.md)），全部通过 §HD 热插拔管线接入，任一文件缺失或解码失败都会静默回退程序化贴图：

- **9 关主战场地面**（`terrain.<stageId>.sX_near`）：1080×1920 镜像回文平铺无缝 WebP，游戏内以 0.5 tileScale 渲染保持原始构图比例；
- **双战机皮肤**（`player` / `playerDark`）：亮色地图（荒漠 / 冰原 / 军事基地 / 浮空圣殿）用蓝白涂装，暗色地图（雨林 / 海峡 / 熔岩 / 霓虹都市 / 近地轨道）用红灰涂装，映射表见 `src/core/HdPlayerSkin.ts`（按实测地图亮度划分）；标题页英雄机随起点关卡选择实时换肤；
- **两艘 Boss 舰**（`bosses.boss_ironclad` / `bosses.boss_omega`）与 **20 个敌机皮肤**（`enemies.e_*`，由敌舰全家福参考图自动切分抠图）；
- 配套工具链：`npm run prep:assets`（素材预处理：无缝平铺 / 亮度测量 / 抠图 / 转正）、`npm run slice:enemies`（参考图切分）、`npm run hd:pipeline`（一键 WebP + 法线 + 清单同步）、`node scripts/qa_hd_verify.mjs`（28 项接入可视化验证）。
- HD 显示尺寸归一化：外置贴图按程序化基准尺寸渲染（`HdAssetLoader.applyTextureNormalized`），碰撞判定、精英缩放与出生动画完全不受影响。

### 视觉战斗系统 2.0（v1.7+）

在保留全部战斗数值、碰撞判定与既有渲染管线的前提下，升级地图纵深、武器辨识度与 Boss 战斗反馈：

- **九关五层地图**：L1 远景 / L2 中景 / L3 主战场 / L4 近景（独立视差速度与遮挡关系，`DEPTH.BG_FORE` 位于地面单位之上、玩家与弹幕之下）/ L5 天气与环境事件。18 张新增程序化无缝中近景纹理挂接 Sobel 法线与 HD 热插拔；L1/L4 不受光、仅 L2/L3 受光（L3 自阴影），保持光照成本恒定。
- **纯视觉环境事件导演**：`src/core/map/EnvironmentDirector.ts` 以单个池化 Graphics 管理 20 种主题事件（沙暴墙、树冠掠过、雷达扫描、巨浪涌来、冰裂、熔岩喷发、全息故障、陨石群、能量环启动等），与敌弹/伤害系统完全隔离，随画质档位与帧时间预算降级。
- **数据驱动武器视觉**：`src/systems/weapons/` 为 6 类武器定义 Profile 与蓄能 → 发射 → 飞行 → 命中 → 爆炸 → 消散六阶段规范；电弧改为分段扰动+分叉+终点爆裂，激光新增蓄能环/双层光束/局部灼烧，导弹按 Profile 分级爆炸；MK-I~MK-III 具备独立发射几何、双丝带与觉醒形态动画。
- **Boss 局部受损与分层死亡**：炮塔低血量叠加裂纹、摧毁后在机体留下永久焦痕并暴露核心，阶段推进压暗装甲并叠加结构裂纹；死亡改为炮塔链爆 → 装甲裂甲 → 核心过载 → 结构崩解四拍演出，复用 FxManager/LightRig/PostFx 并可随时中断清理。
- **动态降级**：`WeaponVisualController` 以帧时间 EWMA 驱动 5 档视觉预算，配合命中特效节流保护对象池；绝不降低玩家弹幕可读性或改变碰撞判定。

---

## 本地运行与构建

需要 Node.js 18 或更高版本。

```bash
npm install          # 安装依赖
npm run dev          # 启动开发服务器，默认 http://localhost:5173
npm run build        # 类型检查 + 生产构建，输出到 dist/
npm run preview      # 预览生产构建与 PWA，默认 http://localhost:4173
```

Windows 用户也可直接双击根目录的 `start.bat`：默认启动开发服务器并自动打开浏览器；执行 `start.bat preview` 可构建并以 PWA 模式预览；执行 `start.bat noopen` 则不自动打开浏览器。

自动化验收命令：

```bash
npm run qa:site      # 官网响应式、分享链接、点击统计、进入游戏与返回
npm run qa:longrun   # 长局多幕、强化、觉醒、检查点、延战与弹幕上限压测
npm run qa:v19       # v1.9 平衡验收：逐弹种碰撞 / 爆率统计 / EVO 联动 / AFK 必死测试
```

开发调试：URL 带 `?debug=1` 时会在 `window.__karmanGame` 暴露 Phaser 实例；带 `?play=1` 可直接进入游戏；带 `?site=1` 强制展示官网。游玩中按 `F9` 可实时显示物理碰撞调试层。

---

## 部署与分享配置

构建产物位于 `dist/`，为纯静态站点，可直接部署到 GitHub Pages、Cloudflare Pages、Netlify 或任意静态托管服务。本项目通过 `.github/workflows/deploy-pages.yml` 在推送到 `main` 后自动构建并发布至 GitHub Pages，访问地址为 <https://peteliao.github.io/karman-breach/>。构建配置的 `base` 为相对路径 `./`，支持根路径与子路径访问。

上线前建议在 `src/site/config.ts` 中确认以下配置：

| 配置项 | 用途 |
| --- | --- |
| `siteUrl` | 部署后的完整官网地址，用于生成分享链接与绝对 `og:image` 地址 |
| `shareText` | 分享到各平台时附带的默认文案 |
| `shareImage` | 分享预览图路径，默认 `./share-og.png`，可通过 `node scripts/generate-share-image.mjs` 重新生成 |
| `analyticsEndpoint` | 可选，填写 HTTPS 统计接收地址后，分享与进入游戏事件会通过 `sendBeacon` 上报；留空则仅保存在浏览器本地 |
| `repoUrl` | 页脚 GitHub 仓库入口 |

官网分享模块会为不同平台生成带来源标记的链接（例如 `utm_source=share_x`），微博与 QQ 空间跳转时还会直接携带预览图地址；X、Telegram、Facebook 通过页面 `og:image` 与 `twitter:card` 元信息展示大图卡片。点击统计按平台分别记录，便于了解哪些渠道带来了更多访问与开局。

---

## 常见问题

**卡门线突围需要下载或安装吗？**
不需要。游戏为纯浏览器运行，打开 <https://peteliao.github.io/karman-breach/> 点击「进入游戏」即可开玩；也可以通过「添加到主屏幕」以 PWA 方式离线使用。

**手机可以玩吗？**
可以。游戏按 540 × 960 竖屏逻辑分辨率设计，支持单指拖动操控与右下角 BOMB / AI AUTO 触屏按键，兼容 iOS 与 Android 主流浏览器的安全区。

**一局需要多长时间？**
标题页提供 15 分钟、20 分钟、25 分钟与无限延战四种目标时长。每 3 分钟为一幕，达成目标幕数后可选择迎战终极首领或继续延战；实际单关时长因延战选择而不同。

**游戏是否收费？有广告或内购吗？**
完全免费，没有广告、没有内购、没有账号系统，源码以 GPL-3.0 协议公开。

**可以离线玩吗？**
可以。首次在线打开并完成缓存后，Service Worker 会保留游戏所需资源，断网刷新仍可进入标题页与战斗。发现新版本时会显示非阻塞提示，只有玩家点击更新才会刷新，不会打断进行中的战斗。

**支持哪些输入设备与浏览器？**
桌面端支持键盘（WASD / 方向键 / 空格 / X / E / P / ESC / M）与鼠标；移动端支持多点触控。推荐 Chrome、Edge、Firefox、Safari 的最新稳定版本。

**如何把游戏分享到社交平台？**
在官网「一键分享 · 带图链接」区域点击 X、微博、微信、QQ、Telegram、Facebook 或复制链接图标，系统会自动生成带预览图与来源标记的链接；也可直接下载 1200 × 630 的分享预览图。

**可以基于这个游戏做二次开发吗？**
可以。项目采用 GNU GPL-3.0 协议，允许自由运行、研究、修改与再分发；分发修改版本时须保留相同协议、注明修改并附带完整对应源码。

**遇到问题或想提建议怎么办？**
欢迎在 GitHub 仓库提交 Issue，说明浏览器版本、设备类型、复现步骤与控制台输出；也欢迎通过 Pull Request 贡献关卡、平衡性调整或文档改进。

---

## 参与贡献

欢迎所有形式的贡献：

1. Fork 本仓库并创建特性分支。
2. 运行 `npm install` 与 `npm run build` 确认类型检查与构建通过。
3. 如涉及官网或战斗流程，额外运行 `npm run qa:site` 与 `npm run qa:longrun`。
4. 提交清晰的变更说明并发起 Pull Request。

提交问题前建议先附带可复现的场景：关卡、幕数、难度、设备与浏览器信息。涉及新关卡或强化卡时，可优先参考 `src/config/stages/` 与 `src/config/perks.ts` 的数据结构。

---

## 协议与版权

Copyright (C) 2026 Karman Breach contributors.

本项目依据 [GNU General Public License, Version 3](LICENSE) 发布，可自由使用、修改与分发，但须遵守 GPL-3.0 的 copyleft 条款。无外置素材时，所有视觉与音效均由代码程序化生成；v1.8 起内置的维护者高清素材包逐文件登记于 [ASSETS_LICENSE.md](ASSETS_LICENSE.md)。

---

## 相关链接

- 在线试玩：<https://peteliao.github.io/karman-breach/>
- 开源协议：[LICENSE](LICENSE)
- 分享预览图：[public/share-og.png](public/share-og.png)
