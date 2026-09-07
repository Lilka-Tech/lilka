import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { ConnectorProviderContract, type ConnectorProviderMeta } from '../contracts/connector-provider.interface';

const ASANA_API_BASE = 'https://app.asana.com/api/1.0';

@Injectable()
export class AsanaConnector extends ConnectorProviderContract {
  readonly meta: ConnectorProviderMeta = {
    slug: 'asana',
    displayName: 'Asana',
    icon: 'Check', // Lucide icon Check/CheckSquare
    category: 'project_management',
    authMethods: ['oauth'],
    description: 'Conecta com o Asana para listar projetos, seções e criar tarefas.',
  };

  constructor(
    @InjectPinoLogger(AsanaConnector.name)
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  private async asanaRequest(method: string, path: string, accessToken: string, body?: Record<string, unknown>): Promise<any> {
    const url = `${ASANA_API_BASE}${path}`;
    this.logger.info(`Asana API Request: ${method} ${path}`);

    const res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify({ data: body }) : undefined, // Asana expects payload inside "data"
    });

    if (!res.ok) {
      const errorText = await res.text();
      this.logger.error(`Asana HTTP error ${res.status}: ${errorText}`);
      throw new Error(`Asana HTTP error ${res.status}: ${errorText}`);
    }

    return res.json();
  }

  async testConnection(accessToken: string): Promise<{ ok: boolean; error?: string }> {
    try {
      await this.asanaRequest('GET', '/users/me', accessToken);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err.message };
    }
  }

  getToolDefinitions(context: { connectorId: string; accessToken?: string }): ToolDefinition[] {
    const accessToken = context.accessToken;

    const assertToken = () => {
      if (!accessToken) {
        throw new Error('Acesso não autenticado para o Asana.');
      }
    };

    return [
      {
        name: 'asana_list_projects',
        readOnly: true,
        description: 'Lista todos os projetos no workspace do Asana do usuário.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            workspace: { type: 'string', description: 'ID do workspace (opcional, assume o padrão se não fornecido).' },
          },
        },
        execute: async (args: { workspace?: string }) => {
          assertToken();
          const query = args.workspace ? `?workspace=${args.workspace}` : '';
          return this.asanaRequest('GET', `/projects${query}`, accessToken!);
        },
      },
      {
        name: 'asana_list_tasks',
        readOnly: true,
        description: 'Lista as tarefas de um projeto ou seção específica do Asana.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            projectId: { type: 'string', description: 'O ID do projeto no Asana.' },
            completed: { type: 'boolean', description: 'Filtrar por tarefas concluídas ou pendentes.' },
          },
          required: ['projectId'],
        },
        execute: async (args: { projectId: string; completed?: boolean }) => {
          assertToken();
          const completedQuery = args.completed !== undefined ? `&completed=${args.completed}` : '';
          return this.asanaRequest('GET', `/tasks?project=${args.projectId}${completedQuery}`, accessToken!);
        },
      },
      {
        name: 'asana_create_task',
        readOnly: false,
        description: 'Cria uma nova tarefa no Asana em um projeto específico.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            projectId: { type: 'string', description: 'O ID do projeto onde colocar a tarefa.' },
            name: { type: 'string', description: 'Título da tarefa.' },
            notes: { type: 'string', description: 'Descrição ou notas da tarefa.' },
            dueOn: { type: 'string', description: 'Data de vencimento (formato YYYY-MM-DD).' },
          },
          required: ['projectId', 'name'],
        },
        execute: async (args: { projectId: string; name: string; notes?: string; dueOn?: string }) => {
          assertToken();
          return this.asanaRequest('POST', '/tasks', accessToken!, {
            projects: [args.projectId],
            name: args.name,
            notes: args.notes || '',
            due_on: args.dueOn,
          });
        },
      },
      {
        name: 'asana_update_task',
        readOnly: false,
        description: 'Atualiza detalhes de uma tarefa existente no Asana.',
        group: 'connectors',
        parametersSchema: {
          type: 'object',
          properties: {
            taskId: { type: 'string', description: 'O ID da tarefa no Asana.' },
            name: { type: 'string', description: 'Novo título da tarefa.' },
            notes: { type: 'string', description: 'Nova descrição.' },
            completed: { type: 'boolean', description: 'Marcar tarefa como concluída ou incompleta.' },
          },
          required: ['taskId'],
        },
        execute: async (args: { taskId: string; name?: string; notes?: string; completed?: boolean }) => {
          assertToken();
          const updateBody: Record<string, unknown> = {};
          if (args.name !== undefined) updateBody.name = args.name;
          if (args.notes !== undefined) updateBody.notes = args.notes;
          if (args.completed !== undefined) updateBody.completed = args.completed;
          return this.asanaRequest('PUT', `/tasks/${args.taskId}`, accessToken!, updateBody);
        },
      },
    ];
  }
}
