import { Injectable } from '@nestjs/common';
import { CreateToolGroupUseCase } from '../../domain/use-cases/create-tool-group.use-case';
import { FindToolGroupBySlugUseCase } from '../../domain/use-cases/find-tool-group-by-slug.use-case';

const GROUPS = [
  {
    name: 'Filesystem',
    slug: 'filesystem',
    description: 'Ferramentas de sistema de arquivos',
    icon: 'folder',
  },
  {
    name: 'Git',
    slug: 'git',
    description: 'Ferramentas de controle de versão Git',
    icon: 'git-branch',
  },
  {
    name: 'Workspace',
    slug: 'workspace',
    description: 'Ferramentas de gerenciamento do workspace',
    icon: 'layout',
  },
  {
    name: 'Skills',
    slug: 'skills',
    description: 'Ferramentas de descoberta, leitura e execução controlada de skills',
    icon: 'sparkles',
  },
  {
    name: 'System',
    slug: 'system',
    description: 'Ferramentas utilitárias do sistema',
    icon: 'terminal',
  },
  {
    name: 'Code',
    slug: 'code',
    description: 'Code intelligence tools: search, edit, AST, LSP, project structure, and debugging.',
    icon: 'code',
  },
  {
    name: 'LSP',
    slug: 'lsp',
    description: 'Language Server Protocol tools',
    icon: 'code',
  },
  { name: 'AI', slug: 'ai', description: 'Ferramentas de inteligência artificial', icon: 'brain' },
  {
    name: 'Navegador Agêntico',
    slug: 'system_browser',
    description: 'Ferramentas de automação e controle do navegador agêntico',
    icon: 'globe',
  },
  {
    name: 'Conectores de Serviço',
    slug: 'connectors',
    description: 'Ferramentas de serviços externos conectados via browser (Slack, Gmail, Notion, WhatsApp, etc.)',
    icon: 'plug',
  },
];

@Injectable()
export class ToolGroupsSeed {
  constructor(
    private readonly findToolGroupBySlugUseCase: FindToolGroupBySlugUseCase,
    private readonly createToolGroupUseCase: CreateToolGroupUseCase,
  ) {}

  async seedGroups(): Promise<void> {
    for (const group of GROUPS) {
      const existing = await this.findToolGroupBySlugUseCase.execute(group.slug);
      if (!existing) {
        await this.createToolGroupUseCase.execute(group);
      }
    }
  }
}
