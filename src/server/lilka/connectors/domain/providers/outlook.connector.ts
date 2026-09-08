import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { ConnectorProviderContract, type ConnectorProviderMeta } from '../contracts/connector-provider.interface';

const GRAPH_API_BASE = 'https://graph.microsoft.com/v1.0';

@Injectable()
export class OutlookConnector extends ConnectorProviderContract {
  readonly meta: ConnectorProviderMeta = {
    slug: 'outlook',
    displayName: 'Outlook',
    icon: 'Mail', // Lucide icon Mail
    category: 'email',
    authMethods: ['oauth'],
    description: 'Conecta com o Outlook (Microsoft 365) para gerenciar e-mails e calendário.',
  };

  constructor(
    @InjectPinoLogger(OutlookConnector.name)
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  private async graphRequest(method: string, endpoint: string, accessToken: string, body?: Record<string, unknown>): Promise<any> {
    const url = `${GRAPH_API_BASE}${endpoint}`;
    this.logger.info(`Microsoft Graph API request ${method} ${endpoint}`);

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
      this.logger.error(`Microsoft Graph error ${res.status}: ${errorText}`);
      throw new Error(`Microsoft Graph error ${res.status}: ${errorText}`);
    }

    if (res.status === 204) {
      return { success: true };
    }

    return res.json();
  }

  async testConnection(accessToken: string): Promise<{ ok: boolean; error?: string }> {
    try {
      await this.graphRequest('GET', '/me', accessToken);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err.message };
    }
  }

  getToolDefinitions(context: { connectorId: string; accessToken?: string }): ToolDefinition[] {
    const accessToken = context.accessToken;

    const assertToken = () => {
      if (!accessToken) {
        throw new Error('Acesso não autenticado para o Outlook.');
      }
    };

    return [
      {
        name: 'outlook_list_messages',
        readOnly: true,
        description: 'Lista as mensagens de e-mail recebidas no Outlook.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            top: { type: 'number', description: 'Número máximo de mensagens a listar (padrão 10).' },
            folder: { type: 'string', description: 'Pasta de e-mails (ex: Inbox, Archive, JunkEmail). Padrão é Inbox.' },
          },
        },
        execute: async (args: { top?: number; folder?: string }) => {
          assertToken();
          const top = args.top || 10;
          const folder = args.folder || 'Inbox';
          return this.graphRequest('GET', `/me/mailFolders/${folder}/messages?$top=${top}`, accessToken!);
        },
      },
      {
        name: 'outlook_send_message',
        readOnly: false,
        description: 'Envia um e-mail a partir da conta do Outlook.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            to: { type: 'string', description: 'Endereço de e-mail do destinatário.' },
            subject: { type: 'string', description: 'Assunto do e-mail.' },
            body: { type: 'string', description: 'Conteúdo de texto/HTML do e-mail.' },
          },
          required: ['to', 'subject', 'body'],
        },
        execute: async (args: { to: string; subject: string; body: string }) => {
          assertToken();
          const emailBody = {
            message: {
              subject: args.subject,
              body: {
                contentType: 'Text',
                content: args.body,
              },
              toRecipients: [
                {
                  emailAddress: {
                    address: args.to,
                  },
                },
              ],
            },
          };
          return this.graphRequest('POST', '/me/sendMail', accessToken!, emailBody);
        },
      },
      {
        name: 'outlook_get_calendar',
        readOnly: true,
        description: 'Obtém a lista de eventos e reuniões do calendário do usuário.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            startDateTime: { type: 'string', description: 'Data/hora inicial (ISO 8601, ex: "2026-07-03T00:00:00Z").' },
            endDateTime: { type: 'string', description: 'Data/hora final (ISO 8601, ex: "2026-07-04T00:00:00Z").' },
          },
        },
        execute: async (args: { startDateTime?: string; endDateTime?: string }) => {
          assertToken();
          const start = args.startDateTime || new Date().toISOString();
          const end = args.endDateTime || new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(); // 7 dias
          return this.graphRequest('GET', `/me/calendarView?startDateTime=${encodeURIComponent(start)}&endDateTime=${encodeURIComponent(end)}`, accessToken!);
        },
      },
      {
        name: 'outlook_create_event',
        readOnly: false,
        description: 'Cria um novo evento ou reunião no calendário do Outlook.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            subject: { type: 'string', description: 'Título do evento.' },
            body: { type: 'string', description: 'Descrição ou detalhes do evento.' },
            startDateTime: { type: 'string', description: 'Data/hora de início (ISO 8601).' },
            endDateTime: { type: 'string', description: 'Data/hora de término (ISO 8601).' },
            attendees: {
              type: 'array',
              items: { type: 'string' },
              description: 'Lista de e-mails dos participantes.',
            },
          },
          required: ['subject', 'startDateTime', 'endDateTime'],
        },
        execute: async (args: { subject: string; body?: string; startDateTime: string; endDateTime: string; attendees?: string[] }) => {
          assertToken();
          const eventBody = {
            subject: args.subject,
            body: {
              contentType: 'HTML',
              content: args.body || '',
            },
            start: {
              dateTime: args.startDateTime,
              timeZone: 'UTC',
            },
            end: {
              dateTime: args.endDateTime,
              timeZone: 'UTC',
            },
            attendees:
              args.attendees?.map((email) => ({
                emailAddress: {
                  address: email,
                },
                type: 'required',
              })) || [],
          };
          return this.graphRequest('POST', '/me/events', accessToken!, eventBody);
        },
      },
    ];
  }
}
