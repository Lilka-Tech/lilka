import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ConnectorProviderContract, type ConnectorProviderMeta } from '../contracts/connector-provider.interface';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';

const NOTION_API_BASE = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';

@Injectable()
export class NotionConnector extends ConnectorProviderContract {
  readonly meta: ConnectorProviderMeta = {
    slug: 'notion',
    displayName: 'Notion',
    icon: 'book-open',
    category: 'docs',
    authMethods: ['oauth'],
    description: 'Conecta com o Notion para buscar, ler e criar páginas e databases.',
  };

  constructor(
    @InjectPinoLogger(NotionConnector.name)
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  private headers(accessToken: string): Record<string, string> {
    return {
      Authorization: `Bearer ${accessToken}`,
      'Notion-Version': NOTION_VERSION,
      'Content-Type': 'application/json',
    };
  }

  private async notionFetch(
    method: string,
    path: string,
    accessToken: string,
    body?: Record<string, unknown>,
  ): Promise<unknown> {
    const url = `${NOTION_API_BASE}${path}`;
    this.logger.info(`Notion API ${method} ${path}`);

    const res = await fetch(url, {
      method,
      headers: this.headers(accessToken),
      body: body ? JSON.stringify(body) : undefined,
    });

    if (!res.ok) {
      const errorBody = await res.text();
      this.logger.error(`Notion API error ${res.status}: ${errorBody}`);
      throw new Error(`Notion API error ${res.status}: ${errorBody}`);
    }

    return res.json();
  }

  getToolDefinitions(context: { connectorId: string; accessToken?: string }): ToolDefinition[] {
    const { accessToken } = context;

    return [
      {
        name: 'notion_search',
        description:
          'Search across all Notion pages and databases the user has access to. Returns matching pages and databases with titles, IDs, and last edited timestamps. Use this to find content by keyword.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'The search query string to match against page and database titles and content.',
            },
            filter: {
              type: 'object',
              description: 'Optional filter to narrow results by object type.',
              properties: {
                value: { type: 'string', enum: ['page', 'database'] },
                property: { type: 'string', enum: ['object'] },
              },
            },
            page_size: {
              type: 'number',
              description: 'Number of results to return (max 100). Defaults to 20.',
            },
          },
          required: ['query'],
        },
        execute: async (args: { query: string; filter?: { value: string; property: string }; page_size?: number }) => {
          if (!accessToken) throw new Error('Notion access token is required');
          try {
            const body: Record<string, unknown> = { query: args.query };
            if (args.filter) body.filter = args.filter;
            if (args.page_size) body.page_size = args.page_size;
            return await this.notionFetch('POST', '/search', accessToken, body);
          } catch (error) {
            this.logger.error(`notion_search failed: ${error}`);
            throw new Error(`Failed to search Notion: ${(error as Error).message}`);
          }
        },
      },
      {
        name: 'notion_read_page',
        description:
          'Retrieve a Notion page by its ID, including all properties and metadata. Returns the full page object with title, created/edited dates, and property values. Also fetches the first batch of child blocks (content).',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            page_id: {
              type: 'string',
              description: 'The UUID of the Notion page to retrieve.',
            },
            include_children: {
              type: 'boolean',
              description: 'Whether to also fetch child blocks (page content). Defaults to true.',
            },
          },
          required: ['page_id'],
        },
        execute: async (args: { page_id: string; include_children?: boolean }) => {
          if (!accessToken) throw new Error('Notion access token is required');
          try {
            const page = await this.notionFetch('GET', `/pages/${args.page_id}`, accessToken);
            const includeChildren = args.include_children !== false;

            if (includeChildren) {
              const blocks = await this.notionFetch(
                'GET',
                `/blocks/${args.page_id}/children?page_size=100`,
                accessToken,
              );
              return { page, blocks };
            }

            return { page };
          } catch (error) {
            this.logger.error(`notion_read_page failed: ${error}`);
            throw new Error(`Failed to read Notion page: ${(error as Error).message}`);
          }
        },
      },
      {
        name: 'notion_create_page',
        description:
          'Create a new page in Notion. You must specify a parent (either a page_id or database_id). Provide properties matching the parent database schema and optional content blocks for the page body.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            parent: {
              type: 'object',
              description: 'The parent of the new page. Must contain either "page_id" or "database_id".',
              properties: {
                page_id: { type: 'string', description: 'Parent page UUID.' },
                database_id: { type: 'string', description: 'Parent database UUID.' },
              },
            },
            properties: {
              type: 'object',
              description:
                'Page properties. For database parents, must match the database schema. For page parents, typically includes a "title" property.',
              additionalProperties: true,
            },
            children: {
              type: 'array',
              description: 'Optional array of block objects to add as page content.',
              items: { type: 'object', additionalProperties: true },
            },
          },
          required: ['parent', 'properties'],
        },
        execute: async (args: {
          parent: Record<string, unknown>;
          properties: Record<string, unknown>;
          children?: Record<string, unknown>[];
        }) => {
          if (!accessToken) throw new Error('Notion access token is required');
          try {
            const body: Record<string, unknown> = {
              parent: args.parent,
              properties: args.properties,
            };
            if (args.children) body.children = args.children;
            return await this.notionFetch('POST', '/pages', accessToken, body);
          } catch (error) {
            this.logger.error(`notion_create_page failed: ${error}`);
            throw new Error(`Failed to create Notion page: ${(error as Error).message}`);
          }
        },
      },
      {
        name: 'notion_update_page',
        description:
          'Update properties of an existing Notion page. Provide the page ID and the properties to update. This does not modify page content blocks — use notion_append_blocks for that.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            page_id: {
              type: 'string',
              description: 'The UUID of the page to update.',
            },
            properties: {
              type: 'object',
              description: 'The properties to update, using the Notion property format.',
              additionalProperties: true,
            },
            archived: {
              type: 'boolean',
              description: 'Set to true to archive (soft-delete) the page.',
            },
          },
          required: ['page_id', 'properties'],
        },
        execute: async (args: {
          page_id: string;
          properties: Record<string, unknown>;
          archived?: boolean;
        }) => {
          if (!accessToken) throw new Error('Notion access token is required');
          try {
            const body: Record<string, unknown> = { properties: args.properties };
            if (args.archived !== undefined) body.archived = args.archived;
            return await this.notionFetch('PATCH', `/pages/${args.page_id}`, accessToken, body);
          } catch (error) {
            this.logger.error(`notion_update_page failed: ${error}`);
            throw new Error(`Failed to update Notion page: ${(error as Error).message}`);
          }
        },
      },
      {
        name: 'notion_query_database',
        description:
          'Query a Notion database with optional filters and sorts. Returns matching pages/items from the database. Use this to list items, apply filters by property, and paginate through results.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            database_id: {
              type: 'string',
              description: 'The UUID of the database to query.',
            },
            filter: {
              type: 'object',
              description: 'Optional Notion filter object to narrow results by property conditions.',
              additionalProperties: true,
            },
            sorts: {
              type: 'array',
              description: 'Optional array of sort conditions (property + direction).',
              items: {
                type: 'object',
                properties: {
                  property: { type: 'string' },
                  direction: { type: 'string', enum: ['ascending', 'descending'] },
                },
              },
            },
            page_size: {
              type: 'number',
              description: 'Number of results per page (max 100). Defaults to 50.',
            },
            start_cursor: {
              type: 'string',
              description: 'Cursor for pagination. Use the next_cursor from a previous response.',
            },
          },
          required: ['database_id'],
        },
        execute: async (args: {
          database_id: string;
          filter?: Record<string, unknown>;
          sorts?: Record<string, unknown>[];
          page_size?: number;
          start_cursor?: string;
        }) => {
          if (!accessToken) throw new Error('Notion access token is required');
          try {
            const body: Record<string, unknown> = {};
            if (args.filter) body.filter = args.filter;
            if (args.sorts) body.sorts = args.sorts;
            if (args.page_size) body.page_size = args.page_size;
            if (args.start_cursor) body.start_cursor = args.start_cursor;
            return await this.notionFetch('POST', `/databases/${args.database_id}/query`, accessToken, body);
          } catch (error) {
            this.logger.error(`notion_query_database failed: ${error}`);
            throw new Error(`Failed to query Notion database: ${(error as Error).message}`);
          }
        },
      },
      {
        name: 'notion_append_blocks',
        description:
          'Append content blocks to an existing Notion page or block. Use this to add paragraphs, headings, to-do items, bulleted lists, code blocks, and other block types to a page.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            block_id: {
              type: 'string',
              description: 'The UUID of the parent block or page to append children to.',
            },
            children: {
              type: 'array',
              description: 'Array of Notion block objects to append.',
              items: { type: 'object', additionalProperties: true },
            },
          },
          required: ['block_id', 'children'],
        },
        execute: async (args: { block_id: string; children: Record<string, unknown>[] }) => {
          if (!accessToken) throw new Error('Notion access token is required');
          try {
            return await this.notionFetch('PATCH', `/blocks/${args.block_id}/children`, accessToken, {
              children: args.children,
            });
          } catch (error) {
            this.logger.error(`notion_append_blocks failed: ${error}`);
            throw new Error(`Failed to append blocks to Notion: ${(error as Error).message}`);
          }
        },
      },
    ];
  }

  async testConnection(
    accessToken: string,
    _config?: Record<string, unknown>,
  ): Promise<{ ok: boolean; error?: string }> {
    try {
      this.logger.info('Testing Notion connection via /v1/users/me');
      await this.notionFetch('GET', '/users/me', accessToken);
      return { ok: true };
    } catch (error) {
      const message = (error as Error).message;
      this.logger.error(`Notion connection test failed: ${message}`);
      return { ok: false, error: message };
    }
  }
}
