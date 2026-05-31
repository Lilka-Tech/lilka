import { Injectable } from '@nestjs/common';
import { GitValidationService } from '@server/lilka/tools/domain/services/git-validation.service';
import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';
import { BashAdapter } from '@server/lilka/tools/outbound/adapters/bash.adapter';

@Injectable()
export class GitTagToolsProvider {
  constructor(
    private readonly bashAdapter: BashAdapter,
    private readonly gitValidator: GitValidationService,
  ) {}

  build(): Record<string, ToolDefinition> {
    const bashAdapter = this.bashAdapter;
    const gitValidator = this.gitValidator;

    return {
      git_tag_list: {
        name: 'git_tag_list',
        description: 'List all tags',
        group: 'git',
        parametersSchema: { type: 'object', properties: {} },
        async execute() {
          return bashAdapter.runBashWithArgs('git', ['tag']);
        },
      },
      git_tag_create: {
        name: 'git_tag_create',
        description: 'Create a new tag',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: { name: { type: 'string' }, message: { type: 'string' } },
          required: ['name'],
        },
        async execute({ name, message }: { name: string; message?: string }) {
          const safeName = gitValidator.sanitizeBranchName(name);
          const safeMessage = message ? gitValidator.sanitizeCommitMessage(message) : '';
          return bashAdapter.runBashWithArgs('git', safeMessage ? ['tag', '-a', safeName, '-m', safeMessage] : ['tag', safeName]);
        },
      },
      git_tag_delete: {
        name: 'git_tag_delete',
        description: 'Delete a tag (destructive)',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: { name: { type: 'string' } },
          required: ['name'],
        },
        async execute({ name }: { name: string }) {
          return bashAdapter.runBashWithArgs('git', ['tag', '-d', gitValidator.sanitizeBranchName(name)]);
        },
      },
    };
  }
}
