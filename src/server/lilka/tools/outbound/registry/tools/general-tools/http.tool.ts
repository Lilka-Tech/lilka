import { HttpValidationService } from '@server/lilka/tools/domain/services/http-validation.service';
import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.type';

const httpValidator = new HttpValidationService();

export const HttpTools: Record<string, ToolDefinition> = {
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

      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 30000);

        const res = await fetch(validatedUrl.toString(), {
          method,
          headers,
          body: body || undefined,
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        const text = await res.text();
        const truncated = httpValidator.truncateResponse(text);

        return `Status: ${res.status}\n${truncated}`;
      } catch (error: any) {
        if (error.name === 'AbortError') {
          throw new Error('Request timeout after 30 seconds');
        }
        throw new Error(`HTTP request failed: ${error.message}`);
      }
    },
  },
};
