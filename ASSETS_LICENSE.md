# 素材与许可说明（ASSETS_LICENSE）

本文件用于清晰划分 **卡门线突围（Karman Breach）** 仓库内两类不同的权利对象：

1. **源代码**（`src/`、`scripts/`、`vite.config.ts` 等）
2. **美术 / 音频素材**（程序化生成资产，以及可选的 `/assets/hd/` 外置高清素材）

> 目标：保证仓库在「开箱即玩、零外链」的前提下，任何外置素材的引入都有据可查、100% 合规。

---

## 一、代码协议

- 本仓库根目录的 [`LICENSE`](./LICENSE) 为 **GNU General Public License v3.0（GPL-3.0-only）**，`package.json` 中亦声明为 `GPL-3.0-only`。在仓库维护者正式变更 `LICENSE` 之前，**代码以根目录 `LICENSE` 为准**。
- 如果你计划将代码改为 **MIT** 协议再发布（例如参考本项目的素材规范模板时），请同时替换根目录 `LICENSE` 文本、`package.json` 的 `license` 字段与 README 徽章；`src/` 中所有源文件均未内嵌与 GPL 冲突的第三方代码，Phaser 4 本身为 MIT 协议，可平滑切换。
- 源码中**没有**包含任何闭源、付费或来源不明的第三方素材、字体文件、音频采样或图片。
- 游戏内所有视觉与听觉内容在无外置素材时均由代码实时生成：
  - 贴图：`src/core/Art.ts`、`BackgroundArt.ts`、`BossArt.ts`、`FxTextures.ts`、`LootTextures.ts`、`PostFxTextures.ts`（Canvas 2D 程序化绘制）；
  - 法线贴图：`src/core/NormalMapGen.ts`（对上述程序化贴图做 Sobel 亮度转切线空间法线，运行期生成，不落盘、不依赖外部文件）；
  - 音频：`src/systems/AudioManager.ts`（Web Audio API 振荡器 / 噪声 / 滤波 / 卷积混响合成）。

---

## 二、程序化生成资产

| 资产 | 生成方式 | 许可 |
| --- | --- | --- |
| 战机、敌机、Boss、中 Boss、弹幕、地形、粒子、UI 图标 | `src/core/*.ts` Canvas 2D 绘制 | 与代码同协议（GPL-3.0，见根目录 `LICENSE`） |
| 法线贴图、冲击波置换图、丝带渐变图、转场云墙 | `NormalMapGen.ts`、`PostFxTextures.ts` 运行期生成 | 与代码同协议 |
| BGM、音效、卷积混响脉冲响应 | `AudioManager.ts` Web Audio 合成 | 与代码同协议 |

这些资产随代码一起分发，无需额外署名，也无需网络请求。

---

## 三、外置素材（`public/assets/hd/`）署名规范

`public/assets/hd/manifest.json` **默认为空**。当维护者或贡献者向 `public/assets/hd/` 添加高清贴图、法线贴图或音频采样时，必须遵守以下规则：

1. **只允许**以下来源：
   - **CC0 / Public Domain**（推荐 Kenney、OpenGameArt 的 CC0 条目等）；
   - **项目自研**（自绘、自录或使用 AI 工具生成且工具条款允许商用与再分发）；
   - **已获得明确书面授权**可再分发的素材（需在下方表格注明授权方与期限）。
2. **禁止**投放任何未授权的商业素材、影视 / 游戏 rip、来源不明的地图瓦片或从第三方游戏提取的音频。
3. 每个文件必须登记到下方「外置素材登记表」，并说明对应 `manifest.json` 条目、来源 URL、协议与是否要求署名。
4. 如果素材协议要求署名（如 CC-BY），署名必须同时出现在游戏内「制作人员 / 致谢」区域或随仓库分发的说明文件中。
5. 新增或替换素材后，请确认 `manifest.json` 是合法 JSON，且不带 `assets/hd/**` 进入 Service Worker 预缓存列表（`vite.config.ts` 已通过 `globIgnores` 保证）。
6. **统一生图铁律**：所有自研 / AI 生成贴图须遵循 [`public/assets/hd/PROMPTS.md`](./public/assets/hd/PROMPTS.md) 的锁定提示词 —— `flat even ambient lighting, no cast shadows, top-down 90-degree orthographic`，禁止强投影、单边阳光、透视倾斜与运动模糊；光照统一交给 Phaser 4 的 `LightRig` 实时计算。优先使用**开源权重本地模型**（Flux / SDXL / ComfyUI）或 **Blender 正交渲染**；地形开启 seamless/tiling 并输出 `1080×1920` WebP（180~280 KB/张）与同尺寸 wrap 法线图。可用 `npm run hd:pipeline` 一键完成抠图、裁切、法线与压缩并生成登记行。

