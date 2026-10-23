import { Injectable } from '@nestjs/common';
import { WebFetchService } from '@/server/lilka/tools/application/services/web-fetch.service';
import type { ToolDefinition, ToolExecutionScope } from '@/server/lilka/tools/domain/types/tool.types';
import { WEB_FETCH_TOOL_NAME } from './web-research.constants';

@Injectable()
export class WebFetchToolsProvider {
  constructor(private readonly webFetchService: WebFetchService) {}

  build(): Record<string, ToolDefinition> {
    const webFetchService = this.webFetchService;

    return {
      [WEB_FETCH_TOOL_NAME]: {
        name: WEB_FETCH_TOOL_NAME,
        description:
          'Fetch a public http(s) URL and return readable page text extracted from HTML (title + main content). Use after web_search when full page content is needed. Does not execute JavaScript; authenticated or paywalled pages may be incomplete.',
        group: 'system',
        readOnly: true,
        parametersSchema: {
          type: 'object',
          properties: {
            url: { type: 'string', description: 'Absolute http(s) URL to fetch.' },
            maxChars: { type: 'number', description: 'Maximum characters of extracted text (500–100000). Defaults to server configuration.' },
          },
          required: ['url'],
        },
        execute: async (args: Record<string, unknown>, abortSignal?: AbortSignal, scope?: ToolExecutionScope) =>
          webFetchService.fetch(args, scope, abortSignal),
      },
    };
  }
}
