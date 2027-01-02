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

> **v3.9.0 · 全维自检诊断中心（DiagnosticCenter）：ViewportDiagnostics 重构升级**
>
> - **新增 `src/ui/DiagnosticCenter.ts`**（纯本地离线、零外部依赖）：保留原三种触发入口（「设置 · 说明」弹窗按钮改名「系统诊断」、连续点击版本号 5 次、`?vpdebug=1` / `?diag=1` 浮现半透明 `DIAG` 胶囊且 `stopPropagation` 不误拖拽）；打开时按需采样，关闭后不保留任何定时采样 / 渲染 / 监听（仅常驻最多 10 条的全局错误黑匣子：`window.error` / `unhandledrejection` / `webglcontextlost` / `webglcontextrestored`）。
> - **6 大自动诊断模块**（每条 `PASS / WARN / FAIL` + 实测值 + 疑似根因 + 修复建议）：① 视口与全面屏（保留全部旧 JSON 字段 + `stageFrame.styleHeight` / `isClippedByBody`，自动判错 html/body 裁切、画布未铺满物理屏、`--kb-game-h` 偏差、背景未画到底、底边纯黑、根 padding；参考线新增 safeTop/safeBottom 淡紫虚线与半透明安全区带）② 性能 / WebGL / 对象池（FPS 均值/最低/p95/卡顿帧、scene.children、光源/画质档位、`isContextLost()`、`WEBGL_debug_renderer_info` GPU、幽灵碰撞圈 `!visible/!active && body.enable`、焦痕/浮字池）③ 战斗完整性（纯只读：无敌 >8s 泄漏、玩家命中圈世界半径 <3.5px / 圆心偏移 >4px、敌弹世界半径越界、autopilot/telemetryPaused/LOCK_ON、敌弹 vs 难度软上限）④ AI 导演与存档（扫描全部 `karman-*` / `kb_*` localStorage 键的解析 / NaN / Infinity / 异常负值并估算字节数；GEN/EVO/RANK/REQ/BATT/liveSkill/enemyHpMult/bossHpMult/last3Logs；BOSS 存在但 expectedBossMs≤0 或倍率异常报 FAIL）⑤ PWA 离线与版本更新（onLine、SW controlled/active/waiting/installing、Cache Storage 桶与条目数、storage.estimate、版本/显示模式；waiting 黄灯 + 安全「检查更新」按钮触发 `reg.update()`，不强制刷新战斗）⑥ 移动端能力与错误黑匣子（isIOS、Wake Lock、AudioContext 状态/采样率/静音、`supportsCanvasFilter()`、Clipboard API、reduced-motion、错误明细）。
> - **面板交互**：顶部健康评分总览卡（`X 通过 · Y 警告 · Z 失败`），FAIL/WARN 模块与检查项自动置顶展开、通过项默认折叠；「复制精简诊断报告」输出 25~40 行 Markdown（总览 + 问题根因/建议 + 关键指标 + 模块结果 + 最近错误），「复制完整 JSON」输出全量结构化数据并剥离 URL 敏感参数；两者均带 iOS `<textarea>` 自动选中回退；底部 4 个 ≥40px 触控按钮（重新体检 / 开关参考线 / 测试音效解锁 / 关闭）。战斗中打开会安全暂停 `GameScene`，关闭后弹出恢复闸门由玩家选择「继续战斗 / 打开暂停菜单」。
> - **配套小改**：`SurfaceFinish.ts` 导出 `supportsCanvasFilter()`；`wakeLock.ts` 新增只读 `getWakeLockStatus()`；`AudioManager.ts` 新增 `contextInfo()`；`ViewportDiagnostics.ts` 保留为兼容转发层；`game.ts` / `TitleScene.ts` 改用 `initDiagnosticCenter` / `openDiagnosticCenter`。
> - 校验：`npx tsc --noEmit` 与 `npm run build` 通过（PWA 预缓存 3931.16 KiB < 5 MiB）；新增 `npm run qa:diag`（`scripts/qa_diag_center.mjs`，`qa:viewport` 兼容转发）60/60：桌面 1280×800 与 390×844（safeTop 47 / safeBottom 34）6 大模块全执行且无 NaN/控制台报错；注入 `body.bottom 879 < canvas.bottom 926` 精确红灯报「html/body 仅 879px，截断 canvas 47px」、`invincibleUntil = now + 999999` 红灯、1 个 `!visible && body.enable` 幽灵子弹红灯；Markdown 33 行含全部告警；参考线开关/关闭清理干净；战斗暂停→恢复闸门→继续战斗/暂停菜单全链路通过；错误黑匣子环形上限 10 条与 textarea 复制回退通过。

> **v3.8.2 · PC 端「← 官网」按钮停靠舞台左上角内侧 + 修复「覆盖检查点？」确认框顶栏按钮残影**
>
> - **PC 端「← 官网」按钮归位（取代 v3.8.1 的舞台外侧方案）**：桌面居中卡片模式下，`#site-back` 改为停在舞台卡片左上角**内侧**（左 +16px / 上 +10px），与手机全屏布局及标题页顶栏设计（KARMAN 标语从 game x=126 起）一致，不再漂到窗口最左或骑在卡片边框上。定位公式与 `#stage-frame` 几何完全一致：`width = min(100vw, --kb-vh * 540 / 960)`（无 540px 上限）、`height = min(--kb-vh, 100vw * 960 / 540)`，并补偿窄高窗口下舞台垂直居中的偏移；断点由 760px 统一到与舞台卡片一致的 621px。
> - **「覆盖检查点？」确认框残影根治**：根因是标题页顶栏（⚙ 设置·说明 胶囊 + ♪ 音乐圆钮）挂在场景根容器 `top`（depth 8），而确认框追加在 `contentWrap`（根 depth 0），全屏暗幕（0.82）实际画在顶栏之下，`hdTextMirror.setExclusiveRoot(c)` 只隐藏了 DOM 文字，两个按钮的底板与青色描边仍浮在暗幕上方；同时 `← 官网` 是 z-index 8500 的固定 DOM 按钮。修复：`TitleScene.showOverwriteConfirm()` 打开时把 `contentWrap` 提升到 `depth 40`（高于顶栏），并显式 `topBarC.setVisible(false)` 让右上角两枚按钮彻底不显示（0.82 暗幕在 OLED 上仍可能透出空壳描边），`closeConfirm()` 还原 `depth 0` 与顶栏可见；新增 `body.kb-confirm-open` 隐藏并禁用 `#site-back`；`create()` 与 `SHUTDOWN` 清理该标记。
> - 校验：`npx tsc --noEmit` 与 `npm run build` 通过（PWA 预缓存 3870.47 KiB < 5 MiB）；`npm run qa:overlay`（`scripts/qa_title_overlay.mjs`）12/12：手机 390×844（safe 47/34）与桌面 1280×800 下，确认框打开前顶栏按钮区亮度 max≈240，打开后 max≈28.6/47.5、brightRatio=0，`topBarC.visible=false`、`contentWrap.depth=40 > topBar.depth=8`、确认框为内容列末子节点、`#site-back` opacity 0 / pointer-events none；Esc 关闭后深度归零、顶栏恢复显示、亮度还原；`npm run qa:site` 25/25：新增 1280×800 / 1440×1200 / 1920×1250 / 2560×1271@75% / 640×1300 五组尺寸断言「← 官网」按钮停在舞台左上角内侧（左 +16 / 上 +10）、不出卡片且不压 KARMAN 标语；`qa:exit` 16/16、`qa:ios` 45/45。