### 3.0 推荐开源工具链

| 工具 / 素材源 | 用途 | 许可 / 条款要点 |
| --- | --- | --- |
| **Flux / SDXL + ComfyUI**（本地开源权重） | 机体与无缝地形生图 | 权重与输出按各自开源许可核查，确认允许商用与再分发后登记；保存提示词与模型版本 |
| **Blender**（Orthographic + 均匀环境光、关闭阴影） | 硬表面机体与法线烘焙 | 开源（GPL），自研产出随本项目分发 |
| **Laigter / Free Texture Packer / cwebp** | 法线贴图导出、图集打包、WebP 压缩 | 免费开源工具；仅处理产物，不改变素材许可 |
| **Kenney CC0**（见第四节） | `Smoke Particles`、`Sci-Fi Sounds`、`Space Shooter Redux` 等 | CC0 1.0，无强制署名（建议致谢） |

### 3.1 外置素材登记表（模板）

| 文件（`public/assets/hd/…`） | 类型 | 对应 manifest 键 | 来源 / 作者 | 协议 | 是否需署名 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| _（示例，实际投放时删除）_ `ships/player.webp` | 主角机高清贴图 | `player.url` | 自研 / 作者名 | CC0 / 自研 | 否 | 512×704，透明背景 |
| `ships/player_n.webp` | 主角机法线贴图 | `player.normalMap` | 自研（NormalMapGen 导出） | CC0 / 自研 | 否 | 与 diffuse 同尺寸，切线空间 |
| `terrain/stage1_desert_far.webp` | Stage 01 远景地形 | `terrain.stage1_desert.s1_far.url` | 自研 / 作者名 | CC0 / 自研 | 否 | 1080×1920，纵向无缝 |
| `sfx/explosion.ogg` | 爆炸采样 | `sfx.explosion` | Kenney Sci-Fi Sounds | CC0 1.0 | 否（建议致谢） | 48 kHz 单声道 OGG |

### 3.2 当前已登记的外置素材

> 2027-01-01 首批投放：维护者提供的风格参考图（根目录 `地图及战机、敌舰、武器样式/`）经
> `npm run prep:assets` + `npm run hd:pipeline` 加工为 WebP 贴图 + Sobel 法线图。
> 来源声明：维护者自有素材（AI 生成风格图），**工具服务条款与再分发许可由维护者自行确认后在此补填**。

