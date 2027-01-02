import type { zhCN } from './locales/zh-CN';

export type Locale = 'zh-CN' | 'zh-TW' | 'ja' | 'ko' | 'en' | 'es';

export const LOCALES: readonly Locale[] = ['zh-CN', 'zh-TW', 'ja', 'ko', 'en', 'es'] as const;

/** Native display names (never translated — each language names itself). */
export const LOCALE_NAMES: Record<Locale, string> = {
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文',
  ja: '日本語',
  ko: '한국어',
  en: 'English',
  es: 'Español',
};

/** Every valid message key, derived from the zh-CN schema. */
export type MessageKey = keyof typeof zhCN;

/** Strict catalog shape: all locales MUST provide exactly the zh-CN keys. */
export type MessageCatalog = { readonly [K in MessageKey]: string };

export type TranslateParams = Record<string, string | number>;

export type TranslateFn = (key: MessageKey, params?: TranslateParams) => string;

export type LocaleChangeListener = (locale: Locale) => void;