> **v3.8.1 · 修复 PC 端「← 官网」返回按钮压到游戏舞台边缘**（v3.8.2 已按需求改为停靠舞台左上角内侧）
>
> - **根因**：桌面端 `#site-back` 的定位公式按 `min(100dvh * 540 / 960, 540px)` 推算舞台左边缘（假定舞台最宽 540px），而 `#stage-frame` 实际宽度是 `min(100vw, --kb-vh * 540 / 960)`，**没有 540px 上限**。当 CSS 视口高度超过 960px（高窗口、2K/4K 显示器、浏览器缩放 < 100%）时舞台会宽于 540px（如 1920 物理像素 @75% 缩放 → 舞台 715 CSS px），按钮仍按 540px 计算，结果向右滑进舞台左上角、骑在舞台边框上。
> - **修复**：`src/style.css` 中 `@media (min-width: 760px) #site-back` 的 `left` 改为与 `#stage-frame` 完全一致的舞台宽度公式 `max(16px, calc((100vw - min(100vw, calc(var(--kb-vh, var(--kb-game-h)) * 540 / 960))) / 2 - 104px))`，按钮恒定停在真实舞台左边缘外侧约 38px；窄窗口无外侧空间时仍回退到 16px。移动端 / iOS 布局不受影响。
> - 校验：`npx tsc --noEmit` 与 `npm run build` 通过；`npm run qa:site` 扩展至 18/18：新增 1440×1200、1920×1250、2560×1271 @75% 缩放（模拟 1920 物理像素）三组窗口，断言舞台宽 > 540px 时「官网」按钮右边缘仍在舞台左边缘外 ≥ 8px 且不溢出视口（修复前 1440×1200 会压入舞台 30px、@75% 缩放压入 12px）；`qa:ios` 45/45、`qa:i18n` 116/116 回归通过。

> **v3.8.0 · 官网 iOS 桌面版状态栏避让 +「添加到主屏幕」引导**
>
> - **状态栏重叠根因**：`apple-mobile-web-app-status-bar-style = black-translucent` + `viewport-fit=cover` 让 iOS 主屏 Standalone 的官网从物理屏 y=0 开始绘制，而 `.site-nav` 固定 70px/60px 高、没有 `env(safe-area-inset-top)`，品牌 / 语言选择器 / 「立即开战」正好压在时钟、灵动岛与电量下方。
> - **导航安全区修复**：`site.css` 中 `.site-nav` 改为 `height: calc(70px + env(safe-area-inset-top, 0px))`、`padding-top: env(safe-area-inset-top, 0px)`，半透明毛玻璃背景继续铺满状态栏背后、内容整体落在安全区下方；移动端（≤680px）为 `calc(60px + safeTop)`；左右内边距与 `.container/.hero` 宽度同步扣减 `env(safe-area-inset-left/right)` 兼容横屏刘海；`body.kb-site` 增加 `scroll-padding-top`，锚点跳转不再被吸顶导航遮挡；Safari 标签页中 `env()` 为 0px，浏览器内布局零变化；顺带清理重复的一份移动端头部样式块。
> - **iOS 安装引导（`src/site/installGuide.ts`）**：仅在 iOS 且未以独立模式运行时激活。首屏约 1.6s 后弹出底部轻量提示条（无蒙层、不拦截滚动，标题「把《卡门线突围》装到桌面」+「查看步骤」），点开为三步图示面板：Safari 走「底部分享 → 添加到主屏幕 → 右上角添加」（分享按钮蓝色脉冲高亮），微信 / QQ / Chrome iOS 等非 Safari 环境自动切换为「右上角 ··· → 在 Safari 中打开 → 分享 → 添加到主屏幕」并提示先用 Safari 打开；iPadOS 桌面 UA 通过 `MacIntel + maxTouchPoints` 识别。
> - **持久化与入口**：点 × 或蒙层 / Esc 暂缓 3 天，「知道了」暂缓 7 天，「不再提示」永久关闭并隐藏页脚入口；已从桌面图标启动（standalone）时不显示任何引导；页脚新增「添加到主屏幕」按钮（仅 iOS 非独立模式显示），暂缓期内可随时主动打开步骤；文案接入 6 语言 i18n（`site.install.*` 15 个 key × 6），切换语言实时刷新；埋点新增 `install_prompt / install_open / install_dismiss`。
> - 校验：`npx tsc --noEmit` 与 `npm run build` 通过（PWA 预缓存 3869.98 KiB < 5 MiB）；新增 `npm run qa:ios`（`scripts/qa_ios_install.mjs`，CDP `Emulation.setSafeAreaInsetsOverride` 模拟 safe-area）45/45：Standalone 390×844（safeTop 47）导航高 107px、品牌/语言/开战按钮全部位于 47px 状态栏下方、Hero 自 107px 起、滚动吸顶仍避让；375×667（safeTop 20）与 844×390 横屏（左右 47px）通过；Safari 提示条→步骤→es 实时切换→7 天 / 3 天暂缓→页脚重开→永久关闭→刷新不再出现、微信 / Chrome iOS / iPadOS 识别、桌面与 Android 不显示全部通过；回归 `qa:site` 15/15、`qa:i18n` 116/116。

