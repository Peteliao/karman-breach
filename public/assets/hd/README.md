# 高清外置素材热插拔目录（`/assets/hd/`）

本目录是**可选**的高清素材投放点。仓库默认只带一个空的 `manifest.json`，游戏完全依靠程序化贴图 + 自动生成的 Sobel 法线贴图运行，不需要任何外部素材。

## 工作方式

- 把高清 WebP 贴图、同名尺寸的切线空间法线贴图（`_n.webp`，R/G/B = 法线 XYZ 映射到 0..255）放进本目录，并在 `manifest.json` 中登记。
- 启动时 `src/core/HdAssetLoader.ts` 读取清单并加载核心素材；切关前按 `terrain.<stageId>` 按需加载该关地形。
- 任何条目缺失、404 或解码失败都会被静默忽略，自动回退到程序化贴图与自动法线图，**不会产生任何报错或中断**。
- HD 贴图**不会**进入首屏预缓存；Service Worker 对 `/assets/hd/.*\.(webp|png|ogg|mp3|json)$` 使用 `CacheFirst`（上限 60 条 / 90 天），玩家玩过哪一关就永久离线缓存哪一关。
- `sfx` 中登记的真实采样（推荐 CC0 OGG）会在解码成功后被优先播放，替代对应的 Web Audio 合成音效。

## 双战机皮肤（按地图明暗自动切换）

`manifest.json` 支持两个主角机条目：

| manifest 键 | 基准键 | 用途 |
| --- | --- | --- |
| `player` | `player` | **亮色地图**皮肤（蓝白涂装） |
| `playerDark` | `player_dark` | **暗色地图**皮肤（红灰涂装） |

关卡 → 皮肤的映射由 `src/core/HdPlayerSkin.ts` 按实测地图亮度决定（阈值 0.35）：
亮图（荒漠 0.63 / 冰原 0.73 / 浮空圣殿 0.68 / 军事基地 0.40）用 `player`，
暗图（雨林 0.30 / 海峡 0.22 / 熔岩 0.20 / 霓虹都市 0.22 / 近地轨道 0.22）用 `playerDark`。
标题页战机随「起点关卡」选择实时切换；游戏内切关（含 3→EX 隐藏关分支）自动换肤。
任一皮肤缺失时回退到程序化贴图，不会静默串用另一款皮肤。
HD 贴图加载后显示尺寸自动归一化到程序化基准（64×88），碰撞判定不受影响。

## 参考样式图（`_reference/`）

`_reference/weapon-styles.jpg`（武器弹幕样式）与 `_reference/enemy-styles.jpg`（敌舰全家福）为**样式参考图**，不参与运行时加载：

- 弹幕贴图保持程序化生成——弹幕可读性（判定点小于白核、色板区分敌我）是核心玩法保证，不换外置图。
- 敌舰全家福已通过 `npm run slice:enemies` 切分为单件贴图并登记进 `enemies.*`（侧视图单位如驱逐舰/潜艇除外）。

## 高清素材生产（提示词库 + 一键流水线）

- **[PROMPTS.md](./PROMPTS.md)**：统一生图铁律（锁死 `flat even ambient lighting, no cast shadows, top-down 90-degree orthographic`）、主角机 / 9 大 Boss / 敌机 / 9 关无缝地形的完整提示词模板、开源合规模型与 Kenney CC0 推荐、投产自查清单。
- **一键流水线**：把生成的原始图放进 `public/assets/hd/_raw/`，执行 `npm run hd:pipeline`，自动完成纯黑底连通域抠图 → 炮口居中裁切 → 1024/512 或 1080×1920 缩放 → Sobel 切线空间法线 → WebP 压缩（diffuse q82 / normal q90，或 `--normal-lossless`）→ 同步 `manifest.json` → 输出许可登记行。支持 `--dry-run` 先看体积与接缝指标。
- **维护者素材预处理**：`npm run prep:assets -- <素材文件夹>` 把风格参考图加工为流水线输入（地图镜像回文平铺为无缝地形 + 亮度测量 + 飞船最大连通域抠图/旋转鼻头朝上）；`npm run slice:enemies` 把敌舰全家福参考图切分为 `e_*.png`（先 `probe` 出拼图人工核验，再 `emit`）。
- **命名约定**：`player.webp`、`boss_scorpion.webp`、`terrain/stage1_desert.webp` 与对应的 `_n.webp`；脚本会自动映射到 `player`、`bosses.boss_scorpion`、`terrain.stage1_desert.s1_far` 等清单键。每关有 `sX_far` / `sX_near` 两层地形键，单层投放时映射为 `sX_far` 即可。
- **手工路线**：Laigter 导出 `_n.png` + Free Texture Packer 合并图集 + `cwebp -q 82` / `-q 90`，详见 `PROMPTS.md` 第 4 节。

## 清单结构

完整示例见 `manifest.example.json`：

| 字段 | 说明 |
| --- | --- |
| `player` | `{ "url", "normalMap"? }` — 主角机贴图（基准键 `player`） |
| `enemies` | `{ "<纹理键>": { "url", "normalMap"? } }` 或 `atlas: { image, json, normalMap? }`（图集帧名需与基准键一致，如 `e_scout`） |
| `bosses` | `{ "boss_xxx": { "url", "normalMap"? } }` |
| `miniBosses` | `{ "mb_xxx": { "url", "normalMap"? } }` |
| `terrain` | `{ "<stageId>": { "s1_far": {...}, "s1_near": {...} } }` — 键见 `STAGE_SCROLL_KEYS` |
| `particles` | `{ "fx_atlas": { image, json, normalMap? } }`（可选） |
| `sfx` | `{ "<音效名>": "sfx/xxx.ogg" }`（可选） |

## 版权要求

放入本目录的每一个文件都必须在 `ASSETS_LICENSE.md` 中登记来源与许可（CC0 / 自研 / 已获授权），推荐使用 [Kenney](https://kenney.nl/assets) 的 CC0 素材包。禁止投放未授权的商业素材。
