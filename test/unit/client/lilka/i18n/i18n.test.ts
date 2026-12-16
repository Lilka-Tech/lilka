import { describe, expect, it } from 'bun:test';
import { createTranslator, formatDate, formatNumber, setUiLanguage, t, UI_LOCALE } from '@/client/lilka/i18n';
import { en, type Message } from '@/client/lilka/i18n/en';
import { es } from '@/client/lilka/i18n/es';
import { pt } from '@/client/lilka/i18n/pt';

const placeholders = (message: Message): string[] => (JSON.stringify(message).match(/\{[a-zA-Z][\w]*\}/g) ?? []).sort();

describe('English UI catalog', () => {
  it('uses English as default without inspecting the operating system language', () => {
    expect(UI_LOCALE).toBe('en-US');
    expect(formatNumber(1234.5)).toBe('1,234.5');
    expect(formatDate(new Date('2026-01-02T12:00:00Z'), { month: 'long', timeZone: 'UTC' })).toBe('January');
  });
  it('falls back to English and never renders an unknown catalog key', () => {
    const translate = createTranslator({}, { greeting: 'Hello, {name}', 'common.unavailable': 'Unavailable' });
    expect(translate('greeting', { name: 'João' })).toBe('Hello, João');
    expect(translate('missing.key')).toBe('Unavailable');
  });
  it('handles cardinal plurals and preserves user text without translation or markup interpretation', () => {
    const translate = createTranslator({ count: { one: '{count} file', other: '{count} files' }, sample: '{name}' });
    expect(translate('count', { count: 0 })).toBe('0 files');
    expect(translate('count', { count: 1 })).toBe('1 file');
    expect(translate('count', { count: 2 })).toBe('2 files');
    expect(translate('sample', { name: 'Olá <b>🙂</b>' })).toBe('Olá <b>🙂</b>');
  });
  it('preserves literal template markers when no interpolation value is supplied', () => {
    expect(createTranslator({ hint: 'Use {tool} and {{input}}' })('hint')).toBe('Use {tool} and {{input}}');
  });
  it('switches among complete English, Portuguese, and Spanish catalogs', () => {
    setUiLanguage('pt');
    expect(t('settings.language.label')).toBe('Idioma');
    expect(t('settings.username.save')).toBe('Salvar nome');
    expect(t('components.tool.run.shell.4a1b2c')).toBe('Executar Shell');
    expect(UI_LOCALE).toBe('pt-BR');

    setUiLanguage('es');
    expect(t('settings.username.save')).toBe('Guardar nombre');
    expect(UI_LOCALE).toBe('es-ES');
    setUiLanguage('en');
  });
  it('keeps Portuguese and Spanish complete and interpolation-safe', () => {
    for (const catalog of [pt, es]) {
      expect(Object.keys(catalog).sort()).toEqual(Object.keys(en).sort());
      for (const key of Object.keys(en)) {
        expect(catalog[key]).toBeTruthy();
        expect(placeholders(catalog[key]!)).toEqual(placeholders(en[key]!));
        if (typeof en[key] === 'object') expect(Object.keys(catalog[key]!).sort()).toEqual(Object.keys(en[key]!).sort());
      }
    }
  });
  it('uses localized language names and weekday abbreviations', () => {
    expect(pt['settings.language.en']).toBe('Inglês');
    expect(es['settings.language.en']).toBe('Inglés');
    expect(pt['cron.schedule.day.short.wed.a1c013']).toBe('Qa');
    expect(es['cron.schedule.day.short.wed.a1c013']).toBe('Mi');
  });
});

it('resolves every literal translation key used by product source', async () => {
  const { en } = await import('@/client/lilka/i18n/en');
  const { Glob } = await import('bun');
  const missing: string[] = [];
  for await (const file of new Glob('src/client/lilka/**/*.{ts,tsx}').scan('.')) {
    if (file.includes('/i18n/')) continue;
    const source = await Bun.file(file).text();
    for (const match of source.matchAll(/\b(?:uiText|t)\(\s*['"]([^'"]+)['"]/g)) {
      if (!(match[1] in en)) missing.push(`${file}: ${match[1]}`);
    }
  }
  expect(missing).toEqual([]);
});
