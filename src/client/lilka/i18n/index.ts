import { en, type Message } from './en';
import { es } from './es';
import { pt } from './pt';

export const UI_LANGUAGES = ['en', 'pt', 'es'] as const;
export type UiLanguage = (typeof UI_LANGUAGES)[number];
export const DEFAULT_UI_LANGUAGE: UiLanguage = 'en';
export const UI_LANGUAGE_STORAGE_KEY = 'lilka.ui-language';

const localeByLanguage: Record<UiLanguage, string> = { en: 'en-US', pt: 'pt-BR', es: 'es-ES' };
const catalogByLanguage: Record<UiLanguage, MessageCatalog> = { en, pt, es };

const storedLanguage = typeof localStorage === 'undefined' ? null : localStorage.getItem(UI_LANGUAGE_STORAGE_KEY);
// biome-ignore lint/style/useNamingConvention: public locale binding stays compatible with existing imports
export let UI_LANGUAGE: UiLanguage = isUiLanguage(storedLanguage) ? storedLanguage : DEFAULT_UI_LANGUAGE;
// biome-ignore lint/style/useNamingConvention: public locale binding stays compatible with existing imports
export let UI_LOCALE = localeByLanguage[UI_LANGUAGE];
export type MessageValues = Record<string, string | number>;
export type MessageCatalog = Record<string, Message>;
export function isUiLanguage(value: unknown): value is UiLanguage {
  return typeof value === 'string' && UI_LANGUAGES.includes(value as UiLanguage);
}
export function createTranslator(catalog: MessageCatalog = en, fallback: MessageCatalog = en, locale = UI_LOCALE) {
  return (key: string, values: MessageValues = {}): string => {
    const entry = catalog[key] ?? fallback[key] ?? fallback['common.unavailable'] ?? 'Unavailable';
    const count = typeof values.count === 'number' ? values.count : 0;
    const template =
      typeof entry === 'string'
        ? entry
        : count === 0 && entry.zero
          ? entry.zero
          : new Intl.PluralRules(locale).select(count) === 'one'
            ? entry.one
            : entry.other;
    return template.replace(/\{([a-zA-Z][\w]*)\}/g, (_match, name: string) => (values[name] === undefined ? _match : String(values[name])));
  };
}
export const t = (key: string, values: MessageValues = {}): string => createTranslator(catalogByLanguage[UI_LANGUAGE], en, UI_LOCALE)(key, values);
export const formatNumber = (value: number, options?: Intl.NumberFormatOptions): string => new Intl.NumberFormat(UI_LOCALE, options).format(value);
export const formatDate = (value: Date | number, options?: Intl.DateTimeFormatOptions): string => new Intl.DateTimeFormat(UI_LOCALE, options).format(value);
export function setUiLanguage(language: UiLanguage): void {
  UI_LANGUAGE = language;
  UI_LOCALE = localeByLanguage[language];
  if (typeof localStorage !== 'undefined') localStorage.setItem(UI_LANGUAGE_STORAGE_KEY, language);
  if (typeof document !== 'undefined') document.documentElement.lang = language;
}
export function initializeUiLanguage(): void {
  setUiLanguage(UI_LANGUAGE);
}
