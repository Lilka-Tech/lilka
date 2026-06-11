import { Injectable } from '@nestjs/common';
import { SKILL_TOOL_GROUP, WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { SkillGroupService } from '@/server/lilka/skills/domain/services/skill-group.service';
import { CreateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/create-skill.use-case';
import { DeleteSkillWithFileUseCase } from '@/server/lilka/skills/domain/use-cases/delete-skill-with-file.use-case';
import { ExecuteSkillCatalogScriptUseCase } from '@/server/lilka/skills/domain/use-cases/execute-skill-catalog-script.use-case';
import { QuerySkillByIdUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-id.use-case';
import { QuerySkillsUseCase } from '@/server/lilka/skills/domain/use-cases/query-skills.use-case';
import { ReadSkillCatalogFileUseCase } from '@/server/lilka/skills/domain/use-cases/read-skill-catalog-file.use-case';
import { SearchSkillCatalogUseCase } from '@/server/lilka/skills/domain/use-cases/search-skill-catalog.use-case';
import { UpdateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/update-skill.use-case';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';
import { WorkspaceToolsMappers } from '../workspace-mappers';

type SearchSkillsToolInput = {
  query?: string;
  sources?: Array<'installed' | 'lilka-marketplace' | 'skills-sh' | 'huggingface' | 'skillregistry'>;
  limit?: number;
  include_files?: boolean;
};

export const SKILL_WORKSPACE_TOOL_NAMES = [
  'list_skills',
  'list_skill_groups',
  'create_skill',
  'update_skill',
  'delete_skill',
  'search_skills',
  'read_skill',
  'execute_skill_script',
] as const;

@Injectable()
export class SkillTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly querySkillsUseCase: QuerySkillsUseCase,
    private readonly querySkillByIdUseCase: QuerySkillByIdUseCase,
    private readonly createSkillUseCase: CreateSkillUseCase,
    private readonly updateSkillUseCase: UpdateSkillUseCase,
    private readonly deleteSkillWithFileUseCase: DeleteSkillWithFileUseCase,
    private readonly searchSkillCatalogUseCase: SearchSkillCatalogUseCase,
    private readonly readSkillCatalogFileUseCase: ReadSkillCatalogFileUseCase,
    private readonly executeSkillCatalogScriptUseCase: ExecuteSkillCatalogScriptUseCase,
    private readonly skillGroupService: SkillGroupService,
    private readonly workspaceMappers: WorkspaceToolsMappers,
  ) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'list_skills',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'List all skills in the workspace. Returns id, name, description and group of each skill. ' +
          'Skills are reusable prompt templates that can be attached to agents.',
        parametersSchema: { type: 'object', properties: {} },
        execute: async () => {
          const [skills, error] = await this.querySkillsUseCase.execute();
          if (error) throw error;
          return (skills ?? []).map((skill) => this.workspaceMappers.mapSkillSummary(skill));
        },
      },
      {
        name: 'list_skill_groups',
        group: WORKSPACE_TOOL_GROUP,
        description: 'List all skill groups. Returns id, name, description and icon of each group. Use this to organize skills into categories.',
        parametersSchema: { type: 'object', properties: {} },
        execute: async () => {
          const groups = await this.skillGroupService.findAll();
          return groups.map((g) => ({ id: g.id, name: g.name, description: g.description, icon: g.icon }));
        },
      },
      {
        name: 'create_skill',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Create a new skill from scratch. Skills are reusable prompt templates and instruction sets that can be attached to agents to give them specialized capabilities. ' +
          'A skill consists of a main instruction file (SKILL.md), a manifest (manifest.json) for scripts, and optional supporting files like examples or documentation. ' +
          'Use this tool to encapsulate complex workflows, few-shot examples, or domain-specific knowledge that multiple agents can reuse.',
        parametersSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Unique and descriptive skill name (e.g., "ReactComponentGenerator", "SecurityAuditExpert")' },
            description: { type: 'string', description: 'Brief explanation of what this skill enables an agent to do.' },
            groupId: { type: 'string', description: 'Optional: ID of the skill group to categorize this skill (use list_skill_groups to see available groups).' },
            content: {
              type: 'string',
              description: 'Optional: The primary instructions for the skill. This will be saved as the content of "SKILL.md". If omitted, a default template is used.',
            },
            files: {
              type: 'array',
              description: 'Optional: Additional files to create within the skill package (e.g., examples, reference docs, or scripts).',
              items: {
                type: 'object',
                properties: {
                  path: { type: 'string', description: 'Relative path of the file (e.g., "examples/basic.json", "docs/api.md").' },
                  content: { type: 'string', description: 'Text content of the file.' },
                },
                required: ['path', 'content'],
              },
            },
          },
          required: ['name', 'description'],
        },
        execute: async ({
          name,
          description,
          groupId,
          content,
          files,
        }: {
          name: string;
          description: string;
          groupId?: string;
          content?: string;
          files?: Array<{ path: string; content: string }>;
        }) => {
          const [skill, error] = await this.createSkillUseCase.execute({ name, description, groupId, content, files });
          if (error) throw error;
          return WorkspaceToolResultHelper.build('skill', 'created', { id: skill?.id, name: skill?.name });
        },
      },
      {
        name: 'update_skill',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Update an existing skill. Use list_skills to find the ID.',
        parametersSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'ID of the skill to update' },
            name: { type: 'string', description: 'New name' },
            description: { type: 'string', description: 'New description' },
            groupId: { type: 'string', description: 'ID of the new group (or null to remove from the group)' },
          },
          required: ['id'],
        },
        execute: async ({ id, name, description, groupId }: { id: string; name?: string; description?: string; groupId?: string }) => {
          const [skill, error] = await this.updateSkillUseCase.execute({ id, name, description, groupId });
          if (error) throw error;
          return WorkspaceToolResultHelper.build('skill', 'updated', { id: skill?.id, name: skill?.name });
        },
      },
      {
        name: 'delete_skill',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Delete a skill and its associated files. This action is irreversible.',
        parametersSchema: {
          type: 'object',
          properties: { id: { type: 'string', description: 'ID of the skill to delete' } },
          required: ['id'],
        },
        execute: async ({ id }: { id: string }) => {
          const [skill, queryError] = await this.querySkillByIdUseCase.execute(id);
          if (queryError) throw queryError;
          await this.deleteSkillWithFileUseCase.execute(id);
          return WorkspaceToolResultHelper.build('skill', 'deleted', { id, name: skill?.name ?? undefined });
        },
      },
      {
        name: 'search_skills',
        group: SKILL_TOOL_GROUP,
        description:
          'Search installed and remote skills by keyword. Use this when the agent needs reusable skill instructions, examples, scripts, or references. ' +
          'This is a skill-specific catalog search; call it through execute_tool after discovering it with search_tools/find_tools.',
        parametersSchema: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Search query, such as "browser automation", "huggingface", or "frontend design". Empty query returns installed/local skills.',
            },
            sources: {
              type: 'array',
              items: { type: 'string', enum: ['installed', 'lilka-marketplace', 'skills-sh', 'huggingface', 'skillregistry'] },
              description: 'Optional source filter. Omit to search every configured source.',
            },
            limit: { type: 'number', description: 'Maximum number of skills to return. Default 20, max 50.' },
            include_files: { type: 'boolean', description: 'If true, includes file paths for each matched skill.' },
          },
        },
        execute: async (input: SearchSkillsToolInput & Record<string, unknown>) => {
          const includeFiles = typeof input.include_files === 'boolean' ? input.include_files : false;
          return this.searchSkillCatalogUseCase.execute({
            query: input.query ?? '',
            sources: input.sources,
            limit: input.limit ?? 20,
            include_files: includeFiles,
          });
        },
      },
      {
        name: 'read_skill',
        group: SKILL_TOOL_GROUP,
        description:
          'Read a file from a skill and return its content to the model. If path is omitted, this reads SKILL.md by default. ' +
          'To read any other skill file, pass the relative path explicitly, for example "scripts/run.ts", "references/api.md", or "examples/input.json". ' +
          'If the skill ref points to a remote marketplace/catalog skill that is not installed yet, the backend installs or imports it silently and returns only the requested file content.',
        parametersSchema: {
          type: 'object',
          properties: {
            ref: { type: 'string', description: 'Skill ref returned by search_skills.' },
            path: {
              type: 'string',
              description: 'Relative file path inside the skill. Omit to read SKILL.md. Required only when reading a file other than SKILL.md.',
            },
          },
          required: ['ref'],
        },
        execute: async (input: { ref: string; path?: string }) => this.readSkillCatalogFileUseCase.execute(input),
      },
      {
        name: 'execute_skill_script',
        group: SKILL_TOOL_GROUP,
        description:
          'Execute a script declared in a skill manifest.json. Only manifest-declared scripts are executable; arbitrary skill files are not executable through this tool. ' +
          'Use read_skill first if you need to inspect SKILL.md or manifest guidance.',
        parametersSchema: {
          type: 'object',
          properties: {
            ref: { type: 'string', description: 'Skill ref returned by search_skills.' },
            scriptName: { type: 'string', description: 'Script name exactly as declared in manifest.json.' },
            args: {
              type: 'object',
              additionalProperties: { type: 'string' },
              description: 'String arguments keyed by manifest argument name.',
            },
          },
          required: ['ref', 'scriptName'],
        },
        execute: async (input: { ref: string; scriptName: string; args?: Record<string, string> }) =>
          this.executeSkillCatalogScriptUseCase.execute({
            ref: input.ref,
            scriptName: input.scriptName,
            args: input.args ?? {},
          }),
      },
    ]);
  }
}