> **v3.7.1 · 修复 iOS Standalone 底部 47px 黑条：html/body 不再被 879px 截断**
>
> - **真机根因**：iOS 18.7 Standalone PWA（428×926）中 `screen.height=100lvh=--kb-vh=926` 且 `#stage-frame/#game-container/canvas` 的 `rect.bottom=926`，但 `innerHeight=100dvh=879`（926−safeTop 47）；旧 CSS `html, body { height: 100%; overflow: hidden }` 把根盒解析为 879px 并裁掉 `y=879~926` 整段画布，形成纯黑底条；`--kb-game-h = calc(100dvh + safe-area-bottom) = 913` 也仍差 13px。
> - **根盒与全屏层修复**：`html.kb-game.ios-standalone` / `@media (display-mode: standalone)` 下 `html, body` 改为 `height: var(--kb-vh, 100lvh); min-height: 100vh; overflow: visible;`，`--kb-game-h` 改为 `var(--kb-vh, 100lvh)`；移动端 `#stage-frame` / `#game-container` 改为 `position: fixed; top:0; left:0; width:100%; height: var(--kb-vh, 100lvh); overflow:hidden; touch-action:none;` 接管全屏覆盖与禁止滚动；`translateZ(0)` 仅在 `min-width: 621px` 桌面居中卡片保留；`html, body` 背景 `#02030c` 兜底不变，官网 `body.kb-site` 与桌面 `540:960` 卡片零影响。
> - **高度计算加固**：`game.ts` `syncAppHeightVar()` 在 iOS standalone 下始终取 `max(visible, 100dvh, 100lvh, 100vh, screenH)`，竖屏 `screenH = max(screen.width, screen.height)`、横屏取较小边。
> - **取证字段补充**：诊断 JSON 顶层新增 `stageFrame: { styleHeight, inlineHeight }` 与 `isClippedByBody: body.rect.bottom < canvas.rect.bottom`，面板副标题 / 快捷标签同步展示 `body底−canvas底` 与 `clippedByBody`。
> - **战斗 HUD 左上安全边距**：`HUDScene` 左上分数簇左边距提升到 `TOP_HUD_LEFT = 20` 游戏 px（390 宽 ≈14.4 CSS px、428 宽 ≈15.9 CSS px），`SCORE` 不再贴边。
> - 校验：`npx tsc --noEmit` 与 `npm run build` 通过（PWA 预缓存 ~3852 KiB < 5 MiB）；`npm run qa:viewport` 扩展至 52/52：模拟 428×926（`innerHeight=879` / safeTop 47 / safeBottom 34 / `.ios-standalone`）断言 `html/body/canvas rect.bottom = 926`、`--kb-vh = --kb-game-h = 926`、`overflow: visible`、`isClippedByBody=false`，并回归桌面 1280×800 卡片与官网 `body.kb-site` 滚动；`qa:mobileui` 104/104、`qa:site` 15/15、`qa:ui` 39/39。

> **v3.7.0 · iOS 视口与黑条取证工具：手机端零门槛触发 + 完整尺寸取证 + 三色底边参考线**
>
> - **新增 `src/ui/ViewportDiagnostics.ts`**（零外部依赖、纯只读探测、不影响正常游玩）：打开面板时实时采样运行环境 / displayMode / Meta / CSS 单位实测 px（`100vh/svh/lvh/dvh`、safe-area 四边、`--kb-vh`、`--kb-game-h`）/ screen、window、visualViewport / DOM 全链路（`html`、`body`、`#stage-frame`、`#game-container`、`<canvas>` 含 attr 尺寸、`bottomHud`、`topHud`）的 rect、client、scroll 与 computed 样式 / Phaser `game.scale`、活跃场景与 `cameras.main`、TitleScene 背景图与 GameScene `ParallaxBg` 实际覆盖高度及常量 / 9 项关键 `deltas` 与画布底边 `y = attrHeight - 2` 取色（Phaser 帧内 `snapshotPixel`，判断画布画黑还是根本没覆盖到底）。
> - **面板 UI 与两大 killer 功能**：纯 HTML/CSS 覆盖层（`overflow-y: auto` + `touch-action: manipulation` + 输入屏蔽），「复制诊断 JSON」优先 `navigator.clipboard.writeText`，失败自动全选只读 `<textarea>` 并提示长按全选复制；「三色底边参考线」叠加 `pointer-events: none` 的绿 `#stage-frame` / 红 `#game-container` / 洋红 `<canvas>` 细线与 px 标签，同时在 Phaser 画布最底部 `y = scale.height - 2` 绘制 3px 青色像素线（刷新采样时临时隐藏，避免污染取色）；提供「刷新采样」「关闭」，关闭后参考线、青线、监听全部清除，不残留轮询定时器。
> - 校验：`npx tsc --noEmit` 与 `npm run build` 通过（PWA 预缓存 ~3851 KiB < 5 MiB）；新增 `npm run qa:viewport`（`scripts/qa_viewport_diag.mjs`）37/37 通过：390×844 DPR3 + 模拟 safe-area top 47 / bottom 34，覆盖 JSON 全字段非空无 NaN、`deltas` 逐项核对、复制成功与回退、三色线与画布青线渲染（含截图像素验证）、刷新不污染取色、关闭完全清理、三种触发方式及战斗页胶囊 `stopPropagation`；回归 `qa:mobileui` 104/104、`qa:i18n` 116/116。

> **v3.6.1 · 官网多语言生效 + 语言下拉菜单 + 进出游戏语言联动**
>
> - **官网落地页完整本地化**：6 种语言各新增 68 个 `site.*` key（导航 / Hero / 特色卡 / 操作说明 / 页脚 / meta 描述），`index.html` 41 处 `data-i18n` 标记；`site/config.ts` 特性与数据改为 key 驱动，`site/main.ts` 切语言时即时重绘文案、`document.title` 与 meta；修正拉丁长标题分词与移动端头部溢出。
> - **官网 ↔ 游戏语言联动**：`TitleScene` / `HUDScene` 记录已渲染语言并在 Phaser `RESUME` 时检测差异，退出游戏回官网切换语言后重新进入游戏时，标题页 / 弹层自动重建为新语言，不再停留在旧语言。
> - **语言选择器改为下拉菜单**：官网导航、标题设置「设置 · 说明」弹窗、战斗暂停页三处统一使用深色原生 `<select>`（`#site-lang-select` / `.kb-lang-select`），PC 与移动端排版整洁。
> - 校验：`npm run qa:i18n` 扩展至 116/116 通过（新增官网 6 语切换、`es` 无残留中文、官网选语言进游戏继承、退出后改语言重进标题页重建、三处下拉实时切换），`npm run qa:site` 15/15，`tsc` / `npm run build` 通过，预缓存 3825.15 KiB。

> **v3.6.0 · 六语言 i18n 上线：简体 / 繁體 / 日本語 / 한국어 / English / Español**
>
> - **零依赖轻量架构**：新增 `src/i18n/`（`types.ts` + `locales/{zh-CN,zh-TW,ja,ko,en,es}.ts` + `index.ts`），以 `zh-CN` 为基准 Schema，其余 5 语均 `satisfies MessageCatalog`，缺任何 key 直接编译报错；共 461 个 key，零第三方依赖，PWA 预缓存保持 < 5 MiB。
> - **语言识别与优先级**：`?lang=` → `localStorage（karman-lang-v1，官网与游戏共用）` → `navigator.languages` 遍历 → 兜底 `en`；精准区分简繁中文（`zh-HK / zh-MO / zh-Hant* → zh-TW`，`zh-SG / zh-MY / zh-Hans* / zh → zh-CN`）。切换时同步 `<html lang>`、`document.title` 与本地字体栈（零外链字体，离线可用）。
> - **游戏本体全覆盖**：`TitleScene`（主菜单 / 模式卡 / 难度 / 15 关选关 / 继续存档 / 重置确认）、`HealthyPlaySplash`（4 句健康飞行提示 6 语诗意本地化）、`HUDScene`（分数 / 评级 / 军功 / 幕数 / 武器 / 觉醒 / 托管状态 / Toast / 无线电 / 强化三选一 / 结算）、`GameScene`、以及 `config/localizeConfigs.ts` 中的 15 关、15 Boss 与 15 中 Boss、18 张强化卡、3 类武器、16 种道具、商店物品、AI 导演 F9 面板等全部显示名。
> - **实时切换不丢进度**：标题页「设置 · 说明」弹窗与战斗暂停页提供 6 语言选择器（母语标签 + 高亮），切换后经 `onLocaleChange` 实时重建标题页 / 重渲染打开中的弹层，不入存档丢失战斗进度，并写入 `karman-lang-v1` 与官网互通；官网导航栏亦有共享语言选择器。
> - **长文本防溢出**：英 / 西语长文案自动缩放 logo、健康提示分块与不重叠、关卡卡片名称与英文副标可换行、按钮/胶囊/卡片 `overflow-wrap: anywhere` 与行高修正；新增 `npm run qa:i18n`（106/106 通过）：11 项自动识别用例、`?lang` 覆盖与存储优先级、手动切换实时生效，`zh-TW / ja / ko / en / es` × `390×844` & `1280×800` 标题 / 健康提示 / 战斗 HUD / 选关 / 结算共 50 张截图零溢出、零未翻译中文残留、零控制台报错。

