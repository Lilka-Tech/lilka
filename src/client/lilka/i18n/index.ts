import { en, type Message } from './en';

/** UI language is a product default, never inferred from the host or agent language. */
export const UI_LOCALE = 'en-US';
export type MessageValues = Record<string, string | number>;
export type MessageCatalog = Record<string, Message>;
export function createTranslator(catalog: MessageCatalog = en, fallback: MessageCatalog = en) {
  return (key: string, values: MessageValues = {}): string => {
    const entry = catalog[key] ?? fallback[key] ?? fallback['common.unavailable'] ?? 'Unavailable';
    const count = typeof values.count === 'number' ? values.count : 0;
    const template =
      typeof entry === 'string'
        ? entry
        : count === 0 && entry.zero
          ? entry.zero
          : new Intl.PluralRules(UI_LOCALE).select(count) === 'one'
            ? entry.one
            : entry.other;
    return template.replace(/\{([a-zA-Z][\w]*)\}/g, (_match, name: string) => (values[name] === undefined ? _match : String(values[name])));
  };
}
export const t = createTranslator();
export const formatNumber = (value: number, options?: Intl.NumberFormatOptions): string => new Intl.NumberFormat(UI_LOCALE, options).format(value);
export const formatDate = (value: Date | number, options?: Intl.DateTimeFormatOptions): string => new Intl.DateTimeFormat(UI_LOCALE, options).format(value);
export function initializeUiLanguage(): void {
  if (typeof document !== 'undefined') document.documentElement.lang = 'en';
}
