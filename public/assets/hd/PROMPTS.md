# 高清素材生图规范与提示词库（HD Art Prompt Book）

本文件把《统一生图铁律》《主角机 / 敌机 / Boss 通用模板》《9 关无缝地形模板》《法线贴图 & 压缩流水线》落成**可直接复制、可直接投产**的规范，并与 `manifest.json`、`src/core/HdAssetLoader.ts` 的键名严格对齐。

> 仓库默认**零外置素材**：所有贴图由代码程序化生成并自动 Sobel 生成法线图。本目录中的高清素材是**可选热插拔**，缺失/404/解码失败均静默回退，不影响启动或游玩。

---

## 0. 统一生图铁律（否则拼进游戏一定像「廉价贴纸」）

| 铁律 | 锁定写法 / 要求 | 原因 |
| --- | --- | --- |
| 光照交给 Phaser 4 实时算 | 提示词必须锁死 `flat even ambient lighting, no cast shadows, top-down 90-degree orthographic` |  baked-in 的单边阳光 / 强投影会与 `LightRig` 的 12 路动态光源、爆炸火光、枪口闪光打架 |
| 视角与朝向 | `top-down 90-degree orthographic`，机体 `symmetrical ... pointing straight UP` | 俯视 90° 无透视倾斜，炮口朝正上，与锚定炮口 `muzzleOffsets` 对齐 |
| 背景 | 机体：`isolated centered on solid pure black background`（便于抠透明底）；地形：`NO text, NO aircraft` | 纯黑底配合边界连通抠图，不会误伤深色装甲板；地形可直接无缝平铺 |
| 禁止项 | `NO cast shadows, NO perspective tilt, NO motion blur, NO smoke, NO text, NO lens flare, NO vignette` | 避免把电影感静帧贴进 60 fps 弹幕场景 |
| 色调 | 地形 `desaturated slightly darkened low-contrast color grading`，让高亮弹幕跳出 | 弹幕识别优先于背景细节 |
| 尺寸 | 机体抠透明底 → WebP `1024px`（Boss）/ `512px`（主角机、敌机）；地形无缝 → `1080×1920` WebP，压至 `180~280 KB/张` | 控制 PWA `CacheFirst` 增量与移动端解码开销 |

**通用 Negative Prompt（所有机体图复用）：**

```text
cast shadow, directional sunlight, rim light, perspective tilt, 3/4 view, isometric, motion blur, smoke, fire, lens flare, vignette, text, watermark, logo, HUD, border, frame, multiple aircraft, cropped wings, glowing background, ground plane, reflection
```

### 开源合规推荐模型与素材源