> **v3.5.3 · iOS 全面屏底部黑条修复：画布/背景铺满物理屏，HUD 避开 Home 横条**
>
> - **问题根因**：iOS 主屏 Standalone（含部分 WebView）中 `100dvh / innerHeight / visualViewport.height` 少算底部 Home 横条安全区（约 34px），画布与关卡/标题背景在安全区上沿被截断，露出约 34~40px 纯黑断层条。
> - **容器与根高度**：`index.html` 补全 `maximum-scale=1, user-scalable=no, viewport-fit=cover`；`html/body` 锁定 100% 高度、`overflow:hidden` 与 `overscroll-behavior:none`（官网落地页保留 `body.kb-site` 内部滚动）；移除容器上的安全区 padding，`#game-container` 改为 `position:fixed; inset:0; width/height:100%; min-height:-webkit-fill-available`，由 `#stage-frame`（`translateZ(0)`）作包含块兼容桌面居中舞台；`html.ios-standalone` / `@media (display-mode: standalone)` 下使用 `calc(100dvh + env(safe-area-inset-bottom))`。
> - **精确测量补偿**：新增 `src/utils/displayMode.ts` 同步 `html.ios-standalone`；`game.ts` 在 iOS standalone 下以物理屏高（`screenH`）补齐被少算的那段高度，桌面 PWA / Safari 标签页保持实时视口高度不加成；新增 `display-mode` / `orientationchange` / `pageshow` 监听，安全区变化也会重排画布。
> - **背景与 HUD**：`TitleScene` 背景/地球、`ParallaxBg` 全图层与暗角铺满修正后的完整 `GAME_HEIGHT`，画布背景贯穿至 Home 横条背后；`HUDScene` 底部交互栏（生命 / 武器 / AI AUTO / BOMB）继续垫在安全区上方可点、不裁切。
> - **F9 视口诊断**：调试卡最末新增 `VP: innerH/clientH/screenH | safeB: Xpx | standalone: Y/N | canvasH: Z`，方便真机一秒回传数值定位。
> - 校验：无头 Chrome 覆盖 PC 1280×800、390×844 + safeBottom 34px、390×844 + `.ios-standalone` 及模拟短 dvh（810 → 844）四场景全部零黑条、零溢出、零报错；回归 `qa:mobileui` 104/104、`qa:ui` 39/39、`qa:splash` 72/72、`qa:site` 15/15、`qa:exit` 16/16、`qa:flagship` 211/211；PWA 预缓存约 3641 KiB（< 5 MiB）。

> **v3.5.2 · 新地图纯净渲染：修复熔岩关旧图叠加与进关旧图闪现**
>
> - **HD 新地图优先渲染**：`ParallaxBg` 改为 `hd / legacy / pending` 三态——HD 地形就绪时只渲染 HD 地面层，不再叠加旧程序化地图层与旧特效层（熔岩关按旧图坐标重绘岩浆河/铁桥的 `s6_glow`、`s6_fore` 等已彻底移除）；仅当 HD 不可用或加载失败时才回退完整五层程序化底图。同步排查并清理全部 15 关的同类旧图残留（如基地关 `s3_beacons` 旧信标层、各关旧前景层与遮挡层）。
> - **进关不再闪现老地图**：`HdAssetLoader` 新增按关卡缓存的加载 Promise 与 `waitStage / hasTerrain / expectsTerrain / isStageSettled`；标题页选关即预取 HD 地形，出发时先等待目标关 HD 地形就绪（最长 2.5s，黑屏淡出中完成）再启动 `GameScene`，首帧即为新地图。HD 加载中（切关 / 重开等路径）不绘制任何底图，加载完成淡入新地图，失败或超时才回退旧底图。
> - 校验：15 关逐个进入首帧即 `hd_*` 单层新地图，零旧图叠加；模拟 HD 延迟 900ms / 4500ms 与 404 失败，均不闪老地图且失败可正常回退；关卡切换、暂停重开正常零报错；`npm run qa:visuals` 26/26，`npm run qa:newstages` 48/50（2 项为既有标题文案断言），`tsc` / `npm run build` 通过。

> **v3.5.1 · 弹层穿透 / 选关保持打开 / 水晶柱响应 / 返回首页加固**
>
> - **修复 DOM 弹层点击穿透**：Phaser 的 TouchManager / MouseManager 在 `window` 上监听 `touchstart / mousedown` 并同步向当前场景派发按下事件，之前点「⚙ 设置」里的说明文字（如「自动连射」）会命中标题页底层「出征关卡」热区而弹出 15 关选关面板。现给 `#kb-overlay` 根节点挂完整输入屏蔽（touch / mouse / pointer 共 11 类事件），开场健康提示层也补齐 `mousedown / mouseup` 屏蔽；所有 DOM 弹层按压不再泄漏进 Phaser，也不再误占触摸指针。
> - **15 关航线选择改为「先选后出发」**：点选卡片不再自动关闭弹窗——卡片高亮、底部「当前选中」与「直接出发」目标、标题页关卡徽标实时同步；确认后按「直接出发 →」进入，或「关闭返回」/✕/遮罩/Esc 退出并保留已选关卡。重新打开自动把选中卡片滚入视野。
> - **08 水晶关水晶柱全面响应**：之前仅蓝激光能触发折射分叉，红散/紫电/导弹打上去完全无反应——现在任意武器命中都真实扣血并带闪白、火花与节拍音，蓝激光保留折射分叉特性；战机撞上水晶柱会被实体推挤出轮廓并触发闪光 + 冲击环 + 碎裂音（不扣生命）。13 关肉瘤同样补上碰撞推挤反馈。
> - **返回首页加固**：暂停菜单「返回首页」不再先恢复已暂停的 GameScene，`exitToTitle()` 改为经场景管理器同步停止 HUD / Game 并直接启动标题页，每步独立容错且防重入，清理异常不会再杀死渲染循环。移动端移除选关 / 设置弹层的全屏 `backdrop-filter`（改深色渐变纱幕，桌面 ≥900×620 仍保留毛玻璃），降低高 DPR 手机切换场景时的 GPU 压力。
> - 校验：新增 `npm run qa:ui`（`scripts/qa_ui_fixes.mjs`）39/39（390×844 DPR3 + 安全区 47/34、1280×800 DPR2 截图），`npm run qa:mobileui` 104/104、`npm run qa:splash` 72/72、`npm run qa:exit` 16/16、`npm run qa:visuals` 26/26；PWA 预缓存 < 5 MiB。

