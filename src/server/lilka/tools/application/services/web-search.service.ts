import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { WebOutboundRateLimiterService } from '../../domain/services/web-outbound-rate-limiter.service';
import { WebSearchConfigService } from '../../domain/services/web-search-config.service';
import type { ToolExecutionScope } from '../../domain/types/tool.types';
import {
  type WebSearchFailure,
  type WebSearchFailureCode,
  WebSearchInputSchema,
  type WebSearchProviderId,
  type WebSearchResponse,
} from '../../domain/types/web-search.types';
import { DuckDuckGoHtmlWebSearchAdapter } from '../../outbound/adapters/duckduckgo-html-web-search.adapter';
import { SearxngWebSearchAdapter } from '../../outbound/adapters/searxng-web-search.adapter';

const MAX_OUTPUT_CHARS = 24_000;

@Injectable()
export class WebSearchService {
  constructor(
    private readonly configService: WebSearchConfigService,
    private readonly rateLimiter: WebOutboundRateLimiterService,
    private readonly searxng: SearxngWebSearchAdapter,
    private readonly duckDuckGo: DuckDuckGoHtmlWebSearchAdapter,
    @InjectPinoLogger(WebSearchService.name)
    private readonly logger: PinoLogger,
  ) {}

  async search(rawInput: unknown, scope?: ToolExecutionScope, signal?: AbortSignal): Promise<string | WebSearchFailure> {
    const config = this.configService.resolve();
    if (!config.enabled || config.primaryProvider === 'disabled') {
      return this.failure(
        'web_search_disabled',
        'Web search is disabled on this Lilka server.',
        'Set LILKA_WEB_SEARCH_PROVIDER and optionally LILKA_SEARXNG_BASE_URL.',
      );
    }

    let input: ReturnType<typeof WebSearchInputSchema.parse>;
    try {
      input = WebSearchInputSchema.parse(rawInput);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Invalid web search input';
      return this.failure('invalid_query', message);
    }

    try {
      this.rateLimiter.assertWithinLimit(scope, config.rateLimitPerMinute, 'web_search');
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'rate_limited') {
        return this.failure('rate_limited', 'Web search rate limit exceeded for this session. Wait about a minute and retry.');
      }
      throw error;
    }

    const maxResults = input.maxResults ?? config.maxResultsDefault;
    const providerOrder = this.providerOrder(config.primaryProvider);
    let lastError: WebSearchFailure | null = null;

    for (const providerId of providerOrder) {
      try {
        const response = await this.runProvider(providerId, input, maxResults, config.userAgent, config.searxngBaseUrl, signal);
        const formatted = this.formatResponse(response);
        this.logger.info(`provider=${response.provider} resultCount=${response.results.length} queryLength=${config.redactLogs ? 0 : input.query.length}`);
        return formatted;
      } catch (error) {
        lastError = this.mapProviderError(error);
        this.logger.warn(`provider=${providerId} code=${lastError.code} message=${lastError.error}`);
      }
    }

    return lastError ?? this.failure('provider_error', 'All configured web search providers failed.');
  }

  private providerOrder(primary: WebSearchProviderId | 'disabled'): WebSearchProviderId[] {
    if (primary === 'disabled') return [];
    if (primary === 'searxng') return ['searxng', 'duckduckgo_html'];
    return ['duckduckgo_html'];
  }

  private async runProvider(
    providerId: WebSearchProviderId,
    input: ReturnType<typeof WebSearchInputSchema.parse>,
    maxResults: number,
    userAgent: string,
    searxngBaseUrl: string | null,
    signal?: AbortSignal,
  ): Promise<WebSearchResponse> {
    const options = { maxResults, userAgent, searxngBaseUrl };
    if (providerId === 'searxng') return this.searxng.search(input, options, signal);
    return this.duckDuckGo.search(input, options, signal);
  }

  private formatResponse(response: WebSearchResponse): string {
    const lines: string[] = [`# Web search: "${response.query}"`, `Provider: ${response.provider}`, `Results: ${response.results.length}`, ''];

    for (const item of response.results) {
      lines.push(`${item.rank}. **${item.title}** — ${item.url}`);
      if (item.snippet) lines.push(`   ${item.snippet}`);
      lines.push('');
    }

    const payload = {
      schemaVersion: 1 as const,
      provider: response.provider,
      query: response.query,
      results: response.results,
    };

    let text = lines.join('\n').trimEnd();
    const trailer = `\n\n---\n${JSON.stringify(payload)}`;
    if (text.length + trailer.length > MAX_OUTPUT_CHARS) {
      text = `${text.slice(0, MAX_OUTPUT_CHARS - trailer.length - 32)}\n… [TRUNCATED]\n${trailer}`;
      return text;
    }
    return `${text}${trailer}`;
  }

  private mapProviderError(error: unknown): WebSearchFailure {
    if (error && typeof error === 'object' && 'code' in error) {
      const code = error.code as WebSearchFailureCode;
      if (code === 'provider_misconfigured') {
        return this.failure(code, error instanceof Error ? error.message : 'Provider misconfigured', 'Set a valid LILKA_SEARXNG_BASE_URL.');
      }
      if (code === 'provider_error' || code === 'rate_limited' || code === 'invalid_query' || code === 'web_search_disabled') {
        return this.failure(code, error instanceof Error ? error.message : 'Provider error');
      }
    }
    const message = error instanceof Error ? error.message : String(error);
    return this.failure('provider_error', message);
  }

  private failure(code: WebSearchFailureCode, error: string, hint?: string): WebSearchFailure {
    return hint ? { error, code, hint } : { error, code };
  }
}