| 文件（`public/assets/hd/…`） | 类型 | 对应 manifest 键 | 来源 / 作者 | 协议 | 是否需署名 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| `player.webp` + `player_n.webp` | 主角机（亮色地图皮肤） | `player.url` / `.normalMap` | 维护者提供 | 自研 / 待确认 | 否 | 424×512，透明背景，源图 `#478` |
| `player_dark.webp` + `player_dark_n.webp` | 主角机（暗色地图皮肤） | `playerDark.url` / `.normalMap` | 维护者提供 | 自研 / 待确认 | 否 | 494×512，透明背景，源图 `#479` |
| `boss_ironclad.webp` + `boss_ironclad_n.webp` | Stage 03 铁幕陆地战列舰 | `bosses.boss_ironclad.*` | 维护者提供 | 自研 / 待确认 | 否 | 408×1024，源图 `#480` 旋转鼻头朝上 |
| `boss_omega.webp` + `boss_omega_n.webp` | Stage 08 欧米伽星核母舰 | `bosses.boss_omega.*` | 维护者提供 | 自研 / 待确认 | 否 | 713×1024，源图 `#481` |
| `terrain/stage1_desert_near.webp` + `_n.webp` | Stage 01 主战场地面 | `terrain.stage1_desert.s1_near.*` | 维护者提供 | 自研 / 待确认 | 否 | 1080×1920，镜像回文平铺纵向无缝，源图 `#469` |
| `terrain/stage2_jungle_near.webp` + `_n.webp` | Stage 02 主战场地面 | `terrain.stage2_jungle.s2_near.*` | 维护者提供 | 自研 / 待确认 | 否 | 1080×1920，源图 `#470` |
| `terrain/stage3_base_near.webp` + `_n.webp` | Stage 03 主战场地面 | `terrain.stage3_base.s3_near.*` | 维护者提供 | 自研 / 待确认 | 否 | 1080×1920，源图 `#471` |
| `terrain/stage4_ocean_near.webp` + `_n.webp` | Stage 04 主战场地面 | `terrain.stage4_ocean.s4_near.*` | 维护者提供 | 自研 / 待确认 | 否 | 1080×1920，源图 `#472` |
| `terrain/stage5_arctic_near.webp` + `_n.webp` | Stage 05 主战场地面 | `terrain.stage5_arctic.s5_near.*` | 维护者提供 | 自研 / 待确认 | 否 | 1080×1920，源图 `#473` |
| `terrain/stage6_volcano_near.webp` + `_n.webp` | Stage 06 主战场地面 | `terrain.stage6_volcano.s6_near.*` | 维护者提供 | 自研 / 待确认 | 否 | 1080×1920，源图 `#474` |
| `terrain/stage7_city_near.webp` + `_n.webp` | Stage 07 主战场地面 | `terrain.stage7_city.s7_near.*` | 维护者提供 | 自研 / 待确认 | 否 | 1080×1920，源图 `#475` |
| `terrain/stage8_space_near.webp` + `_n.webp` | Stage 08 主战场地面 | `terrain.stage8_space.s8_near.*` | 维护者提供 | 自研 / 待确认 | 否 | 1080×1920，源图 `#476` |
| `terrain/stageEX_sky_near.webp` + `_n.webp` | EX 主战场地面 | `terrain.stageEX_sky.sEX_near.*` | 维护者提供 | 自研 / 待确认 | 否 | 1080×1920，源图 `#477` |
| `e_scout.webp` + `_n.webp` | 侦察机 | `enemies.e_scout.*` | 维护者提供（敌舰全家福切分） | 自研 / 待确认 | 否 | 源图 `#483` r0c0，经 `npm run slice:enemies` |
| `e_interceptor.webp` + `_n.webp` | 截击机 | `enemies.e_interceptor.*` | 同上 | 自研 / 待确认 | 否 | `#483` r0c1 |
| `e_drone.webp` + `_n.webp` | 无人机 | `enemies.e_drone.*` | 同上 | 自研 / 待确认 | 否 | `#483` r0c2 |
| `e_bomber.webp` + `_n.webp` | 轰炸机 | `enemies.e_bomber.*` | 同上 | 自研 / 待确认 | 否 | `#483` r0c3 |
| `e_gunship.webp` + `_n.webp` | 武装炮艇 | `enemies.e_gunship.*` | 同上 | 自研 / 待确认 | 否 | `#483` r0c4 |
| `e_transport.webp` + `_n.webp` | 丛林运输机 | `enemies.e_transport.*` | 同上 | 自研 / 待确认 | 否 | `#483` r0c5 |
| `e_stealth.webp` + `_n.webp` | 隐身机 | `enemies.e_stealth.*` | 同上 | 自研 / 待确认 | 否 | `#483` r1c0 |
| `e_blitz.webp` + `_n.webp` | 掠翼突袭机 | `enemies.e_blitz.*` | 同上 | 自研 / 待确认 | 否 | `#483` r1c1 |
| `e_runwayPlane.webp` + `_n.webp` | 跑道战机 | `enemies.e_runwayPlane.*` | 同上 | 自研 / 待确认 | 否 | `#483` r1c3 |
| `e_tank.webp` + `_n.webp` | 主战坦克 | `enemies.e_tank.*` | 同上 | 自研 / 待确认 | 否 | `#483` r1c4 |
| `e_turret.webp` + `_n.webp` | 防空炮塔 | `enemies.e_turret.*` | 同上 | 自研 / 待确认 | 否 | `#483` r2c1 |
| `e_hiddenTurret.webp` + `_n.webp` | 石像炮台（潜伏态） | `enemies.e_hiddenTurret.*` | 同上 | 自研 / 待确认 | 否 | `#483` r2c2 |
| `e_hiddenTurret_awake.webp` + `_n.webp` | 石像炮台（苏醒态） | `enemies.e_hiddenTurret_awake.*` | 同上 | 自研 / 待确认 | 否 | 与潜伏态同源图 `#483` r2c2 |
| `e_energyTower.webp` + `_n.webp` | 能量炮塔 | `enemies.e_energyTower.*` | 同上 | 自研 / 待确认 | 否 | `#483` r2c5 |
| `e_fortress.webp` + `_n.webp` | 地面堡垒 | `enemies.e_fortress.*` | 同上 | 自研 / 待确认 | 否 | `#483` r3c0 |
| `e_missileTruck.webp` + `_n.webp` | 导弹车 | `enemies.e_missileTruck.*` | 同上 | 自研 / 待确认 | 否 | `#483` r3c1 |
| `e_laserEmitter.webp` + `_n.webp` | 激光发射器 | `enemies.e_laserEmitter.*` | 同上 | 自研 / 待确认 | 否 | `#483` r3c2 |
| `e_oilTank.webp` + `_n.webp` | 燃油罐车 | `enemies.e_oilTank.*` | 同上 | 自研 / 待确认 | 否 | `#483` r3c3 |
| `e_valve.webp` + `_n.webp` | 液氮冷却阀 | `enemies.e_valve.*` | 同上 | 自研 / 待确认 | 否 | `#483` r3c4 |
| `e_commTower.webp` + `_n.webp` | 加密通信塔 | `enemies.e_commTower.*` | 同上 | 自研 / 待确认 | 否 | `#483` r3c5 |
| `_reference/weapon-styles.jpg` | 武器弹幕样式参考图（不参与运行时加载） | —（仅参考） | 维护者提供 | 自研 / 待确认 | 否 | 源图 `#482`，弹幕仍为程序化生成以保证可读性 |
| `_reference/enemy-styles.jpg` | 敌舰样式参考图（切分母本） | —（仅参考） | 维护者提供 | 自研 / 待确认 | 否 | 源图 `#483` 原图 |

