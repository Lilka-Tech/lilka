import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { ConnectorProviderContract, type ConnectorProviderMeta } from '../contracts/connector-provider.interface';

@Injectable()
export class JiraConnector extends ConnectorProviderContract {
  readonly meta: ConnectorProviderMeta = {
    slug: 'jira',
    displayName: 'Jira',
    icon: 'Flag', // Lucide icon Flag
    category: 'project_management',
    authMethods: ['oauth'],
    description: 'Conecta com o Jira (Atlassian) para gerenciar quadros, buscar e atualizar issues.',
  };

  constructor(
    @InjectPinoLogger(JiraConnector.name)
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  private async getCloudId(accessToken: string): Promise<string> {
    const res = await fetch('https://api.atlassian.com/oauth/token/accessible-resources', {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    });

    if (!res.ok) {
      throw new Error(`Failed to list accessible Atlassian resources: ${res.statusText}`);
    }

    const resources = (await res.json()) as any[];
    const jiraSite = resources.find((r) => r.scopes.includes('read:jira-work'));
    if (!jiraSite) {
      throw new Error('Nenhum site do Jira acessível encontrado para as credenciais fornecidas.');
    }

    return jiraSite.id;
  }

  private async jiraRequest(method: string, path: string, accessToken: string, body?: Record<string, unknown>): Promise<any> {
    const cloudId = await this.getCloudId(accessToken);
    const url = `https://api.atlassian.com/ex/jira/${cloudId}/rest/api/3${path}`;
    this.logger.info(`Jira API Request: ${method} ${path}`);

    const res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });

    if (!res.ok) {
      const errorText = await res.text();
      this.logger.error(`Jira HTTP error ${res.status}: ${errorText}`);
      throw new Error(`Jira HTTP error ${res.status}: ${errorText}`);
    }

    if (res.status === 204) {
      return { success: true };
    }

    return res.json();
  }

  async testConnection(accessToken: string): Promise<{ ok: boolean; error?: string }> {
    try {
      await this.getCloudId(accessToken);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err.message };
    }
  }

  getToolDefinitions(context: { connectorId: string; accessToken?: string }): ToolDefinition[] {
    const accessToken = context.accessToken;

    const assertToken = () => {
      if (!accessToken) {
        throw new Error('Acesso não autenticado para o Jira.');
      }
    };

    return [
      {
        name: 'jira_search_issues',
        readOnly: true,
        description: 'Busca por tarefas (issues) no Jira usando a sintaxe JQL (Jira Query Language).',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            jql: { type: 'string', description: 'Query JQL (ex: "project = PROJ AND status = \'To Do\'").' },
            maxResults: { type: 'number', description: 'Número máximo de resultados a retornar.' },
          },
          required: ['jql'],
        },
        execute: async (args: { jql: string; maxResults?: number }) => {
          assertToken();
          return this.jiraRequest('POST', '/search', accessToken!, {
            jql: args.jql,
            maxResults: args.maxResults || 20,
          });
        },
      },
      {
        name: 'jira_create_issue',
        readOnly: false,
        description: 'Cria uma nova tarefa (issue) em um projeto do Jira.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            projectKey: { type: 'string', description: 'A chave do projeto (ex: PROJ).' },
            summary: { type: 'string', description: 'Título da tarefa.' },
            description: { type: 'string', description: 'Descrição detalhada.' },
            issueType: { type: 'string', description: 'Tipo da issue (ex: Task, Bug, Story, Epic). Padrão é Task.' },
          },
          required: ['projectKey', 'summary'],
        },
        execute: async (args: { projectKey: string; summary: string; description?: string; issueType?: string }) => {
          assertToken();
          const issueBody = {
            fields: {
              project: {
                key: args.projectKey,
              },
              summary: args.summary,
              description: args.description
                ? {
                    type: 'doc',
                    version: 1,
                    content: [
                      {
                        type: 'paragraph',
                        content: [
                          {
                            type: 'text',
                            text: args.description,
                          },
                        ],
                      },
                    ],
                  }
                : undefined,
              issuetype: {
                name: args.issueType || 'Task',
              },
            },
          };
          return this.jiraRequest('POST', '/issue', accessToken!, issueBody);
        },
      },
      {
        name: 'jira_transition_issue',
        readOnly: false,
        description: 'Modifica o status de uma tarefa no Jira (transição de fluxo de trabalho).',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            issueIdOrKey: { type: 'string', description: 'Chave da tarefa (ex: PROJ-123).' },
            transitionId: { type: 'string', description: 'O ID da transição de status de destino.' },
          },
          required: ['issueIdOrKey', 'transitionId'],
        },
        execute: async (args: { issueIdOrKey: string; transitionId: string }) => {
          assertToken();
          return this.jiraRequest('POST', `/issue/${args.issueIdOrKey}/transitions`, accessToken!, {
            transition: {
              id: args.transitionId,
            },
          });
        },
      },
      {
        name: 'jira_add_comment',
        readOnly: false,
        description: 'Adiciona um comentário em uma tarefa do Jira.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            issueIdOrKey: { type: 'string', description: 'Chave da tarefa.' },
            body: { type: 'string', description: 'Texto do comentário.' },
          },
          required: ['issueIdOrKey', 'body'],
        },
        execute: async (args: { issueIdOrKey: string; body: string }) => {
          assertToken();
          const commentBody = {
            body: {
              type: 'doc',
              version: 1,
              content: [
                {
                  type: 'paragraph',
                  content: [
                    {
                      type: 'text',
                      text: args.body,
                    },
                  ],
                },
              ],
            },
          };
          return this.jiraRequest('POST', `/issue/${args.issueIdOrKey}/comment`, accessToken!, commentBody);
        },
      },
    ];
  }
}