> **v3.5.0 · AIDirector 接管 Boss 军火库：三档分层强化 + 7 种高阶弹道**
>
> - **三档基线**：`AIDirector` 新增 `BOSS_TIER_SPECS` 硬包络，按 `k = 0.6·skill + 0.3·playerPower + 0.06·EVO` + 阶段 / 表态在各档区间内插值。Boss HP 相对旧基线：游侠 ×1.25~1.35、王牌 ×1.60~1.85、噩梦 ×2.10~2.50；攻击节奏 `phasePaceMult` 0.95~0.85 / 0.85~0.72 / 0.74~0.58（喘息 1.2~1.5 / 0.8~1.15 / 0.48~0.75s）；提前量预判 `leadAimFactor` 0.15~0.30 / 0.45~0.65 / 0.70~0.88；协同概率 `comboChance` 0~12% / 25~45% / 55~80%；分裂层级 1 / 1 / 残血·P3 解锁 2 层嵌套；残血狂暴阈值 22% / 30% / 38%；Boss 战敌弹软上限临时放宽至 62 / 102 / 150（平时仍 50 / 82 / 128）。中 Boss 按大 Boss 增量的 60% 同步受益，`expectedBossMs` 计入护盾段避免误判 DPS。
> - **阶段护盾与仪式**：游侠仅残血 P2+ 轻量 1 段盾；王牌每转阶段 1 段能量盾 + 微再生；噩梦多段六边形护盾（P2 2 段 / P3 3 段，破段即重装、全破触发 0.9s 破盾僵直并溢出伤害入壳）。跌破阶段线统一 0.6s 蓄力吼叫 + 护盾重装闪光 + 清弹爆黄金勋章 + 切换更高阶弹道组合；噩梦残血进入狂暴（核心高光加速脉动、余烬尾迹、音乐紧张度提升）。
> - **7 种高阶弹道**：一阶运动学提前量拦截狙击（0.55s 细微预判瞄准线，发射瞬间变向即可甩脱）、变速脉冲波浪扇弹（快 → 悬停充能闪白 → 二次加速三段速曲线）、双相位正弦/余弦编织光带（DNA 螺旋通道，EASY 单链 / NORMAL 双链 / HARD 带角速度漂移）、贝塞尔曲率包夹钳击弹（左右翼弧线合围、中轴留走廊）、嵌套子母分裂弹（1 阶 6~8 星、HARD 二次延迟再裂 3 针弹，超上限自动降级）、夹击摆动激光 + 延迟追踪导弹逼位连招（收缩激光保留 ≥96px 安全带，0.45s 后投 2~4 枚 0.6s 闪红预警导弹）、自适应热区封锁（读取高频停留热区定向迫移）。
> - **公平护栏**：光束 / 弹幕实时炮口锚定误差 ≤ 2px；全部子弹保持 0.90× 白核判定；高危连招 0.55~0.95s 前摇预警；夹击最小安全间距 EASY 140 / NORMAL 115 / HARD 96px；缺口环 78° / 64° / 54°；扩散与分裂严格受敌弹软上限约束；`setWorldCircleBody` 碰撞体未改动。
> - **F9 调试面板**：新增 `BOSS: P2/3 | LEAD: 0.76 | COMBO: 63% | ENRAGE: ON | BOSS CAP: 150`。
> - 校验：新增 `npm run qa:boss`（`scripts/qa_boss_arsenal.mjs`）231/231：5 关 × 3 档矩阵、护盾分段与僵直、7 弹道数学与命中、锚定 0.00px、Stage 14 / 15 噩梦狂暴 15s 压测（活跃敌弹峰值 97 / 91 ≤ 150）零报错无泄漏；回归 `qa:mobileui` 98/98、`qa:art` 17/17、`qa:exit` 16/16；PWA 预缓存约 3634 KiB（< 5 MiB）。

> **v3.4.0 · 健康游戏提示幕间「FLIGHT ADVISORY · 飞行间歇」**
>
> - **开场幕间**：从标题页点击开始（战役远征 / 继续上次战役 / 首领连战 / 无尽远征 / 选关直接出发）后、真正启动 `GameScene` 之前，插入一屏可跳过、带 12 秒阅读倒计时的健康游戏提示；`GameScene` 只在倒计时归零或玩家跳过后才 `scene.start`，阅读期间绝不后台刷怪、跑表或触发静止点名。结算页「重新挑战」、切下一关、检查点复活走 `scene.restart`，不会重复弹出。
> - **纯 DOM 排版**：4 行文案逐字入屏（「天空更高 / 只有一次 / 全身而退 / 不用付费的DLC」暖金 `#ffe2a6` 高亮），按短语分块 + `text-wrap: balance` 防孤字换行，无卡片无外框，`--kb-vh` / `100dvh` + `env(safe-area-inset-*)` 满屏无黑边，DPR=3 / Retina 下矢量锐利，零外链图片与字体。
> - **破晓天际线与微风**：背景自标题页深空暗蓝 `#040814` 在 1.2s 内亮起为顶部 `#08142b` → `#173a5e` → 底部 `#6b564a` 的破晓渐变与暖金地平线弧；13 缕极淡流线风丝 + 9 颗暖色浮尘掠过，鼠标 / 触屏滑动可带动风向微偏；自动尊重 `prefers-reduced-motion`（静态柔和版）。
> - **时序与交互**：4 行于 `0.30 / 1.45 / 2.75 / 4.05s` 依次 `opacity+translateY+blur` 浮现（0.95s），总倒计时 12s 以 `performance.now()` 计时；前 350ms 忽略跳过输入防误触；磨砂胶囊按钮内置 SVG 环形进度圈并实时显示「跳过 · Ns」，最后 0.5s 切换为「出发」；点击按钮 / 空白处或 Space / Enter / Esc 均可跳过，退场 450ms 上浮淡出无缝切入战斗；右上「今日跳过」写入当日日期（`localStorage`）当天不再打扰、次日恢复。
> - **声音与清理**：新增 `windChime` 极轻风铃 + 白噪微风过渡音（静音则静默），延续 Wake Lock；退出即取消 rAF、卸载键盘 / 指针监听并移除节点。自动化仍可用 `?splash=0` 禁用、`?splash=1` 强制（`?auto=1` / `?resume=1` 默认绕过）。
> - 修复：二次进入标题页时 `refreshStageSelector` / `refreshMute` 对已销毁 Text 调用 `setText` 崩溃的问题。
> - 校验：`npm run qa:splash` 72/72（390×844 DPR3 + 安全区 47/34、1280×800 DPR2 截图），`npm run qa:mobileui` 98/98，`npm run qa:exit` 16/16；PWA 预缓存 3615.1 KiB（< 5 MiB）。

