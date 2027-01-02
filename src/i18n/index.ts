import { applyLocaleFontStack } from '../constants';
import type {
  Locale,
  LocaleChangeListener,
  MessageCatalog,
  MessageKey,
  TranslateParams,
} from './types';
import { LOCALES, LOCALE_NAMES } from './types';
import { zhCN } from './locales/zh-CN';
import { zhTW } from './locales/zh-TW';
import { ja } from './locales/ja';
import { ko } from './locales/ko';
import { en } from './locales/en';
import { es } from './locales/es';

export * from './types';

/** Shared site + game persistence key. */
export const LOCALE_STORAGE_KEY = 'karman-lang-v1';

const CATALOGS: Record<Locale, MessageCatalog> = {
  'zh-CN': zhCN,
  'zh-TW': zhTW,
  ja,
  ko,
  en,
  es,
};

const listeners = new Set<LocaleChangeListener>();
const appliers = new Set<() => void>();

/**
 * Maps any BCP-47-ish tag to one of the six supported locales.
 * Simplified vs Traditional Chinese is distinguished precisely:
 *   zh-TW / zh-HK / zh-MO / zh-Hant / zh-Hant-*  → zh-TW
 *   zh-CN / zh-SG / zh-MY / zh-Hans / zh-Hans-* / zh → zh-CN
 * Returns null for unsupported languages (caller decides fallback).
 */
export function normalizeLocaleTag(tag: string | null | undefined): Locale | null {
  if (!tag) return null;
  const raw = String(tag).trim().toLowerCase().replace(/_/g, '-');
  if (!raw) return null;
  if (raw === 'zh-tw' || raw === 'zh-hk' || raw === 'zh-mo' || raw === 'zh-hant' || raw.startsWith('zh-hant-')) {
    return 'zh-TW';
  }
  if (
    raw === 'zh' || raw === 'zh-cn' || raw === 'zh-sg' || raw === 'zh-my'
    || raw === 'zh-hans' || raw.startsWith('zh-hans-')
  ) {
    return 'zh-CN';
  }
  // Unlisted Chinese variants (e.g. zh-HK-x, zh-TW-u-...) handled by prefix.
  if (raw.startsWith('zh-hk') || raw.startsWith('zh-mo') || raw.startsWith('zh-tw') || raw.startsWith('zh-hant')) {
    return 'zh-TW';
  }
  if (raw.startsWith('zh-cn') || raw.startsWith('zh-sg') || raw.startsWith('zh-my') || raw.startsWith('zh-hans')) {
    return 'zh-CN';
  }
  if (raw === 'ja' || raw.startsWith('ja-')) return 'ja';
  if (raw === 'ko' || raw.startsWith('ko-')) return 'ko';
  if (raw === 'es' || raw.startsWith('es-')) return 'es';
  if (raw === 'en' || raw.startsWith('en-')) return 'en';
  return null;
}

function readStoredLocale(): Locale | null {
  try {
    return normalizeLocaleTag(window.localStorage.getItem(LOCALE_STORAGE_KEY));
  } catch {
    return null;
  }
}

function writeStoredLocale(locale: Locale): void {
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    /* private mode / quota */
  }
}

function readUrlLocale(): Locale | null {
  try {
    const raw = new URLSearchParams(window.location.search).get('lang');
    return normalizeLocaleTag(raw);
  } catch {
    return null;
  }
}

function detectBrowserLocale(): Locale | null {
  try {
    const langs: string[] = [];
    if (Array.isArray(navigator.languages)) langs.push(...navigator.languages);
    if (navigator.language) langs.push(navigator.language);
    for (const tag of langs) {
      const hit = normalizeLocaleTag(tag);
      if (hit) return hit;
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function detectInitialLocale(): Locale {
  const fromUrl = readUrlLocale();
  if (fromUrl) {
    writeStoredLocale(fromUrl);
    return fromUrl;
  }
  const stored = readStoredLocale();
  if (stored) return stored;
  const browser = detectBrowserLocale();
  if (browser) return browser;
  return 'en';
}

let currentLocale: Locale = detectInitialLocale();
let initialized = false;

function getCatalog(locale: Locale): MessageCatalog {
  return CATALOGS[locale] ?? CATALOGS.en;
}

/** Interpolates `{name}` placeholders; missing params are left untouched. */
export function t(key: MessageKey, params?: TranslateParams): string {
  const catalog = getCatalog(currentLocale);
  const raw = (catalog as Record<string, string>)[key] ?? (CATALOGS.en as Record<string, string>)[key] ?? key;
  if (!params) return raw;
  return raw.replace(/\{(\w+)\}/g, (match, name: string) => {
    const v = params[name];
    return v === undefined || v === null ? match : String(v);
  });
}

export function getLocale(): Locale {
  return currentLocale;
}

export function getAvailableLocales(): readonly Locale[] {
  return LOCALES;
}

export function getLocaleName(locale: Locale): string {
  return LOCALE_NAMES[locale];
}

export function localeToBcp47(locale: Locale): string {
  return locale;
}

/** Applies `<html lang>`, `document.title` and the local-only font stack. */
function applyDocumentLocale(): void {
  if (typeof document === 'undefined') return;
  try {
    const html = document.documentElement;
    html.lang = currentLocale;
    html.setAttribute('data-locale', currentLocale);
    document.title = t('meta.title');
  } catch {
    /* SSR / detached document */
  }
  try {
    applyLocaleFontStack(currentLocale);
  } catch {
    /* ignore */
  }
}

/** Registers a callback fired after every locale switch (configs, UI refresh). */
export function onLocaleChange(cb: LocaleChangeListener): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Internal hook for config-schema appliers (no import cycle). */
export function registerLocaleApplier(fn: () => void): void {
  appliers.add(fn);
  try {
    fn();
  } catch {
    /* never break boot on a config applier */
  }
}

/**
 * Switches the active locale, persists it to `karman-lang-v1`, updates
 * `<html lang>` / `document.title` / fonts and notifies every live UI.
 */
export function setLocale(locale: Locale): void {
  const next: Locale = LOCALES.includes(locale) ? locale : 'en';
  currentLocale = next;
  writeStoredLocale(next);
  applyDocumentLocale();
  for (const fn of appliers) {
    try {
      fn();
    } catch {
      /* keep going */
    }
  }
  for (const cb of listeners) {
    try {
      cb(next);
    } catch {
      /* one bad listener must never break the switch */
    }
  }
}

/** Called by the game/site boot so <html lang> matches the detected locale. */
export function bootstrapI18n(): Locale {
  if (!initialized) {
    initialized = true;
    // Re-run detection once in case the module loaded before the URL settled
    // (e.g. history.replaceState / test harness); URL still has top priority.
    const detected = detectInitialLocale();
    currentLocale = detected;
  }
  applyDocumentLocale();
  for (const fn of appliers) {
    try {
      fn();
    } catch {
      /* ignore */
    }
  }
  return currentLocale;
}

export function formatLocaleList(): string {
  return LOCALES.map((l) => LOCALE_NAMES[l]).join(' · ');
}
