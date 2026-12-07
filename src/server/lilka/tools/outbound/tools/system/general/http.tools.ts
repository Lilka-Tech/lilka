import { Inject, Injectable, Optional } from '@nestjs/common';
import { HttpAuthBindingResolverContract } from '@server/lilka/tools/domain/contracts/http-auth-binding-resolver.contract';
import { HttpFetchContract } from '@server/lilka/tools/domain/contracts/http-fetch.contract';
import { HttpValidationService } from '@server/lilka/tools/domain/services/http-validation.service';
import type { HttpToolBinding, ToolDefinition, ToolExecutionScope } from '@server/lilka/tools/domain/types/tool.types';

const HTTP_REQUEST_TIMEOUT_MS = 30_000;
const AUTH_REF_PATTERN = /^[A-Za-z][A-Za-z0-9._-]{0,127}$/;
const HEADER_NAME_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const FORBIDDEN_BOUND_HEADERS = new Set(['connection', 'content-length', 'host', 'transfer-encoding']);

function normalizeBinding(binding?: HttpToolBinding): HttpToolBinding | undefined {
  if (!binding) return undefined;
  if (binding.version !== 1) throw new Error('Unsupported HTTP tool binding version');
  const auth = binding.auth ?? [];
  if (auth.length > 16) throw new Error('HTTP tool binding exceeds the auth reference limit');
  const targets = new Set<string>();
  for (const item of auth) {
    if (!AUTH_REF_PATTERN.test(item.ref)) throw new Error(`Invalid HTTP auth reference: ${item.ref}`);
    const header = item.target.name.toLowerCase();
    if (item.target.kind !== 'header' || !HEADER_NAME_PATTERN.test(item.target.name) || FORBIDDEN_BOUND_HEADERS.has(header)) {
      throw new Error(`Invalid HTTP auth target header: ${item.target.name}`);
    }
    if (targets.has(header)) throw new Error(`Duplicate HTTP auth target header: ${item.target.name}`);
    targets.add(header);
  }
  return {
    version: 1,
    ...(auth.length
      ? {
          auth: auth.map((item) => ({
            ref: item.ref,
            target: { kind: 'header' as const, name: item.target.name, ...(item.target.scheme ? { scheme: item.target.scheme } : {}) },
          })),
        }
      : {}),
  };
}

/**
 * Builds the HTTP tool definitions bound to the injected {@link HttpFetchContract}.
 *
 * Provider keeps tool authoring declarative while allowing the registry adapter
 * (which is DI-aware) to receive a fully wired instance and preserve the
 * Contract+Adapter pattern end-to-end — no direct `fetch()` usage here.
 */
@Injectable()
export class HttpToolsProvider {
  constructor(
    private readonly httpFetch: HttpFetchContract,
    private readonly httpValidator: HttpValidationService,
    @Optional()
    @Inject(HttpAuthBindingResolverContract)
    private readonly authResolver?: HttpAuthBindingResolverContract,
  ) {}

  build(bindingConfig?: HttpToolBinding): Record<string, ToolDefinition> {
    const httpFetch = this.httpFetch;
    const httpValidator = this.httpValidator;
    const authResolver = this.authResolver;
    const httpBinding = normalizeBinding(bindingConfig);

    return {
      http_request: {
        name: 'http_request',
        description:
          'Make a bounded HTTP request to an external endpoint and return status plus a truncated response body. Use for lightweight API checks, webhooks, or integration validation when the URL is known. Validate method, headers, and body carefully; timeout is fixed at 30 seconds.',
        group: 'system',
        parametersSchema: {
          type: 'object',
          properties: {
            url: { type: 'string', description: 'Absolute HTTP or HTTPS URL to request.' },
            method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'DELETE'], description: 'HTTP method. Defaults to GET.' },
            headers: { type: 'object', description: 'Optional request headers. Values should be strings.' },
            body: { type: 'string', description: 'Optional raw request body for methods that support a body.' },
          },
          required: ['url'],
        },
        ...(httpBinding ? { httpBinding } : {}),
        async execute({ url, method = 'GET', headers = {}, body }, abortSignal?: AbortSignal, scope?: ToolExecutionScope) {
          const validatedUrl = httpValidator.validateUrl(url);
          httpValidator.validateHeaders(headers);
          const effectiveHeaders: Record<string, string> = { ...headers };
          if (httpBinding?.auth?.length) {
            if (!authResolver) throw new Error('HTTP auth binding resolver is unavailable');
            for (const auth of httpBinding.auth) {
              const value = await authResolver.resolve(auth.ref, scope);
              if (!value) throw new Error(`HTTP auth reference is not configured: ${auth.ref}`);
              for (const name of Object.keys(effectiveHeaders)) {
                if (name.toLowerCase() === auth.target.name.toLowerCase()) delete effectiveHeaders[name];
              }
              effectiveHeaders[auth.target.name] = auth.target.scheme === 'bearer' ? `Bearer ${value}` : value;
            }
          }
          httpValidator.validateHeaders(effectiveHeaders);

          const result = await httpFetch.fetch(
            {
              url: validatedUrl.toString(),
              method,
              headers: effectiveHeaders,
              body: body || undefined,
              timeoutMs: HTTP_REQUEST_TIMEOUT_MS,
              assertPublicDestination: true,
            },
            abortSignal,
          );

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
}
