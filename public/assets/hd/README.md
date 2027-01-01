# 高清外置素材热插拔目录（`/assets/hd/`）

本目录当前**只保留 9 关主战场地面高清贴图**（`terrain/*.webp` 与对应 `_n.webp` 法线图）。主角战机、敌机、Boss 以及全部武器/弹幕沿用 v1.7 的程序化生成美术，保持原有造型与判定手感。

## 工作方式

- `manifest.json` 仅登记 `terrain.<stageId>` 的 9 项；`player` 为 `null`，`enemies` / `bosses` / `miniBosses` / `particles` / `sfx` 均为空。
- 启动时 `src/core/HdAssetLoader.ts` 读取清单；切关前按 `terrain.<stageId>` 按需加载该关地形，1080×1920 贴图以 0.5 tileScale 渲染保持构图比例。
- 任何条目缺失、404 或解码失败都会被静默忽略，自动回退到程序化贴图与自动法线图，**不会产生任何报错或中断**。
- HD 贴图**不会**进入首屏预缓存；Service Worker 对 `/assets/hd/.*\.(webp|png|ogg|mp3|json)$` 使用 `CacheFirst`（上限 60 条 / 90 天），玩家玩过哪一关就永久离线缓存哪一关。

## 美术基线

- **战机 / 武器 / 敌机 / Boss**：由 `src/core/Art.ts`、`src/core/BackgroundArt.ts`、`src/core/BossArt.ts`、`src/config/weapons.ts` 与 `src/systems/weapons/` 程序化生成（v1.7 基线），弹幕贴图与判定点保持原样以确保可读性。
- **9 关地面**：维护者提供的风格参考图经 `npm run prep:assets` + `npm run hd:pipeline` 加工为 1080×1920 镜像回文无缝 WebP + Sobel 法线，逐文件登记于 `ASSETS_LICENSE.md`。

## 扩展生产（可选）

如需未来再次投放外置贴图，可参考 [PROMPTS.md](./PROMPTS.md) 与 `manifest.example.json`；`npm run hd:pipeline` 支持抠图、炮口居中、Sobel 法线、WebP 压缩与清单同步。放入本目录的每一个文件都必须在 `ASSETS_LICENSE.md` 中登记来源与许可（CC0 / 自研 / 已获授权）。