> 注：所有 `_n.webp` 法线贴图均由流水线 Sobel 自动导出（自研，CC0），随对应 diffuse 同键登记。
> 源图编号指根目录 `地图及战机、敌舰、武器样式/微信图片_20270101101433_<编号>_5.jpg/png`。

---

## 四、Kenney CC0 素材推荐条目（可选替换 / 扩充）

以下均为 [Kenney](https://kenney.nl/assets) 发布的 **CC0 1.0 Universal** 素材包，可用于替换或补充程序化美术与合成音效（需自行下载、转换为 WebP/OGG 并按第三节登记）：

| Kenney 素材包 | 许可 | 适配位置 | 建议用法 |
| --- | --- | --- | --- |
| **Space Shooter Redux** | CC0 1.0 | `player`、`enemies`、`bosses` | 主角机 / 敌机贴图；建议重绘或缩放为 2× 尺寸后导出 WebP |
| **Space Shooter Extension** | CC0 1.0 | `bosses`、`miniBosses` | 大型 Boss 舰体与炮塔贴图 |
| **Topdown Tanks Redux** | CC0 1.0 | `enemies`（地面单位 `e_tank` 等） | 地面坦克 / 炮塔 |
| **Particle Pack** | CC0 1.0 | `particles`（`fx_atlas`） | 爆炸、烟雾、火花图集（打包为 TexturePacker JSON Hash） |
| **Smoke Particles** | CC0 1.0 | `particles`（`fx_atlas`） | 烟雾/尘暴叠层粒子，用于沙暴、熔岩与爆炸余烟 |
| **Sci-Fi Sounds** | CC0 1.0 | `sfx`（`explosion`、`bossExplosion`、`shieldBreak` 等） | 真实枪炮 / 爆炸采样，OGG 编码 |
| **Interface Sounds** | CC0 1.0 | `sfx`（`click`、`pickup`、`lootCrystal` 等） | 按钮与拾取反馈 |
| **Digital Audio** | CC0 1.0 | `sfx`（`orbitalCharge`、`energy`、`chrono`） | 能量武器与科技风格音效 |

> 说明：Kenney 素材包整体为 CC0，不强制署名，但本项目建议在 README / 游戏制作人员名单中致谢 `Kenney (kenney.nl)`。请勿将素材包中的字体、Logo 或预览图当作可商用商标使用。

---

## 五、自研 / AI 生成资产声明位（模板）

若使用 AI 图像 / 音频生成工具制作高清素材，请复制以下声明并逐条填写，覆盖对应文件：

```
### 自研 / AI 生成资产声明

- 适用文件：public/assets/hd/<目录>/<文件名>
- 对应 manifest 键：<player / enemies.atlas / terrain.stageX / ...>
- 制作方式：自绘 / 自录 / AI 生成（工具名称与版本：____________）
- 生成日期：YYYY-MM-DD
- 人工修改内容：<裁切 / 调色 / 重绘 / 法线烘焙 / 无缝拼接 等>
- 工具服务条款核查：确认输出可用于商业用途与再分发（是 / 否）
- 原始提示词 / 工程文件存档位置：<仓库外路径或内部链接>
- 声明人 / 联系方式：____________
- 许可声明：本资产由项目作者原创或经工具条款许可，随项目以 CC0 1.0 / GPL-3.0 兼容方式分发（二选一）
```

---

## 六、发布前合规自查清单

- [ ] `public/assets/hd/` 中每个文件都能在 3.1 表中找到对应行（或属于程序化生成）。
- [ ] 没有任何文件来自未授权的商业游戏、影视作品或收费素材包。
- [ ] 要求署名的素材已在游戏内或 README 中署名。
- [ ] `manifest.json` 为合法 JSON；缺失的文件只会静默回退到程序化贴图，不会阻断启动。
- [ ] `npm run build` 后 `dist/sw.js` 含 `/assets/hd/` 的 `CacheFirst` 规则，且预缓存清单中**不含** `assets/hd/**`。
- [ ] 根目录 `LICENSE` 与 `package.json` 的 `license` 字段一致（当前为 GPL-3.0-only）。