* **优先开源权重本地模型**：Flux / SDXL + ComfyUI（本地部署，输出条款清晰，可商用与再分发）；或 **Blender 正交相机渲染**（`Orthographic` + `World` 均匀环境光 + 关闭阴影，最稳的「零投影」方案）。
* **CC0 素材补充**：[Kenney](https://kenney.nl/assets) 的 `Smoke Particles`、`Sci-Fi Sounds`、`Space Shooter Redux`、`Particle Pack`（均 CC0 1.0）。
* **合规登记**：每个落盘文件必须在 [`ASSETS_LICENSE.md`](../../../ASSETS_LICENSE.md) 的「外置素材登记表」中写明来源、作者、协议与是否需署名；AI 生成资产按第五节模板填写工具版本、提示词与人工后处理说明。禁止投放来源不明或商业游戏 rip 素材。

---

## 1. 文件命名与 `manifest.json` 键映射

**提示词示例中的扁平路径（`public/assets/hd/player.webp`、`boss_scorpion.webp`、`terrain/stage1_desert.webp`）是推荐的生产落盘路径。** `HdAssetLoader` 只按 `manifest.json` 的**键名**替换程序化贴图，路径相对 `/assets/hd/` 即可，因此扁平命名与 `manifest.example.json` 的子目录命名都能工作。

| 生图产物（落盘路径） | 法线贴图 | `manifest.json` 键 | 对应游戏内纹理 |
| --- | --- | --- | --- |
| `player.webp` | `player_n.webp` | `player` | 主角机 |
| `boss_scorpion.webp` | `boss_scorpion_n.webp` | `bosses.boss_scorpion` | Stage 01 沙暴巨蝎 |
| `boss_omega.webp` | `boss_omega_n.webp` | `bosses.boss_omega` | Stage 08 欧米伽星核母舰 |
| `terrain/stage1_desert.webp` | `terrain/stage1_desert_n.webp` | `terrain.stage1_desert.s1_far` | Stage 01 远景地形（慢速视差） |
| `terrain/stage1_desert_near.webp` | `terrain/stage1_desert_near_n.webp` | `terrain.stage1_desert.s1_near` | Stage 01 近景地形（1.0× 滚动） |

> **关键**：`STAGE_SCROLL_KEYS` 为每关定义了**两层**地形键 `sX_far`（视差 0.28×）与 `sX_near`（1.0×）。只投放一张 `stage1_desert.webp` 时登记为 `s1_far` 即可热插拔；若要两层都高清，再生成一张更近景/更大尺度的 `stage1_desert_near.webp` 登记为 `s1_near`。法线贴图与 diffuse **同尺寸、切线空间 RGB**，命名加后缀 `_n`。

---

## 2. 主角机 / 敌机 / Boss 通用提示词模板

> 抠背景 / 裁切对齐炮口中心 → 转 WebP `1024px`（Boss）/ `512px`（主角机、敌机）。

```text
Top-down 90-degree orthographic view game asset of [替换为对象描述], symmetrical aircraft pointing straight UP, hyper-detailed military sci-fi hard-surface armor plating, panel lines, rivets, recessed vents, glowing cyan cockpit canopy, metallic painted hull, PBR game texture quality, flat neutral even lighting, NO cast shadows, NO perspective tilt, NO motion blur, NO smoke, isolated centered on solid pure black background, AAA mobile shoot-em-up art style
```

### 2.1 主角机与关底 Boss 对象描述替换表

| 文件名 / manifest 键 | `[替换为对象描述]` |
| --- | --- |
| `player.webp` → `player` | `a sleek interceptor jet fighter, white-slate titanium fuselage with cyan energy trim and twin rear thrusters` |
| `boss_scorpion.webp` → `bosses.boss_scorpion` | `a massive desert-camo multi-legged mechanical scorpion land fortress with dual rotary drills and glowing teal plasma tail cannon` |
| `boss_guardian.webp` → `bosses.boss_guardian` | `an ancient emerald-jade twin-wing temple guardian aircraft with carved stone armor plates and glowing jade core` |
| `boss_ironclad.webp` → `bosses.boss_ironclad` | `a colossal dark gunmetal armored twin-tread land dreadnought with four wing turrets and hazard yellow stripes` |
| `boss_poseidon.webp` → `bosses.boss_poseidon` | `a nuclear-powered naval supercarrier warship with armored flight deck, twin reactor vents and glowing blue arc towers` |
| `boss_frostfang.webp` → `bosses.boss_frostfang` | `a brutal arctic icebreaker fortress with serrated steel prow, cryo cannons and pale frost-blue energy ribs` |
| `boss_drill.webp` → `bosses.boss_drill` | `a subterranean magma foundry giant drill rig with twin tungsten augers, heat-shielded boiler plates and glowing orange core` |
| `boss_halo.webp` → `bosses.boss_halo` | `a orbital defense halo ring citadel with concentric gun platforms, neon magenta conduits and central beam emitter` |
| `boss_omega.webp` → `bosses.boss_omega` | `a monolithic alien obsidian and silver orbital carrier mothership with three-ring glowing emerald quantum core and sharp geometric armor plates` |
| `boss_seraph.webp` → `bosses.boss_seraph` | `a golden six-winged ancient seraph drone nexus with feathered solar panels and radiant amber halo core` |

其中 `boss_scorpion`、`boss_ironclad`、`boss_omega` 三条为规范原文示例，其余按同一硬表面军武语汇与关卡配色补齐。主角机与 Boss 建议 `1024px` 长边，透明底 PNG → WebP（无损透明通道，压缩质量 82）。

### 2.2 中 Boss 与敌机（可选扩展）

9 款中 Boss 纹理键：`mb_drillbastion`、`mb_totemaltar`、`mb_railbattery`、`mb_catamaran`、`mb_prismhive`、`mb_caster`、`mb_cyberinterceptor`、`mb_triwarp`、`mb_goldwarden`；敌机纹理键见 `src/config/stages/types.ts` 的 `ENEMY_STATS`（`e_scout`、`e_interceptor`、`e_bomber`、`e_tank`、`e_fortress` 等）。

沿用同一模板，仅替换 `[替换为对象描述]` 与尺寸建议：

* 中 Boss：`512px` 长边，透明底，注册到 `miniBosses.<纹理键>`；炮塔 `boss_part` 单独出图时保持炮口在几何中心上方 14px。
* 敌机：可逐张出 `256px` 透明底 WebP 注册到 `enemies.<纹理键>`，或按 Free Texture Packer 合并为 `enemies.webp` + `enemies.json`（纹理帧名必须与 `e_scout` 等基准键一致）注册到 `enemies.atlas`。

---

## 3. 9 关无缝地形底图提示词模板

> 开启 seamless / tiling 模式 → `1080×1920` WebP，压至 `180~280 KB/张`；对应法线 `*_n.webp` 建议 `-q 90` 或无损保留切线精度。

```text
Seamless tileable top-down 90-degree orthographic game background texture of [替换为地形描述], desaturated slightly darkened low-contrast color grading so bright arcade projectiles pop clearly on top, rich micro surface grit and weathering, flat even lighting with NO harsh cast shadows, NO text, NO aircraft, AAA mobile shooter environment texture
```

### 3.1 地形描述替换表（按关卡 ID）

| 文件 / manifest 键 | `[替换为地形描述]` |
| --- | --- |
| `terrain/stage1_desert.webp` → `terrain.stage1_desert.s1_far` | `arid ochre desert dunes, faint tank tracks, half-buried weathered sandstone ruins and dry rocky gullies` |
| `terrain/stage2_jungle.webp` → `terrain.stage2_jungle.s2_far` | `dense emerald rainforest canopy, moss-covered carved temple flagstones and faint vine-choked stone paths` |
| `terrain/stage3_base.webp` → `terrain.stage3_base.s3_far` | `industrial military airbase concrete grid slabs, worn asphalt runway markings, oil stains, subtle metal drainage grates and maintenance hatches` |
| `terrain/stage4_ocean.webp` → `terrain.stage4_ocean.s4_far` | `deep stormy dark-blue open ocean water with subtle rolling swell ripples and sparse white sea foam` |
| `terrain/stage5_arctic.webp` → `terrain.stage5_arctic.s5_far` | `matte pale blue-grey arctic glacier ice sheets, deep indigo crevasses, scattered frost snow drifts` |
| `terrain/stage6_volcano.webp` → `terrain.stage6_volcano.s6_far` | `dark porous basalt volcanic foundry floor split by winding molten orange-red magma channels and soot` |
| `terrain/stage7_city.webp` → `terrain.stage7_city.s7_far` | `rain-slick dark neon megacity rooftops, muted cyan and magenta light strips, elevated maglev rails and rooftop vents` |
| `terrain/stage8_space.webp` → `terrain.stage8_space.s8_far` | `deep cosmic dark starfield with subtle muted violet-indigo nebula dust clouds, vast calm negative space` |
| `terrain/stageEX_sky.webp` → `terrain.stageEX_sky.sEX_far` | `pale gold ancient floating temple marble tiles in soft cloud haze, faded geometric inlays and weathered stone seams` |

> 近景层（可选）：在同描述前加 `closer larger-scale detail, higher contrast micro relief`，输出为 `terrain/<stageId>_near.webp`，登记到 `sX_near`。法线贴图对地形启用 **wrap 环绕梯度**，保证 Sobel 在四边接缝处不断裂。

---

## 4. 一键法线贴图 & 压缩流水线

### 4.1 推荐：项目内置一键脚本（`npm run hd:pipeline`）

把生图得到的原始 PNG/WebP 放到 `public/assets/hd/_raw/`（文件名按第 1、2、3 节，例如 `player.png`、`boss_scorpion.png`、`terrain/stage1_desert.png`），然后执行：

```bash
npm run hd:pipeline             # 一键：抠背景 → 裁切对齐 → 缩放 → 法线 → WebP → 同步 manifest
npm run hd:pipeline -- --dry-run # 只输出尺寸/体积/接缝指标，不落盘
npm run hd:pipeline -- --raw <dir> --out <dir> --normal-lossless
```

脚本能力（零新增 npm 依赖，复用本地 Chrome/Edge 的 Canvas 编码）：

1. **纯黑底抠图**：从图像边界做连通域泛洪，只移除与画面边缘相连的纯黑背景，并按阈值做软边 alpha 羽化 —— 深色装甲板内部的黑色缝隙不会被误抠掉。
2. **裁切对齐炮口中心**：按 alpha 包围盒裁切，水平居中、炮口朝正上，等比缩放到目标长边（Boss 1024 / 主角机与敌机 512），绝不拉伸。
3. **无缝地形**：等比 cover + 居中裁切为 `1080×1920`，输出左右/上下接缝平均色差指标，便于确认 seamless 模式是否生效。
4. **Sobel 切线空间法线**：与 `src/core/NormalMapGen.ts` 同一算法与强度（机体 2.6~2.8、地形 3.0 且 `wrap=true`），透明像素法线填平为 `(128,128,255)`，导出 `<name>_n.webp`（默认 `-q 90` 等价质量 0.90，`--normal-lossless` 保留无损切线精度）。
5. **WebP 压缩**：diffuse 质量 0.82；地形自动检查是否落在 `180~280 KB` 区间，超出时给出降质/提质建议。
6. **manifest 同步**：自动合并写入 `public/assets/hd/manifest.json`（保留已有条目），并打印 `ASSETS_LICENSE.md` 登记行模板。

### 4.2 手工路线（Laigter + cwebp / Squoosh）

1. 抠背景 / 裁切对齐炮口中心 → 打开 **Laigter**（免费开源），拖入每张 PNG，导出对应 `_n.png` 法线贴图（地形勾选 seamless/wrap）。
2. 用 **Free Texture Packer** 合并小图集（帧名对齐 `e_scout` 等基准键），再用 `cwebp -q 82` 批量转 WebP；法线贴图用 `cwebp -q 90` 或无损保留切线精度：
   ```bash
   cwebp -q 82  player.png      -o player.webp
   cwebp -q 90  player_n.png    -o player_n.webp
   cwebp -q 82  terrain/stage1_desert.png   -o terrain/stage1_desert.webp
   cwebp -q 90  terrain/stage1_desert_n.png -o terrain/stage1_desert_n.webp
   ```
3. 放进 `public/assets/hd/` 并在 `manifest.json` 登记路径，刷新页面 —— **Phaser 4 立即加载高清贴图 + 实时法线受光**，武器开火与爆炸火光会实时打在金属铆钉与岩石褶皱上。

---

## 5. 投产前自查清单

- [ ] 机体图无任何投影 / 单边阳光 / 透视倾斜 / 运动模糊 / 烟雾 / 文字，纯黑背景且四周连通。
- [ ] 机体朝正上、左右对称，炮口位置与 `muzzleOffsets` / `partOffsets` 对齐；透明底无黑边残留。
- [ ] 地形为无缝平铺，四边接缝色差小，且压暗去饱和使高亮弹幕清晰可辨。
- [ ] 每张 diffuse 都有同尺寸 `<name>_n.webp` 切线空间法线图；地形法线已 wrap。
- [ ] `manifest.json` 为合法 JSON，键名与 `src/core/HdAssetLoader.ts` 支持的键一致；`assets/hd/**` 不进入 Service Worker 预缓存。
- [ ] 每个文件均在 `ASSETS_LICENSE.md` 登记，AI 生成资产已按声明模板填写工具、提示词与人工修改记录。
