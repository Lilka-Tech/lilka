import { afterEach, describe, expect, it } from 'bun:test';
import { HttpValidationService } from '@/server/lilka/tools/domain/services/http-validation.service';
import { WebSearchConfigService } from '@/server/lilka/tools/domain/services/web-search-config.service';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const logger = createPinoLoggerMock() as never;

function serviceWithEnv(env: Record<string, string | undefined>): WebSearchConfigService {
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('LILKA_WEB_SEARCH') || key === 'LILKA_SEARXNG_BASE_URL') {
      delete process.env[key];
    }
  }
  Object.assign(process.env, env);
  return new WebSearchConfigService(new HttpValidationService(logger), logger);
}

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('LILKA_WEB_SEARCH') || key === 'LILKA_SEARXNG_BASE_URL') {
      delete process.env[key];
    }
  }
});

describe('WebSearchConfigService', () => {
  it('selects searxng in auto mode when base URL is valid', () => {
    const service = serviceWithEnv({
      LILKA_WEB_SEARCH_PROVIDER: 'auto',
      LILKA_SEARXNG_BASE_URL: 'https://search.example.com',
    });
    const config = service.resolve();
    expect(config.primaryProvider).toBe('searxng');
    expect(config.enabled).toBe(true);
    expect(config.searxngBaseUrl).toBe('https://search.example.com');
  });

  it('falls back to duckduckgo_html in auto mode without searxng', () => {
    const service = serviceWithEnv({ LILKA_WEB_SEARCH_PROVIDER: 'auto' });
    expect(service.resolve().primaryProvider).toBe('duckduckgo_html');
  });

  it('honors disabled provider mode', () => {
    const service = serviceWithEnv({ LILKA_WEB_SEARCH_PROVIDER: 'disabled' });
    const config = service.resolve();
    expect(config.enabled).toBe(false);
    expect(config.primaryProvider).toBe('disabled');
  });
});
