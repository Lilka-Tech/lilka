import { isAbsolute, join, resolve } from 'node:path';
import { ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import cron from 'node-cron';
import type { DataSource, Repository } from 'typeorm';
import { z } from 'zod';
import { QueryAcpProvidersUseCase } from '@/server/lilka/acps/domain/use-cases/query-acp-providers.use-case';
import { UpdateAcpProviderUseCase } from '@/server/lilka/acps/domain/use-cases/update-acp-provider.use-case';
import { toAcpProviderResponse, UpdateAcpProviderSchema } from '@/server/lilka/acps/inbound/dtos/acp-provider.dto';
import { ConversationProcessingService } from '@/server/lilka/agencies/application/services/conversation-processing.service';
import type { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { DeleteAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/delete-agency.use-case';
import { QueryAgenciesUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agencies.use-case';
import { QueryAgencyByIdUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agency-by-id.use-case';
import { UpdateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/update-agency.use-case';
import { GiveToolCallPermissionUseCase } from '@/server/lilka/agents/capabilities/application/use-cases/give-tool-call-permission.use-case';
import { RemoveToolCallPermissionUseCase } from '@/server/lilka/agents/capabilities/domain/use-cases/remove-tool-call-permission.use-case';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { CreateCommandUseCase } from '@/server/lilka/commands/domain/use-cases/create-command.use-case';
import { DeleteCommandUseCase } from '@/server/lilka/commands/domain/use-cases/delete-command.use-case';
import { QueryCommandByIdUseCase } from '@/server/lilka/commands/domain/use-cases/query-command-by-id.use-case';
import { QueryCommandsUseCase } from '@/server/lilka/commands/domain/use-cases/query-commands.use-case';
import { UpdateCommandUseCase } from '@/server/lilka/commands/domain/use-cases/update-command.use-case';
import { QueryCommandByIdSchema, UpdateCommandSchema } from '@/server/lilka/commands/inbound/dtos/command.dto';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { EvalProposalEntity } from '@/server/lilka/evals/domain/entities/eval-proposal.entity';
import { DotAgentsEvalSuiteStoreService } from '@/server/lilka/evals/domain/services/dotagents-eval-suite-store.service';
import { EvalRunnerService } from '@/server/lilka/evals/domain/services/eval-runner.service';
import { EvalSignalService } from '@/server/lilka/evals/domain/services/eval-signal.service';
import { agencyEvalVersion } from '@/server/lilka/evals/domain/services/eval-target-version';
import { MemoryEngineEvolutionService } from '@/server/lilka/evals/domain/services/memory-engine-evolution.service';
import { PromoteTraceToEvalCaseService } from '@/server/lilka/evals/domain/services/promote-trace-to-eval-case.service';
import { CreateEvalProposalUseCase } from '@/server/lilka/evals/domain/use-cases/create-eval-proposal.use-case';
import { QueryGoalUseCase } from '@/server/lilka/goals/domain/use-cases/query-goal.use-case';
import { UpdateGoalStatusUseCase } from '@/server/lilka/goals/domain/use-cases/update-goal-status.use-case';
import { ProjectHarnessService } from '@/server/lilka/harness/application/services/project-harness.service';
import { DotAgentsHookLoaderService } from '@/server/lilka/hooks/application/services/dotagents-hook-loader.service';
import { HookActionEntity } from '@/server/lilka/hooks/domain/entities/hook-action.entity';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import {
  HookExecutionInputSchema,
  HookIdInputSchema,
  HookMutationInputSchema,
  HookOwnerInputSchema,
  HookPreviewInputSchema,
} from '@/server/lilka/hooks/inbound/dtos/hook-configuration.dto';
import { HookConfigurationService } from '@/server/lilka/hooks/inbound/hook-configuration.service';
import { LspContract } from '@/server/lilka/lsp/domain/contracts/lsp.contract';
import { LspEntity } from '@/server/lilka/lsp/domain/entities/lsp.entity';
import { LspAdapter } from '@/server/lilka/lsp/outbound/adapters/lsp.adapter';
import { ConnectMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/connect-mcp.use-case';
import { CreateMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/create-mcp.use-case';
import { DeleteMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/delete-mcp.use-case';
import { DisconnectMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/disconnect-mcp.use-case';
import { QueryMcpByIdUseCase } from '@/server/lilka/mcps/domain/use-cases/query-mcp-by-id.use-case';
import { QueryMcpsUseCase } from '@/server/lilka/mcps/domain/use-cases/query-mcps.use-case';
import { UpdateMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/update-mcp.use-case';
import { CurationAuthoritySchema } from '@/server/lilka/memories/domain/history.types';
import { MemoryBackendKind, type MemoryStoreScope, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { CurationSourceAccessService } from '@/server/lilka/memories/domain/services/curation-source-access.service';
import { CurationTaskToolPolicyService } from '@/server/lilka/memories/domain/services/curation-task-tool-policy.service';
import { importExternalMemories } from '@/server/lilka/memories/domain/services/dotagents-external-memory-import.service';
import { DotAgentsMemoryFilesService } from '@/server/lilka/memories/domain/services/dotagents-memory-files.service';
import { DotAgentsMemoryScopeService } from '@/server/lilka/memories/domain/services/dotagents-memory-scope.service';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';
import { HistoryReassessmentService } from '@/server/lilka/memories/domain/services/history-reassessment.service';
import { MemoryCandidateService } from '@/server/lilka/memories/domain/services/memory-candidate.service';
import { MemoryCurationAuditService } from '@/server/lilka/memories/domain/services/memory-curation-audit.service';
import { MemoryEngineAccessService } from '@/server/lilka/memories/domain/services/memory-engine-access.service';
import { MemoryEngineMaintenanceService } from '@/server/lilka/memories/domain/services/memory-engine-maintenance.service';
import { MemoryEngineRetrievalService } from '@/server/lilka/memories/domain/services/memory-engine-retrieval.service';
import { MemoryEngineStoreService } from '@/server/lilka/memories/domain/services/memory-engine-store.service';
import { MemoryOperationPolicyError } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { MemoryReconciliationRequiredError } from '@/server/lilka/memories/domain/services/memory-reconciliation-required.error';
import { NativeMemoryMigrationService } from '@/server/lilka/memories/domain/services/native-memory-migration.service';
import { NativeMemoryStoreService } from '@/server/lilka/memories/domain/services/native-memory-store.service';
import { resolvePrivateMemoryPrincipal } from '@/server/lilka/memories/domain/services/private-memory-principal';
import { provenanceRecordRead } from '@/server/lilka/memories/domain/services/provenance-record-read';
import { assertProvenanceSourceSnapshot } from '@/server/lilka/memories/domain/services/provenance-source-snapshot';
import { MemoryProviderArgumentsError, ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { DeleteModelUseCase } from '@/server/lilka/models/domain/use-cases/delete-model.use-case';
import { QueryModelsUseCase } from '@/server/lilka/models/domain/use-cases/query-models.use-case';
import { UpdateModelUseCase } from '@/server/lilka/models/domain/use-cases/update-model.use-case';
import { CreateModelSchema, DeleteModelSchema, UpdateModelSchema } from '@/server/lilka/models/inbound/dtos/model.dto';
import { CreateNotificationUseCase } from '@/server/lilka/notifications/domain/use-cases/create-notification.use-case';
import { QueryNotificationsUseCase } from '@/server/lilka/notifications/domain/use-cases/query-notifications.use-case';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { CloneLocalProjectUseCase } from '@/server/lilka/projects/domain/use-cases/clone-local-project.use-case';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { DeleteProjectUseCase } from '@/server/lilka/projects/domain/use-cases/delete-project.use-case';
import { LinkAgencyToProjectUseCase } from '@/server/lilka/projects/domain/use-cases/link-agency-to-project.use-case';
import { LinkAgentToProjectUseCase } from '@/server/lilka/projects/domain/use-cases/link-agent-to-project.use-case';
import { QueryProjectsUseCase } from '@/server/lilka/projects/domain/use-cases/query-projects.use-case';
import { UnlinkAgencyFromProjectUseCase } from '@/server/lilka/projects/domain/use-cases/unlink-agency-from-project.use-case';
import { UnlinkAgentFromProjectUseCase } from '@/server/lilka/projects/domain/use-cases/unlink-agent-from-project.use-case';
import { UpdateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/update-project.use-case';
import { RemoteGitBranchService } from '@/server/lilka/projects/remote-branches/domain/services/remote-git-branch.service';
import { QueryProvidersUseCase } from '@/server/lilka/providers/domain/use-cases/query-providers.use-case';
import { LocalSecretVaultService } from '@/server/lilka/secrets/domain/services/local-secret-vault.service';
import { SkillGroupService } from '@/server/lilka/skills/domain/services/skill-group.service';
import { CreateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/create-skill.use-case';
import { DeleteSkillWithFileUseCase } from '@/server/lilka/skills/domain/use-cases/delete-skill-with-file.use-case';
import { ExecuteSkillCatalogScriptUseCase } from '@/server/lilka/skills/domain/use-cases/execute-skill-catalog-script.use-case';
import { QuerySkillByIdUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-id.use-case';
import { QuerySkillsUseCase } from '@/server/lilka/skills/domain/use-cases/query-skills.use-case';
import { ReadSkillCatalogFileUseCase } from '@/server/lilka/skills/domain/use-cases/read-skill-catalog-file.use-case';
import { SearchSkillCatalogUseCase } from '@/server/lilka/skills/domain/use-cases/search-skill-catalog.use-case';
import { UpdateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/update-skill.use-case';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { DeleteStepUseCase } from '@/server/lilka/steps/domain/use-cases/delete-step.use-case';
import { QueryStepByIdUseCase } from '@/server/lilka/steps/domain/use-cases/query-step-by-id.use-case';
import { QueryStepsByAgencyUseCase } from '@/server/lilka/steps/domain/use-cases/query-steps-by-agency.use-case';
import { UpdateStepUseCase } from '@/server/lilka/steps/domain/use-cases/update-step.use-case';
import { CreateStepSchema, type UpdateStepInput, UpdateStepSchema } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { DotAgentsTriggerPackLoaderService } from '@/server/lilka/triggers/application/services/dotagents-trigger-pack-loader.service';
import { ChangeTriggerStatusUseCase } from '@/server/lilka/triggers/domain/use-cases/change-trigger-status.use-case';
import { CreateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/create-trigger.use-case';
import { DeleteTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/delete-trigger.use-case';
import { QueryTriggersUseCase } from '@/server/lilka/triggers/domain/use-cases/query-triggers.use-case';
import { UpdateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/update-trigger.use-case';
import { CreateTriggerSchema, MutationDeleteTriggerInput, toTriggerResponse, UpdateTriggerSchema } from '@/server/lilka/triggers/inbound/dtos/trigger.dto';
import { UserConfigFileService } from '@/server/lilka/user-settings/domain/services/user-config-file.service';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { UpdateUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/update-user-settings.use-case';
import { LILKAGENT_NAME } from '@/server/shared/constants/lilkagent.constants';
import { isFailStepKind, isFinalStepKind } from '@/server/shared/constants/step-kind.constants';
import { toDotAgentsSlug } from '@/server/shared/dotagents';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';
import { OutputFormat } from '@/server/shared/enums/system/output-format.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { HookActionConfigSchema } from '@/server/shared/hooks';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { CODEX_COMPACTION_PROMPT } from '@/server/shared/prompts/codex-compaction.prompt';
import { WorkBrowserPort } from '../../domain/contracts/work-browser.port';
import { BackgroundProcessRegistry } from '../../domain/services/background-process-registry.service';
import { OfficeConversionService } from '../../domain/services/office-conversion.service';
import type { ToolExecutionScope } from '../../domain/types/tool.types';
import { RemoteAdministrationService } from '../../outbound/remote/remote-administration.service';
import { WorkspaceToolsMappers } from '../../outbound/tools/workspace-mappers';
import { DotAgentsAgentCapabilityService } from './dotagents-agent-capability.service';
import { DotAgentsCodeModeCapabilityService } from './dotagents-code-mode-capability.service';
import { DotAgentsConversationCapabilityService } from './dotagents-conversation-capability.service';
import { DotAgentsKnowledgeCapabilityService } from './dotagents-knowledge-capability.service';
import { createLineWorkflow, type LineWorkflowDeps, projectGlobalLineToDisk, removeGlobalLineFromDisk } from './dotagents-line-workflow.helper';
import { DotAgentsSubagentCapabilityService } from './dotagents-subagent-capability.service';
import { DotAgentsTaskCapabilityService } from './dotagents-task-capability.service';
import { TranscriptionService } from './transcription.service';
import { WorkBrowserExecuteRunnerService } from './work-browser-execute-runner.service';

/**
 * Stable capability surface exposed to DotAgents bridge tools as
 * `context.lilka`. Each migrated pack declares the capabilities it needs in its
 * YAML executor, so a tool can never reach a service it did not declare.
 */
const TRIGGER_TOOL_TYPES = ['file-watch', 'cron', 'idle', 'agency-task-complete', 'recording-complete', 'agent-response-complete'];
const LINE_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeLineLookupKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

function matchAgencyByIdentifier(agencies: readonly AgencyEntity[], trimmed: string): AgencyEntity | undefined {
  const lowered = trimmed.toLowerCase();
  const normalizedTarget = normalizeLineLookupKey(trimmed);
  return (
    agencies.find((agency) => agency.id === trimmed) ??
    agencies.find((agency) => agency.name.trim() === trimmed) ??
    agencies.find((agency) => agency.name.trim().toLowerCase() === lowered) ??
    agencies.find((agency) => normalizeLineLookupKey(agency.name) === normalizedTarget)
  );
}

function isNotFoundError(error: unknown): boolean {
  if (error instanceof NotFoundException) return true;
  return error instanceof Error && /not found/i.test(error.message);
}

function formatLineNotFoundMessage(identifier: string, projectId: string | null, available: readonly AgencyEntity[]): string {
  if (available.length === 0) return `Line "${identifier}" not found`;
  const scopeLabel = projectId ? 'active project or global profile' : 'global profile';
  const names = [...new Set(available.map((agency) => agency.name))].join(', ');
  return `Line "${identifier}" not found in the ${scopeLabel}. Available lines: ${names}`;
}

type CanonicalStepAction =
  | 'list_stations'
  | 'create_station'
  | 'create_parallel_station'
  | 'add_parallel_station'
  | 'set_station_sub_line'
  | 'update_station'
  | 'delete_station';

const STEP_ACTION_ALIASES = new Map<string, CanonicalStepAction>([
  ['list_stations', 'list_stations'],
  ['list_steps', 'list_stations'],
  ['create_station', 'create_station'],
  ['create_step', 'create_station'],
  ['create_parallel_station', 'create_parallel_station'],
  ['create_parallel_step', 'create_parallel_station'],
  ['add_parallel_station', 'add_parallel_station'],
  ['add_parallel_step', 'add_parallel_station'],
  ['set_station_sub_line', 'set_station_sub_line'],
  ['set_step_sub_agency', 'set_station_sub_line'],
  ['update_station', 'update_station'],
  ['update_step', 'update_station'],
  ['delete_station', 'delete_station'],
  ['delete_step', 'delete_station'],
]);

function requireLineIdentifier(primary: unknown, alias?: unknown): string {
  const targetId = String(primary ?? '').trim() || String(alias ?? '').trim();
  if (!targetId) throw new Error('Either id or lineId is required');
  return targetId;
}

function resolveLineOwnerProjectId(projectId: string | null, scope?: 'project' | 'global'): string | null {
  if (scope === 'global' || !projectId) return null;
  return projectId;
}

function findStepIdByKind(steps: readonly { id: string; stepKind?: string | null }[], predicate: (kind: string | null | undefined) => boolean): string | null {
  const match = steps.find((step) => predicate(step.stepKind));
  return match ? match.id : null;
}

function extractStationId(input: Record<string, unknown>): string | null {
  if (typeof input.id === 'string') return input.id;
  if (typeof input.stepId === 'string') return input.stepId;
  return null;
}

function resolveStepAgencyId(ownerStep: { agencyId?: string | null } | null, input: Record<string, unknown>): unknown {
  return ownerStep?.agencyId ?? input.agencyId;
}

function parallelStationInput(agencyId: string, input: Record<string, unknown>) {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  return {
    agencyId,
    name: name || 'Paralelo',
    allowedNextStepIds: input.allowedNextStepIds as string[] | undefined,
    stationConfig: CreateStepSchema.shape.stationConfig.parse(input.stationConfig),
  };
}

function assertGlobalLineAccess(agency: AgencyEntity | null): AgencyEntity {
  if (!agency || agency.projectId != null) {
    throw new Error('Station operation denied: line does not belong to the global profile');
  }
  return agency;
}

function assertProjectLineAccess(agency: AgencyEntity | null, projectId: string, allowGlobalRead: boolean): AgencyEntity {
  if (!agency) throw new Error('Station operation denied: line does not belong to the active project');
  if (agency.projectId === projectId) return agency;
  if (allowGlobalRead && agency.projectId == null) return agency;
  throw new Error('Station operation denied: line does not belong to the active project');
}

export type LineDetail = ReturnType<typeof agencyDetail>;

function agencyDetail(agency: AgencyEntity) {
  return {
    id: agency.id,
    name: agency.name,
    description: agency.description,
    projectId: agency.projectId,
    entryStepId: agency.entryStepId,
    outputPath: agency.outputPath,
    outputFormat: agency.outputFormat,
    parentAgencyId: agency.parentAgencyId,
    continuousLoop: agency.continuousLoop,
    conversationProcessing: agency.conversationProcessing,
    steps: agency.steps?.map((step) => ({
      id: step.id,
      name: step.name,
      description: step.description,
      agencyId: step.agencyId,
      agentId: step.agentId,
      agentName: step.agent?.name,
      subAgencyId: step.subAgencyId,
      parentId: step.parentId,
      stepKind: step.stepKind,
      curationStage: step.curationStage,
      allowedNextStepIds: step.allowedNextStepIds,
      returnStepId: step.returnStepId,
      numberOfReexecutions: step.numberOfReexecutions,
      maxRetries: step.maxRetries,
      stationConfig: step.stationConfig ?? null,
      parallelChildIds: step.parallelChildren?.map((child) => child.id),
    })),
    expectedVersion: agencyEvalVersion(agency),
  };
}

type EvalProposalListInput = { projectId?: string | null; status?: 'pending' | 'applied' | 'rejected'; limit?: number };

function buildEvalListWhere(input: EvalProposalListInput | undefined, scopeProjectId: string | undefined): Record<string, unknown> {
  const effectiveProjectId = input?.projectId !== undefined ? input.projectId : scopeProjectId;
  const where: Record<string, unknown> = {};
  if (effectiveProjectId != null) where.projectId = effectiveProjectId;
  if (input?.status) where.status = input.status;
  return where;
}

function mapEvalProposalSummary(row: EvalProposalEntity) {
  return {
    id: row.id,
    title: row.title,
    targetType: row.targetType,
    targetId: row.targetId ?? null,
    targetName: row.targetName ?? null,
    rationale: row.rationale,
    status: row.status,
    projectId: row.projectId ?? null,
  };
}

@Injectable()
export class DotAgentsCapabilityService {
  constructor(
    private readonly searchSkills: SearchSkillCatalogUseCase,
    private readonly readSkillFile: ReadSkillCatalogFileUseCase,
    private readonly executeSkillScript: ExecuteSkillCatalogScriptUseCase,
    private readonly office: OfficeConversionService,
    private readonly fileValidator: FileValidationService,
    private readonly lsp: LspContract,
    private readonly transcription: TranscriptionService,
    private readonly workBrowser: WorkBrowserPort,
    private readonly backgroundProcesses: BackgroundProcessRegistry,
    private readonly harness: ProjectHarnessService,
    private readonly queryAcpProviders: QueryAcpProvidersUseCase,
    private readonly updateAcpProvider: UpdateAcpProviderUseCase,
    private readonly cloneLocalProject: CloneLocalProjectUseCase,
    private readonly createNotification: CreateNotificationUseCase,
    private readonly queryNotifications: QueryNotificationsUseCase,
    private readonly workspaceMappers: WorkspaceToolsMappers,
    private readonly queryModels: QueryModelsUseCase,
    private readonly createModel: CreateModelUseCase,
    private readonly updateModel: UpdateModelUseCase,
    private readonly deleteModel: DeleteModelUseCase,
    private readonly queryProviders: QueryProvidersUseCase,
    private readonly queryCommands: QueryCommandsUseCase,
    private readonly queryCommand: QueryCommandByIdUseCase,
    private readonly createCommand: CreateCommandUseCase,
    private readonly updateCommand: UpdateCommandUseCase,
    private readonly deleteCommand: DeleteCommandUseCase,
    private readonly queryProjects: QueryProjectsUseCase,
    private readonly createProject: CreateProjectUseCase,
    private readonly updateProject: UpdateProjectUseCase,
    private readonly deleteProject: DeleteProjectUseCase,
    private readonly linkAgencyToProject: LinkAgencyToProjectUseCase,
    private readonly unlinkAgencyFromProject: UnlinkAgencyFromProjectUseCase,
    private readonly linkAgentToProject: LinkAgentToProjectUseCase,
    private readonly unlinkAgentFromProject: UnlinkAgentFromProjectUseCase,
    private readonly remoteAdministration: RemoteAdministrationService,
    private readonly queryStep: QueryStepByIdUseCase,
    private readonly queryStepsByAgency: QueryStepsByAgencyUseCase,
    private readonly createStep: CreateStepUseCase,
    private readonly updateStep: UpdateStepUseCase,
    private readonly deleteStep: DeleteStepUseCase,
    private readonly queryAgency: QueryAgencyByIdUseCase,
    private readonly queryAgents: QueryAgentsUseCase,
    private readonly queryAgentById: QueryAgentByIdUseCase,
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    @InjectRepository(ConversationEntity) private readonly conversations: Repository<ConversationEntity>,
    private readonly queryAgencies: QueryAgenciesUseCase,
    private readonly createAgency: CreateAgencyUseCase,
    private readonly updateAgency: UpdateAgencyUseCase,
    private readonly deleteAgency: DeleteAgencyUseCase,
    private readonly hookConfiguration: HookConfigurationService,
    private readonly defaultUserSettings: GetOrCreateDefaultUserSettingsUseCase,
    private readonly queryGoal: QueryGoalUseCase,
    private readonly updateGoalStatus: UpdateGoalStatusUseCase,
    private readonly queryTriggers: QueryTriggersUseCase,
    private readonly createTrigger: CreateTriggerUseCase,
    private readonly updateTrigger: UpdateTriggerUseCase,
    private readonly deleteTrigger: DeleteTriggerUseCase,
    private readonly changeTriggerStatus: ChangeTriggerStatusUseCase,
    private readonly createEvalProposal: CreateEvalProposalUseCase,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly memoryEngineAccess: MemoryEngineAccessService,
    private readonly memoryEngines: MemoryEngineStoreService,
    private readonly memoryEngineEvolution: MemoryEngineEvolutionService,
    private readonly historyCuration: HistoryCurationService,
    private readonly queryMcps: QueryMcpsUseCase,
    private readonly queryMcpById: QueryMcpByIdUseCase,
    private readonly createMcp: CreateMcpUseCase,
    private readonly updateMcp: UpdateMcpUseCase,
    private readonly deleteMcp: DeleteMcpUseCase,
    private readonly connectMcp: ConnectMcpUseCase,
    private readonly disconnectMcp: DisconnectMcpUseCase,
    private readonly conversationProcessing: ConversationProcessingService,
    private readonly querySkills: QuerySkillsUseCase,
    private readonly querySkillById: QuerySkillByIdUseCase,
    private readonly createSkill: CreateSkillUseCase,
    private readonly updateSkill: UpdateSkillUseCase,
    private readonly deleteSkillWithFile: DeleteSkillWithFileUseCase,
    private readonly skillGroups: SkillGroupService,
    private readonly givePermission: GiveToolCallPermissionUseCase,
    private readonly removePermission: RemoveToolCallPermissionUseCase,
    private readonly agentCapability: DotAgentsAgentCapabilityService,
    private readonly taskCapability: DotAgentsTaskCapabilityService,
    private readonly conversationCapability: DotAgentsConversationCapabilityService,
    private readonly knowledgeCapability: DotAgentsKnowledgeCapabilityService,
    private readonly subagentCapability: DotAgentsSubagentCapabilityService,
    private readonly codeModeCapability: DotAgentsCodeModeCapabilityService,
    private readonly reassessment: HistoryReassessmentService,
    private readonly engineRetrieval: MemoryEngineRetrievalService,
    private readonly engineMaintenance: MemoryEngineMaintenanceService,
    private readonly memoryGateway: ScopedMemoryMcpGateway,
    private readonly curationPolicy: CurationTaskToolPolicyService,
    private readonly memoryAudit: MemoryCurationAuditService,
    private readonly nativeStore: NativeMemoryStoreService,
    private readonly nativeMigration: NativeMemoryMigrationService,
    private readonly candidates: MemoryCandidateService,
    private readonly learning: EvalSignalService,
    private readonly dotAgentsScope: DotAgentsMemoryScopeService,
    private readonly dotAgentsFiles: DotAgentsMemoryFilesService,
    @Optional() private readonly curationSources?: CurationSourceAccessService,
    @Optional() private readonly remoteGitBranches?: RemoteGitBranchService,
    @Optional() private readonly localSecretVault?: LocalSecretVaultService,
    @Optional() private readonly dotAgentsHooks?: DotAgentsHookLoaderService,
    @Optional() private readonly evalSuiteStore?: DotAgentsEvalSuiteStoreService,
    @Optional() private readonly evalRunner?: EvalRunnerService,
    @Optional() private readonly promoteTrace?: PromoteTraceToEvalCaseService,
    @Optional() private readonly triggerPackLoader?: DotAgentsTriggerPackLoaderService,
    @Optional() private readonly updateUserSettings?: UpdateUserSettingsUseCase,
    @Optional() private readonly userConfigFile?: UserConfigFileService,
    @Optional() private readonly workBrowserExecuteRunner?: WorkBrowserExecuteRunnerService,
  ) {}

  build(capabilities: string[], scope?: ToolExecutionScope): Record<string, unknown> {
    const granted = new Set(capabilities);
    const api: Record<string, unknown> = {};
    if (granted.has('skills')) {
      api.skills = {
        search: (input: unknown) => this.searchSkills.execute(input as never),
        read: (input: unknown) => this.readSkillFile.execute(input as never),
        executeScript: (input: unknown) => this.executeSkillScript.execute(input as never),
      };
    }
    if (granted.has('workspace')) {
      const resolveWorkspacePath = async (inputPath: string): Promise<{ resolved: string; root: string | undefined }> => {
        const activeRoot =
          (await scope?.resolveWorkspaceRoot?.()) ?? (await this.remoteGitBranches?.resolveActiveCheckoutPath(scope)) ?? scope?.workspacePath ?? undefined;
        if (!activeRoot || isAbsolute(inputPath) || inputPath === '~' || inputPath.startsWith('~/')) {
          return { resolved: inputPath, root: activeRoot };
        }
        return { resolved: resolve(activeRoot, inputPath), root: activeRoot };
      };
      api.workspace = {
        validateRead: async (path: string) => {
          const { resolved, root } = await resolveWorkspacePath(path);
          return this.fileValidator.validatePath(resolved, root);
        },
        validateWrite: async (path: string) => {
          const { resolved, root } = await resolveWorkspacePath(path);
          return this.fileValidator.validateWritablePath(resolved, root);
        },
      };
    }
    if (granted.has('git_workspace')) {
      const requireGitWorkspace = () => {
        if (!this.remoteGitBranches) throw new Error('Git workspace service is unavailable.');
        return this.remoteGitBranches;
      };
      api.git_workspace = {
        listBranches: (input: Record<string, unknown>) => requireGitWorkspace().listBranches(scope, input as never),
        useBranch: (input: Record<string, unknown>) => requireGitWorkspace().useBranch(scope, input as never),
        branchStatus: (input: Record<string, unknown>) => requireGitWorkspace().getStatus(scope, input as never),
        syncBranch: (input: Record<string, unknown>) => requireGitWorkspace().syncBranch(scope, input as never),
        publishBranch: (input: Record<string, unknown>) => requireGitWorkspace().publishBranch(scope, input as never),
        readFile: (input: Record<string, unknown>) => requireGitWorkspace().readFile(scope, input as never),
        writeFile: (input: Record<string, unknown>) => requireGitWorkspace().writeFile(scope, input as never),
        editFile: (input: Record<string, unknown>) => requireGitWorkspace().editFile(scope, input as never),
        deleteFile: (input: Record<string, unknown>) => requireGitWorkspace().deleteFile(scope, input as never),
        listFiles: (input: Record<string, unknown>) => requireGitWorkspace().listFiles(scope, input as never),
        searchCode: (input: Record<string, unknown>) => requireGitWorkspace().searchCode(scope, input as never),
        runCommand: (input: Record<string, unknown>, abortSignal?: AbortSignal) => requireGitWorkspace().runCommand(scope, input as never, abortSignal),
      };
    }
    if (granted.has('office')) {
      api.office = {
        readSpreadsheet: (buffer: Buffer) => this.office.readSpreadsheet(buffer),
        writeSpreadsheet: (data: Parameters<OfficeConversionService['writeSpreadsheet']>[0], bookType: string) =>
          this.office.writeSpreadsheet(data, bookType as Parameters<OfficeConversionService['writeSpreadsheet']>[1]),
        setSpreadsheetCells: (
          buffer: Buffer,
          sheet: string | undefined,
          cells: Parameters<OfficeConversionService['setSpreadsheetCells']>[2],
          bookType: string,
        ) => this.office.setSpreadsheetCells(buffer, sheet, cells, bookType as Parameters<OfficeConversionService['setSpreadsheetCells']>[3]),
        documentToMarkdown: (buffer: Buffer, format: 'docx' | 'pptx') => this.office.documentToMarkdown(buffer, format),
        markdownToDocument: (markdown: string, format: 'docx' | 'pptx') => this.office.markdownToDocument(markdown, format),
      };
    }
    if (granted.has('lsp')) {
      api.lsp = {
        subscribe: (rootPath: string, language: string, signal?: AbortSignal) => this.lsp.subscribeLsp(LspEntity.subscription(rootPath, language), signal),
        createSession: (rootPath: string, language: string, signal?: AbortSignal) =>
          (this.lsp as LspAdapter).createSession(LspEntity.subscription(rootPath, language), signal),
      };
    }
    if (granted.has('transcription')) {
      const resolveProjectRoot = async () =>
        (await scope?.resolveWorkspaceRoot?.()) ?? (await this.remoteGitBranches?.resolveActiveCheckoutPath(scope)) ?? scope?.workspacePath ?? undefined;
      api.transcription = {
        configuration: () => this.transcription.getConfiguration(),
        models: () => this.transcription.models.list(),
        transcribeAudio: async (input: Record<string, unknown>) =>
          this.transcription.transcribeAudio({ ...input, projectRoot: await resolveProjectRoot() } as never),
        transcribeVideo: async (input: Record<string, unknown>) =>
          this.transcription.transcribeVideo({ ...input, projectRoot: await resolveProjectRoot() } as never),
      };
    }
    if (granted.has('work_browser')) {
      const browser = this.workBrowser;
      const runner = this.workBrowserExecuteRunner;
      const resolveWorkspacePath = async (inputPath: string): Promise<{ resolved: string; root: string | undefined }> => {
        const activeRoot =
          (await scope?.resolveWorkspaceRoot?.()) ?? (await this.remoteGitBranches?.resolveActiveCheckoutPath(scope)) ?? scope?.workspacePath ?? undefined;
        if (!activeRoot || isAbsolute(inputPath) || inputPath === '~' || inputPath.startsWith('~/')) {
          return { resolved: inputPath, root: activeRoot };
        }
        return { resolved: resolve(activeRoot, inputPath), root: activeRoot };
      };
      const validateRead = async (path: string) => {
        const { resolved, root } = await resolveWorkspacePath(path);
        return this.fileValidator.validatePath(resolved, root);
      };
      const validateWrite = async (path: string) => {
        const { resolved, root } = await resolveWorkspacePath(path);
        return this.fileValidator.validateWritablePath(resolved, root);
      };

      api.work_browser = {
        available: () => browser.isAvailable(),
        driverStatus: (projectId: string) => browser.driverStatus(projectId),
        listTabs: (projectId: string, options?: unknown) => browser.listTabs(projectId, options as never),
        openTab: (projectId: string, url: string, activateOrOptions?: unknown) => browser.openTab(projectId, url, activateOrOptions as never),
        focusTab: (projectId: string, tabId: string) => browser.focusTab(projectId, tabId),
        closeTab: (projectId: string, tabIdOrOptions: unknown) => browser.closeTab(projectId, tabIdOrOptions as never),
        navigate: (projectId: string, url: string, tabIdOrOptions?: unknown) => browser.navigate(projectId, url, tabIdOrOptions as never),
        reload: (projectId: string, options?: unknown) => browser.reload(projectId, options as never),
        goBack: (projectId: string, tabId?: string) => browser.goBack(projectId, tabId),
        goForward: (projectId: string, tabId?: string) => browser.goForward(projectId, tabId),
        snapshot: (projectId: string, options: unknown) => browser.snapshot(projectId, options as never),
        getHtml: (projectId: string, options?: unknown) => browser.getHtml(projectId, options as never),
        queryElements: (projectId: string, options?: unknown) => browser.queryElements(projectId, options as never),
        screenshot: async (projectId: string, options?: Record<string, unknown>) => {
          const opts = { ...(options ?? {}) };
          if (typeof opts.savePath === 'string' && opts.savePath.trim()) {
            opts.savePath = await validateWrite(opts.savePath);
          }
          return browser.screenshot(projectId, opts as never);
        },
        screenshotDiff: async (projectId: string, options?: Record<string, unknown>) => {
          const opts = { ...(options ?? {}) };
          if (typeof opts.baselinePath === 'string' && opts.baselinePath.trim()) {
            opts.baselinePath = await validateRead(opts.baselinePath);
          }
          if (typeof opts.savePath === 'string' && opts.savePath.trim()) {
            opts.savePath = await validateWrite(opts.savePath);
          }
          return browser.screenshotDiff(projectId, opts as never);
        },
        printPdf: async (projectId: string, options?: Record<string, unknown>) => {
          const opts = { ...(options ?? {}) };
          if (typeof opts.savePath === 'string' && opts.savePath.trim()) {
            opts.savePath = await validateWrite(opts.savePath);
          }
          return browser.printPdf(projectId, opts as never);
        },
        click: (projectId: string, refOrOptions: unknown, tabId?: string) => browser.click(projectId, refOrOptions as never, tabId),
        hover: (projectId: string, options: unknown) => browser.hover(projectId, options as never),
        type: (projectId: string, refOrOptions: unknown, text?: string, options?: unknown) =>
          browser.type(projectId, refOrOptions as never, text, options as never),
        check: (projectId: string, options: unknown) => browser.check(projectId, options as never),
        drag: (projectId: string, options: unknown) => browser.drag(projectId, options as never),
        mouse: (projectId: string, options: unknown) => browser.mouse(projectId, options as never),
        uploadFiles: async (projectId: string, options: Record<string, unknown>) => {
          const rawFiles = Array.isArray(options?.files) ? (options.files as string[]) : [];
          const validatedFiles: string[] = [];
          for (const filePath of rawFiles) {
            validatedFiles.push(await validateRead(String(filePath)));
          }
          return browser.uploadFiles(projectId, { ...(options ?? {}), files: validatedFiles } as never);
        },
        handleDialog: (projectId: string, options: unknown) => browser.handleDialog(projectId, options as never),
        listDownloads: (projectId: string, options?: unknown) => browser.listDownloads(projectId, options as never),
        pressKey: (projectId: string, key: string, options?: unknown) => browser.pressKey(projectId, key, options as never),
        scroll: (projectId: string, options?: unknown) => browser.scroll(projectId, options as never),
        selectOption: (projectId: string, refOrOptions: unknown, options?: unknown) => browser.selectOption(projectId, refOrOptions as never, options as never),
        waitFor: (projectId: string, options?: unknown) => browser.waitFor(projectId, options as never),
        emulate: (projectId: string, options: unknown) => browser.emulate(projectId, options as never),
        networkCapture: (projectId: string, options: unknown) => browser.networkCapture(projectId, options as never),
        handoff: (projectId: string, options: unknown) => browser.handoff(projectId, options as never),
        demonstrate: (projectId: string, options: unknown) => browser.demonstrate(projectId, options as never),
        executeScript: async (projectId: string, options: { code: string; tabId?: string; timeoutMs?: number; abortSignal?: AbortSignal }) => {
          if (!runner) throw new Error('Work Browser execute runner is unavailable');
          return runner.run({
            projectId,
            code: options.code,
            tabId: options.tabId,
            timeoutMs: options.timeoutMs,
            abortSignal: options.abortSignal,
            files: { validateRead, validateWrite },
          });
        },
        listPageTools: (projectId: string, tabId?: string) => browser.listPageTools(projectId, tabId),
        callPageTool: (projectId: string, name: string, args: Record<string, unknown>, options: unknown) =>
          browser.callPageTool(projectId, name, args, options as never),
        getProfileInfo: (projectId: string) => browser.getProfileInfo(projectId),
        getCookies: (projectId: string, options?: unknown) => browser.getCookies(projectId, options as never),
        setCookie: (projectId: string, cookie: unknown) => browser.setCookie(projectId, cookie as never),
        deleteCookies: (projectId: string, options?: unknown) => browser.deleteCookies(projectId, options as never),
        getStorage: (projectId: string, options?: unknown) => browser.getStorage(projectId, options as never),
        setStorage: (projectId: string, options?: unknown) => browser.setStorage(projectId, options as never),
        extractAuthTokens: (projectId: string, options?: unknown) => browser.extractAuthTokens(projectId, options as never),
        sessionFetch: (projectId: string, url: string, options?: unknown) => browser.sessionFetch(projectId, url, options as never),
        networkRequests: (projectId: string, options?: unknown) => browser.networkRequests(projectId, options as never),
        consoleLogs: (projectId: string, options?: unknown) => browser.consoleLogs(projectId, options as never),
        evaluate: (projectId: string, expression: string, options?: unknown) => browser.evaluate(projectId, expression, options as never),
      };
    }
    if (granted.has('background_process')) {
      const ownerScope = { projectId: scope?.projectId ?? null, conversationId: scope?.conversationId ?? null };
      api.background_process = {
        check: async (processId: string) => this.backgroundProcesses.getStatus(processId, ownerScope),
        await: async (processId: string, signal?: AbortSignal, timeoutMs?: number) =>
          this.backgroundProcesses.waitForCompletion(processId, signal, timeoutMs, ownerScope),
      };
    }
    if (granted.has('harness')) {
      api.harness = {
        status: (projectId: string) => this.harness.status(projectId),
        reconcile: (projectId: string, acpBindings?: Record<string, string>) => this.harness.reconcile(projectId, acpBindings),
        setSharing: (projectId: string, enabled: boolean) => this.harness.setSharing({ projectId, enabled }),
        setRepository: (projectId: string, repositoryPath: string | null) => this.harness.setHarnessRepository({ projectId, repositoryPath }),
      };
    }
    if (granted.has('acp')) {
      api.acp = {
        listProviders: async () => (await this.queryAcpProviders.execute()).map(toAcpProviderResponse),
        updateProvider: async (id: string, changes: Record<string, unknown>) =>
          toAcpProviderResponse(await this.updateAcpProvider.execute(id as never, UpdateAcpProviderSchema.parse({ id, ...changes }))),
      };
    }
    if (granted.has('project')) {
      api.project = {
        cloneLocal: async (projectId: string, principal?: string | null) => {
          const result = await this.cloneLocalProject.execute(projectId, principal ?? undefined);
          return { id: result.id, name: result.name, localFolderPath: null };
        },
      };
    }
    if (granted.has('notifications')) {
      api.notifications = {
        create: async (input: { type: string; title: string; description: string | null; metadata: Record<string, unknown> | null }) => {
          const notification = await this.createNotification.execute({ ...input, type: input.type as NotificationType });
          return notification ? { id: notification.id, type: notification.type, title: notification.title } : null;
        },
        query: async (input: { unreadOnly: boolean; limit: number }) => {
          const notifications = await this.queryNotifications.execute(input);
          return notifications.map((notification) => ({
            id: notification.id,
            type: notification.type,
            title: notification.title,
            description: notification.description,
            read: notification.read,
            metadata: notification.metadata,
            createdAt: notification.createdAt,
          }));
        },
      };
    }
    if (granted.has('models')) {
      api.models = {
        listProviders: async () =>
          (await this.queryProviders.execute()).map(({ id, name, configurationRequired, billingMode }) => ({ id, name, configurationRequired, billingMode })),
        list: async () => (await this.queryModels.execute()).map((model) => this.workspaceMappers.mapModelSummary(model)),
        create: async (input: Record<string, unknown>) => this.workspaceMappers.mapModelSummary(await this.createModel.execute(CreateModelSchema.parse(input))),
        update: async (id: string, patch: Record<string, unknown>) => {
          const model = await this.updateModel.execute(id as never, UpdateModelSchema.parse({ id, ...patch }));
          return model ? this.workspaceMappers.mapModelSummary(model) : null;
        },
        delete: async (id: string) => {
          await this.deleteModel.execute(DeleteModelSchema.parse({ id }).id);
          return { id, deleted: true };
        },
      };
    }
    if (granted.has('commands')) {
      api.commands = {
        list: (projectId: string) => this.queryCommands.execute(projectId as never),
        get: (projectId: string, id: string) => {
          const parsed = QueryCommandByIdSchema.parse({ id, projectId });
          return this.queryCommand.execute(parsed.projectId, parsed.id as never);
        },
        update: (projectId: string, id: string, patch: { name?: string; description?: string; inputTemplate?: string | null }) => {
          const parsed = UpdateCommandSchema.parse({ id, projectId, ...patch });
          const { id: commandId, projectId: scopeId, ...changes } = parsed;
          return this.updateCommand.execute(scopeId, commandId, changes);
        },
        delete: (projectId: string, id: string) => {
          const parsed = QueryCommandByIdSchema.parse({ id, projectId });
          return this.deleteCommand.execute(parsed.projectId, parsed.id as never);
        },
        create: (projectId: string, input: { name: string; description: string; inputTemplate?: string }) =>
          this.createCommand.execute({ ...input, projectId: projectId as never }),
      };
    }
    if (granted.has('projects')) {
      const summary = (project: { id: string; name: string }) => ({ id: project.id, name: project.name });
      api.projects = {
        list: async () => (await this.queryProjects.execute()).map((project) => this.workspaceMappers.mapProjectSummary(project)),
        create: async (input: { name: string; emoji?: string; description?: string }) => {
          const [project, error] = await this.createProject.execute(input);
          if (error || !project) throw error ?? new Error('Failed to create project');
          return summary(project);
        },
        update: async (input: { id: string; name?: string; emoji?: string; description?: string }) => summary(await this.updateProject.execute(input)),
        delete: (id: string) => this.deleteProject.execute(id),
        linkAgency: async (projectId: string, agencyId: string) =>
          this.linkAgencyToProject.execute({ projectId, agencyId: await this.resolveProjectLinkAgencyId(projectId, agencyId) }).then(summary),
        unlinkAgency: async (projectId: string, agencyId: string) =>
          this.unlinkAgencyFromProject.execute({ projectId, agencyId: await this.resolveProjectLinkAgencyId(projectId, agencyId) }).then(summary),
        linkAgent: (projectId: string, agentId: string) => this.linkAgentToProject.execute({ projectId, agentId }).then(summary),
        unlinkAgent: (projectId: string, agentId: string) => this.unlinkAgentFromProject.execute({ projectId, agentId }).then(summary),
      };
    }
    if (granted.has('remote_admin')) {
      api.remote_admin = {
        execute: (projectId: string, group: 'cloud' | 'webhook' | 'secret', parameters: Record<string, unknown>, principal?: string) =>
          this.remoteAdministration.execute(projectId, group, parameters, principal),
      };
    }
    if (granted.has('steps')) {
      api.steps = {
        execute: (name: string, input: Record<string, unknown>, projectId: string | null) => this.executeStep(name, input, projectId),
      };
    }
    if (granted.has('delegation')) {
      api.delegation = { delegate: (projectId: string, request: string, title?: string) => this.delegateToProject(projectId, request, title) };
    }
    if (granted.has('agencies')) {
      api.agencies = {
        list: (projectId: string | null, lineScope?: string) => this.listScopedAgencies(projectId, lineScope),
        get: async (projectId: string | null, id: string) => {
          const agency = await this.scopedAgency(projectId, requireLineIdentifier(id), { allowGlobalRead: true });
          return {
            ...agencyDetail(agency),
            scope: agency.projectId ? ('project' as const) : ('global' as const),
          };
        },
        create: (projectId: string | null, input: { name: string; description: string; outputPath?: string; scope?: 'project' | 'global' }) =>
          this.createScopedAgency(projectId, input),
        createWorkflow: (projectId: string | null, input: Record<string, unknown>, callerAgentId?: string | null) =>
          createLineWorkflow(this.lineWorkflowDeps(), projectId, input, callerAgentId ?? scope?.agentId ?? null),
        update: async (
          projectId: string | null,
          input: {
            id?: string;
            lineId?: string;
            name?: string;
            description?: string;
            entryStepId?: string | null;
            entryStationId?: string | null;
            outputPath?: string;
            outputFormat?: OutputFormat;
          },
        ) => {
          const previous = await this.scopedAgency(projectId, requireLineIdentifier(input.id, input.lineId));
          const { id: _rawId, lineId: _rawLineId, entryStationId, ...changes } = input;
          const normalizedChanges = {
            ...changes,
            ...(entryStationId !== undefined && changes.entryStepId === undefined ? { entryStepId: entryStationId } : {}),
          };
          const agency = await this.updateAgency.execute(previous.id as never, normalizedChanges as never);
          if (!previous.projectId) {
            if (toDotAgentsSlug(previous.name, 80, previous.id) !== toDotAgentsSlug(agency.name, 80, agency.id)) {
              await removeGlobalLineFromDisk(previous);
            }
            await this.syncGlobalLineOnDisk({ ...previous, ...agency, projectId: null });
          }
          return { id: agency.id, name: agency.name };
        },
        delete: async (projectId: string | null, id: string) => {
          const agency = await this.scopedAgency(projectId, requireLineIdentifier(id));
          await this.deleteAgency.execute(agency.id as never);
          if (!agency.projectId) {
            await removeGlobalLineFromDisk(agency);
          }
          return { id: agency.id, name: agency?.name };
        },
      };
    }
    if (granted.has('user_hooks')) api.user_hooks = this.userHooksCapability();
    if (granted.has('user_settings')) api.user_settings = this.userSettingsCapability();
    if (granted.has('triggers')) {
      api.triggers = {
        list: async (projectId: string) =>
          (await this.queryTriggers.execute(projectId as never)).map((trigger) => ({
            ...this.workspaceMappers.mapTriggerSummary(trigger),
            ...toTriggerResponse(trigger),
          })),
        create: (projectId: string, input: Record<string, unknown>) => this.createProjectTrigger(projectId, input),
        update: (projectId: string, input: Record<string, unknown>) => this.updateProjectTrigger(projectId, input),
        delete: async (projectId: string, input: Record<string, unknown>) => {
          const parsed = MutationDeleteTriggerInput.parse({ ...input, projectId });
          await this.deleteTrigger.execute(parsed.projectId, parsed.id);
          return { id: parsed.id };
        },
        cancel: async (projectId: string, input: Record<string, unknown>) => {
          const parsed = MutationDeleteTriggerInput.parse({ ...input, projectId });
          await this.changeTriggerStatus.execute(parsed.projectId, parsed.id, false);
          return { id: parsed.id };
        },
      };
    }
    if (granted.has('evals')) {
      api.evals = {
        list: async (input?: EvalProposalListInput) => {
          const repo = this.dataSource.getRepository(EvalProposalEntity);
          const rows = await repo.find({
            where: buildEvalListWhere(input, scope?.projectId ?? undefined),
            order: { createdAt: 'DESC' },
            take: Math.max(1, Math.min(200, input?.limit ?? 100)),
          });
          return rows.map(mapEvalProposalSummary);
        },
        propose: async (input: Record<string, unknown>) => {
          const proposal = await this.createEvalProposal.execute(input as never);
          return { id: proposal.id, title: proposal.title, targetType: proposal.targetType, targetId: proposal.targetId, status: proposal.status };
        },
        listSuites: async (input?: { projectId?: string | null; scope?: 'project' | 'user' | 'all' }) => {
          if (!this.evalSuiteStore) throw new Error('EVAL_SUITE_STORE_UNAVAILABLE');
          return this.evalSuiteStore.listSuites({
            projectId: input?.projectId !== undefined ? input.projectId : (scope?.projectId ?? null),
            scope: input?.scope,
          });
        },
        readSuite: async (input: { projectId?: string | null; slug: string; scope?: 'project' | 'user' }) => {
          if (!this.evalSuiteStore) throw new Error('EVAL_SUITE_STORE_UNAVAILABLE');
          return this.evalSuiteStore.readSuite({
            slug: String(input.slug ?? ''),
            scope: input.scope,
            projectId: input.projectId !== undefined ? input.projectId : (scope?.projectId ?? null),
          });
        },
        saveSuite: async (input: Record<string, unknown>) => {
          if (!this.evalSuiteStore) throw new Error('EVAL_SUITE_STORE_UNAVAILABLE');
          return this.evalSuiteStore.saveSuite({
            scope: input.scope === 'user' ? 'user' : 'project',
            projectId: input.projectId !== undefined ? (input.projectId as string | null) : (scope?.projectId ?? null),
            suite: input.suite as never,
            cases: input.cases as never,
          });
        },
        runSuite: async (input: Record<string, unknown>) => {
          if (!this.evalRunner) throw new Error('EVAL_RUNNER_UNAVAILABLE');
          return this.evalRunner.runSuite({
            suiteSlug: String(input.suiteSlug ?? ''),
            scope: input.scope === 'user' ? 'user' : input.scope === 'project' ? 'project' : undefined,
            projectId: input.projectId !== undefined ? (input.projectId as string | null) : (scope?.projectId ?? null),
            proposalId: typeof input.proposalId === 'string' ? input.proposalId : null,
            modeOverride: input.modeOverride as never,
            triggeredBy: 'agent',
          });
        },
        listSignals: async (input?: { projectId?: string | null; axis?: string; polarity?: string; limit?: number }) => {
          return this.learning.listCombinedSignals({
            projectId: input?.projectId !== undefined ? input.projectId : (scope?.projectId ?? null),
            axis: input?.axis,
            polarity: input?.polarity,
            limit: input?.limit,
          });
        },
        promoteTraceToEvalCase: async (input: Record<string, unknown>) => {
          if (!this.promoteTrace) throw new Error('PROMOTE_TRACE_SERVICE_UNAVAILABLE');
          const projectId = String(input.projectId ?? scope?.projectId ?? '');
          if (!projectId) throw new Error('An execution project is required for promote_trace_to_eval_case');
          return this.promoteTrace.promote({
            projectId,
            suiteSlug: String(input.suiteSlug ?? ''),
            scope: input.scope === 'user' ? 'user' : 'project',
            traceId: typeof input.traceId === 'string' ? input.traceId : undefined,
            conversationId: typeof input.conversationId === 'string' ? input.conversationId : undefined,
            taskId: typeof input.taskId === 'string' ? input.taskId : undefined,
            caseId: typeof input.caseId === 'string' ? input.caseId : undefined,
            title: typeof input.title === 'string' ? input.title : undefined,
            targetType: input.targetType as never,
            targetRef: typeof input.targetRef === 'string' ? input.targetRef : undefined,
            promptOverride: typeof input.promptOverride === 'string' ? input.promptOverride : undefined,
            expectedContains: typeof input.expectedContains === 'string' ? input.expectedContains : undefined,
          });
        },
      };
    }
    if (granted.has('secrets_status')) {
      api.secrets_status = {
        inspect: async (input: { scope?: 'project' | 'user'; projectId?: string | null; keys?: string[] }) => {
          const projectId = input.projectId ?? scope?.projectId ?? null;
          const effectiveScope = input.scope === 'user' || !projectId ? 'user' : 'project';
          const requested = Array.isArray(input.keys)
            ? [...new Set(input.keys.filter((key): key is string => typeof key === 'string' && key.trim().length > 0).map((key) => key.trim()))]
            : [];
          if (effectiveScope === 'project' && this.localSecretVault && projectId) {
            const principalId = await this.localSecretVault.resolvePrincipalId();
            const info = await this.localSecretVault.getProjectEnvInfo(principalId, projectId);
            const configured = new Set(info.configuredKeys);
            return {
              scope: 'project' as const,
              targetPath: info.targetEnvPath,
              alreadyConfigured: requested.length > 0 ? requested.filter((key) => configured.has(key)) : info.configuredKeys,
              missing: requested.filter((key) => !configured.has(key)),
            };
          }
          const userNames = this.localSecretVault ? await this.localSecretVault.listUserEnvSecretNames() : [];
          const configured = new Set(userNames);
          return {
            scope: 'user' as const,
            targetPath: this.localSecretVault?.getUserEnvPath() ?? '~/.agents/.env',
            alreadyConfigured: requested.length > 0 ? requested.filter((key) => configured.has(key)) : userNames,
            missing: requested.filter((key) => !configured.has(key)),
          };
        },
      };
    }
    if (granted.has('subagents')) api.subagents = this.subagentCapability.build(scope);
    if (granted.has('code_mode')) api.code_mode = this.codeModeCapability.build(scope);
    if (granted.has('agents')) api.agents = this.agentCapability.build();
    if (granted.has('tasks'))
      api.tasks = this.taskCapability.build({
        projectId: scope?.projectId ?? null,
        activeModel: scope?.activeModel ?? null,
      });
    if (granted.has('conversations')) api.conversations = this.conversationCapability.build();
    if (granted.has('knowledge')) api.knowledge = this.knowledgeCapability.build();
    if (granted.has('memory'))
      api.memory = {
        readTriggerSource: (taskId: string | null) => this.readTriggerSource(taskId),
        readReassessmentRecord: (taskId: string | null, offset: number) => this.readReassessmentRecord(taskId, offset),
        publishReassessmentDecision: (taskId: string | null, input: Record<string, unknown>) => this.publishReassessmentDecision(taskId, input),
        readCurationSources: (taskId: string | null, offset?: number, textOffset?: number) => this.readCurationSources(taskId, offset, textOffset),
        readPreviousChronicle: (taskId: string | null, localDate: string, offset?: number) => this.readPreviousChronicle(taskId, localDate, offset),
        publishChronicle: (taskId: string | null, input: Record<string, unknown>) => this.publishChronicle(taskId, input),
        engine: (name: string, input: Record<string, unknown>, scope: Record<string, unknown>) => this.engine(name, input, scope),
        listOperationalTools: (input: Record<string, unknown>, scope: Record<string, unknown>) => this.listOperationalTools(input, scope),
        readOperational: (input: Record<string, unknown>, scope: Record<string, unknown>) => this.readOperational(input, scope),
        writeOperational: (input: Record<string, unknown>, scope: Record<string, unknown>) => this.writeOperational(input, scope),
        native: (name: string, input: Record<string, unknown>, scope: Record<string, unknown>) => this.nativeMemory(name, input, scope),
        publishCandidates: (input: Record<string, unknown>, scope: Record<string, unknown>) => this.publishMemoryCandidates(input, scope),
      };
    if (granted.has('skills_admin')) {
      api.skills_admin = {
        list: async () => {
          const [skills, error] = await this.querySkills.execute();
          if (error) throw error;
          return (skills ?? []).map((skill) => this.workspaceMappers.mapSkillSummary(skill));
        },
        groups: async () =>
          (await this.skillGroups.findAll()).map((group) => ({ id: group.id, name: group.name, description: group.description, icon: group.icon })),
        create: async (input: {
          name: string;
          description: string;
          groupId?: string;
          content?: string;
          files?: Array<{ path: string; content: string }>;
          projectId?: string | null;
        }) => {
          const [skill, error] = await this.createSkill.execute({
            name: input.name,
            description: input.description,
            groupId: input.groupId,
            content: input.content,
            files: input.files,
            projectId: input.projectId ?? undefined,
          });
          if (error) throw error;
          return { id: skill?.id ?? null, name: skill?.name ?? null };
        },
        update: async (input: { id: string; name?: string; description?: string; groupId?: string }) => {
          const [skill, error] = await this.updateSkill.execute(input as never);
          if (error) throw error;
          return { id: skill?.id ?? null, name: skill?.name ?? null };
        },
        delete: async (id: string) => {
          const [skill, error] = await this.querySkillById.execute(id);
          if (error) throw error;
          await this.deleteSkillWithFile.execute(id);
          return { id, name: skill?.name ?? null };
        },
        attach: async (agentId: string, skillId: string) => {
          const agent = await this.queryAgentById.execute(agentId as never).catch(() => null);
          if (!agent) throw new Error('ATTACH_SKILL_AGENT_NOT_FOUND');
          if (scope?.projectId && agent.scopeProjectId !== scope.projectId) {
            throw new Error('Agent does not belong to the active project');
          }
          const [skill, error] = await this.querySkillById.execute(skillId);
          if (error || !skill) throw new Error('ATTACH_SKILL_SKILL_NOT_FOUND');
          const permission = await this.givePermission.execute({
            agentId,
            kind: ToolCallPermissionKind.SKILL,
            skillId,
          } as never);
          return { permissionId: permission.id, skillName: skill.name, agentName: agent.name };
        },
        detach: async (agentId: string, skillId: string) => {
          await this.removePermission.execute({ agentId, kind: ToolCallPermissionKind.SKILL, skillId } as never);
          return { agentId, skillId };
        },
      };
    }
    if (granted.has('conversation_processing')) {
      api.conversation_processing = {
        activeTask: async (taskId: string) => {
          const task = await this.dataSource.getRepository(TaskEntity).findOneBy({ id: taskId as never });
          if (!task) return null;
          const conversationId = (task.triggerExecution as { source?: { conversationId?: string } } | undefined)?.source?.conversationId;
          return { agencyId: task.agencyId ?? null, conversationId: conversationId ?? null, projectId: task.projectId ?? null };
        },
        process: (input: { agencyId: string; conversationId: string; projectId: string }) => this.conversationProcessing.run({ ...input, automatic: true }),
        readCompressionPrompt: async (projectId: string) => {
          const action = await this.compressionAction(projectId);
          return {
            prompt: typeof action.config.config.systemPrompt === 'string' ? action.config.config.systemPrompt : CODEX_COMPACTION_PROMPT,
            revision: action.id + ':' + action.revision,
          };
        },
        updateCompressionPrompt: async (projectId: string, input: { prompt: string; expectedRevision: string; reason: string }) => {
          const action = await this.compressionAction(projectId);
          if (input.expectedRevision !== action.id + ':' + action.revision) throw new ConflictException('HOOK_REVISION_CONFLICT');
          const config = HookActionConfigSchema.parse({ ...action.config, config: { ...action.config.config, systemPrompt: input.prompt } });
          const update = await this.dataSource
            .getRepository(HookActionEntity)
            .update({ id: action.id, revision: action.revision }, { config: config as never, revision: action.revision + 1 });
          if (update.affected !== 1) throw new ConflictException('HOOK_REVISION_CONFLICT');
          return { revision: action.id + ':' + (action.revision + 1), updated: true };
        },
      };
    }
    if (granted.has('mcps')) {
      api.mcps = {
        list: async () => (await this.queryMcps.execute()).map((mcp) => this.workspaceMappers.mapMcpSummary(mcp)),
        create: async (input: { name: string; transport: string; command?: string; args?: string[]; url?: string; envData?: Record<string, string> }) => {
          const mcp = await this.createMcp.execute(input as never);
          return { id: mcp.id, name: mcp.name };
        },
        update: async (
          id: string,
          input: { name?: string; transport?: string; command?: string; args?: string[]; url?: string; envData?: Record<string, string> },
        ) => {
          const mcp = await this.updateMcp.execute(id as never, input as never);
          return { id: mcp.id, name: mcp.name };
        },
        connect: async (id: string) => {
          const mcp = await this.connectMcp.execute(id as never);
          return { id: mcp.id, name: mcp.name, toolCount: mcp.tools?.length ?? 0 };
        },
        disconnect: async (id: string) => {
          const mcp = await this.disconnectMcp.execute(id as never);
          return { id: mcp.id, name: mcp.name };
        },
        delete: async (id: string) => {
          const mcp = await this.queryMcpById.execute(id as never);
          await this.deleteMcp.execute(id as never);
          return { id, name: mcp.name };
        },
      };
    }
    if (granted.has('hooks')) {
      api.hooks = {
        execute: (name: string, input: Record<string, unknown>, projectId: string) => this.executeHookTool(name, input, projectId),
      };
    }
    if (granted.has('hook_packs')) {
      api.hook_packs = {
        execute: (name: string, input: Record<string, unknown>, projectId: string | null) => this.executeHookPackTool(name, input, projectId),
      };
    }
    if (granted.has('trigger_packs')) {
      api.trigger_packs = {
        execute: (name: string, input: Record<string, unknown>, projectId: string | null) => this.executeTriggerPackTool(name, input, projectId),
      };
    }
    if (granted.has('memory_engine')) {
      api.memory_engine = {
        execute: (name: string, input: Record<string, unknown>, auth: { projectId: string | null; taskId: string | null; principal: string }) =>
          this.executeMemoryEngineTool(name, input, auth),
      };
    }
    if (granted.has('goals')) {
      api.goals = {
        get: (conversationId: string) => this.queryGoal.execute(conversationId as never),
        update: (conversationId: string, input: { status: string; evidence: string | null; reason: string | null }) =>
          this.updateGoalStatus.execute({ conversationId: conversationId as never, ...input } as never),
      };
    }
    return api;
  }

  private assertTriggerTypeAndCron(input: { type?: string; cronExpression?: string | null }): void {
    if (input.type !== undefined && !TRIGGER_TOOL_TYPES.includes(input.type)) throw new Error('Invalid trigger type: ' + input.type);
    if (input.cronExpression != null && !cron.validate(input.cronExpression)) throw new Error('Invalid cron expression: "' + input.cronExpression + '"');
  }

  private async createProjectTrigger(projectId: string, input: Record<string, unknown>): Promise<{ id: string }> {
    const data = CreateTriggerSchema.parse({ ...input, projectId, type: input.type ?? 'file-watch' });
    this.assertTriggerTypeAndCron(data);
    if (
      ['cron', 'recording-complete', 'agent-response-complete'].includes(data.type) &&
      !('agentId' in data && data.agentId) &&
      !('agencyId' in data && data.agencyId)
    )
      throw new Error('Choose an agentId or line target');
    const trigger = await this.createTrigger.execute(data);
    return { id: trigger.id };
  }

  private async updateProjectTrigger(projectId: string, input: Record<string, unknown>): Promise<{ id: string }> {
    const data = UpdateTriggerSchema.parse({ ...input, projectId });
    this.assertTriggerTypeAndCron(data);
    const trigger = await this.updateTrigger.execute(data);
    if (!trigger) throw new Error('Trigger not found in the active project');
    return { id: trigger.id };
  }

  private async readTriggerSource(taskId: string | null): Promise<unknown> {
    if (!taskId) throw new Error('Trigger source is unavailable outside a task execution');
    const task = await this.dataSource.getRepository(TaskEntity).findOne({
      where: { id: taskId as never },
      select: { id: true, projectId: true, triggerExecution: true },
    });
    if (!task?.triggerExecution) throw new Error('The current task was not created by a Lilka trigger');
    const curation = (task.triggerExecution as { curation?: { reassessment?: unknown } }).curation;
    if (curation?.reassessment) {
      const { batch } = await this.reassessment.authorizeTask(taskId);
      return {
        triggerExecution: task.triggerExecution,
        reassessment: { decisionPublished: !!batch.reassessmentDecision, outcome: batch.reassessmentDecision?.input.outcome ?? null },
      };
    }
    return { triggerExecution: task.triggerExecution };
  }

  private async resolveMemoryTarget(
    scopeType: MemoryStoreScopeType,
    activeProjectId?: string | null,
    activeTaskId?: string | null,
    expectedPrincipal?: string | null,
  ): Promise<{ scope: MemoryStoreScope; project?: ProjectEntity; privateEvidence?: boolean }> {
    const projects = this.dataSource.getRepository(ProjectEntity);
    if (scopeType === MemoryStoreScopeType.USER && expectedPrincipal !== undefined) {
      const currentPrincipal = resolvePrivateMemoryPrincipal(await this.defaultUserSettings.execute());
      if (!expectedPrincipal || currentPrincipal !== expectedPrincipal) throw new Error('Memory principal is no longer active');
    }
    if (activeTaskId) {
      const task = await this.dataSource
        .getRepository(TaskEntity)
        .findOne({ where: { id: activeTaskId as never }, select: { id: true, projectId: true, triggerExecution: true } });
      if (!task) throw new Error('The active memory task no longer exists');
      const curation = (task.triggerExecution as { curation?: unknown } | undefined)?.curation;
      if (curation) {
        if (this.curationSources) await this.curationSources.authorize(activeTaskId);
        const authority = CurationAuthoritySchema.parse(curation);
        if (authority.reassessment) throw new Error('Reassessment cannot use ordinary memory tools');
        const principal = resolvePrivateMemoryPrincipal(await this.defaultUserSettings.execute());
        if (authority.principalId !== principal) throw new Error('Curation principal is no longer active');
        if (scopeType !== authority.target.type) throw new Error('Memory scope differs from immutable curation authority');
        if (authority.target.type === MemoryStoreScopeType.USER) {
          if (authority.target.id !== principal) throw new Error('Curation cannot access another user memory');
          return { scope: authority.target, privateEvidence: true };
        }
        if (authority.target.id !== activeProjectId) throw new Error('Curation project differs from active execution project');
        const project = await projects.findOne({ where: { id: authority.target.id as never } });
        if (!project) throw new Error('The curation project no longer exists');
        return { scope: authority.target, project, privateEvidence: true };
      }
    }
    if (scopeType === MemoryStoreScopeType.USER) {
      const principal = resolvePrivateMemoryPrincipal(await this.defaultUserSettings.execute());
      if (expectedPrincipal !== undefined && principal !== expectedPrincipal) throw new Error('Memory principal is no longer active');
      return { scope: { type: MemoryStoreScopeType.USER, id: principal } };
    }
    if (!activeProjectId) throw new Error('Project memory is unavailable without an active project');
    const project = await projects.findOne({ where: { id: activeProjectId as never } });
    if (!project) throw new Error('The active project no longer exists');
    return { scope: { type: MemoryStoreScopeType.PROJECT, id: activeProjectId }, project };
  }

  private async engine(name: string, input: Record<string, unknown>, scope: Record<string, unknown>): Promise<unknown> {
    const scopeType = input.scopeType as MemoryStoreScopeType;
    const projectId = scope.projectId as string | null | undefined;
    const taskId = scope.taskId as string | null | undefined;
    const principal = scope.memoryPrincipal as string | null | undefined;
    const target = await this.resolveMemoryTarget(scopeType, projectId, taskId, principal);
    if (target.privateEvidence) throw new Error('Engine extraction cannot run retrieval or maintenance outside its stage');
    const request = { backend: MemoryBackendKind.OPERATIONAL, ...target };
    if (name === 'memory_maintain') {
      const resolvedPrincipal = resolvePrivateMemoryPrincipal(await this.defaultUserSettings.execute());
      return this.engineMaintenance.run(request, resolvedPrincipal, 'explicit:' + (taskId ?? resolvedPrincipal) + ':' + Date.now());
    }
    const result =
      name === 'memory_catalog'
        ? await this.engineRetrieval.catalog(request, { offset: input.offset as number | undefined, limit: input.limit as number | undefined })
        : await this.engineRetrieval.retrieve(request, {
            query: input.query as string | undefined,
            domainId: input.domainId as string | undefined,
            skillId: input.skillId as string | undefined,
          });
    const latest = await this.resolveMemoryTarget(scopeType, projectId, taskId, principal);
    if (latest.scope.id !== target.scope.id) throw new Error('Memory scope changed during retrieval');
    return result;
  }

  private async listOperationalTools(input: Record<string, unknown>, scope: Record<string, unknown>): Promise<unknown> {
    const backend = MemoryBackendKind.OPERATIONAL;
    const scopeType = input.scopeType as MemoryStoreScopeType;
    const projectId = scope.projectId as string | null | undefined;
    const taskId = scope.taskId as string | null | undefined;
    const principal = scope.memoryPrincipal as string | null | undefined;
    const name = 'list_operational_memory_tools';
    const target = await this.resolveMemoryTarget(scopeType, projectId, taskId, principal);
    const access: Array<'read' | 'write'> = ['read'];
    if (target.privateEvidence) {
      const allowed = await this.curationPolicy.allowedTools(taskId ?? undefined);
      if (!allowed?.has(name)) throw new Error('Provider discovery is not authorized for this curation stage');
      if (allowed.has('write_operational_memory')) access.push('write');
    } else {
      access.push('write');
    }
    let tools: Awaited<ReturnType<ScopedMemoryMcpGateway['listTools']>>;
    try {
      tools = await this.memoryGateway.listTools({ backend, ...target, access });
    } catch (error) {
      if (target.privateEvidence) {
        await this.curationSources!.recordProviderReadFailure(taskId);
        throw new Error('Private curation provider discovery failed; consult batch reconciliation status');
      }
      throw error;
    }
    const initializationState =
      target.privateEvidence && this.memoryGateway.initializationState ? await this.memoryGateway.initializationState({ backend, ...target }) : null;
    if (target.privateEvidence) {
      await this.resolveMemoryTarget(scopeType, projectId, taskId, principal);
      const current = await this.curationPolicy.allowedTools(taskId ?? undefined);
      if (!current?.has(name)) throw new Error('Provider discovery is not authorized for this curation stage');
      const canWrite = current.has('write_operational_memory');
      tools = tools.filter((tool) => tool.access === 'read' || (canWrite && tool.access === 'write'));
    }
    return {
      backend,
      scopeType,
      tools: input.operation === undefined ? tools : tools.filter((tool) => tool.name === input.operation),
      ...(initializationState ? { storeLifecycle: { source: 'lilka', state: initializationState } } : {}),
    };
  }

  private async readOperational(input: Record<string, unknown>, scope: Record<string, unknown>): Promise<unknown> {
    const backend = MemoryBackendKind.OPERATIONAL;
    const scopeType = input.scopeType as MemoryStoreScopeType;
    const activeProjectId = scope.projectId as string | null | undefined;
    const taskId = scope.taskId as string | null | undefined;
    const principal = scope.memoryPrincipal as string | null | undefined;
    const operation = String(input.operation ?? '');
    const args = input.arguments as Record<string, unknown> | undefined;
    const sourceIds = input.sourceIds as string[] | undefined;
    const target = await this.resolveMemoryTarget(scopeType, activeProjectId, taskId, principal);
    try {
      if (target.privateEvidence) await this.memoryGateway.validateRead({ backend, ...target, name: operation, args });
      return await this.memoryGateway.callTool({
        backend,
        ...target,
        access: ['read'],
        name: operation,
        args,
        provenance: { sourceIds, taskId: taskId ?? undefined },
        beforeCall: async () => {
          const current = await this.resolveMemoryTarget(scopeType, activeProjectId, taskId, principal);
          if (current.privateEvidence) await this.curationPolicy.assertDispatch(taskId ?? undefined, 'read_operational_memory');
          if (
            current.scope.type !== target.scope.type ||
            current.scope.id !== target.scope.id ||
            current.project?.localFolderPath !== target.project?.localFolderPath
          )
            throw new Error('Memory target changed while waiting for the store');
          if (current.privateEvidence) await this.curationSources!.assertEvidence(taskId, sourceIds ?? []);
        },
      });
    } catch (error) {
      if (target.privateEvidence) await this.curationSources!.recordProviderReadFailure(taskId);
      if (target.privateEvidence && error instanceof MemoryOperationPolicyError) throw new Error(error.safeGuidance);
      if (target.privateEvidence && error instanceof MemoryProviderArgumentsError)
        throw new Error(
          'Invalid provider arguments. Discover this exact operation and supply its required fields inside arguments. Do not repeat the same invalid call.',
        );
      if (target.privateEvidence) throw new Error('Private curation provider operation failed; consult batch reconciliation status');
      throw error;
    }
  }

  private async writeOperational(input: Record<string, unknown>, scope: Record<string, unknown>): Promise<unknown> {
    const backend = MemoryBackendKind.OPERATIONAL;
    const scopeType = input.scopeType as MemoryStoreScopeType;
    const activeProjectId = scope.projectId as string | null | undefined;
    const taskId = scope.taskId as string | null | undefined;
    const principal = scope.memoryPrincipal as string | null | undefined;
    const operation = String(input.operation ?? '');
    const args = input.arguments as Record<string, unknown> | undefined;
    const sourceIds = input.sourceIds as string[] | undefined;
    const target = await this.resolveMemoryTarget(scopeType, activeProjectId, taskId, principal);
    const call = async () => {
      try {
        return await this.memoryGateway.callTool({
          backend,
          ...target,
          access: ['write'],
          name: operation,
          args,
          provenance: { sourceIds, taskId: taskId ?? undefined },
          beforeCall: async () => {
            const current = await this.resolveMemoryTarget(scopeType, activeProjectId, taskId, principal);
            if (current.privateEvidence) await this.curationPolicy.assertDispatch(taskId ?? undefined, 'write_operational_memory');
            if (
              current.scope.type !== target.scope.type ||
              current.scope.id !== target.scope.id ||
              current.project?.localFolderPath !== target.project?.localFolderPath
            )
              throw new Error('Memory target changed while waiting for the store');
            if (current.privateEvidence) await this.curationSources!.assertEvidence(taskId, sourceIds ?? []);
          },
        });
      } catch (error) {
        if (target.privateEvidence && error instanceof MemoryOperationPolicyError) throw new Error(error.safeGuidance);
        if (target.privateEvidence && error instanceof MemoryProviderArgumentsError)
          throw new Error(
            'Invalid provider arguments. Discover this exact operation and supply its required fields inside arguments. Do not repeat the same invalid call.',
          );
        if (target.privateEvidence)
          throw new MemoryReconciliationRequiredError('Private curation provider operation failed; consult batch reconciliation status');
        throw error;
      }
    };
    if (taskId && this.curationSources) {
      const task = await this.dataSource.getRepository(TaskEntity).findOne({ where: { id: taskId as never }, select: { id: true, triggerExecution: true } });
      if ((task?.triggerExecution as { curation?: unknown } | undefined)?.curation) await this.curationSources.assertEvidence(taskId, sourceIds ?? []);
    }
    if (target.privateEvidence) {
      await this.memoryGateway.validateWrite({ backend, ...target, name: operation, args });
      await this.resolveMemoryTarget(scopeType, activeProjectId, taskId, principal);
      await this.curationSources!.assertEvidence(taskId, sourceIds ?? []);
    }
    const execute = () =>
      this.memoryAudit.execute({
        taskId,
        backend,
        scopeType,
        operation,
        args,
        sourceIds,
        write: call,
        ...(target.privateEvidence
          ? {
              validateReusePublication: (manager, authority) => assertProvenanceSourceSnapshot(manager, authority, sourceIds ?? []),
              verifyExisting: async (existing: Parameters<typeof provenanceRecordRead>[0]) => {
                const plan = provenanceRecordRead(existing);
                const assertCurrent = async () => {
                  await this.curationPolicy.assertDispatch(taskId ?? undefined, 'write_operational_memory');
                  const current = await this.resolveMemoryTarget(scopeType, activeProjectId, taskId, principal);
                  if (current.scope.id !== target.scope.id || current.project?.localFolderPath !== target.project?.localFolderPath)
                    throw new Error('Memory target changed during provenance verification');
                  await this.curationSources!.assertEvidence(taskId, sourceIds ?? []);
                };
                const result = await this.memoryGateway.callTool({ backend, ...target, access: ['read'], ...plan.read, beforeCall: assertCurrent });
                plan.assertUnchanged(result);
                await assertCurrent();
                return result;
              },
            }
          : {}),
      });
    return target.privateEvidence
      ? this.memoryGateway.withStoreExclusive({ backend, ...target }, async () => {
          await this.curationPolicy.assertDispatch(taskId ?? undefined, 'write_operational_memory');
          return execute();
        })
      : execute();
  }

  private async nativeMemory(name: string, input: Record<string, unknown>, executionScope: Record<string, unknown>): Promise<unknown> {
    const operations: Record<string, { operation: string; access: 'read' | 'write' | 'forget' }> = {
      memory_list: { operation: 'memory_recent', access: 'read' },
      memory_read: { operation: 'memory_read_page', access: 'read' },
      memory_search: { operation: 'memory_query', access: 'read' },
      memory_write: { operation: 'memory_write_page', access: 'write' },
      memory_delete: { operation: 'memory_delete_page', access: 'forget' },
      memory_move: { operation: 'memory_move', access: 'write' },
    };
    const config = operations[name];
    if (!config) throw new Error('Unknown memory tool: ' + name);
    const backend = MemoryBackendKind.OPERATIONAL;
    const scopeType = input.scopeType as MemoryStoreScopeType;
    const activeProjectId = executionScope.projectId as string | null | undefined;
    const taskId = executionScope.taskId as string | null | undefined;
    const principal = executionScope.memoryPrincipal as string | null | undefined;
    const { scopeType: _scopeType, sourceIds, ...args } = input;
    const target = await this.resolveMemoryTarget(scopeType, activeProjectId, taskId, principal);
    if (target.privateEvidence) {
      if (config.access === 'forget' || config.operation === 'memory_move') throw new Error('Curation removal and relocation require reassessment');
      return config.access === 'read'
        ? this.readOperational({ scopeType, operation: config.operation, arguments: args }, executionScope)
        : this.writeOperational({ scopeType, operation: config.operation, arguments: args, sourceIds }, executionScope);
    }
    const request = { backend, ...target };
    const migrated = await this.nativeMigration.migrate(request);
    if (migrated.conflicts) throw new Error('Legacy memory conflicts must be resolved before native activation');
    const current = await this.resolveMemoryTarget(scopeType, activeProjectId, taskId, principal);
    if (current.scope.id !== target.scope.id) throw new Error('Memory identity changed before dispatch');
    if (config.access === 'read') return this.memoryGateway.callTool({ ...request, name: config.operation, args, access: ['read'] });
    if (!Number.isSafeInteger(args.expectedRevision) || (args.expectedRevision as number) < 0)
      throw new Error('Native memory mutation requires expectedRevision');
    if (config.operation === 'memory_write_page')
      return this.nativeStore.write(request, {
        ...args,
        path: args.path as string,
        body: args.body as string,
        taskId: taskId ?? undefined,
      } as never);
    if (config.operation === 'memory_move') return this.nativeStore.move(request, args as never);
    return this.nativeStore.remove(request, args as never);
  }

  private async publishMemoryCandidates(input: Record<string, unknown>, executionScope: Record<string, unknown>): Promise<unknown> {
    const taskId = executionScope.taskId as string | null | undefined;
    const projectId = executionScope.projectId as string | null | undefined;
    if (!taskId) throw new Error('Candidates require a server-bound engine task');
    await this.curationPolicy.assertDispatch(taskId, 'publish_memory_candidates');
    const candidates = Array.isArray(input.candidates) ? input.candidates : [];
    const learningSignals = Array.isArray(input.learningSignals) ? input.learningSignals : undefined;
    const learning = learningSignals ? await this.learning.publish(taskId, learningSignals) : undefined;
    const result = await this.candidates.publish(taskId, candidates);
    const dotAgentsFacts = await this.recordDotAgentsFacts(projectId, candidates);
    return { ...(result as object), ...(learning ? { learning } : {}), ...(dotAgentsFacts ? { dotAgentsFacts } : {}) };
  }

  /** Mirrors model candidates into the DotAgents fact log for the checkpointed consolidator. */
  private async recordDotAgentsFacts(projectId: string | null | undefined, candidates: unknown[]): Promise<{ written: number; error?: string } | null> {
    if (candidates.length === 0) return null;
    try {
      const project = projectId ? await this.dataSource.getRepository(ProjectEntity).findOneBy({ id: projectId as never }) : null;
      const roots = project ? await this.dotAgentsScope.rootsForProject(project) : [{ scope: 'user' as const, root: this.dotAgentsScope.userRoot() }];
      const userRoot = roots.find((root) => root.scope === 'user')?.root;
      const projectRoot = roots.find((root) => root.scope === 'project')?.root;
      const settings = await this.defaultUserSettings.execute().catch(() => null);
      const userName = settings?.localDisplayName ?? settings?.activeAccountName ?? null;
      let written = 0;
      for (const candidate of candidates as Array<{ knowledgeScope?: string; operation?: { type?: string }; kind?: string; title?: string; reason?: string }>) {
        const root = candidate.knowledgeScope === 'personal' ? (userRoot ?? projectRoot) : (projectRoot ?? userRoot);
        if (!root) continue;
        const operation = candidate.operation?.type ?? 'create';
        const text =
          'candidate:' + (candidate.kind ?? 'context') + ' ' + operation + ' :: ' + (candidate.title ?? 'untitled') + ' :: ' + (candidate.reason ?? '');
        await this.dotAgentsFiles.appendFact({ scopeRoot: root, text, userName: root === projectRoot ? userName : null });
        written += 1;
      }
      return { written };
    } catch (error) {
      return { written: 0, error: error instanceof Error ? error.message : String(error) };
    }
  }

  private async readCurationSources(taskId: string | null, offset?: number, textOffset?: number): Promise<unknown> {
    if (!this.curationSources) throw new Error('Curation source reader unavailable');
    return this.curationSources.read(taskId, offset, textOffset);
  }

  private async readPreviousChronicle(taskId: string | null, localDate: string, offset?: number): Promise<unknown> {
    if (!this.curationSources) throw new Error('Chronicle reader unavailable');
    return this.curationSources.readPreviousChronicle(taskId, localDate, offset);
  }

  private async publishChronicle(taskId: string | null, input: Record<string, unknown>): Promise<unknown> {
    if (!this.curationSources) throw new Error('Chronicle publisher unavailable');
    return this.curationSources.publish(taskId, input as never);
  }

  private async readReassessmentRecord(taskId: string | null, offset: number): Promise<unknown> {
    if (!taskId) throw new Error('Reassessment requires an active task');
    return this.reassessment.readRecord(taskId, offset);
  }

  private async publishReassessmentDecision(taskId: string | null, input: Record<string, unknown>): Promise<unknown> {
    if (!taskId) throw new Error('Reassessment requires an active task');
    const result = await this.reassessment.publishDecision(taskId, input as never);
    return { taskId: result.taskId, publishedAt: result.publishedAt };
  }

  private async compressionAction(projectId: string): Promise<HookActionEntity & { config: Extract<HookActionEntity['config'], { kind: 'transform' }> }> {
    const definitions = await this.dataSource.getRepository(HookDefinitionEntity).find({
      where: { ownerType: 'project', ownerId: projectId, event: 'context_compression_before' },
      relations: { actions: true },
      order: { order: 'ASC', id: 'ASC' },
    });
    const action = definitions
      .flatMap((definition) => definition.actions)
      .find((candidate) => candidate.kind === 'transform' && candidate.config.kind === 'transform' && candidate.config.transform.id === 'compression');
    if (!action || action.config.kind !== 'transform') throw new NotFoundException('HOOK_COMPRESSION_NOT_CONFIGURED');
    return action as HookActionEntity & { config: Extract<HookActionEntity['config'], { kind: 'transform' }> };
  }

  private executeTriggerPackTool(name: string, input: Record<string, unknown>, projectId: string | null): Promise<unknown> {
    if (!this.triggerPackLoader) throw new Error('TRIGGER_PACK_SERVICE_UNAVAILABLE');
    const loader = this.triggerPackLoader;
    const scope: 'project' | 'user' = input.scope === 'user' ? 'user' : 'project';
    const scopedProjectId = scope === 'project' ? projectId : null;
    const packSlug = String(input.packSlug ?? '');
    const triggerSlug = String(input.triggerSlug ?? '');

    switch (name) {
      case 'list_trigger_packs':
        return this.listTriggerPacksForTool(loader, projectId);
      case 'create_trigger_pack':
        return loader.createTriggerPack(buildCreateTriggerPackInput(input, scope, scopedProjectId, packSlug));
      case 'install_official_trigger_pack':
        return loader.installOfficialTriggerPack({ packSlug, scope, projectId: scopedProjectId });
      case 'save_pack_trigger':
        return loader.savePackTrigger(buildSavePackTriggerInput(input, scope, scopedProjectId, packSlug, triggerSlug));
      case 'toggle_pack_trigger':
        return loader.togglePackTrigger({ scope, projectId: scopedProjectId, packSlug, triggerSlug, active: Boolean(input.active) });
      case 'delete_trigger_pack':
        return loader.deleteTriggerPack({ scope, projectId: scopedProjectId, packSlug });
      default:
        throw new Error(`Unknown trigger pack tool: ${name}`);
    }
  }

  private async listTriggerPacksForTool(loader: DotAgentsTriggerPackLoaderService, projectId: string | null): Promise<unknown> {
    const [packs, official] = await Promise.all([loader.listTriggerPacks({ projectId }), loader.listOfficialTriggerPacks({ projectId })]);
    return { packs, official };
  }

  private async executeHookPackTool(name: string, input: Record<string, unknown>, projectId: string | null): Promise<unknown> {
    if (!this.dotAgentsHooks) throw new Error('HOOK_PACK_SERVICE_UNAVAILABLE');
    const resolveScope = (raw: unknown): 'project' | 'user' => (raw === 'user' ? 'user' : 'project');
    switch (name) {
      case 'list_hook_packs':
        return this.dotAgentsHooks.listPacks(projectId);
      case 'create_hook_pack': {
        const scope = resolveScope(input.scope);
        return this.dotAgentsHooks.createHookPack({
          scope,
          projectId: scope === 'project' ? projectId : null,
          packSlug: String(input.packSlug ?? ''),
          name: typeof input.name === 'string' ? input.name : undefined,
          description: typeof input.description === 'string' ? input.description : undefined,
        });
      }
      case 'save_hook_pack_source': {
        const scope = resolveScope(input.scope);
        return this.dotAgentsHooks.saveHookPackSource({
          scope,
          projectId: scope === 'project' ? projectId : null,
          packSlug: String(input.packSlug ?? ''),
          source: String(input.source ?? ''),
        });
      }
      case 'save_pack_hook': {
        const scope = resolveScope(input.scope);
        return this.dotAgentsHooks.savePackHookSource({
          scope,
          projectId: scope === 'project' ? projectId : null,
          packSlug: String(input.packSlug ?? ''),
          slug: String(input.slug ?? ''),
          source: String(input.source ?? ''),
        });
      }
      case 'toggle_pack_hook': {
        const scope = resolveScope(input.scope);
        return this.dotAgentsHooks.setPackHookEnabled({
          scope,
          projectId: scope === 'project' ? projectId : null,
          packSlug: String(input.packSlug ?? ''),
          slug: String(input.slug ?? ''),
          enabled: Boolean(input.enabled),
        });
      }
      case 'delete_pack_hook': {
        const scope = resolveScope(input.scope);
        await this.dotAgentsHooks.deletePackHook({
          scope,
          projectId: scope === 'project' ? projectId : null,
          packSlug: String(input.packSlug ?? ''),
          slug: String(input.slug ?? ''),
        });
        return { deleted: true, scope, packSlug: String(input.packSlug ?? ''), slug: String(input.slug ?? '') };
      }
      case 'link_global_hook_pack': {
        if (!projectId) throw new Error('Linking a global hook pack requires an active project');
        return this.dotAgentsHooks.linkGlobalHookPack({
          projectId,
          packSlug: String(input.packSlug ?? ''),
        });
      }
      case 'delete_hook_pack': {
        const scope = resolveScope(input.scope);
        await this.dotAgentsHooks.deleteHookPack({
          scope,
          projectId: scope === 'project' ? projectId : null,
          packSlug: String(input.packSlug ?? ''),
        });
        return { deleted: true, scope, packSlug: String(input.packSlug ?? '') };
      }
      case 'get_agent_hook_pack':
        return this.dotAgentsHooks.readAgentBindings({
          projectId,
          agentName: String(input.agentName ?? ''),
        });
      case 'set_agent_hook_pack':
        return this.dotAgentsHooks.writeAgentBindings({
          projectId,
          agentName: String(input.agentName ?? ''),
          ...(input.hookPack !== undefined ? { hookPack: input.hookPack === null ? null : String(input.hookPack) } : {}),
          ...(input.supportModel !== undefined ? { supportModel: input.supportModel === null ? null : String(input.supportModel) } : {}),
        });
      case 'import_memory': {
        const scope = resolveScope(input.scope);
        const project = projectId ? await this.dataSource.getRepository(ProjectEntity).findOneBy({ id: projectId as never }) : null;
        const workspaceRoot =
          typeof input.sourcePath === 'string' && input.sourcePath.trim()
            ? resolve(input.sourcePath.trim())
            : project?.localFolderPath?.trim()
              ? resolve(project.localFolderPath.trim())
              : process.cwd();
        const targetAgentsRoot =
          scope === 'user'
            ? this.dotAgentsScope.userRoot()
            : project?.harnessRepositoryPath?.trim()
              ? resolve(project.harnessRepositoryPath.trim())
              : join(workspaceRoot, '.agents');
        return importExternalMemories({ workspaceRoot, targetAgentsRoot });
      }
      default:
        throw new Error(`Unknown hook pack tool: ${name}`);
    }
  }

  private async executeHookTool(name: string, input: Record<string, unknown>, projectId: string): Promise<unknown> {
    if (!projectId) throw new Error('Hook operations require an active project');
    const settings = await this.defaultUserSettings.execute();
    const actor = settings.activeAccountId ?? settings.id;
    if (!actor) throw new Error('AUTHENTICATION_REQUIRED');
    switch (name) {
      case 'list_hooks': {
        const { owner } = HookOwnerInputSchema.parse(input);
        await this.assertHookOwner(owner, projectId);
        return this.hookConfiguration.list(actor, owner);
      }
      case 'validate_hook_draft':
      case 'create_hook': {
        const { draft } = HookMutationInputSchema.parse(input);
        await this.assertHookOwner(draft.owner, projectId);
        return name === 'create_hook' ? this.hookConfiguration.create(actor, draft) : this.hookConfiguration.validate(actor, draft);
      }
      case 'update_hook': {
        const value = HookMutationInputSchema.extend({ id: z.uuid(), expectedRevision: z.number().int().positive() }).parse(input);
        await this.assertHookOwner(value.draft.owner, projectId);
        await this.assertHookDefinition(actor, value.id, projectId);
        return this.hookConfiguration.update(actor, value.id, value.expectedRevision, value.draft);
      }
      case 'delete_hook': {
        const value = HookIdInputSchema.extend({ expectedRevision: z.number().int().positive() }).parse(input);
        await this.assertHookDefinition(actor, value.id, projectId);
        return this.hookConfiguration.delete(actor, value.id, value.expectedRevision);
      }
      case 'preview_effective_hooks':
      case 'simulate_hook_draft': {
        const schema = name === 'simulate_hook_draft' ? HookPreviewInputSchema.extend({ draft: HookMutationInputSchema.shape.draft }) : HookPreviewInputSchema;
        const value = schema.parse(input);
        if (value.owners.user !== actor) throw new Error('HOOK_OWNER_FORBIDDEN');
        if (value.owners.project !== projectId) throw new Error('HOOK_PROJECT_SCOPE_FORBIDDEN');
        if (value.draft) await this.assertHookOwner(value.draft.owner, projectId);
        if (value.replaceDefinitionId) await this.assertHookDefinition(actor, value.replaceDefinitionId, projectId);
        if (value.owners.agent !== '00000000-0000-0000-0000-000000000000') {
          await this.assertHookOwner({ type: 'agent', id: value.owners.agent }, projectId);
          await this.hookConfiguration.list(actor, { type: 'agent', id: value.owners.agent });
        }
        return this.hookConfiguration.preview(actor, value);
      }
      case 'inspect_hook_executions': {
        const value = HookExecutionInputSchema.parse(input);
        if (value.projectId !== projectId) throw new Error('HOOK_PROJECT_SCOPE_FORBIDDEN');
        return this.hookConfiguration.executions(actor, value.projectId, value.cursor, value.limit);
      }
      case 'hook_migration_diagnostics': {
        const { owner } = HookOwnerInputSchema.parse(input);
        await this.assertHookOwner(owner, projectId);
        return this.hookConfiguration.diagnostics(actor, owner);
      }
      default:
        throw new Error('Unknown hook tool: ' + name);
    }
  }

  private async assertHookOwner(owner: { type: 'user' | 'project' | 'agent'; id: string }, projectId: string): Promise<void> {
    if (owner.type === 'project' && owner.id === projectId) return;
    if (owner.type === 'agent') {
      const agent = await this.queryAgentById.execute(owner.id as never);
      if (agent?.scopeProjectId === projectId) return;
    }
    throw new Error('HOOK_PROJECT_SCOPE_FORBIDDEN');
  }

  private async assertHookDefinition(actor: string, id: string, projectId: string): Promise<void> {
    const definition = await this.hookConfiguration.readDefinition(actor, id);
    await this.assertHookOwner({ type: definition.ownerType, id: definition.ownerId }, projectId);
  }

  private async executeMemoryEngineTool(
    name: string,
    input: Record<string, unknown>,
    auth: { projectId: string | null; taskId: string | null; principal: string },
  ): Promise<unknown> {
    const resolved = {
      scopeType: input.scopeType,
      projectId: auth.projectId ?? undefined,
      taskId: auth.taskId ?? undefined,
      expectedPrincipal: auth.principal,
    } as never;
    const mutation = name === 'configure_chronicle_runtime' ? true : name === 'memory_engine_read' ? false : 'suggest';
    const target = await this.memoryEngineAccess.resolve(resolved, mutation as never);
    let result: unknown;
    switch (name) {
      case 'configure_chronicle_runtime':
        result = await this.historyCuration.configureChronicleRuntime({
          projectId: target.scope.type === MemoryStoreScopeType.PROJECT ? target.scope.id : undefined,
          modelId: (input.modelId as string | null | undefined) ?? null,
          expectedPrincipal: auth.principal,
        });
        break;
      case 'memory_engine_read':
        result = input.draftId ? await this.memoryEngines.readDraft(target, String(input.draftId)) : await this.memoryEngines.read(target);
        break;
      case 'memory_engine_create_draft':
        result = await this.memoryEngines.createDraft(target, {
          document: input.document as never,
          authorize: async () => {
            await this.memoryEngineAccess.resolve(resolved, 'suggest');
          },
        });
        break;
      case 'memory_engine_update_draft':
        result = await this.memoryEngines.updateDraft(target, {
          draftId: String(input.draftId),
          expectedRevision: Number(input.expectedRevision),
          document: input.document as never,
          authorize: async () => {
            await this.memoryEngineAccess.resolve(resolved, 'suggest');
          },
        });
        break;
      case 'memory_engine_evaluate':
        result = await this.memoryEngineEvolution.evaluate(target, String(input.draftId));
        break;
      case 'memory_engine_propose_activation':
        result = await this.memoryEngineEvolution.proposeActivation(target, String(input.draftId), {
          title: input.title as string | undefined,
          rationale: input.rationale as string | undefined,
          source: 'agent',
        });
        break;
      default:
        throw new Error('Unknown memory engine tool: ' + name);
    }
    await this.memoryEngineAccess.resolve(resolved, mutation as never);
    return result;
  }

  private userHooksCapability(): Record<string, unknown> {
    const hooks = () => this.userHooks();
    return {
      list: async () => (await hooks()).list(),
      diagnostics: async () => (await hooks()).diagnostics(),
      find: async (id: string) => (await hooks()).find(id),
      validate: async (draft: unknown) => (await hooks()).validate(draft),
      create: async (draft: unknown) => (await hooks()).create(draft),
      update: async (id: string, revision: number, draft: unknown) => (await hooks()).update(id, revision, draft),
      delete: async (id: string, revision: number) => (await hooks()).delete(id, revision),
    };
  }

  private async userHooks() {
    const settings = await this.defaultUserSettings.execute();
    const actor = settings.activeAccountId ?? settings.id;
    if (!actor) throw new Error('AUTHENTICATION_REQUIRED');
    const owner = { type: 'user' as const, id: actor };
    const hooks = this.hookConfiguration;
    return {
      actor,
      list: () => hooks.list(actor, owner),
      diagnostics: () => hooks.diagnostics(actor, owner),
      find: async (id: string) => (await hooks.list(actor, owner)).find((hook) => hook.id === id) ?? null,
      validate: (draft: unknown) => hooks.validate(actor, draft as never),
      create: (draft: unknown) => hooks.create(actor, draft as never),
      update: (id: string, revision: number, draft: unknown) => hooks.update(actor, id as never, revision, draft as never),
      delete: (id: string, revision: number) => hooks.delete(actor, id as never, revision),
    };
  }

  private listAgencyStepsSafely(agencyId: string) {
    const query = this.queryStepsByAgency;
    if (!query || typeof query.execute !== 'function') return Promise.resolve([]);
    return query.execute(agencyId).catch(() => []);
  }

  private async createScopedAgency(projectId: string | null, input: { name: string; description: string; outputPath?: string; scope?: 'project' | 'global' }) {
    const ownerProjectId = resolveLineOwnerProjectId(projectId, input.scope);
    const agency = await this.createAgency.execute({
      name: input.name,
      description: input.description,
      projectId: ownerProjectId as never,
      outputPath: input.outputPath || './output',
      outputFormat: OutputFormat.MD,
    });
    const steps = await this.listAgencyStepsSafely(agency.id);
    if (ownerProjectId === null) {
      await projectGlobalLineToDisk({ ...agency, projectId: null }, steps);
    }
    const lineScope: 'project' | 'global' = ownerProjectId === null ? 'global' : 'project';
    return {
      success: true,
      entity: 'line',
      action: 'created',
      id: agency.id,
      name: agency.name,
      scope: lineScope,
      completedStationId: findStepIdByKind(steps, isFinalStepKind),
      failedStationId: findStepIdByKind(steps, isFailStepKind),
    };
  }

  private async listScopedAgencies(projectId: string | null, scope?: string) {
    const normalizedScope = scope === 'project' || scope === 'global' || scope === 'all' ? scope : undefined;
    const format = (agency: AgencyEntity, lineScope: 'project' | 'global') => ({
      ...this.workspaceMappers.mapAgencySummary(agency),
      scope: lineScope,
      expectedVersion: agencyEvalVersion(agency),
    });

    if (projectId === null || normalizedScope === 'global') {
      return (await this.queryAgencies.execute()).filter((agency) => !agency.projectId).map((agency) => format(agency, 'global'));
    }

    const projectEntries = (await this.queryAgencies.execute(projectId as never)).map((agency) => format(agency, 'project'));
    if (normalizedScope === 'project') {
      return projectEntries;
    }

    const seenIds = new Set(projectEntries.map((entry) => entry.id));
    const globalEntries = (await this.queryAgencies.execute())
      .filter((agency) => !agency.projectId && !seenIds.has(agency.id))
      .map((agency) => format(agency, 'global'));
    return [...projectEntries, ...globalEntries];
  }

  private async queryAgencyByIdOrNull(id: string): Promise<AgencyEntity | null> {
    if (typeof this.queryAgency?.execute !== 'function') return null;
    try {
      return (await this.queryAgency.execute(id as never)) ?? null;
    } catch (error) {
      if (isNotFoundError(error)) return null;
      throw error;
    }
  }

  private async requireAgencyById(id: string): Promise<AgencyEntity> {
    const found = await this.queryAgencyByIdOrNull(id);
    if (!found) throw new NotFoundException(`Line "${id}" not found`);
    return found;
  }

  private async hydrateAgency(agency: AgencyEntity): Promise<AgencyEntity> {
    const detailed = await this.queryAgencyByIdOrNull(agency.id);
    return detailed ?? agency;
  }

  private async loadScopedAgencyCandidates(projectId: string | null): Promise<{ projectAgencies: AgencyEntity[]; globalAgencies: AgencyEntity[] }> {
    const projectAgencies = projectId ? await this.queryAgencies.execute(projectId as never) : [];
    const globalAgencies = (await this.queryAgencies.execute()).filter((agency) => !agency.projectId);
    return { projectAgencies, globalAgencies };
  }

  private async findNamedAgency(projectId: string | null, trimmed: string): Promise<AgencyEntity> {
    if (typeof this.queryAgencies?.execute !== 'function') {
      return this.requireAgencyById(trimmed);
    }
    const { projectAgencies, globalAgencies } = await this.loadScopedAgencyCandidates(projectId);
    const matched = matchAgencyByIdentifier(projectAgencies, trimmed) ?? matchAgencyByIdentifier(globalAgencies, trimmed);
    if (matched) return this.hydrateAgency(matched);
    const direct = await this.queryAgencyByIdOrNull(trimmed);
    if (direct) return direct;
    throw new NotFoundException(formatLineNotFoundMessage(trimmed, projectId, [...projectAgencies, ...globalAgencies]));
  }

  private resolveAgencyByIdentifier(projectId: string | null, rawIdentifier: string): Promise<AgencyEntity> {
    const trimmed = rawIdentifier.trim();
    if (!trimmed) return Promise.reject(new NotFoundException('Line not found'));
    if (LINE_UUID_PATTERN.test(trimmed)) return this.requireAgencyById(trimmed);
    return this.findNamedAgency(projectId, trimmed);
  }

  private async resolveProjectLinkAgencyId(projectId: string, agencyId: string): Promise<string> {
    const trimmed = agencyId.trim();
    if (!trimmed || LINE_UUID_PATTERN.test(trimmed) || typeof this.queryAgencies?.execute !== 'function') return trimmed;
    return (await this.scopedAgency(projectId, trimmed, { allowGlobalRead: true })).id;
  }

  private async resolveOptionalSubAgencyId(input: Record<string, unknown>, projectId: string | null): Promise<void> {
    if (typeof input.subAgencyId !== 'string') return;
    const trimmed = input.subAgencyId.trim();
    if (!trimmed || LINE_UUID_PATTERN.test(trimmed)) return;
    const subAgency = await this.scopedAgency(projectId, trimmed, { allowGlobalRead: true });
    input.subAgencyId = subAgency.id;
  }

  private async scopedAgency(projectId: string | null, id: string, options: { allowGlobalRead?: boolean } = {}): Promise<AgencyEntity> {
    const agency = await this.resolveAgencyByIdentifier(projectId, id);
    if (projectId === null) {
      if (agency.projectId != null) throw new Error('Line belongs to a project and cannot be accessed outside that project');
      return agency;
    }
    if (agency.projectId === projectId) return agency;
    if (options.allowGlobalRead && agency.projectId == null) return agency;
    throw new Error('Line does not belong to the active project');
  }

  private async syncGlobalLineOnDisk(agency: AgencyEntity): Promise<void> {
    if (agency.projectId != null) return;
    const refreshed = typeof this.queryAgency?.execute === 'function' ? await this.queryAgency.execute(agency.id as never).catch(() => null) : null;
    const target = refreshed ? { ...agency, ...refreshed, projectId: null } : { ...agency, projectId: null };
    const steps =
      typeof this.queryStepsByAgency?.execute === 'function'
        ? await this.queryStepsByAgency.execute(target.id).catch(() => target.steps ?? [])
        : (target.steps ?? []);
    await projectGlobalLineToDisk(target, steps);
  }

  private lineWorkflowDeps(): LineWorkflowDeps {
    return {
      queryAgencies: this.queryAgencies,
      createAgency: this.createAgency,
      updateAgency: this.updateAgency,
      deleteAgency: this.deleteAgency,
      queryStepsByAgency: this.queryStepsByAgency,
      queryStep: this.queryStep,
      createStep: this.createStep,
      updateStep: this.updateStep,
      queryAgents: this.queryAgents,
      queryAgentById: this.queryAgentById,
      ensureAgent: (spec, targetProjectId, callerAgentId) => this.agentCapability.ensureAgent(spec, targetProjectId, callerAgentId),
      syncGlobalLine: (agency) => this.syncGlobalLineOnDisk(agency),
    };
  }

  private userSettingsCapability(): Record<string, unknown> {
    return {
      get: async () => {
        const settings = await this.defaultUserSettings.execute();
        const config = await this.userConfigFile?.read().catch(() => null);
        return {
          localDisplayName: settings.localDisplayName ?? null,
          interfaceLanguage: settings.interfaceLanguage,
          fileViewPreset: settings.fileViewPreset,
          defaultTemperature: settings.defaultTemperature,
          defaultTimeout: settings.defaultTimeout,
          chatTitleEnabled: settings.chatTitleEnabled,
          taskTitleEnabled: settings.taskTitleEnabled,
          resumeInterruptedTasks: settings.resumeInterruptedTasks,
          contextWindowCapTokens: settings.contextWindowCapTokens ?? null,
          transcriptionModelId: settings.transcriptionModelId ?? null,
          transcriptionLanguage: settings.transcriptionLanguage ?? null,
          embeddingModelId: settings.embeddingModelId ?? null,
          onboardingCompleted: settings.onboardingCompleted,
          tiers: config?.tiers ?? {},
        };
      },
      update: async (patch: Record<string, unknown>) => {
        if (!this.updateUserSettings) throw new Error('USER_SETTINGS_UPDATE_UNAVAILABLE');
        const settings = await this.defaultUserSettings.execute();
        const allowed: Record<string, unknown> = { id: settings.id };
        if (typeof patch.localDisplayName === 'string' || patch.localDisplayName === null) {
          allowed.localDisplayName = typeof patch.localDisplayName === 'string' ? patch.localDisplayName.trim().slice(0, 80) || null : null;
        }
        if (typeof patch.interfaceLanguage === 'string' && ['en', 'pt', 'es'].includes(patch.interfaceLanguage)) {
          allowed.interfaceLanguage = patch.interfaceLanguage;
        }
        if (typeof patch.fileViewPreset === 'string' && ['finder', 'code', 'all', 'docs', 'media'].includes(patch.fileViewPreset)) {
          allowed.fileViewPreset = patch.fileViewPreset;
        }
        if (typeof patch.defaultTemperature === 'number' && Number.isFinite(patch.defaultTemperature)) {
          allowed.defaultTemperature = Math.max(0, Math.min(2, patch.defaultTemperature));
        }
        if (typeof patch.defaultTimeout === 'number' && Number.isFinite(patch.defaultTimeout)) {
          allowed.defaultTimeout = Math.max(5_000, Math.min(600_000, Math.round(patch.defaultTimeout)));
        }
        if (typeof patch.chatTitleEnabled === 'boolean') allowed.chatTitleEnabled = patch.chatTitleEnabled;
        if (typeof patch.taskTitleEnabled === 'boolean') allowed.taskTitleEnabled = patch.taskTitleEnabled;
        if (typeof patch.resumeInterruptedTasks === 'boolean') allowed.resumeInterruptedTasks = patch.resumeInterruptedTasks;
        if (patch.contextWindowCapTokens === null || (typeof patch.contextWindowCapTokens === 'number' && Number.isFinite(patch.contextWindowCapTokens))) {
          allowed.contextWindowCapTokens = patch.contextWindowCapTokens === null ? null : Math.max(4_096, Math.round(patch.contextWindowCapTokens));
        }
        if (typeof patch.transcriptionModelId === 'string' || patch.transcriptionModelId === null) {
          allowed.transcriptionModelId = patch.transcriptionModelId;
        }
        if (typeof patch.transcriptionLanguage === 'string' || patch.transcriptionLanguage === null) {
          allowed.transcriptionLanguage = patch.transcriptionLanguage;
        }
        if (typeof patch.embeddingModelId === 'string' || patch.embeddingModelId === null) {
          allowed.embeddingModelId = patch.embeddingModelId;
        }
        if (typeof patch.onboardingCompleted === 'boolean') allowed.onboardingCompleted = patch.onboardingCompleted;

        const updated = await this.updateUserSettings.execute(allowed as never);
        return {
          updated: Boolean(updated),
          localDisplayName: updated?.localDisplayName ?? null,
          interfaceLanguage: updated?.interfaceLanguage ?? settings.interfaceLanguage,
          fileViewPreset: updated?.fileViewPreset ?? settings.fileViewPreset,
          defaultTemperature: updated?.defaultTemperature ?? settings.defaultTemperature,
          defaultTimeout: updated?.defaultTimeout ?? settings.defaultTimeout,
          chatTitleEnabled: updated?.chatTitleEnabled ?? settings.chatTitleEnabled,
          taskTitleEnabled: updated?.taskTitleEnabled ?? settings.taskTitleEnabled,
          resumeInterruptedTasks: updated?.resumeInterruptedTasks ?? settings.resumeInterruptedTasks,
          contextWindowCapTokens: updated?.contextWindowCapTokens ?? null,
          transcriptionModelId: updated?.transcriptionModelId ?? null,
          transcriptionLanguage: updated?.transcriptionLanguage ?? null,
          embeddingModelId: updated?.embeddingModelId ?? null,
          onboardingCompleted: updated?.onboardingCompleted ?? settings.onboardingCompleted,
        };
      },
      setupStatus: async () => {
        const [settings, providers, models, acpProviders, projects, agents, config] = await Promise.all([
          this.defaultUserSettings.execute(),
          this.queryProviders.execute().catch(() => []),
          this.queryModels.execute().catch(() => []),
          this.queryAcpProviders.execute().catch(() => []),
          this.queryProjects.execute().catch(() => []),
          this.queryAgents.execute().catch(() => []),
          this.userConfigFile?.read().catch(() => null) ?? Promise.resolve(null),
        ]);
        const globalLilkagent = agents.find((candidate) => candidate.name.toLowerCase() === LILKAGENT_NAME.toLowerCase() && !candidate.scopeProjectId);
        const configuredProviders = providers
          .filter((provider) => !provider.configurationRequired)
          .map((provider) => ({ id: provider.id, name: provider.name }));
        const unconfiguredProviders = providers
          .filter((provider) => provider.configurationRequired)
          .map((provider) => ({ id: provider.id, name: provider.name }));
        return {
          settings: {
            interfaceLanguage: settings.interfaceLanguage,
            localDisplayName: settings.localDisplayName ?? null,
            fileViewPreset: settings.fileViewPreset,
            contextWindowCapTokens: settings.contextWindowCapTokens ?? null,
            transcriptionModelId: settings.transcriptionModelId ?? null,
            embeddingModelId: settings.embeddingModelId ?? null,
            chatTitleEnabled: settings.chatTitleEnabled,
            resumeInterruptedTasks: settings.resumeInterruptedTasks,
          },
          tiers: config?.tiers ?? {},
          providers: {
            configuredCount: configuredProviders.length,
            configured: configuredProviders,
            unconfiguredCount: unconfiguredProviders.length,
          },
          models: {
            total: models.length,
            generative: models.filter((model) => !model.interactionKind || model.interactionKind === 'generative').length,
            transcription: models.filter((model) => model.interactionKind === 'transcription').length,
            embedding: models.filter((model) => model.interactionKind === 'embedding').length,
          },
          acpProviders: acpProviders.map((provider) => ({ id: provider.id, name: provider.name, command: provider.command })),
          projectsCount: projects.length,
          globalLilkagent: globalLilkagent
            ? {
                id: globalLilkagent.id,
                name: globalLilkagent.name,
                hasModel: Boolean(globalLilkagent.model?.id || globalLilkagent.executionSequence?.length),
                modelId: globalLilkagent.model?.id ?? null,
                executionSequenceCount: globalLilkagent.executionSequence?.length ?? 0,
                skillCount: (globalLilkagent.toolCallPermissions ?? []).filter((permission) => permission.kind === ToolCallPermissionKind.SKILL).length,
                toolCount: (globalLilkagent.toolCallPermissions ?? []).filter((permission) => permission.kind === ToolCallPermissionKind.TOOL).length,
              }
            : null,
        };
      },
    };
  }

  private async delegateToProject(projectId: string, request: string, title?: string): Promise<unknown> {
    const project = await this.projects.findOneBy({ id: projectId as never });
    if (!project) throw new Error('PROJECT_NOT_FOUND');
    const agents = await this.queryAgents.execute();
    const projectAgents = agents.filter((candidate) => candidate.scopeProjectId === projectId);
    const preferredLinkedId = project.linkedAgentIds?.[0] ?? null;
    const agent =
      projectAgents.find((candidate) => candidate.name.toLowerCase() === LILKAGENT_NAME.toLowerCase()) ??
      (preferredLinkedId ? projectAgents.find((candidate) => candidate.id === preferredLinkedId) : undefined) ??
      projectAgents[0] ??
      agents.find((candidate) => candidate.name.toLowerCase() === LILKAGENT_NAME.toLowerCase() && !candidate.scopeProjectId);
    const trimmedRequest = request.trim();
    const draft = this.conversations.create({
      title: (title ?? trimmedRequest).trim().slice(0, 200),
      kind: ConversationKind.AGENT,
      surface: ConversationSurface.CHAT,
      projectId,
      targetId: agent?.id ?? null,
      targetName: agent?.name ?? null,
    } as never) as unknown as ConversationEntity;
    const conversation = await this.conversations.save(draft);
    if (trimmedRequest && this.dataSource?.isInitialized) {
      const messageRepo = this.dataSource.getRepository(MessageEntity);
      await messageRepo
        .save(
          messageRepo.create({
            conversationId: conversation.id,
            role: MessageRole.USER,
            content: trimmedRequest,
            input: trimmedRequest,
          }),
        )
        .catch(() => undefined);
    }
    return {
      __lilka_render: 'delegation',
      projectId,
      projectName: project.name,
      conversationId: conversation.id,
      targetAgentId: agent?.id ?? null,
      targetAgentName: agent?.name ?? null,
      request: trimmedRequest.slice(0, 500),
      status: 'created',
    };
  }

  private normalizeStationInput(input: Record<string, unknown>): Record<string, unknown> {
    const normalized: Record<string, unknown> = { ...input };
    const aliasPairs: ReadonlyArray<[alias: string, canonical: string]> = [
      ['lineId', 'agencyId'],
      ['lineName', 'agencyId'],
      ['subLineId', 'subAgencyId'],
      ['stationId', 'stepId'],
      ['parentStationId', 'parentStepId'],
      ['stationKind', 'stepKind'],
      ['allowedNextStationIds', 'allowedNextStepIds'],
      ['returnStationId', 'returnStepId'],
      ['reworkStationId', 'returnStepId'],
    ];
    for (const [alias, canonical] of aliasPairs) {
      if (Object.hasOwn(normalized, alias)) {
        if (normalized[canonical] === undefined) {
          normalized[canonical] = normalized[alias];
        }
        delete normalized[alias];
      }
    }
    return normalized;
  }

  private async executeStep(name: string, rawInput: Record<string, unknown>, projectId: string | null): Promise<unknown> {
    const input = this.normalizeStationInput(rawInput);
    const isReadOnlyStepOp = name === 'list_stations' || name === 'list_steps';
    const owningAgency = await this.assertStepOwnership(input, projectId, { allowGlobalRead: isReadOnlyStepOp });
    if (owningAgency && typeof input.agencyId === 'string') {
      input.agencyId = owningAgency.id;
    }
    await this.resolveOptionalSubAgencyId(input, projectId);
    let publicInput = Object.fromEntries(Object.entries(input).filter(([key]) => !key.startsWith('__active')));
    const action = STEP_ACTION_ALIASES.get(name);
    if (action === 'update_station') publicInput = UpdateStepSchema.parse(publicInput);
    if (action === 'create_station') publicInput = CreateStepSchema.parse(publicInput);
    if (action === 'create_parallel_station') input.parallelTasks = UpdateStepSchema.shape.parallelTasks.parse(input.parallelTasks);

    const result = await this.dispatchStepAction(name, input, publicInput);
    if (!isReadOnlyStepOp && owningAgency && owningAgency.projectId == null) {
      await this.syncGlobalLineOnDisk(owningAgency);
    }
    return result;
  }

  private async listAgencyStations(agencyId: string): Promise<unknown> {
    const steps = await this.queryStepsByAgency.execute(agencyId);
    return steps.map((step) => {
      const summary = this.workspaceMappers.mapStepSummary(step);
      return {
        ...summary,
        subLineId: summary.subAgencyId ?? null,
        subLineName: summary.subAgencyName ?? null,
      };
    });
  }

  private async createStationRecord(input: Record<string, unknown>, publicInput: Record<string, unknown>): Promise<unknown> {
    const step = await this.createStep.execute(publicInput as never);
    return {
      success: true,
      entity: 'step',
      action: 'created',
      id: step.id,
      name: step.name,
      stationConfig: step.stationConfig ?? null,
      navigateTo: { panel: 'AGENCY_DETAIL', agencyId: input.agencyId },
    };
  }

  private async updateStationRecord(payload: Record<string, unknown>): Promise<unknown> {
    const step = await this.updateStep.execute(payload as never);
    return { success: true, entity: 'step', action: 'updated', id: step?.id, name: step?.name, stationConfig: step?.stationConfig ?? null };
  }

  private async deleteStationRecord(stepId: unknown): Promise<unknown> {
    const id = String(stepId);
    const step = await this.queryStep.execute(id);
    await this.deleteStep.execute(id);
    return { success: true, entity: 'step', action: 'deleted', id: stepId, name: step?.name };
  }

  private dispatchStepAction(name: string, input: Record<string, unknown>, publicInput: Record<string, unknown>): Promise<unknown> {
    const action = STEP_ACTION_ALIASES.get(name);
    if (!action) return Promise.reject(new Error('Unknown station tool: ' + name));
    const handlers: Record<CanonicalStepAction, () => Promise<unknown>> = {
      list_stations: () => this.listAgencyStations(String(input.agencyId)),
      create_station: () => this.createStationRecord(input, publicInput),
      create_parallel_station: () => this.createParallelStep(input),
      add_parallel_station: () => this.addParallelBranch(input),
      set_station_sub_line: () => this.updateStationRecord({ id: String(input.stepId), subAgencyId: String(input.subAgencyId) }),
      update_station: () => this.updateStationRecord(publicInput),
      delete_station: () => this.deleteStationRecord(input.id),
    };
    return handlers[action]();
  }

  private async resolveOwnerStep(stepId: string | null) {
    if (!stepId) return null;
    const ownerStep = await this.queryStep.execute(stepId as never);
    if (!ownerStep) throw new Error('Station not found');
    return ownerStep;
  }

  private async resolveStepOwningAgency(input: Record<string, unknown>, projectId: string | null): Promise<AgencyEntity | null> {
    const ownerStep = await this.resolveOwnerStep(extractStationId(input));
    if (ownerStep?.agency) return ownerStep.agency;
    const agencyId = resolveStepAgencyId(ownerStep, input);
    if (!agencyId) return null;
    return this.resolveAgencyByIdentifier(projectId, String(agencyId));
  }

  private async assertStepOwnership(
    input: Record<string, unknown>,
    projectId: string | null,
    options: { allowGlobalRead?: boolean } = {},
  ): Promise<AgencyEntity | null> {
    const agency = await this.resolveStepOwningAgency(input, projectId);
    if (projectId === null) return assertGlobalLineAccess(agency);
    return assertProjectLineAccess(agency, projectId, Boolean(options.allowGlobalRead));
  }

  private async validateOneParallelBranchAgent(
    task: { name: string; agentId: string },
    agencyProjectId: string | null | undefined,
    checkedAgentIds: Set<string>,
  ): Promise<void> {
    if (!task.agentId || typeof task.agentId !== 'string') {
      throw new Error(`Parallel branch "${task.name || 'unnamed'}" requires a valid agentId.`);
    }
    if (checkedAgentIds.has(task.agentId)) return;
    checkedAgentIds.add(task.agentId);
    const agent = await this.queryAgentById.execute(task.agentId as never);
    if (agent?.scopeProjectId && agencyProjectId && agent.scopeProjectId !== agencyProjectId) {
      throw new Error(`Agent "${task.agentId}" must belong to the same project as the owning line or be global`);
    }
  }

  private async validateParallelBranchAgents(
    tasks: Array<{ name: string; description: string; agentId: string }>,
    agencyProjectId: string | null | undefined,
  ): Promise<void> {
    const checkedAgentIds = new Set<string>();
    for (const task of tasks) {
      await this.validateOneParallelBranchAgent(task, agencyProjectId, checkedAgentIds);
    }
  }

  private async createParallelStep(input: Record<string, unknown>): Promise<unknown> {
    const tasks = (input.parallelTasks as UpdateStepInput['parallelTasks']) ?? [];
    if (tasks.length < 2) throw new Error('A parallel station needs at least two branches.');
    const agencyId = String(input.agencyId);
    const agency = await this.queryAgency.execute(agencyId as never);
    await this.validateParallelBranchAgents(tasks, agency?.projectId);

    const parent = await this.createStep.execute(parallelStationInput(agencyId, input));
    try {
      await this.updateStep.execute({ id: parent.id, parallelTasks: tasks } as never);
    } catch (error) {
      await this.deleteStep.execute(parent.id).catch(() => undefined);
      throw error;
    }
    const reloaded = await this.queryStep.execute(parent.id);
    const parallelChildIds = (reloaded?.parallelChildren ?? []).map((child) => child.id);
    return {
      success: true,
      entity: 'step',
      action: 'created',
      id: parent.id,
      name: parent.name,
      stationConfig: parent.stationConfig ?? null,
      parallelChildIds,
      navigateTo: { panel: 'AGENCY_DETAIL', agencyId: input.agencyId },
    };
  }

  private async addParallelBranch(input: Record<string, unknown>): Promise<unknown> {
    const agentId = typeof input.agentId === 'string' ? input.agentId : undefined;
    const subAgencyId = typeof input.subAgencyId === 'string' ? input.subAgencyId : undefined;
    if (!agentId && !subAgencyId) throw new Error('Provide agentId or subLineId for the parallel branch.');
    if (agentId && subAgencyId) throw new Error('A parallel branch can use either agentId or subLineId, not both.');
    const step = await this.createStep.execute({
      agencyId: String(input.agencyId),
      name: String(input.name),
      parentId: String(input.parentStepId),
      agentId,
      subAgencyId,
      stationConfig: CreateStepSchema.shape.stationConfig.parse(input.stationConfig),
      description: typeof input.description === 'string' ? input.description : undefined,
    });
    return {
      success: true,
      entity: 'step',
      action: 'created',
      id: step.id,
      name: step.name,
      parentId: input.parentStepId,
      stationConfig: step.stationConfig ?? null,
      navigateTo: { panel: 'AGENCY_DETAIL', agencyId: input.agencyId },
    };
  }
}

function optionalTextField(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function nullableTextField(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function buildCreateTriggerPackInput(input: Record<string, unknown>, scope: 'project' | 'user', projectId: string | null, packSlug: string) {
  return {
    scope,
    projectId,
    packSlug,
    name: optionalTextField(input.name),
    description: optionalTextField(input.description),
    tags: Array.isArray(input.tags) ? input.tags.filter((tag): tag is string => typeof tag === 'string') : undefined,
  };
}

function buildSavePackTriggerInput(input: Record<string, unknown>, scope: 'project' | 'user', projectId: string | null, packSlug: string, triggerSlug: string) {
  return {
    scope,
    projectId,
    packSlug,
    triggerSlug,
    name: optionalTextField(input.name),
    description: optionalTextField(input.description),
    type: input.type as never,
    active: typeof input.active === 'boolean' ? input.active : true,
    targetKind: (input.targetKind as never) ?? 'eval',
    evalAction: (input.evalAction as never) ?? null,
    evalSuiteSlug: nullableTextField(input.evalSuiteSlug),
    evalOptions: input.evalOptions && typeof input.evalOptions === 'object' ? (input.evalOptions as never) : null,
    folderPath: nullableTextField(input.folderPath),
    filePattern: nullableTextField(input.filePattern),
    cronExpression: nullableTextField(input.cronExpression),
    timezone: nullableTextField(input.timezone),
    idleDuration: nullableTextField(input.idleDuration),
    body: optionalTextField(input.body),
  };
}
