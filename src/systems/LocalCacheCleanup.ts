import { APP_VERSION } from '../constants';

/**
 * 升级后本机缓存清理（v3.2.0）。
 *
 * 多次版本迭代后，用户设备上会残留大量「当前版本已不再使用」的数据：
 *   1. 旧版 Service Worker 运行时缓存桶（如 kb-hd-assets-v1 / 旧 workbox 桶 / 试验性 kb-* 缓存）；
 *   2. 现行 HD 运行时缓存（kb-hd-assets-v2）里已从 manifest 下线的旧地图 / 旧皮肤 WebP（CacheFirst 90 天）;
 *   3. localStorage 中已废弃的 kb_* / karman-* 键（保留存档、检查点、AI 档案、画质、时长、静音、站点统计）;
 *   4. 旧版本遗留的 IndexedDB 数据库（如有）。
 *
 * 触发策略：
 *   - 每次启动：轻量清理所有不属于当前版本的白名单缓存桶（无网络、无阻塞）;
 *   - 检测到 APP_VERSION / 清理 schema 变化（即刚升级到新版）或 URL 带 ?clearcache=1：
 *     执行完整清理（localStorage 废弃键 + IndexedDB + 按当前 manifest 裁剪 HD 缓存），
 *     并写入 `kb_clean_cache_ver` 令牌避免重复执行。
 */

export const CACHE_CLEANUP_SCHEMA = 1;
export const CACHE_CLEANUP_VERSION_KEY = 'kb_clean_cache_ver';

/** 当前版本仍在使用的 localStorage 键（其余 kb_/karman 前缀键视为旧版残留）。 */
const KEEP_LOCAL_STORAGE_KEYS = new Set<string>([
  'karman-breach-save-v1',
  'karman-checkpoint-v1',
  'karman-ai-director-v1',
  'karman-duration-preset-v1',
  'karman-lang-v1',
  'kb_quality',
  'kb_muted',
  'kb-site-analytics-v1',
  'kb-site-attribution-v1',
  CACHE_CLEANUP_VERSION_KEY,
]);

/** 当前 Service Worker 仍在使用的缓存桶（workbox-precache-v2-* 通过正则保留）。 */
const KEEP_CACHE_NAMES = new Set<string>([
  'kb-hd-manifest-v2',
  'kb-hd-assets-v2',
]);
const KEEP_PRECACHE_RE = /^workbox-precache-v2-/;
const HD_CACHE_RE = /^kb-hd-assets/;

const OURS_KEY_RE = /^(kb[_-]|karman[_-])/i;
const OURS_CACHE_RE = /(^|\/)(kb-|karman)/i;

export interface CacheCleanupReport {
  version: string;
  upgraded: boolean;
  forced: boolean;
  ranAt: number;
  cachesRemoved: string[];
  cacheEntriesRemoved: number;
  hdEntriesKept: number;
  hdPruned: boolean;
  localStorageRemoved: string[];
  indexedDbRemoved: string[];
  errors: string[];
}

function emptyReport(version: string, upgraded: boolean, forced: boolean): CacheCleanupReport {
  return {
    version,
    upgraded,
    forced,
    ranAt: Date.now(),
    cachesRemoved: [],
    cacheEntriesRemoved: 0,
    hdEntriesKept: 0,
    hdPruned: false,
    localStorageRemoved: [],
    indexedDbRemoved: [],
    errors: [],
  };
}

function scopePath(): string {
  try {
    const p = new URL('.', document.baseURI).pathname;
    return p === '/' ? '' : p;
  } catch {
    return '';
  }
}

function isOurCache(name: string): boolean {
  if (KEEP_CACHE_NAMES.has(name) || KEEP_PRECACHE_RE.test(name)) return true;
  if (OURS_CACHE_RE.test(name)) return true;
  const sp = scopePath();
  return sp.length > 1 && name.includes(sp);
}

function isCurrentCache(name: string): boolean {
  return KEEP_CACHE_NAMES.has(name) || KEEP_PRECACHE_RE.test(name);
}

/** 删除当前版本不再使用的缓存桶（只动本应用命名空间，绝不影响同源其他项目）。 */
async function purgeStaleCacheBuckets(report: CacheCleanupReport): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const names = await caches.keys();
    for (const name of names) {
      if (!isOurCache(name) || isCurrentCache(name)) continue;
      try {
        const ok = await caches.delete(name);
        if (ok) report.cachesRemoved.push(name);
      } catch (err) {
        report.errors.push(`cache.delete ${name}: ${String(err)}`);
      }
    }
  } catch (err) {
    report.errors.push(`caches.keys: ${String(err)}`);
  }
}

