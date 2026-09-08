import { Injectable } from '@nestjs/common';
import { SKILL_TOOL_GROUP, WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { SkillGroupService } from '@/server/lilka/skills/domain/services/skill-group.service';
import { CreateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/create-skill.use-case';
import { DeleteSkillWithFileUseCase } from '@/server/lilka/skills/domain/use-cases/delete-skill-with-file.use-case';
import { ExecuteSkillCatalogScriptUseCase } from '@/server/lilka/skills/domain/use-cases/execute-skill-catalog-script.use-case';
import { QuerySkillByIdUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-id.use-case';
import { QuerySkillsUseCase } from '@/server/lilka/skills/domain/use-cases/query-skills.use-case';
import { ReadSkillCatalogFileUseCase } from '@/server/lilka/skills/domain/use-cases/read-skill-catalog-file.use-case';
import { SearchSkillCatalogUseCase } from '@/server/lilka/skills/domain/use-cases/search-skill-catalog.use-case';
import { UpdateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/update-skill.use-case';
import { GiveToolCallPermissionUseCase } from '@/server/lilka/tool-call-permissions/application/use-cases/give-tool-call-permission.use-case';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { RemoveToolCallPermissionUseCase } from '@/server/lilka/tool-call-permissions/domain/use-cases/remove-tool-call-permission.use-case';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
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
  'attach_skill_to_agent',
  'detach_skill_from_agent',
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
    private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase,
    private readonly giveToolCallPermissionUseCase: GiveToolCallPermissionUseCase,
    private readonly removeToolCallPermissionUseCase: RemoveToolCallPermissionUseCase,
  ) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'list_skills',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Retrieve a list of all currently installed skills in the workspace. ' +
          'Returns a summary including ID, name, description, and organizational group. ' +
          'Skills act as reusable brain modules that can be hot-swapped between agents to change their expertise.',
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
        description:
          'List all available skill categories (groups). ' +
          'Returns the ID, name, and visual icon for each group. ' +
          'Use groups to organize a large library of skills into logical domains like "DevOps", "CreativeWriting", or "DataAnalysis".',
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
            groupId: {
              type: 'string',
              description: 'Optional: ID of the skill group to categorize this skill (use list_skill_groups to see available groups).',
            },
            content: {
              type: 'string',
              description:
                'Optional: The primary instructions for the skill. This will be saved as the content of "SKILL.md". If omitted, a default template is used.',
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
          __activeProjectId,
        }: {
          name: string;
          description: string;
          groupId?: string;
          content?: string;
          files?: Array<{ path: string; content: string }>;
          __activeProjectId?: string | null;
        }) => {
          const [skill, error] = await this.createSkillUseCase.execute({
            name,
            description,
            groupId,
            content,
            files,
            originProjectId: __activeProjectId ?? null,
          });
          if (error) throw error;
          return WorkspaceToolResultHelper.build('skill', 'created', { id: skill?.id, name: skill?.name });
        },
      },
      {
        name: 'update_skill',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Update the metadata of an existing skill. ' +
          'Allows changing the name, description, or organizational group. ' +
          'To update actual file content (like SKILL.md), use appropriate file-level tools.',
        parametersSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'The unique identifier (UUID) of the skill to update.' },
            name: { type: 'string', description: 'Updated display name.' },
            description: { type: 'string', description: 'Updated description.' },
            groupId: { type: 'string', description: 'ID of the new group (pass null to remove the skill from any group).' },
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
        description:
          'Permanently delete a skill and all its associated files (SKILL.md, manifest, scripts, etc.). ' +
          'This action is destructive and will leave any agents using this skill without those specific instructions.',
        parametersSchema: {
          type: 'object',
          properties: { id: { type: 'string', description: 'The unique identifier of the skill to be destroyed.' } },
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
        name: 'attach_skill_to_agent',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Grant an installed skill to an agent so its instructions become available during that agent sessions. ' +
          'Use after creating or updating a skill when the target agent should adopt the procedure.',
        parametersSchema: {
          type: 'object',
          properties: {
            agentId: { type: 'string', description: 'UUID of the agent that should receive the skill.' },
            skillId: { type: 'string', description: 'UUID of the installed skill to attach.' },
          },
          required: ['agentId', 'skillId'],
        },
        execute: async ({ agentId, skillId }: { agentId: string; skillId: string }) => {
          let agent: Awaited<ReturnType<QueryAgentByIdUseCase['execute']>> | null = null;
          try {
            agent = await this.queryAgentByIdUseCase.execute(agentId as ToolCallPermissionEntity['agentId']);
          } catch {
            return WorkspaceToolResultHelper.fail({
              error: `Agent ${agentId} not found`,
              code: 'ATTACH_SKILL_AGENT_NOT_FOUND',
            });
          }

          const [skill, skillError] = await this.querySkillByIdUseCase.execute(skillId);
          if (skillError || !skill) {
            return WorkspaceToolResultHelper.fail({
              error: `Skill ${skillId} not found`,
              code: 'ATTACH_SKILL_SKILL_NOT_FOUND',
            });
          }

          const permission = await this.giveToolCallPermissionUseCase.execute({
            agentId: agentId as ToolCallPermissionEntity['agentId'],
            kind: ToolCallPermissionKind.SKILL,
            skillId: skillId as ToolCallPermissionEntity['skillId'],
          } as ToolCallPermissionEntity);

          return WorkspaceToolResultHelper.build('skill_permission', 'attached', {
            id: permission.id,
            name: skill.name,
            extra: { agentId, skillId, agentName: agent.name },
          });
        },
      },
      {
        name: 'detach_skill_from_agent',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Remove a skill attachment from an agent. ' + 'The skill package remains installed; only the agent permission is revoked.',
        parametersSchema: {
          type: 'object',
          properties: {
            agentId: { type: 'string', description: 'UUID of the agent to update.' },
            skillId: { type: 'string', description: 'UUID of the skill to detach.' },
          },
          required: ['agentId', 'skillId'],
        },
        execute: async ({ agentId, skillId }: { agentId: string; skillId: string }) => {
          await this.removeToolCallPermissionUseCase.execute({
            agentId: agentId as ToolCallPermissionEntity['agentId'],
            kind: ToolCallPermissionKind.SKILL,
            skillId: skillId as ToolCallPermissionEntity['skillId'],
          } as ToolCallPermissionEntity);

          return WorkspaceToolResultHelper.build('skill_permission', 'detached', {
            extra: { agentId, skillId },
          });
        },
      },
      {
        name: 'search_skills',
        group: SKILL_TOOL_GROUP,
        description:
          'Perform a global search across local and remote skill catalogs (Marketplace, Skills.sh, HuggingFace). ' +
          'Use this when you need a capability that is not yet installed in the workspace. ' +
          'Returns "refs" which can be used with read_skill to inspect content before installation.',
        parametersSchema: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Keyword search (e.g., "natural language to sql", "tailwind generator"). Empty query lists local skills.',
            },
            sources: {
              type: 'array',
              items: { type: 'string', enum: ['installed', 'lilka-marketplace', 'skills-sh', 'huggingface', 'skillregistry'] },
              description: 'Optional filter to specific registries.',
            },
            limit: { type: 'number', description: 'Max results. Default 20.' },
            include_files: { type: 'boolean', description: 'If true, returns the file manifest for each matched skill.' },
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
          'Extract the content of a specific file from a skill package. ' +
          'By default, reads the core instruction file "SKILL.md". ' +
          'Can also read manifest.json, custom scripts, or documentation files. ' +
          'If the skill is remote, it will be transparently downloaded for inspection.',
        parametersSchema: {
          type: 'object',
          properties: {
            ref: { type: 'string', description: 'The skill reference (from search_skills).' },
            path: {
              type: 'string',
              description: 'Relative path to the target file. Defaults to "SKILL.md".',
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
          'Invoke an executable script defined in a skills manifest. ' +
          'Only scripts explicitly registered in the manifest.json are allowed. ' +
          'Use read_skill on manifest.json to discover available scripts and their required arguments.',
        parametersSchema: {
          type: 'object',
          properties: {
            ref: { type: 'string', description: 'The skill reference.' },
            scriptName: { type: 'string', description: 'The exact script key from manifest.json.' },
            args: {
              type: 'object',
              additionalProperties: { type: 'string' },
              description: 'Key-value pair arguments as defined in the manifest.',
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
