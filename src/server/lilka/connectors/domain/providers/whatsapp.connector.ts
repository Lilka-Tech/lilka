import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ConnectorProviderContract, type ConnectorProviderMeta } from '../contracts/connector-provider.interface';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { BrowserService } from '@/server/lilka/browser/browser.service';

@Injectable()
export class WhatsAppConnector extends ConnectorProviderContract {
  readonly meta: ConnectorProviderMeta = {
    slug: 'whatsapp',
    displayName: 'WhatsApp',
    icon: 'message-circle',
    category: 'communication',
    authMethods: ['browser_session'],
    description: 'Conecta com o WhatsApp Web via automação de browser para ler e enviar mensagens.',
  };

  constructor(
    @InjectPinoLogger(WhatsAppConnector.name)
    private readonly logger: PinoLogger,
    private readonly browserService: BrowserService,
  ) {
    super();
  }

  async testConnection(accessToken: string): Promise<{ ok: boolean; error?: string }> {
    try {
      // Tenta obter o HTML da página ativa para checar se o WhatsApp Web está carregado
      const result = await this.browserService.executeCommand('browser_get_html', {}, 5000) as any;
      const html = result?.html || '';
      
      const isWhatsApp = html.includes('web.whatsapp.com') || html.includes('whatsapp') || html.includes('pane-side');
      if (isWhatsApp) {
        return { ok: true };
      }
      return { ok: false, error: 'O WhatsApp Web não parece estar aberto ou carregado na aba ativa.' };
    } catch (err: any) {
      return { ok: false, error: `Falha ao testar conexão: ${err.message}` };
    }
  }

  getToolDefinitions(context: { connectorId: string; accessToken?: string }): ToolDefinition[] {
    return [
      {
        name: 'whatsapp_list_chats',
        description: 'Lista as conversas recentes e ativas do WhatsApp Web na aba do navegador.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {},
        },
        execute: async () => {
          this.logger.info('Executing whatsapp_list_chats automation');
          return this.browserService.executeCommand('whatsapp_list_chats', {}, 15000);
        },
      },
      {
        name: 'whatsapp_read_chat',
        description: 'Lê as últimas mensagens de um chat específico no WhatsApp Web usando o nome do contato ou grupo.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            chatName: { type: 'string', description: 'Nome exato do contato ou grupo para abrir e ler.' },
          },
          required: ['chatName'],
        },
        execute: async (args: { chatName: string }) => {
          this.logger.info(`Executing whatsapp_read_chat for: ${args.chatName}`);
          return this.browserService.executeCommand('whatsapp_read_chat', { chatName: args.chatName }, 20000);
        },
      },
      {
        name: 'whatsapp_send_message',
        description: 'Envia uma mensagem de texto para um contato ou grupo no WhatsApp Web.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            chatName: { type: 'string', description: 'Nome exato do contato ou grupo para enviar.' },
            message: { type: 'string', description: 'O conteúdo de texto da mensagem.' },
          },
          required: ['chatName', 'message'],
        },
        execute: async (args: { chatName: string; message: string }) => {
          this.logger.info(`Executing whatsapp_send_message to ${args.chatName}`);
          return this.browserService.executeCommand('whatsapp_send_message', { chatName: args.chatName, message: args.message }, 20000);
        },
      },
      {
        name: 'whatsapp_search',
        description: 'Filtra/busca por conversas ou mensagens no WhatsApp Web.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Termo de pesquisa ou nome do contato.' },
          },
          required: ['query'],
        },
        execute: async (args: { query: string }) => {
          this.logger.info(`Executing whatsapp_search query: ${args.query}`);
          return this.browserService.executeCommand('whatsapp_search', { query: args.query }, 15000);
        },
      },
    ];
  }
}
