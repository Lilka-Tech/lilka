import type { HttpFetchContract } from '@server/lilka/tools/domain/contracts/http-fetch.contract';
import { HttpValidationService } from '@server/lilka/tools/domain/services/http-validation.service';
import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.type';

const httpValidator = new HttpValidationService();

const HTTP_REQUEST_TIMEOUT_MS = 30_000;

/**
 * Builds the HTTP tool definitions bound to a given {@link HttpFetchContract}.
 *
 * The factory shape keeps tool authoring declarative while allowing the
 * registry adapter (which is DI-aware) to inject the contract and preserve
 * the Contract+Adapter pattern end-to-end — no direct `fetch()` usage here.
 */
export function createHttpTools(
  httpFetch: HttpFetchContract,
): Record<string, ToolDefinition> {
  return {
    http_request: {
      name: 'http_request',
      description: 'Make HTTP requests',
      group: 'system',
      parametersSchema: {
        type: 'object',
        properties: {
          url: { type: 'string' },
          method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'DELETE'] },
          headers: { type: 'object' },
          body: { type: 'string' },
        },
        required: ['url'],
      },
      async execute({ url, method = 'GET', headers = {}, body }) {
        const validatedUrl = httpValidator.validateUrl(url);
        httpValidator.validateHeaders(headers);

        const result = await httpFetch.fetch({
          url: validatedUrl.toString(),
          method,
          headers,
          body: body || undefined,
          timeoutMs: HTTP_REQUEST_TIMEOUT_MS,
        });

        const [response, error] = result;
        if (error !== null || response === null) {
          const err = error ?? new Error('HTTP request failed');
          if (err.name === 'TimeoutError' || err.name === 'AbortError') {
            throw new Error('Request timeout after 30 seconds');
          }
          throw new Error(`HTTP request failed: ${err.message}`);
        }

        const truncated = httpValidator.truncateResponse(response.body);
        return `Status: ${response.status}\n${truncated}`;
      },
    },
  };
}