> **v3.3.1 · 全 15 关美术净化：去方框 / 去硬边 / 状态标识统一重构**
>
> - **根因清除**：移除 01/04/05/09 关叠加在所有敌机（空中+地面）上的 `en_rivet` 金色铆钉方框、11/15 关的 `en_scan` 矩形线框、07/08/12/14 关的 `en_facet` 六边笼；8 套 `en_*` 翼饰全部重绘为贴合翼尖 / 座舱 / 尾流的细线光饰，并只挂载在正常显形的空中单位上（地面/海上单位、隐形与阵亡机体不再出现浮空翼饰）。
> - **主机涂装**：8 张 `lv_*` 贴花新增机身轮廓裁剪（`hullDecalClip`），只着色机体内侧、不再溢出为矩形；`lv_scan` 去掉矩形外框与对角叉线；修复主机护盾泡误绑 `__MISSING` 纹理的旧问题。
> - **状态标识重构**：T2/T3 强化改用 `fx_tier_v` 翼尖 V 形光纹（按关卡主题色着色，T3 白热化）；入场装甲态改用 `fx_entry_arc` 机头细弧 + `fx_entry_veil` 柔光淡入；敌方/我方护盾统一为 `fx_hex_shield` 柔边可染色能量泡；敌机血条改为极细圆角条。
> - **光照保护**：`sobelNormalCanvas` 保留漫反射 alpha（透明像素 alpha=0），透明包围盒不会被法线光照打亮；HD 资源复核仅含 15 套不透明地形图且法线图与主图尺寸一致；`setWorldCircleBody` 物理命中圆未改动。
> - 校验：`npm run qa:art` 17/17（15 关逐关审片截图），`npm run qa:visuals` 26/26，`npm run qa:mobileui` 98/98；PWA 预缓存 3598.7 KiB（< 5 MiB）。

> **v3.3.0 · 移动端满屏重构：标题页减法 / 15 关航线选择 / 悬浮战斗 HUD**
>
> - **标题页重做**：顶栏固定在安全区（左副文避让「← 官网」，右「⚙ 设置 · 说明」+ 静音），所有按钮热区 ≥ 40×40px；主界面只保留高频元素——三枚大号 AI 难度胶囊、「继续上次战役」、「战役远征」+ 大号当前关卡徽标、「出征关卡」、「首领连战 / 无尽远征」双卡与单行三栏最高分。目标时长、画质、锁定曲线、操作说明、重置 AI 学习档案收纳进「⚙ 设置 / 说明」弹窗。
> - **「出征关卡」升级为可视化 15 关航线选择弹窗**：3 列 × 5 行卡片网格（编号 / 关名 / 生态主题色条 / 通关星标 · 挑战角标），修复旧版只能停留在已解锁关卡的选关根因，15 关全部可自由点选（点选即更新主界面关卡名并关闭），支持「直接出发 →」一键开局。
> - **战斗 HUD 瘦身**：顶栏压缩为 `safeTop + 76px` 两行零重叠（分数 + 评级徽标 + 倍率 / ACT + 时长 / 关卡名 + 暂停静音；第二行单串信息条 COMBO · 擦弹 · REQ · 强化 · 本关；底边青蓝幕进度 + 金色里程碑双细线）；底部改为轻磨砂半透明悬浮面板（高约 64px，贴合 `safe-area-inset-bottom + 6px`，透出滚动地形），AI AUTO / BOMB 圆钮加至 60~88px 并阻止穿透拖拽；Toast 收窄并贴在底栏上方 12px。
> - **满屏战场**：修复 iOS standalone 下 `100dvh` 偏矮导致的底部深色截断条（`--kb-vh` 按真实屏幕高度铺满，地形 / 天气 / 暗角覆盖 0..视口底），战机下边界与敌弹回收同步下沉，竖屏多出约 88~111px 机动空间。
> - 校验：`npm run qa:mobileui` 98/98（390×844 / 430×932 DPR3 + 安全区 47/34、1280×800 DPR2 截图），`npm run qa:exit` 16/16，PWA 预缓存 3595 KiB（< 5 MiB）。

> **v3.2.0 · 升级后自动清理本机旧缓存**
>
> - 新增 `src/systems/LocalCacheCleanup.ts`，在站点入口启动时（游戏包加载前）执行：删除旧版 Service Worker 缓存桶（如 `kb-hd-assets-v1`、试验性 `kb-*` 缓存），按当前 `manifest.json` 裁剪 `kb-hd-assets-v2` 中已下线的旧地图/皮肤条目，清理废弃的 `kb_*` / `karman-*` localStorage 键与遗留 IndexedDB。
> - 现役数据全部保留：存档、检查点、AI 导演档案、画质档、时长预设、静音与站点统计；清理只作用于本应用命名空间，不影响同源其他项目缓存。
> - 版本变化（`APP_VERSION` / 清理 schema 令牌 `kb_clean_cache_ver`）时自动触发一次，首次清理会提示「已清理旧版本缓存 · N 项」；同版本启动仅做无网络轻量检查；支持 `?clearcache=1` 手动强制清理。校验：`npm run qa:cache` 12/12。

> **v3.1.0 · 十五关统一视觉身份与精细化粒子**
>
> - 新增数据驱动配置 `src/config/stageVisuals.ts`：15 关各自拥有主角机专属涂装（沙金迷彩 / 黑漆朱红金纹 / 钛灰青光耐压壳 / 极光银白 / 棱彩虹边 / 暗紫甲壳骨纹 / 黑曜金辉 / 青黑全息线框等）、敌机生态叠加部件（飞檐暖灯 / 声呐眼 / 棱面晶盾 / 触须尾囊 / 扫描线框 + 矩阵 glitch 偏移）与环境尾流（扬沙 / 红枫瓣 / 汽泡 / 凝霜 / 孢子 / 二进制流光）。
> - 新增 9 套程序化粒子（`pt_petal / bubble / crystal / ice / ember / spore / glyph / feather / spark`）、10 张涂装掩膜与 8 张敌机部件，全部白色可染色、对象池复用、零每帧 GC，并严格置于敌弹层之下。
> - 红/蓝/紫/导弹四段特效细化（弹壳侧抛、电焊熔渣、电磁波纹、白芯火舌 + 灰黑烟团 + 冲击波焦痕）；炸弹与空袭/轨道炮按关卡主题染色并喷发专属碎片；T2/T3 与 Boss 高危攻击带颜色匹配的蓄力收缩光环；枪口 / 爆炸 / 破盾 / 轨道炮同步申请点光源照亮高清地形法线。
> - 校验：`npm run qa:visuals` 26/26、`npm run qa:newstages` 50/50，PWA 预缓存 3576 KiB（< 5 MiB）。

