import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { ConnectorProviderContract, type ConnectorProviderMeta } from '../contracts/connector-provider.interface';

const TRELLO_API_BASE = 'https://api.trello.com/1';

@Injectable()
export class TrelloConnector extends ConnectorProviderContract {
  readonly meta: ConnectorProviderMeta = {
    slug: 'trello',
    displayName: 'Trello',
    icon: 'Minus', // Lucide icon Minus (Trello icon fallback)
    category: 'project_management',
    authMethods: ['api_key'],
    description: 'Conecta com o Trello para gerenciar boards, listas e cartões de tarefas.',
  };

  constructor(
    @InjectPinoLogger(TrelloConnector.name)
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  private async trelloRequest(method: string, path: string, config: Record<string, unknown> = {}, body?: Record<string, unknown>): Promise<any> {
    const key = config.key || '';
    const token = config.token || '';

    if (!key || !token) {
      throw new Error('A API Key e o Token do Trello devem ser fornecidos nas configurações do conector.');
    }

    const separator = path.includes('?') ? '&' : '?';
    const url = `${TRELLO_API_BASE}${path}${separator}key=${key}&token=${token}`;
    this.logger.info(`Trello API Request: ${method} ${path}`);

    const res = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });

    if (!res.ok) {
      const text = await res.text();
      this.logger.error(`Trello HTTP error ${res.status}: ${text}`);
      throw new Error(`Trello HTTP error ${res.status}: ${text}`);
    }

    return res.json();
  }

  async testConnection(_accessToken: string, config?: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
    try {
      await this.trelloRequest('GET', '/members/me/boards', config);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err.message };
    }
  }

  getToolDefinitions(context: { connectorId: string; accessToken?: string; providerConfig?: Record<string, unknown> }): ToolDefinition[] {
    const config = context.providerConfig;

    const assertConfig = () => {
      if (!config || !config.key || !config.token) {
        throw new Error('Autenticação do Trello pendente. Forneça API Key e Token nas configurações.');
      }
    };

    return [
      {
        name: 'trello_list_boards',
        readOnly: true,
        description: 'Lista todos os quadros (boards) do Trello do usuário.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {},
        },
        execute: async () => {
          assertConfig();
          return this.trelloRequest('GET', '/members/me/boards', config!);
        },
      },
      {
        name: 'trello_list_cards',
        readOnly: true,
        description: 'Lista todos os cartões (cards) de uma lista do Trello.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            listId: { type: 'string', description: 'O ID da lista no Trello.' },
          },
          required: ['listId'],
        },
        execute: async (args: { listId: string }) => {
          assertConfig();
          return this.trelloRequest('GET', `/lists/${args.listId}/cards`, config!);
        },
      },
      {
        name: 'trello_create_card',
        readOnly: false,
        description: 'Cria um novo cartão em uma lista específica do Trello.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            listId: { type: 'string', description: 'O ID da lista onde criar o cartão.' },
            name: { type: 'string', description: 'Título do cartão.' },
            desc: { type: 'string', description: 'Descrição detalhada do cartão.' },
          },
          required: ['listId', 'name'],
        },
        execute: async (args: { listId: string; name: string; desc?: string }) => {
          assertConfig();
          return this.trelloRequest('POST', '/cards', config!, {
            idList: args.listId,
            name: args.name,
            desc: args.desc || '',
          });
        },
      },
      {
        name: 'trello_move_card',
        readOnly: false,
        description: 'Move um cartão do Trello para outra lista.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            cardId: { type: 'string', description: 'O ID do cartão a ser movido.' },
            listId: { type: 'string', description: 'O ID da nova lista de destino.' },
          },
          required: ['cardId', 'listId'],
        },
        execute: async (args: { cardId: string; listId: string }) => {
          assertConfig();
          return this.trelloRequest('PUT', `/cards/${args.cardId}`, config!, {
            idList: args.listId,
          });
        },
      },
      {
        name: 'trello_add_comment',
        readOnly: false,
        description: 'Adiciona um comentário a um cartão do Trello.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            cardId: { type: 'string', description: 'O ID do cartão.' },
            text: { type: 'string', description: 'Texto do comentário.' },
          },
          required: ['cardId', 'text'],
        },
        execute: async (args: { cardId: string; text: string }) => {
          assertConfig();
          return this.trelloRequest('POST', `/cards/${args.cardId}/actions/comments`, config!, {
            text: args.text,
          });
        },
      },
    ];
  }
}
