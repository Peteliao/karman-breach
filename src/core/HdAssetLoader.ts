import Phaser from 'phaser';
import { audio } from '../systems/AudioManager';

/**
 * HD asset hot-plug loader.
 *
 * The game is 100% playable with zero external assets: every texture is drawn
 * procedurally at boot. `public/assets/hd/manifest.json` lets a maintainer drop
 * in higher-resolution WebP diffuse + `_n.webp` normal maps (and optional CC0
 * OGG samples) that are picked up automatically:
 *
 *   - Missing manifest, empty manifest, 404s or decode failures are swallowed:
 *     the procedural texture + procedural normal map simply stay in place.
 *   - Stage terrain is loaded per stage (and cached forever by the service
 *     worker CacheFirst rule), so only the stages a player actually visits are
 *     downloaded.
 *   - HD images are registered under `hd_<baseKey>` (or as atlas frames) and
 *     resolved lazily by every entity, so textures already on screen are
 *     re-skinned as soon as a batch finishes (`kb:hd-ready` game event).
 */

export interface HdImageEntry {
  url?: string;
  normalMap?: string;
}

export interface HdAtlasEntry {
  image?: string;
  json?: string;
  normalMap?: string;
}

export interface HdManifest {
  version?: number;
  player?: HdImageEntry;
  /** Dark-map fighter skin (selected per stage by src/core/HdPlayerSkin.ts). */
  playerDark?: HdImageEntry;
  enemies?: Record<string, HdImageEntry | HdAtlasEntry | undefined>;
  bosses?: Record<string, HdImageEntry>;
  miniBosses?: Record<string, HdImageEntry>;
  terrain?: Record<string, Record<string, HdImageEntry>>;
  particles?: Record<string, HdAtlasEntry>;
  sfx?: Record<string, string>;
}

export interface HdReadyPayload {
  kind: 'core' | 'terrain' | 'atlas' | 'sfx';
  stageId?: string;
  keys: string[];
}

export const HD_READY_EVENT = 'kb:hd-ready';

export interface ResolvedTexture {
  key: string;
  frame?: string;
}

class HdAssetLoaderImpl {
  private game: Phaser.Game | null = null;
  private baseUrl = '';
  private manifest: HdManifest | null = null;
  private manifestPromise: Promise<HdManifest> | null = null;
  /** baseKey -> registered HD texture key (`hd_<baseKey>`). */
  private images = new Map<string, string>();
  /** baseKey -> atlas frame reference. */
  private atlasFrames = new Map<string, ResolvedTexture>();
  private pending = new Set<string>();
  private done = new Set<string>();
  private sfxRequested = false;
  private scene: Phaser.Scene | null = null;

  /** Idempotent: fetches the manifest once per page load. Never throws. */
  init(scene: Phaser.Scene): Promise<HdManifest> {
    this.scene = scene;
    this.game = scene.game;
    if (this.manifestPromise) return this.manifestPromise;
    try {
      this.baseUrl = new URL('assets/hd/', document.baseURI).href;
    } catch {
      this.baseUrl = 'assets/hd/';
    }
    this.manifestPromise = (async () => {
      let m: HdManifest = {};
      try {
        const res = await fetch(`${this.baseUrl}manifest.json`, { cache: 'no-cache' });
        if (res.ok) {
          const json = (await res.json()) as HdManifest;
          if (json && typeof json === 'object') m = json;
        }
      } catch {
        /* offline / missing manifest -> pure procedural assets */
      }
      this.manifest = m;
      return m;
    })();
    return this.manifestPromise;
  }

  /** True once a manifest with at least one usable HD entry was loaded. */
  get hasHd(): boolean {
    const m = this.manifest;
    if (!m) return false;
    const nonEmpty = (o: unknown): boolean => !!o && typeof o === 'object' && Object.keys(o as object).length > 0;
    return !!(
      m.player?.url ||
      m.playerDark?.url ||
      nonEmpty(m.enemies) ||
      nonEmpty(m.bosses) ||
      nonEmpty(m.miniBosses) ||
      nonEmpty(m.terrain) ||
      nonEmpty(m.particles) ||
      nonEmpty(m.sfx)
    );
  }

  get manifestLoaded(): boolean {
    return this.manifest !== null;
  }

  /** Resolves a base texture key to its loaded HD texture / atlas frame, if any. */
  resolve(baseKey: string): ResolvedTexture | null {
    const img = this.images.get(baseKey);
    if (img) return { key: img };
    const frame = this.atlasFrames.get(baseKey);
    if (frame) return frame;
    return null;
  }