> **v3.1.0 · 十五关统一视觉身份与精细化粒子**
>
> - 新增数据驱动配置 `src/config/stageVisuals.ts`：15 关各自拥有主角机专属涂装（沙金迷彩 / 黑漆朱红金纹 / 钛灰青光耐压壳 / 极光银白 / 棱彩虹边 / 暗紫甲壳骨纹 / 黑曜金辉 / 青黑全息线框等）、敌机生态叠加部件（飞檐暖灯 / 声呐眼 / 棱面晶盾 / 触须尾囊 / 扫描线框 + 矩阵 glitch 偏移）与环境尾流（扬沙 / 红枫瓣 / 汽泡 / 凝霜 / 孢子 / 二进制流光）。
> - 新增 9 套程序化粒子（`pt_petal / bubble / crystal / ice / ember / spore / glyph / feather / spark`）、10 张涂装掩膜与 8 张敌机部件，全部白色可染色、对象池复用、零每帧 GC，并严格置于敌弹层之下。
> - 红/蓝/紫/导弹四段特效细化（弹壳侧抛、电焊熔渣、电磁波纹、白芯火舌 + 灰黑烟团 + 冲击波焦痕）；炸弹与空袭/轨道炮按关卡主题染色并喷发专属碎片；T2/T3 与 Boss 高危攻击带颜色匹配的蓄力收缩光环；枪口 / 爆炸 / 破盾 / 轨道炮同步申请点光源照亮高清地形法线。
> - 校验：`npm run qa:visuals` 26/26、`npm run qa:newstages` 50/50，PWA 预缓存 3576 KiB（< 5 MiB）。

> **v3.0 重大更新 · 全 15 关主线 + 6 张新地图 + 6 套专属机制与 Boss**
>
> - **15 关重排**：`01 烈日荒漠 → 02 翡翠雨林 → 03 绯红枫城 → 04 钢铁军事基地 → 05 雷暴海峡 → 06 荧光深海 → 07 极地冰原 → 08 棱镜水晶矿洞 → 09 熔岩地心 → 10 古代浮空圣殿（原 EX 并入主线）→ 11 霓虹都市 → 12 近地轨道 → 13 异星生物机械巢穴 → 14 戴森环·黑洞事件视界 → 15 AI 导演矩阵空间`。标题页选关支持翻页 / 横滑 / 键盘左右键，Boss Rush 升级为 15 大首领连战，旧版存档按 `stageId` 自动迁移。
> - **新地图管线** `npm run prep:newmaps`：`raw_maps/*` 16:9 原图零拉伸旋转 / 等比裁切为竖屏 720×1280，底部 12% 余弦镜像羽化实现竖向无缝，按关校色压暗去饱和，输出 q82 WebP（180~380 KB）+ Sobel 法线图并同步 `public/assets/hd/manifest.json`；HD 缺失时自动回退程序化底图。
> - **独有机制**：枫叶阵风 + 火灯范围爆破（03）、声呐反隐 + 热泉气泡流（06）、蓝激光折射分叉 / 敌方激光折反射水晶柱（08）、25s 再生肉瘤 + 神经节 + 孢子毒雾（13）、引力潮汐奇点牵引 + 吸积盘微扭曲（14）、数据流线框 + `GEN / EVO / RANK` 投影 + 镜像幽灵 + THE DIRECTOR 动态电台（15）。
> - **专属 Boss**：每个新关都拥有独立程序化中 Boss 与终极 Boss 造型、精确 `partOffsets / muzzleOffsets` 激光锚定与专属攻击组。

---

## 目录