/** 收集当前 manifest 仍在引用的全部 HD 资源绝对 URL。 */
function collectAllowedHdUrls(manifest: unknown, manifestUrl: string): Set<string> | null {
  if (!manifest || typeof manifest !== 'object') return null;
  const allowed = new Set<string>();
  allowed.add(manifestUrl.split('?')[0]);
  const baseDir = new URL('./', manifestUrl).href;
  const walk = (node: unknown): void => {
    if (typeof node === 'string') {
      if (/\.(webp|png|jpe?g|gif|ogg|mp3|wav|json)(\?.*)?$/i.test(node) && !/^https?:/i.test(node)) {
        try {
          allowed.add(new URL(node, baseDir).href.split('?')[0]);
        } catch {
          /* ignore malformed path */
        }
      }
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (node && typeof node === 'object') {
      for (const value of Object.values(node as Record<string, unknown>)) walk(value);
    }
  };
  walk(manifest);
  return allowed.size > 1 ? allowed : null;
}

/** 按当前 manifest 裁剪 HD 运行时缓存：删除已下线地图 / 旧皮肤条目，保留现役资源。 */
async function pruneHdRuntimeCache(report: CacheCleanupReport): Promise<void> {
  if (typeof caches === 'undefined') return;
  const hdBase = new URL('assets/hd/', document.baseURI).href;
  const manifestUrl = `${hdBase}manifest.json?v=${encodeURIComponent(APP_VERSION)}`;
  let manifest: unknown = null;
  try {
    const res = await fetch(manifestUrl, { cache: 'no-store' });
    if (!res.ok) return;
    manifest = await res.json();
  } catch {
    // 离线 / 网络失败：保留缓存，下次升级或联网再裁剪
    return;
  }
  const allowed = collectAllowedHdUrls(manifest, manifestUrl);
  if (!allowed) return;
  try {
    const names = await caches.keys();
    for (const name of names) {
      if (!HD_CACHE_RE.test(name)) continue;
      let cache: Cache;
      try {
        cache = await caches.open(name);
      } catch {
        continue;
      }
      const requests = await cache.keys();
      for (const req of requests) {
        const urlNoQuery = req.url.split('?')[0];
        if (!urlNoQuery.startsWith(hdBase)) continue;
        if (allowed.has(urlNoQuery)) {
          report.hdEntriesKept += 1;
          continue;
        }
        try {
          const ok = await cache.delete(req);
          if (ok) report.cacheEntriesRemoved += 1;
        } catch (err) {
          report.errors.push(`hd.delete ${urlNoQuery}: ${String(err)}`);
        }
      }
    }
    report.hdPruned = true;
  } catch (err) {
    report.errors.push(`hd.prune: ${String(err)}`);
  }
}

/** 清理 localStorage 中已废弃的 kb_/karman 键（保留现役数据）。 */
function cleanLegacyLocalStorage(report: CacheCleanupReport): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k) keys.push(k);
    }
    for (const key of keys) {
      if (KEEP_LOCAL_STORAGE_KEYS.has(key)) continue;
      if (!OURS_KEY_RE.test(key)) continue;
      try {
        localStorage.removeItem(key);
        report.localStorageRemoved.push(key);
      } catch (err) {
        report.errors.push(`ls.remove ${key}: ${String(err)}`);
      }
    }
  } catch (err) {
    report.errors.push(`localStorage: ${String(err)}`);
  }
}

/** 清理旧版本遗留的 IndexedDB 数据库（仅本应用命名空间）。 */
async function cleanLegacyIndexedDb(report: CacheCleanupReport): Promise<void> {
  try {
    const idb = indexedDB as IDBFactory & { databases?: () => Promise<{ name?: string }[]> };
    if (typeof idb?.databases !== 'function') return;
    const dbs = await idb.databases();
    for (const db of dbs) {
      const name = db?.name;
      if (!name || !OURS_KEY_RE.test(name)) continue;
      if (KEEP_LOCAL_STORAGE_KEYS.has(name)) continue;
      try {
        await new Promise<void>((resolve, reject) => {
          const req = indexedDB.deleteDatabase(name);
          req.onsuccess = () => resolve();
          req.onerror = () => reject(req.error);
          req.onblocked = () => resolve();
        });
        report.indexedDbRemoved.push(name);
      } catch (err) {
        report.errors.push(`idb.delete ${name}: ${String(err)}`);
      }
    }
  } catch (err) {
    report.errors.push(`indexedDB: ${String(err)}`);
  }
}

let inFlight: Promise<CacheCleanupReport> | null = null;

/**
 * 执行一次升级后本机缓存清理。幂等且永不 reject。
 * @param opts.force 忽略令牌强制完整清理（?clearcache=1 / QA）；仍保留全部现役数据。
 */
export function runPostUpgradeCleanup(opts: { force?: boolean } = {}): Promise<CacheCleanupReport> {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    const version = APP_VERSION;
    const token = `${version}#s${CACHE_CLEANUP_SCHEMA}`;
    let prev: string | null = null;
    try {
      prev = localStorage.getItem(CACHE_CLEANUP_VERSION_KEY);
    } catch {
      /* storage blocked */
    }
    let forced = !!opts.force;
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('clearcache') === '1') forced = true;
    } catch {
      /* ignore */
    }
    const upgraded = prev !== token;
    const report = emptyReport(version, upgraded, forced);

    // 1) 轻量清理：每次启动都移除已不在白名单内的旧缓存桶
    await purgeStaleCacheBuckets(report);

    // 2) 完整清理：仅在升级到新版本 / 强制清理时执行
    if (upgraded || forced) {
      await pruneHdRuntimeCache(report);
      cleanLegacyLocalStorage(report);
      await cleanLegacyIndexedDb(report);
      try {
        localStorage.setItem(CACHE_CLEANUP_VERSION_KEY, token);
      } catch {
        /* ignore */
      }
    }

    try {
      const w = window as unknown as {
        __kbCacheCleanup?: CacheCleanupReport;
        dispatchEvent?: (ev: Event) => boolean;
      };
      w.__kbCacheCleanup = report;
      if (typeof CustomEvent !== 'undefined' && typeof w.dispatchEvent === 'function') {
        w.dispatchEvent(new CustomEvent('kb:cache-cleanup', { detail: report }));
      }
    } catch {
      /* ignore */
    }
    return report;
  })();
  return inFlight;
}
