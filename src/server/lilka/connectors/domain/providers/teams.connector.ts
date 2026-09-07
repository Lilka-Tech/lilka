import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { ConnectorProviderContract, type ConnectorProviderMeta } from '../contracts/connector-provider.interface';

const GRAPH_API_BASE = 'https://graph.microsoft.com/v1.0';

@Injectable()
export class TeamsConnector extends ConnectorProviderContract {
  readonly meta: ConnectorProviderMeta = {
    slug: 'teams',
    displayName: 'Microsoft Teams',
    icon: 'Cowork', // Lucide icon Users/Cowork
    category: 'communication',
    authMethods: ['oauth'],
    description: 'Conecta com o Microsoft Teams para listar conversas, ler e enviar mensagens.',
  };

  constructor(
    @InjectPinoLogger(TeamsConnector.name)
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  private async graphRequest(method: string, endpoint: string, accessToken: string, body?: Record<string, unknown>): Promise<any> {
    const url = `${GRAPH_API_BASE}${endpoint}`;
    this.logger.info(`Microsoft Teams Graph request ${method} ${endpoint}`);

    const headers: Record<string, string> = {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    };

    const res = await fetch(url, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });

    if (!res.ok) {
      const errorText = await res.text();
      this.logger.error(`Microsoft Teams error ${res.status}: ${errorText}`);
      throw new Error(`Microsoft Teams error ${res.status}: ${errorText}`);
    }

    if (res.status === 204) {
      return { success: true };
    }

    return res.json();
  }

  async testConnection(accessToken: string): Promise<{ ok: boolean; error?: string }> {
    try {
      await this.graphRequest('GET', '/me/chats', accessToken);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err.message };
    }
  }

  getToolDefinitions(context: { connectorId: string; accessToken?: string }): ToolDefinition[] {
    const accessToken = context.accessToken;

    const assertToken = () => {
      if (!accessToken) {
        throw new Error('Acesso não autenticado para o Microsoft Teams.');
      }
    };

    return [
      {
        name: 'teams_list_chats',
        readOnly: true,
        description: 'Lista as conversas (chats) ativas do usuário no Microsoft Teams.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            top: { type: 'number', description: 'Número máximo de chats a listar (padrão 10).' },
          },
        },
        execute: async (args: { top?: number }) => {
          assertToken();
          const top = args.top || 10;
          return this.graphRequest('GET', `/me/chats?$top=${top}`, accessToken!);
        },
      },
      {
        name: 'teams_read_messages',
        readOnly: true,
        description: 'Lê as últimas mensagens de um chat específico do Teams.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            chatId: { type: 'string', description: 'O ID da conversa/chat do Teams.' },
            top: { type: 'number', description: 'Quantidade máxima de mensagens a carregar.' },
          },
          required: ['chatId'],
        },
        execute: async (args: { chatId: string; top?: number }) => {
          assertToken();
          const top = args.top || 20;
          return this.graphRequest('GET', `/me/chats/${args.chatId}/messages?$top=${top}`, accessToken!);
        },
      },
      {
        name: 'teams_send_message',
        readOnly: false,
        description: 'Envia uma mensagem de texto para uma conversa específica do Teams.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            chatId: { type: 'string', description: 'O ID da conversa do Teams.' },
            text: { type: 'string', description: 'O conteúdo de texto da mensagem.' },
          },
          required: ['chatId', 'text'],
        },
        execute: async (args: { chatId: string; text: string }) => {
          assertToken();
          const messageBody = {
            body: {
              contentType: 'text',
              content: args.text,
            },
          };
          return this.graphRequest('POST', `/me/chats/${args.chatId}/messages`, accessToken!, messageBody);
        },
      },
    ];
  }
}
