import { Injectable } from '@nestjs/common';
import { CreateToolGroupUseCase } from '../../domain/use-cases/create-tool-group.use-case';
import { DeleteToolGroupUseCase } from '../../domain/use-cases/delete-tool-group.use-case';
import { FindToolGroupBySlugUseCase } from '../../domain/use-cases/find-tool-group-by-slug.use-case';
import { QueryToolGroupsUseCase } from '../../domain/use-cases/query-tool-groups.use-case';

const GROUPS = [
  { name: 'User Hooks', slug: 'user_hooks', description: 'Automação global do usuário; exige concessão explícita', icon: 'user' },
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
    name: 'Git Workspace',
    slug: 'git_workspace',
    description: 'Ferramentas completas para trabalhar diretamente em branches do repositório Git (ler, buscar, editar, executar e publicar)',
    icon: 'git-branch',
  },
  {
    name: 'Workspace',
    slug: 'workspace',
    description: 'Ferramentas operacionais do workspace (tarefas, conversas, memória, conhecimento e administração remota)',
    icon: 'layout',
  },
  {
    name: 'Harness Control',
    slug: 'harness-control',
    description: 'Controle completo do Harness do projeto: agentes, lines, stations, pacotes de hooks, commands, skills, triggers, schedules e MCPs',
    icon: 'sliders',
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
    name: 'Shell',
    slug: 'shell',
    description: 'Ferramentas portáveis de inspeção via shell no workspace',
    icon: 'terminal',
  },
  {
    name: 'Work Browser',
    slug: 'work_browser',
    description: 'Controla o navegador integrado do projeto (perfil, abas, WebMCP e leitura DOM)',
    icon: 'globe',
  },
  {
    name: 'Custom Tools',
    slug: 'custom_tools',
    description: 'Tools HTTP, MCP, compostas e de script criadas no projeto',
    icon: 'wrench',
  },
  {
    name: 'Code',
    slug: 'code',
    description: 'Code intelligence and execution tools: search, edit, AST, LSP, project structure, debugging, and sandboxed code execution.',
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
    name: 'Decisions',
    slug: 'decisions',
    description: 'Ferramentas de decisão fechada, probabilidade (predicate), escolha (choice), score e ranking via System 1',
    icon: 'sparkles',
  },
  {
    name: 'Media · Image',
    slug: 'media-image',
    description: 'Ferramentas de geração, edição e análise visual (visão/OCR/diff) de imagens',
    icon: 'image',
  },
  {
    name: 'Media · Audio',
    slug: 'media-audio',
    description: 'Ferramentas de síntese de fala (TTS) e análise nativa de áudio',
    icon: 'music',
  },
  {
    name: 'Media · Video',
    slug: 'media-video',
    description: 'Ferramentas de geração de vídeo (text-to-video / image-to-video) e análise nativa de vídeo',
    icon: 'video',
  },
  {
    name: 'Captura & Reuniões',
    slug: 'ambient-capture',
    description: 'Ferramentas somente-leitura para consultar reuniões gravadas do projeto e bundles de captura anotada',
    icon: 'mic',
  },
  {
    name: 'Semantic',
    slug: 'semantic',
    description: 'Ferramentas de embeddings vetoriais e ranking por similaridade semântica',
    icon: 'search',
  },
  {
    name: 'Video',
    slug: 'video',
    description: 'Ferramentas de edição automatizada de vídeo: probe, transcrição, compilação VideoIR e render FFmpeg',
    icon: 'video',
  },
  {
    name: 'Conectores de Serviço',
    slug: 'connectors',
    description: 'Ferramentas de serviços externos conectados por APIs e MCPs',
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
    description: 'Code Mode — execute TypeScript that orchestrates multiple authorized tool calls in one step.',
    icon: 'play',
  },
  {
    name: 'Exploration',
    slug: 'exploration',
    description: 'Ferramentas de exploração autônoma somente leitura com modelos de decisão (System 1 / JEV)',
    icon: 'compass',
  },
];

@Injectable()
export class ToolGroupsSeed {
  constructor(
    private readonly findToolGroupBySlugUseCase: FindToolGroupBySlugUseCase,
    private readonly createToolGroupUseCase: CreateToolGroupUseCase,
    private readonly queryToolGroupsUseCase: QueryToolGroupsUseCase,
    private readonly deleteToolGroupUseCase: DeleteToolGroupUseCase,
  ) {}

  async seedGroups(): Promise<void> {
    for (const group of GROUPS) {
      const existing = await this.findToolGroupBySlugUseCase.execute(group.slug);
      if (!existing) {
        await this.createToolGroupUseCase.execute(group);
      }
    }
    // Retire groups that no longer exist in code once they are empty. Groups
    // holding custom or marketplace tools stay, since those rows outlive code.
    const allowed = new Set(GROUPS.map((group) => group.slug));
    for (const group of await this.queryToolGroupsUseCase.execute()) {
      if (allowed.has(group.slug) || group.tools.length > 0) continue;
      await this.deleteToolGroupUseCase.execute(group.id);
    }
  }
}
