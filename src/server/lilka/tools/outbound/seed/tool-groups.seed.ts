import { Injectable } from '@nestjs/common';
import { ToolGroupService } from '../../domain/services/tool-group.service';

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
    name: 'System',
    slug: 'system',
    description: 'Ferramentas utilitárias do sistema',
    icon: 'terminal',
  },
  { name: 'AI', slug: 'ai', description: 'Ferramentas de inteligência artificial', icon: 'brain' },
];

@Injectable()
export class ToolGroupsSeed {
  constructor(private readonly toolGroupService: ToolGroupService) {}

  async seedGroups(): Promise<void> {
    for (const group of GROUPS) {
      const existing = await this.toolGroupService.findBySlug(group.slug);
      if (!existing) {
        await this.toolGroupService.createToolGroup(group);
      }
    }
  }
}