  /** Applies the HD texture to a game object when available; no-op otherwise. */
  applyTexture(
    obj: { setTexture: (key: string, frame?: string | number) => unknown },
    baseKey: string,
  ): boolean {
    const r = this.resolve(baseKey);
    if (!r) return false;
    try {
      if (r.frame !== undefined) obj.setTexture(r.key, r.frame);
      else obj.setTexture(r.key);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Applies the HD texture when available AND normalizes the object's display
   * size to the procedural base texture footprint, so gameplay geometry
   * (hitbox offsets, formation spacing, muzzle anchors) stays exactly as
   * tuned regardless of the HD texture's pixel dimensions. When no HD texture
   * is loaded the procedural texture is applied unchanged (scale-preserving).
   *
   * Call BEFORE physics-body setup when spawning, and again on `kb:hd-ready`.
   */
  applyTextureNormalized(
    obj: {
      setTexture: (key: string, frame?: string | number) => unknown;
      setDisplaySize: (w: number, h: number) => unknown;
      scaleX?: number;
      setData?: (key: string, value: unknown) => unknown;
    },
    baseKey: string,
    /** Texture whose footprint defines the target display size (defaults to baseKey). */
    footprintKey?: string,
  ): boolean {
    const textures = this.game?.textures;
    const fpKey = footprintKey ?? baseKey;
    const fpTex = textures?.exists(fpKey) ? textures.get(fpKey) : null;
    const src = fpTex?.getSourceImage() as { width?: number; height?: number } | undefined;
    const fpW = src?.width ?? 0;
    const fpH = src?.height ?? 0;
    let applied = false;
    try {
      applied = this.applyTexture(obj, baseKey);
      if (!applied) obj.setTexture(baseKey);
    } catch {
      /* keep whatever texture the object already has */
    }
    if (fpW > 0 && fpH > 0 && typeof obj.setDisplaySize === 'function') {
      try {
        obj.setDisplaySize(fpW, fpH);
        // Remember the normalization factor so later setScale() calls that
        // assume "procedural scale = 1" (spawn animations, elite tiers, part
        // pulses) can multiply by it and stay visually correct.
        if (typeof obj.setData === 'function' && typeof obj.scaleX === 'number') {
          obj.setData('hdBaseScale', obj.scaleX);
        }
      } catch {
        /* non-fatal */
      }
    }
    return applied;
  }

  status(): { manifestLoaded: boolean; hasHd: boolean; images: string[]; frames: string[]; pending: number } {
    return {
      manifestLoaded: this.manifestLoaded,
      hasHd: this.hasHd,
      images: Array.from(this.images.keys()),
      frames: Array.from(this.atlasFrames.keys()),
      pending: this.pending.size,
    };
  }

  private url(path: string): string {
    try {
      return new URL(path, this.baseUrl).href;
    } catch {
      return path;
    }
  }

  private emit(payload: HdReadyPayload): void {
    try {
      this.game?.events.emit(HD_READY_EVENT, payload);
    } catch {
      /* listeners must never break loading */
    }
  }

  private loadImageElement(src: string): Promise<HTMLImageElement | null> {
    return new Promise((resolve) => {
      try {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => resolve(img.naturalWidth > 0 ? img : null);
        img.onerror = () => resolve(null);
        img.src = src;
      } catch {
        resolve(null);
      }
    });
  }

  private async fetchJson(src: string): Promise<unknown | null> {
    try {
      const res = await fetch(src, { cache: 'force-cache' });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  private registerImage(baseKey: string, img: HTMLImageElement, normal: HTMLImageElement | null): boolean {
    const textures = this.game?.textures;
    if (!textures) return false;
    const key = `hd_${baseKey}`;
    try {
      if (!textures.exists(key)) {
        const tex = textures.addImage(key, img, normal ?? undefined);
        if (!tex) return false;
      }
      this.images.set(baseKey, key);
      return true;
    } catch {
      return false;
    }
  }

  private async loadImageEntry(baseKey: string, entry: HdImageEntry, jobKey: string): Promise<boolean> {
    if (!entry?.url || this.images.has(baseKey) || this.pending.has(jobKey)) return false;
    this.pending.add(jobKey);
    try {
      const img = await this.loadImageElement(this.url(entry.url));
      if (!img) return false;
      let normal: HTMLImageElement | null = null;
      if (entry.normalMap) normal = await this.loadImageElement(this.url(entry.normalMap));
      return this.registerImage(baseKey, img, normal);
    } catch {
      return false;
    } finally {
      this.pending.delete(jobKey);
      this.done.add(jobKey);
    }
  }

  private async loadAtlasEntry(name: string, entry: HdAtlasEntry): Promise<string[]> {
    if (!entry?.image || !entry.json) return [];
    const jobKey = `atlas:${name}`;
    if (this.pending.has(jobKey) || this.done.has(jobKey)) return [];
    this.pending.add(jobKey);
    const keys: string[] = [];
    try {
      const textures = this.game?.textures;
      if (!textures) return [];
      const [img, data] = await Promise.all([
        this.loadImageElement(this.url(entry.image)),
        this.fetchJson(this.url(entry.json)),
      ]);
      if (!img || !data) return [];
      let normal: HTMLImageElement | null = null;
      if (entry.normalMap) normal = await this.loadImageElement(this.url(entry.normalMap));
      const key = `hd_atlas_${name}`;
      if (!textures.exists(key)) {
        const tex = textures.addAtlas(key, img, data as object, normal ?? undefined);
        if (!tex) return [];
      }
      const tex = textures.get(key);
      for (const frameName of Object.keys(tex.frames)) {
        if (frameName === '__BASE') continue;
        this.atlasFrames.set(frameName, { key, frame: frameName });
        keys.push(frameName);
      }
    } catch {
      /* invalid atlas -> procedural fallback */
    } finally {
      this.pending.delete(jobKey);
      this.done.add(jobKey);
    }
    return keys;
  }

  private async stageOf(manifest: HdManifest, scene: Phaser.Scene, stageId: string): Promise<void> {
    const terrain = manifest.terrain?.[stageId];
    if (!terrain) return;
    const keys: string[] = [];
    const jobs: Promise<void>[] = [];
    for (const [baseKey, entry] of Object.entries(terrain)) {
      if (!entry || typeof entry !== 'object' || !entry.url) continue;
      jobs.push(
        this.loadImageEntry(baseKey, entry, `img:${baseKey}`).then((ok) => {
          if (ok) keys.push(baseKey);
        }),
      );
    }
    await Promise.all(jobs);
    if (keys.length > 0) this.emit({ kind: 'terrain', stageId, keys });
  }

  /** Kicks off (once) the HD terrain download for a stage. */
  prefetchStage(scene: Phaser.Scene, stageId: string): void {
    void this.init(scene).then((m) => {
      if (!m || !m.terrain?.[stageId]) return;
      const jobKey = `stage:${stageId}`;
      if (this.pending.has(jobKey) || this.done.has(jobKey)) return;
      this.pending.add(jobKey);
      void this.stageOf(m, scene, stageId).finally(() => {
        this.pending.delete(jobKey);
        this.done.add(jobKey);
      });
    });
  }

  /** Kicks off the HD download for player / enemies / bosses / mini-bosses / particles. */
  prefetchCore(scene: Phaser.Scene): void {
    void this.init(scene).then(async (m) => {
      if (!m || !this.hasHd) return;
      const keys: string[] = [];
      const jobs: Promise<void>[] = [];
      if (m.player?.url) {
        jobs.push(this.loadImageEntry('player', m.player, 'img:player').then((ok) => { if (ok) keys.push('player'); }));
      }
      if (m.playerDark?.url) {
        jobs.push(this.loadImageEntry('player_dark', m.playerDark, 'img:player_dark').then((ok) => {
          if (ok) keys.push('player_dark');
        }));
      }
      const groups: [Record<string, HdImageEntry> | undefined, string][] = [
        [m.bosses, 'img'],
        [m.miniBosses, 'img'],
      ];
      for (const [group, prefix] of groups) {
        if (!group) continue;
        for (const [baseKey, entry] of Object.entries(group)) {
          if (!entry?.url) continue;
          jobs.push(this.loadImageEntry(baseKey, entry, `${prefix}:${baseKey}`).then((ok) => {
            if (ok) keys.push(baseKey);
          }));
        }
      }
      if (m.enemies) {
        for (const [name, entry] of Object.entries(m.enemies)) {
          if (!entry) continue;
          if (name === 'atlas' || ('json' in entry && 'image' in entry)) {
            const atlasEntry = (name === 'atlas' ? entry : entry) as HdAtlasEntry;
            jobs.push(
              this.loadAtlasEntry(name === 'atlas' ? 'enemies' : name, atlasEntry).then((frameKeys) => {
                if (frameKeys.length > 0) {
                  keys.push(...frameKeys);
                  this.emit({ kind: 'atlas', keys: frameKeys });
                }
              }),
            );
          } else {
            const imgEntry = entry as HdImageEntry;
            if (!imgEntry.url) continue;
            jobs.push(this.loadImageEntry(name, imgEntry, `img:${name}`).then((ok) => { if (ok) keys.push(name); }));
          }
        }
      }
      if (m.particles) {
        for (const [name, entry] of Object.entries(m.particles)) {
          if (!entry) continue;
          jobs.push(
            this.loadAtlasEntry(name, entry).then((frameKeys) => {
              if (frameKeys.length > 0) {
                keys.push(...frameKeys);
                this.emit({ kind: 'atlas', keys: frameKeys });
              }
            }),
          );
        }
      }
      await Promise.all(jobs);
      if (keys.length > 0) this.emit({ kind: 'core', keys });
      void this.prefetchSfx(scene, m);
    });
  }

  /** Optional CC0 OGG/MP3 samples: decoded into AudioBuffers and used before the synth. */
  private async prefetchSfx(scene: Phaser.Scene, m: HdManifest): Promise<void> {
    if (this.sfxRequested || !m.sfx) return;
    this.sfxRequested = true;
    for (const [name, path] of Object.entries(m.sfx)) {
      if (typeof path !== 'string' || !path) continue;
      if (this.done.has(`sfx:${name}`)) continue;
      this.done.add(`sfx:${name}`);
      try {
        const res = await fetch(this.url(path), { cache: 'force-cache' });
        if (!res.ok) continue;
        const buf = await res.arrayBuffer();
        audio.registerSample(name, buf);
      } catch {
        /* keep synthesized sound */
      }
    }
  }
}

export const HdAssetLoader = new HdAssetLoaderImpl();
