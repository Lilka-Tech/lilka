import { Injectable } from '@nestjs/common';
import { ProjectHarnessService } from '@/server/lilka/harness/application/services/project-harness.service';
import {
  DecideHarnessTrustInputSchema,
  ReconcileHarnessInputSchema,
  SetHarnessRepositoryInputSchema,
  SetHarnessSharingInputSchema,
} from '@/server/lilka/projects/inbound/dtos/project.dto';
import { WORKSPACE_TOOL_GROUP } from '../../../domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '../../adapters/tool-registry.adapter';
import { registerTools } from '../register-tool';

export const HARNESS_WORKSPACE_TOOL_NAMES = [
  'get_harness_status',
  'reconcile_harness',
  'set_harness_sharing',
  'set_harness_repository',
  'decide_harness_trust',
] as const;

type ActiveProject = { __activeProjectId?: string | null };

/** Portable operations always target the dispatcher-injected project, never a model-supplied project ID. */
@Injectable()
export class HarnessTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly harness: ProjectHarnessService,
  ) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'get_harness_status',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Inspect the active project portable Harness, repository, sharing consent, resource counts, pending changes, conflicts and trust review. Read this before changing sharing or reconciling.',
        parametersSchema: { type: 'object', properties: {} },
        execute: async (input: ActiveProject) => this.harness.status(this.project(input)),
      },
      {
        name: 'reconcile_harness',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Synchronize active project portable Harness files and local resources using the existing conflict, consent and import guards. May import, update and remove resources. Requires enabled sharing; inspect conflicts in the result.',
        parametersSchema: {
          type: 'object',
          properties: { acpBindings: { type: 'object', additionalProperties: { type: 'string' }, description: 'Explicit bindings for imported ACP agents.' } },
        },
        execute: async (input: ActiveProject & { acpBindings?: Record<string, string> }) => {
          const parsed = ReconcileHarnessInputSchema.parse({ projectId: this.project(input), acpBindings: input.acpBindings });
          return this.harness.reconcile(parsed.projectId, parsed.acpBindings);
        },
      },
      {
        name: 'set_harness_sharing',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Enable or disable active project portable Harness sharing only when the user requested that consent change. Enabling can initialize files and import existing resources; disabling preserves files. This does not push or publish a repository.',
        parametersSchema: { type: 'object', properties: { enabled: { type: 'boolean' } }, required: ['enabled'] },
        execute: async (input: ActiveProject & { enabled: boolean }) =>
          this.harness.setSharing(SetHarnessSharingInputSchema.parse({ projectId: this.project(input), enabled: input.enabled })),
      },
      {
        name: 'set_harness_repository',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Select an existing local dedicated Harness repository for the active project, or pass null to return to its embedded .agents directory. Sharing must first be disabled. Existing files are preserved; inspect orphanedHarnessPath. Does not clone, push or publish.',
        parametersSchema: { type: 'object', properties: { repositoryPath: { type: ['string', 'null'] } }, required: ['repositoryPath'] },
        execute: async (input: ActiveProject & { repositoryPath: string | null }) =>
          this.harness.setHarnessRepository(SetHarnessRepositoryInputSchema.parse({ projectId: this.project(input), repositoryPath: input.repositoryPath })),
      },
      {
        name: 'decide_harness_trust',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Record the user-requested trust or rejection decision for an exact active project Harness resource path and digest from get_harness_status. Review content and provenance first. Never grant trust automatically to resolve an import failure. Existing digest and sharing guards apply.',
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string' },
            digest: { type: 'string' },
            decision: { type: 'string', enum: ['trusted', 'rejected'] },
            reason: { type: 'string' },
          },
          required: ['path', 'digest', 'decision'],
        },
        execute: async (input: ActiveProject & { path: string; digest: string; decision: 'trusted' | 'rejected'; reason?: string }) => {
          const parsed = DecideHarnessTrustInputSchema.parse({
            projectId: this.project(input),
            path: input.path,
            digest: input.digest,
            decision: input.decision,
            reason: input.reason,
          });
          const { projectId, ...decision } = parsed;
          return this.harness.decideTrust(projectId, decision);
        },
      },
    ]);
  }

  private project(input: ActiveProject): string {
    if (!input.__activeProjectId) throw new Error('Harness operations require an active project');
    return input.__activeProjectId;
  }
}
