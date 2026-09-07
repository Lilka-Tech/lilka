import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { ConnectorProviderContract, type ConnectorProviderMeta } from '../contracts/connector-provider.interface';

const SLACK_API_BASE = 'https://slack.com/api';

@Injectable()
export class SlackConnector extends ConnectorProviderContract {
  readonly meta: ConnectorProviderMeta = {
    slug: 'slack',
    displayName: 'Slack',
    icon: 'hash',
    category: 'communication',
    authMethods: ['oauth'],
    description: 'Conecta com o Slack para enviar e ler mensagens em canais e conversas.',
  };

  constructor(
    @InjectPinoLogger(SlackConnector.name)
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  private async slackPost(endpoint: string, accessToken: string, body: Record<string, unknown> = {}): Promise<any> {
    const url = `${SLACK_API_BASE}/${endpoint}`;
    this.logger.info(`Slack API POST ${endpoint}`);

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const text = await res.text();
      this.logger.error(`Slack HTTP error ${res.status}: ${text}`);
      throw new Error(`Slack HTTP error ${res.status}: ${text}`);
    }

    const data = await res.json();
    if (!data.ok) {
      this.logger.error(`Slack API error: ${data.error}`);
      throw new Error(`Slack API error: ${data.error}`);
    }

    return data;
  }

  async testConnection(accessToken: string): Promise<{ ok: boolean; error?: string }> {
    try {
      await this.slackPost('auth.test', accessToken);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err.message };
    }
  }

  getToolDefinitions(context: { connectorId: string; accessToken?: string }): ToolDefinition[] {
    const accessToken = context.accessToken;

    const assertToken = () => {
      if (!accessToken) {
        throw new Error('Acesso não autenticado para o conector Slack.');
      }
    };

    return [
      {
        name: 'slack_list_channels',
        readOnly: true,
        description: 'Lista os canais públicos no workspace do Slack.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            types: {
              type: 'string',
              description: 'Tipos de canais separados por vírgula (ex: "public_channel,private_channel"). Padrão é "public_channel".',
            },
            cursor: { type: 'string', description: 'Cursor para paginação.' },
            limit: { type: 'number', description: 'Número máximo de canais a retornar.' },
          },
        },
        execute: async (args: { types?: string; cursor?: string; limit?: number }) => {
          assertToken();
          return this.slackPost('conversations.list', accessToken!, {
            types: args.types || 'public_channel',
            cursor: args.cursor,
            limit: args.limit || 100,
          });
        },
      },
      {
        name: 'slack_read_messages',
        readOnly: true,
        description: 'Lê o histórico de mensagens de um canal ou conversa do Slack.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            channelId: { type: 'string', description: 'O ID do canal ou conversa (ex: C12345).' },
            limit: { type: 'number', description: 'Número máximo de mensagens a ler (padrão 20).' },
            oldest: { type: 'string', description: 'Timestamp mínimo (ts) para mensagens.' },
          },
          required: ['channelId'],
        },
        execute: async (args: { channelId: string; limit?: number; oldest?: string }) => {
          assertToken();
          return this.slackPost('conversations.history', accessToken!, {
            channel: args.channelId,
            limit: args.limit || 20,
            oldest: args.oldest,
          });
        },
      },
      {
        name: 'slack_send_message',
        readOnly: false,
        description: 'Envia uma mensagem para um canal ou conversa do Slack.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            channelId: { type: 'string', description: 'O ID do canal ou conversa (ex: C12345).' },
            text: { type: 'string', description: 'O texto da mensagem a enviar.' },
          },
          required: ['channelId', 'text'],
        },
        execute: async (args: { channelId: string; text: string }) => {
          assertToken();
          return this.slackPost('chat.postMessage', accessToken!, {
            channel: args.channelId,
            text: args.text,
          });
        },
      },
      {
        name: 'slack_reply_thread',
        readOnly: false,
        description: 'Responde a uma mensagem específica criando ou adicionando a uma thread no Slack.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            channelId: { type: 'string', description: 'O ID do canal ou conversa.' },
            threadTs: { type: 'string', description: 'O timestamp (ts) da mensagem pai (ex: "1503435956.000247").' },
            text: { type: 'string', description: 'O texto da resposta.' },
          },
          required: ['channelId', 'threadTs', 'text'],
        },
        execute: async (args: { channelId: string; threadTs: string; text: string }) => {
          assertToken();
          return this.slackPost('chat.postMessage', accessToken!, {
            channel: args.channelId,
            thread_ts: args.threadTs,
            text: args.text,
          });
        },
      },
      {
        name: 'slack_search',
        readOnly: true,
        description: 'Busca mensagens no Slack.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Termo de busca.' },
            count: { type: 'number', description: 'Quantidade máxima de resultados.' },
          },
          required: ['query'],
        },
        execute: async (args: { query: string; count?: number }) => {
          assertToken();
          return this.slackPost('search.messages', accessToken!, {
            query: args.query,
            count: args.count || 20,
          });
        },
      },
      {
        name: 'slack_list_users',
        readOnly: true,
        description: 'Lista os membros (usuários) no workspace do Slack.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            limit: { type: 'number', description: 'Número máximo de usuários a retornar.' },
            cursor: { type: 'string', description: 'Cursor para paginação.' },
          },
        },
        execute: async (args: { limit?: number; cursor?: string }) => {
          assertToken();
          return this.slackPost('users.list', accessToken!, {
            limit: args.limit || 100,
            cursor: args.cursor,
          });
        },
      },
      {
        name: 'slack_send_dm',
        readOnly: false,
        description: 'Envia uma mensagem direta (DM) para um usuário do Slack.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            userId: { type: 'string', description: 'O ID do usuário (ex: U12345).' },
            text: { type: 'string', description: 'O texto da mensagem.' },
          },
          required: ['userId', 'text'],
        },
        execute: async (args: { userId: string; text: string }) => {
          assertToken();
          const openResponse = await this.slackPost('conversations.open', accessToken!, {
            users: args.userId,
          });
          const channelId = openResponse.channel.id;
          return this.slackPost('chat.postMessage', accessToken!, {
            channel: channelId,
            text: args.text,
          });
        },
      },
    ];
  }
}
