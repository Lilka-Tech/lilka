import { Injectable } from '@nestjs/common';
import { WebSearchService } from '@/server/lilka/tools/application/services/web-search.service';
import type { ToolDefinition, ToolExecutionScope } from '@/server/lilka/tools/domain/types/tool.types';
import { WEB_SEARCH_TOOL_NAME } from './web-research.constants';

@Injectable()
export class WebSearchToolsProvider {
  constructor(private readonly webSearchService: WebSearchService) {}

  build(): Record<string, ToolDefinition> {
    const webSearchService = this.webSearchService;

    return {
      [WEB_SEARCH_TOOL_NAME]: {
        name: WEB_SEARCH_TOOL_NAME,
        description:
          'Search the public web for up-to-date information. Returns ranked titles, URLs, and snippets. Use for current events, documentation, or facts not in the conversation. Prefer citing returned URLs; follow with page reading tools when full content is needed.',
        group: 'system',
        readOnly: true,
        parametersSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Natural-language search query (2–512 characters).' },
            maxResults: { type: 'number', description: 'Maximum results to return (1–20). Defaults to server configuration.' },
            locale: { type: 'string', description: 'Optional locale hint (e.g. en, pt-BR) for the search provider.' },
            timeRange: { type: 'string', enum: ['day', 'week', 'month', 'year'], description: 'Optional recency filter (SearXNG only).' },
          },
          required: ['query'],
        },
        execute: async (args: Record<string, unknown>, abortSignal?: AbortSignal, scope?: ToolExecutionScope) =>
          webSearchService.search(args, scope, abortSignal),
      },
    };
  }
}
