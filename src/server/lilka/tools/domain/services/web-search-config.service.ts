import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { HttpValidationService } from '@/server/lilka/tools/domain/services/http-validation.service';
import type { WebSearchProviderId, WebSearchResolvedConfig } from '../types/web-search.types';

const DEFAULT_MAX_RESULTS = 8;
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_RATE_LIMIT = 20;
const DEFAULT_USER_AGENT = 'LilkaBot/1.0 (+https://lilka.dev)';

function readProviderMode(): string {
  return (process.env.LILKA_WEB_SEARCH_PROVIDER ?? 'auto').trim().toLowerCase();
}

@Injectable()
export class WebSearchConfigService {
  private cached: WebSearchResolvedConfig | null = null;

  constructor(
    private readonly httpValidation: HttpValidationService,
    @InjectPinoLogger(WebSearchConfigService.name)
    private readonly logger: PinoLogger,
  ) {}

  resolve(): WebSearchResolvedConfig {
    if (this.cached) return this.cached;

    const mode = readProviderMode();
    const searxngBaseUrl = this.normalizeSearxngBase(process.env.LILKA_SEARXNG_BASE_URL);
    const maxResultsDefault = this.readInt('LILKA_WEB_SEARCH_MAX_RESULTS', DEFAULT_MAX_RESULTS, 1, 20);
    const timeoutMs = this.readInt('LILKA_WEB_SEARCH_TIMEOUT_MS', DEFAULT_TIMEOUT_MS, 1_000, 120_000);
    const rateLimitPerMinute = this.readInt('LILKA_WEB_SEARCH_RATE_LIMIT_PER_MIN', DEFAULT_RATE_LIMIT, 1, 500);
    const userAgent = (process.env.LILKA_WEB_SEARCH_USER_AGENT ?? DEFAULT_USER_AGENT).trim() || DEFAULT_USER_AGENT;
    const redactLogs = process.env.LILKA_WEB_SEARCH_REDACT_LOGS === 'true';

    let primaryProvider: WebSearchProviderId | 'disabled' = 'disabled';
    if (mode === 'disabled') {
      primaryProvider = 'disabled';
    } else if (mode === 'searxng') {
      primaryProvider = searxngBaseUrl ? 'searxng' : 'disabled';
      if (!searxngBaseUrl) this.logger.warn('LILKA_WEB_SEARCH_PROVIDER=searxng but LILKA_SEARXNG_BASE_URL is missing or invalid');
    } else if (mode === 'duckduckgo_html') {
      primaryProvider = 'duckduckgo_html';
    } else if (mode === 'auto') {
      primaryProvider = searxngBaseUrl ? 'searxng' : 'duckduckgo_html';
    } else {
      this.logger.warn(`Unknown LILKA_WEB_SEARCH_PROVIDER="${mode}"; treating as auto`);
      primaryProvider = searxngBaseUrl ? 'searxng' : 'duckduckgo_html';
    }

    this.cached = {
      enabled: primaryProvider !== 'disabled',
      primaryProvider,
      searxngBaseUrl,
      maxResultsDefault,
      timeoutMs,
      rateLimitPerMinute,
      userAgent,
      redactLogs,
    };
    return this.cached;
  }

  private normalizeSearxngBase(raw: string | undefined): string | null {
    const value = raw?.trim();
    if (!value) return null;
    try {
      const url = this.httpValidation.validateUrl(value.endsWith('/') ? value.slice(0, -1) : value);
      return url.toString().replace(/\/$/, '');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Invalid LILKA_SEARXNG_BASE_URL: ${message}`);
      return null;
    }
  }

  private readInt(name: string, fallback: number, min: number, max: number): number {
    const raw = process.env[name];
    if (!raw?.trim()) return fallback;
    const parsed = Number.parseInt(raw, 10);
    if (Number.isNaN(parsed)) return fallback;
    return Math.min(max, Math.max(min, parsed));
  }
}