- [在线试玩](#在线试玩)
- [游戏概览](#游戏概览)
- [核心玩法与系统设计](#核心玩法与系统设计)
- [操作指南](#操作指南)
- [九大关卡与首领](#九大关卡与首领)
- [技术架构](#技术架构)
- [本地运行与构建](#本地运行与构建)
- [部署配置](#部署配置)
- [常见问题](#常见问题)
- [参与贡献](#参与贡献)
- [协议与版权](#协议与版权)

---

## 在线试玩

无需注册、无需安装，点击即可进入游戏：

**<https://peteliao.github.io/karman-breach/>**

进入官网后点击「进入游戏」按钮即可起飞；直接使用带 `?play=1` 的链接可以跳过官网进入游戏标题页。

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
| 美术与音频 | 战机 / 武器 / 敌机 / Boss 沿用 v1.7 程序化美术 + 9 关维护者高清地面贴图（v1.8 起内置，缺失自动回退程序化贴图） |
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

标题页可直接点选 15 关中的任意一关（「出征关卡」网格弹窗）、切换 AI 难度；目标时长 / 画质 / 锁定曲线 / 操作说明收纳在右上角「⚙ 设置 · 说明」弹窗中；有检查点时会出现「继续上次战役」入口。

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
│   └── site/                  # 官网页面、来源统计与配置
└── scripts/
    ├── generate-share-image.mjs  # 生成分享预览图
    ├── generate-pwa-icons.mjs    # 生成 PWA 图标
    ├── qa_site.mjs               # 官网与分享流程自动化验收
    └── qa_longrun.mjs            # 长局战斗与压力自动化验收
```

**性能与资源设计：** 战机、武器、敌机、Boss、粒子与音效由运行时程序化生成；v1.8 起仅内置 9 关主战场地面高清素材（18 项 WebP 漫射 + Sobel 法线，按关运行时缓存、不进首屏预缓存，缺失或解码失败自动回退程序化贴图）。子弹与拾取物走对象池复用，纹理与浮字池设有上限，首屏官网仅加载约 15 KB 脚本与 23 KB 样式，Phaser 引擎在点击「进入游戏」后才按需加载。

### Phaser 4 旗舰渲染管线与高清素材热插拔（v1.6+）

- **三档画质**（标题页 / 暂停页可切换，持久化到 `localStorage`，亦可用 `?quality=flagship|balanced|saver` 强制指定）：
  - **旗舰**：12 路对象池动态光源 + 自阴影 + 程序化法线贴图 + Mesh2D 丝带拖尾 + 相机冲击波/云墙转场 + 色温分级 + 核心发光滤镜 + 卷积混响；
  - **均衡**：6 路精简光源（引擎 / 枪口 / 2 路爆炸 / Boss 核心 / 场景特色光）+ 丝带拖尾 + 色温分级 + 云墙转场，关闭全屏扭曲与发光滤镜；
  - **省电**：关闭全部动态光照与复杂滤镜，任何设备稳跑 60fps。
- **动态光照**：`LightRig` 复用固定数量 `Light`（显式 `z` 高度），仅对地形主层、地面单位、玩家、Boss 及其炮塔开启 `setLighting(true)` / `setSelfShadow()`；空中敌机保持不受光以维持轮廓与座舱高亮的可读性，UI、子弹、粒子亦不受光并继续合批。环境光设可读性下限（v1.9.5），避免旗舰全光效下暗色敌机与背景融为一体。
- **自动法线贴图**：`NormalMapGen.ts` 用 Sobel 把程序化贴图的亮度转成切线空间法线并挂到 `Texture#setDataSource`，开箱即得金属接缝与沙丘棱角反光。
- **外置高清素材热插拔**：把高清 WebP + `_n.webp` 法线图放进 `public/assets/hd/` 并在 `manifest.json` 登记即可无缝切换；缺失 / 失败静默回退、零报错。`assets/hd/**` **不会**进入首屏预缓存，而是由 Workbox `runtimeCaching` 按 `CacheFirst`（60 条 / 90 天）按关离线缓存。完整生图铁律、主角机 / 9 大 Boss / 9 关无缝地形提示词库见 [`public/assets/hd/PROMPTS.md`](./public/assets/hd/PROMPTS.md)；`npm run hd:pipeline` 可一键完成纯黑底抠图、炮口居中裁切、Sobel 法线烘焙、WebP 压缩（diffuse q82 / normal q90）与 `manifest.json` 同步。
- **音频升级**：Web Audio 合成器新增 120→35 Hz Sub-bass 冲击层、0.35 s 程序化卷积混响与动态低通（受击 / 子弹时间压暗高频）；`manifest.json` 登记 CC0 OGG 采样后自动优先播放真实采样。
- **高清矢量文字（v1.9.3+）**：标题页与游戏内 HUD / 横幅 / 浮字由 `src/ui/hdText.ts` 自动镜像为 DOM 矢量文本，按容器缩放精确定位，高 DPR 手机与桌面均不再受 540 宽画布放大栅格化影响；Phaser 文本对象、交互热区与战斗逻辑完全保留。
- **许可合规**：程序化资产与外置素材的署名规范见 [`ASSETS_LICENSE.md`](./ASSETS_LICENSE.md)，外置素材投放说明见 [`public/assets/hd/README.md`](./public/assets/hd/README.md)。

### 战斗公平性与难度重构（v1.9+）

- **碰撞根治**：修复中 Boss 击破后 `999999ms` 无敌残留（改为有限过场保护，切关统一 `resetInvincible`）；新增 `setWorldCircleBody` 修正 HD 皮肤缩放下 Arcade 圆 body 的半径/圆心（世界半径精确：玩家核心 6.5px、HARD 7.0px；敌弹 0.90× 白芯），近弹时白芯高亮。
- **爆率稀缺化**：每幕配额砍 65~70%（HARD weapon/sustain/shard/bomb/support 仅 2/1/1/1/1），普通杂兵掉率 0.015~0.055，精英必掉 45%（HARD 38%）、双掉落 10%，RELAX 赏金期只给勋章 + 最多 1 件补给；HARD 关闭随机 1UP 与随机托管（Boss 击破 12% 极低概率 1UP）；延战预算不再放大。
- **EVO 敌军同步进化**：每选 1 张强化卡即触发对应反制（装甲 +12% / 精英能量护盾概率 / 突袭频率与 T2·T3 晋升概率），EVO 0→I→…→V 阶梯，HARD 每卡 ×1.25 速度；选卡弹窗底部红字「⚠ 敌军同步：…」，HUD 与 F9 实时显示 EVO LV；主武器增幅 +10%（上限 3）、暴击 +8%（上限 3）、自动护盾 75s 且 HARD 上限 1 层。
- **LOCK_ON 反挂机点名**：连续 2.5s 几乎静止（含无操作时的沙暴阵风漂移容忍）即触发红色收缩准星 + 锁定音，敌方狙击散偏归 0° 并派出高速突袭机 / 激光发射器 / 带提前量的点名齐射；轻推走位立即解除。
- **HARD 压迫感重标定**：受击无敌 1.4s（HARD 1.0s）、护盾破碎保护 0.8s；Boss 喘息 NORMAL 1.0~1.4s / HARD 0.6~0.95s，HARD 攻击间隔 ×0.88；ringGap 安全缺口 82° / 68° / 58°；Boss 战保留常规敌机骚扰火力；HARD 射速/弹速上限 1.32 / 1.24。
- **自动化验收**：`npm run qa:v19`（46 项断言：11 弹种碰撞必掉血、爆率统计、EVO 联动、AFK 必死测试、缺口与幽灵圈校验）。

### 维护者高清素材包：仅 9 关地面（v1.8+）

v1.8 首次内置真实外置素材，现仅保留 **9 关主战场地面**（逐文件登记见 [`ASSETS_LICENSE.md`](./ASSETS_LICENSE.md)），通过 §HD 热插拔管线接入；任一文件缺失或解码失败都会静默回退程序化贴图：

- **9 关主战场地面**（`terrain.<stageId>.sX_near`）：1080×1920 镜像回文平铺无缝 WebP + Sobel 法线图，游戏内以 0.5 tileScale 渲染保持原始构图比例；
- **战机、武器、敌机与 Boss 沿用 v1.7 程序化美术**：主角机、弹幕/武器视觉、敌舰与首领造型保持老版本的判定点与可读性；`manifest.json` 的 `player` / `enemies` / `bosses` 均为空；
- 配套工具链：`npm run prep:assets`、`npm run hd:pipeline`、`node scripts/qa_hd_verify.mjs`（地面贴图接入可视化验证）。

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
npm run qa:site      # 官网响应式、OG 绝对图片、进入游戏与返回
npm run qa:longrun   # 长局多幕、强化、觉醒、检查点、延战与弹幕上限压测
npm run qa:v19       # v1.9 平衡验收：逐弹种碰撞 / 爆率统计 / EVO 联动 / AFK 必死测试
```

开发调试：URL 带 `?debug=1` 时会在 `window.__karmanGame` 暴露 Phaser 实例；带 `?play=1` 可直接进入游戏；带 `?site=1` 强制展示官网。游玩中按 `F9` 可实时显示物理碰撞调试层。

---

## 部署配置

构建产物位于 `dist/`，为纯静态站点，可直接部署到 GitHub Pages、Cloudflare Pages、Netlify 或任意静态托管服务。本项目通过 `.github/workflows/deploy-pages.yml` 在推送到 `main` 后自动构建并发布至 GitHub Pages，访问地址为 <https://peteliao.github.io/karman-breach/>。构建配置的 `base` 为相对路径 `./`，支持根路径与子路径访问。

社交平台（X / Telegram / Facebook 等）抓取链接预览时**不执行 JavaScript**，因此 `index.html` 中的 `og:image` / `twitter:image` 必须写成绝对 HTTPS 地址（当前为 `https://peteliao.github.io/karman-breach/share-og.png`），不能使用 `./share-og.png` 这类相对路径，否则 X 会显示灰色占位图。更换域名时请同步修改这两处 meta 及 `src/site/config.ts` 的 `siteUrl`。预览图由 `node scripts/generate-share-image.mjs` 生成（1200×630）。

---

## 常见问题

**卡门线突围需要下载或安装吗？**
不需要。游戏为纯浏览器运行，打开 <https://peteliao.github.io/karman-breach/> 点击「进入游戏」即可开玩；也可以通过「添加到主屏幕」以 PWA 方式离线使用。iOS 打开官网约 1.6 秒后会弹出底部引导条，点「查看步骤」按图示操作即可（Safari：底部分享 → 添加到主屏幕 → 右上角添加；微信等内置浏览器会先引导用 Safari 打开），暂缓后仍可从页脚「添加到主屏幕」再次打开步骤。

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
直接复制本页网址粘贴到 X / 微信 / Telegram 等平台，系统会根据 `index.html` 中的 `og:image` / `twitter:image` 元信息自动展示 1200 × 630 的分享预览图。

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
