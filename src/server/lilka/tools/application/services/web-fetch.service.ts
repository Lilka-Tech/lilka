import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { HttpMethod } from '@/server/shared/enums/system/http-method.enum';
import { assertPublicHostname } from '@/server/shared/security/public-egress.helper';
import { HttpFetchContract } from '../../domain/contracts/http-fetch.contract';
import { HtmlContentExtractorService } from '../../domain/services/html-content-extractor.service';
import { HttpValidationService } from '../../domain/services/http-validation.service';
import { WebOutboundRateLimiterService } from '../../domain/services/web-outbound-rate-limiter.service';
import type { ToolExecutionScope } from '../../domain/types/tool.types';
import { type WebFetchFailure, type WebFetchFailureCode, WebFetchInputSchema } from '../../domain/types/web-fetch.types';

const DEFAULT_MAX_CHARS = 32_000;
const DEFAULT_TIMEOUT_MS = 20_000;
const DEFAULT_RATE_LIMIT = 30;

@Injectable()
export class WebFetchService {
  constructor(
    private readonly httpFetch: HttpFetchContract,
    private readonly httpValidation: HttpValidationService,
    private readonly extractor: HtmlContentExtractorService,
    private readonly rateLimiter: WebOutboundRateLimiterService,
    @InjectPinoLogger(WebFetchService.name)
    private readonly logger: PinoLogger,
  ) {}

  async fetch(rawInput: unknown, scope?: ToolExecutionScope, signal?: AbortSignal): Promise<string | WebFetchFailure> {
    if (process.env.LILKA_WEB_FETCH_DISABLED === 'true') {
      return this.failure('web_fetch_disabled', 'Web fetch is disabled on this Lilka server.');
    }

    let input: ReturnType<typeof WebFetchInputSchema.parse>;
    try {
      input = WebFetchInputSchema.parse(rawInput);
    } catch (error) {
      return this.failure('invalid_url', error instanceof Error ? error.message : 'Invalid URL');
    }

    const rateLimit = this.readInt('LILKA_WEB_FETCH_RATE_LIMIT_PER_MIN', DEFAULT_RATE_LIMIT, 1, 500);
    try {
      this.rateLimiter.assertWithinLimit(scope, rateLimit, 'web_fetch');
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'rate_limited') {
        return this.failure('rate_limited', 'Web fetch rate limit exceeded for this session. Wait about a minute and retry.');
      }
      throw error;
    }

    let validatedUrl: URL;
    try {
      validatedUrl = this.httpValidation.validateUrl(input.url);
      await assertPublicHostname(validatedUrl.hostname);
    } catch (error) {
      return this.failure('fetch_blocked', error instanceof Error ? error.message : 'URL is not allowed');
    }

    const timeoutMs = this.readInt('LILKA_WEB_FETCH_TIMEOUT_MS', DEFAULT_TIMEOUT_MS, 1_000, 120_000);
    const userAgent = (process.env.LILKA_WEB_FETCH_USER_AGENT ?? process.env.LILKA_WEB_SEARCH_USER_AGENT ?? 'LilkaBot/1.0 (+https://lilka.dev)').trim();
    const maxChars = input.maxChars ?? this.readInt('LILKA_WEB_FETCH_MAX_CHARS', DEFAULT_MAX_CHARS, 500, 100_000);

    const [response, error] = await this.httpFetch.fetch(
      {
        url: validatedUrl.toString(),
        method: HttpMethod.GET,
        headers: { Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8', 'User-Agent': userAgent },
        timeoutMs,
        assertPublicDestination: true,
      },
      signal,
    );

    if (error !== null || response === null) {
      return this.failure('fetch_error', `Could not fetch URL: ${error?.message ?? 'unknown error'}`);
    }
    if (response.status < 200 || response.status >= 300) {
      return this.failure('fetch_error', `HTTP ${response.status} when fetching ${validatedUrl.hostname}`);
    }

    const extracted = this.extractor.extract(response.body, validatedUrl.toString(), maxChars);
    this.logger.info(`urlHost=${validatedUrl.hostname} status=${response.status} truncated=${extracted.truncated}`);

    const lines = [
      `# ${extracted.title}`,
      `URL: ${validatedUrl.toString()}`,
      `Status: ${response.status}`,
      extracted.truncated ? 'Note: content was truncated to the configured limit.' : '',
      '',
      extracted.content,
    ].filter((line, index) => !(index === 3 && !line));

    return lines.join('\n');
  }

  private readInt(name: string, fallback: number, min: number, max: number): number {
    const raw = process.env[name];
    if (!raw?.trim()) return fallback;
    const parsed = Number.parseInt(raw, 10);
    if (Number.isNaN(parsed)) return fallback;
    return Math.min(max, Math.max(min, parsed));
  }

  private failure(code: WebFetchFailureCode, error: string, hint?: string): WebFetchFailure {
    return hint ? { error, code, hint } : { error, code };
  }
}
