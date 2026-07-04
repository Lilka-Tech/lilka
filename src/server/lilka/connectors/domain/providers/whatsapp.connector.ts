import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { BrowseSessionRepository } from '@/server/lilka/browse-sessions/domain/repositories/browse-session.repository';
import { BrowseCliAdapter } from '@/server/lilka/browse-sessions/outbound/adapters/browse-cli.adapter';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { ConnectorProviderContract, type ConnectorProviderMeta } from '../contracts/connector-provider.interface';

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
    private readonly browseSessions: BrowseSessionRepository,
    private readonly browseCli: BrowseCliAdapter,
  ) {
    super();
  }

  async testConnection(_accessToken: string, config?: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
    try {
      const session = await this.resolveSession(config);
      const [url, snapshot] = await Promise.all([this.browseCli.get(session, 'url'), this.browseCli.snapshot(session, { compact: true, maxDepth: 4 })]);
      const text = `${url.stdout}\n${snapshot.stdout}`.toLowerCase();
      if (text.includes('web.whatsapp.com') || text.includes('whatsapp')) return { ok: true };
      return { ok: false, error: 'A sessão browse configurada não parece estar no WhatsApp Web.' };
    } catch (err) {
      const message = err instanceof Error && err.message.trim() ? err.message : String(err);
      return { ok: false, error: `Falha ao testar conexão: ${message}` };
    }
  }

  getToolDefinitions(context: { connectorId: string; accessToken?: string; providerConfig?: Record<string, unknown> | null }): ToolDefinition[] {
    const sessionId = typeof context.providerConfig?.browseSessionId === 'string' ? context.providerConfig.browseSessionId : null;
    return [
      {
        name: 'whatsapp_list_chats',
        description:
          'Lista conversas e áreas visíveis do WhatsApp Web usando a sessão browse configurada neste conector. Retorna snapshot e texto visível para orientar próximas ações.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {},
        },
        execute: async () => {
          this.logger.info('Executing whatsapp_list_chats automation');
          const session = await this.resolveSession({ browseSessionId: sessionId });
          await this.browseCli.open(session, 'https://web.whatsapp.com', { wait: 'domcontentloaded', timeoutMs: 30_000 });
          const [snapshot, text] = await Promise.all([
            this.browseCli.snapshot(session, { compact: true, maxDepth: 5 }),
            this.browseCli.get(session, 'text', 'body'),
          ]);
          return { snapshot: snapshot.stdout, text: text.stdout };
        },
      },
      {
        name: 'whatsapp_read_chat',
        description: 'Busca um contato/grupo no WhatsApp Web e retorna o snapshot/texto visível para leitura das mensagens carregadas.',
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
          const session = await this.resolveSession({ browseSessionId: sessionId });
          await this.openChatSearch(session, args.chatName);
          const [snapshot, text] = await Promise.all([
            this.browseCli.snapshot(session, { compact: true, maxDepth: 6 }),
            this.browseCli.get(session, 'text', 'body'),
          ]);
          return { snapshot: snapshot.stdout, text: text.stdout };
        },
      },
      {
        name: 'whatsapp_send_message',
        description: 'Busca um contato/grupo no WhatsApp Web, preenche a caixa de mensagem e envia o texto informado usando a sessão browse configurada.',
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
          const session = await this.resolveSession({ browseSessionId: sessionId });
          await this.openChatSearch(session, args.chatName);
          await this.browseCli.type(session, args.message);
          await this.browseCli.press(session, 'Enter');
          return { ok: true };
        },
      },
      {
        name: 'whatsapp_search',
        description: 'Busca conversas ou mensagens no WhatsApp Web e retorna o snapshot resultante.',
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
          const session = await this.resolveSession({ browseSessionId: sessionId });
          await this.openChatSearch(session, args.query);
          const snapshot = await this.browseCli.snapshot(session, { compact: true, maxDepth: 6 });
          return { snapshot: snapshot.stdout };
        },
      },
    ];
  }

  private async resolveSession(config?: Record<string, unknown> | null) {
    const sessionId = typeof config?.browseSessionId === 'string' ? config.browseSessionId : null;
    if (!sessionId) throw new Error('WhatsApp connector requires providerConfig.browseSessionId');
    const session = await this.browseSessions.findById(sessionId);
    if (!session) throw new Error(`Browse session "${sessionId}" not found`);
    return session;
  }

  private async openChatSearch(session: Awaited<ReturnType<WhatsAppConnector['resolveSession']>>, query: string): Promise<void> {
    await this.browseCli.open(session, 'https://web.whatsapp.com', { wait: 'domcontentloaded', timeoutMs: 30_000 });
    const snapshot = await this.browseCli.snapshot(session, { compact: true, filter: 'Search', maxDepth: 5 });
    const searchRef = this.findFirstRef(snapshot.stdout) ?? 'div[role="textbox"]';
    await this.browseCli.click(session, searchRef);
    await this.browseCli.fill(session, searchRef, query, { pressEnter: true });
  }

  private findFirstRef(snapshot: string): string | null {
    const match = snapshot.match(/@\d+(?:-\d+)*/);
    return match?.[0] ?? null;
  }
}
