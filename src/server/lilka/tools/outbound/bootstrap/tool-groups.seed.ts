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
  {
    name: 'Debug',
    slug: 'debug',
    description: 'Debug Adapter Protocol tools for launching sessions, breakpoints, stepping, stack traces, scopes, and evaluation.',
    icon: 'bug',
  },
  { name: 'AI', slug: 'ai', description: 'Ferramentas de inteligência artificial', icon: 'brain' },
  {
    name: 'Browse CLI',
    slug: 'browser_cli',
    description: 'Ferramentas de automação de navegador via browse CLI com sessões persistidas',
    icon: 'globe',
  },
  {
    name: 'Conectores de Serviço',
    slug: 'connectors',
    description: 'Ferramentas de serviços externos conectados via browser (Slack, Gmail, Notion, WhatsApp, etc.)',
    icon: 'plug',
  },
  {
    name: 'Office',
    slug: 'office',
    description: 'Ferramentas de leitura e edição de documentos office (planilhas, Word e PowerPoint) via SheetJS/pandoc/LibreOffice',
    icon: 'file-text',
  },
  { name: 'Subagent', slug: 'subagent', description: 'Tools injected only for subagent execution contexts', icon: 'users' },
  {
    name: 'Code Mode',
    slug: 'code_mode',
    description: 'Code execution sandbox — run JS/Python and render HTML inline.',
    icon: 'play',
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
