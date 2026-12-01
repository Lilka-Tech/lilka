import { z } from 'zod';
import { ProjectSyncStatus } from '@/server/shared/enums/project/project-sync-status.enum';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { GitWorkspaceKind } from '@/server/shared/helpers/git-workspace.helper';
import { ProjectSystemOneSettingsSchema } from '@/server/shared/hooks/project-system-one-settings.schema';
import { HarnessEventV1Schema, HarnessReconciliationResultSchema } from '@/server/shared/schemas/harness-git.schema';
import { ProjectGitOriginSchema, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

export const CreateProjectSchema = z.object({
  name: z.string().min(1).max(100),
  emoji: z.string().max(10).optional(),
  description: z.string().max(500).optional(),
  localFolderPath: z.string().nullable().optional(),
  harnessRepositoryPath: z.string().nullable().optional(),
  recordingsTtlDays: z.number().int().min(1).nullable().optional(),
});

export const UpdateProjectSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).max(100).optional(),
  emoji: z.string().max(10).nullable().optional(),
  description: z.string().max(500).nullable().optional(),
  localFolderPath: z.string().nullable().optional(),
  harnessRepositoryPath: z.string().nullable().optional(),
  recordingsTtlDays: z.number().int().min(1).nullable().optional(),
  systemOneSettings: ProjectSystemOneSettingsSchema.optional(),
  subprojects: z.array(z.object({ name: z.string(), relativePath: z.string() })).optional(),
});

export const TestProjectSystemOneConnectionSchema = z.object({
  projectId: z.uuid(),
  settings: ProjectSystemOneSettingsSchema.optional(),
});

export const ProjectSystemOneConnectionResultSchema = z.object({
  ok: z.boolean(),
  message: z.string().optional(),
});

export const LinkAgencySchema = z.object({
  projectId: z.uuid(),
  agencyId: z.uuid(),
});

export const LinkAgentSchema = z.object({
  projectId: z.uuid(),
  agentId: z.uuid(),
});

export const AddConversationSchema = z.object({
  projectId: z.uuid(),
  conversationId: z.uuid(),
});

export const RemoveConversationSchema = AddConversationSchema;
export const QueryProjectByIdInput = z.object({ id: z.uuid() });
export const MutationDeleteProjectInput = z.object({ id: z.uuid() });

export const MutationCreateProjectInput = CreateProjectSchema;
export const MutationUpdateProjectInput = UpdateProjectSchema;
export const MutationLinkAgencyInput = LinkAgencySchema;
export const MutationUnlinkAgencyInput = LinkAgencySchema;
export const MutationLinkAgentInput = LinkAgentSchema;
export const MutationUnlinkAgentInput = LinkAgentSchema;
export const MutationAddConversationInput = AddConversationSchema;
export const MutationRemoveConversationInput = RemoveConversationSchema;

export const ProjectListItemResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  emoji: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  localFolderPath: z.string().nullable().optional(),
  workspaceKind: z.enum(GitWorkspaceKind),
  gitRepositories: z.string().array(),
  harnessRepositoryPath: z.string().nullable().optional(),
  orphanedHarnessPath: z.string().nullable().optional(),
  harnessAdoptionStatus: z.enum(['not_checked', 'initializing', 'absent', 'invalid', 'pending_review', 'adopted', 'declined']),
  harnessSharingEnabled: z.boolean(),
  harnessDiscovery: z
    .object({
      status: z.enum(['absent', 'invalid', 'pending_review', 'adopted', 'declined']),
      harnessPath: z.string(),
      manifestVersion: z.number().int().nullable(),
      originId: z.string().nullable(),
      resourceCounts: z.record(z.string(), z.number().int().nonnegative()),
      eventCount: z.number().int().nonnegative(),
      diagnostics: z.array(z.string()),
    })
    .nullable()
    .optional(),
  recordingsTtlDays: z.number().int().nullable().optional(),
  systemOneSettings: ProjectSystemOneSettingsSchema.nullable().optional(),
  /** Null for local-only projects. Remote projects retain their authoritative owner. */
  ownerId: z.string().nullable(),
  remoteId: z.string().nullable(),
  gitOrigins: z.array(ProjectGitOriginSchema).default([]),
  linkedAgentIds: z.string().array(),
  linkedAgencyIds: z.string().array(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const ProjectDetailResponseSchema = ProjectListItemResponseSchema.extend({
  conversationIds: z.string().array(),
  subprojects: z.array(z.object({ name: z.string(), relativePath: z.string() })).optional(),
});

export const ProjectListResponseSchema = ProjectListItemResponseSchema.array();
export const DeleteProjectResponseSchema = z.object({ success: z.boolean() });

export const SaveRemoteProjectSchema = z.object({
  id: z.string(),
  name: z.string(),
  emoji: z.string().nullable(),
  description: z.string().nullable(),
  visibility: z.enum(ProjectVisibility),
  ownerId: z.string(),
  inviteCode: z.string().nullable().optional(),
  version: z.number(),
});
export const SaveRemoteProjectsInputSchema = z.array(SaveRemoteProjectSchema);

export const BuildProjectSnapshotInputSchema = z.object({ projectId: z.uuid() });
export const AcpBindingSelectionSchema = z.record(z.string().startsWith('acp-provider:').max(512), z.uuid());
export const ApplyProjectSnapshotInputSchema = z.object({
  projectId: z.uuid(),
  snapshot: ProjectSnapshotSchema,
  acpBindings: AcpBindingSelectionSchema.optional(),
});
export const GetProjectSyncStateInputSchema = z.object({ projectId: z.uuid() });
export const LinkProjectToRemoteInputSchema = z.object({
  projectId: z.uuid(),
  remoteId: z.string().min(1),
  remoteVersion: z.number().int().nonnegative().optional(),
});
export const ImportRemoteProjectSchema = SaveRemoteProjectSchema.extend({
  snapshot: ProjectSnapshotSchema.optional(),
});
export const ImportRemoteProjectsInputSchema = z.array(ImportRemoteProjectSchema);

export const ProjectSyncStateResponseSchema = z.object({
  projectId: z.string(),
  remoteId: z.string().nullable(),
  remoteVersion: z.number(),
  syncEnabled: z.boolean(),
  lastSyncedAt: z.string().nullable(),
  lastSyncStatus: z.enum(ProjectSyncStatus),
  lastSyncError: z.string().nullable(),
  pendingSyncPush: z.boolean(),
});

export const SyncProjectGitOriginsInputSchema = z.object({ projectId: z.uuid() });
export const UpdateProjectGitOriginsInputSchema = z.object({
  projectId: z.uuid(),
  add: z
    .array(
      z.object({
        name: z.string().min(1).max(200),
        remoteUrl: z.string().min(1).max(2048),
        defaultBranch: z.string().max(256).nullable().optional(),
      }),
    )
    .optional(),
  removeRefs: z.array(z.string().min(1)).optional(),
});
export const CloneProjectGitOriginsInputSchema = z.object({
  projectId: z.uuid(),
  parentPath: z.string().min(1),
  originRefs: z.array(z.string().min(1)).optional(),
  setWorkspace: z.boolean().optional(),
});
export const CloneProjectGitOriginsResultSchema = z.object({
  cloned: z.array(
    z.object({
      ref: z.string(),
      path: z.string(),
      name: z.string(),
    }),
  ),
  errors: z.array(
    z.object({
      ref: z.string(),
      name: z.string(),
      message: z.string(),
    }),
  ),
  localFolderPath: z.string().nullable(),
});
export const ProjectGitOriginsResponseSchema = z.array(ProjectGitOriginSchema);

export const HarnessGitStateSchema = z.enum(['unconfigured', 'valid', 'dirty', 'conflicted', 'incompatible', 'pending-review', 'error']);
export const HarnessStatusResponseSchema = z.object({
  state: HarnessGitStateSchema,
  configured: z.boolean(),
  repositoryMode: z.enum(['project', 'dedicated', 'none']),
  harnessMode: z.enum(['project', 'dedicated']).nullable(),
  harnessPath: z.string(),
  repositoryPath: z.string().nullable(),
  changedPaths: z.array(z.string()),
  error: z.string().nullable(),
  provenanceMismatch: z.boolean(),
  originReview: z
    .object({ originId: z.string().nullable(), name: z.string(), digest: z.string().regex(/^[a-f0-9]{64}$/), trusted: z.boolean() })
    .nullable()
    .optional(),
  manifestVersion: z.number().int().positive().optional(),
  resourceCounts: z.record(z.string(), z.number().int().nonnegative()).optional(),
  reconciliation: HarnessReconciliationResultSchema.nullable(),
  portable: z
    .object({
      migrationState: z.enum(['not-required', 'required', 'incomplete', 'migrated']),
      root: z.string(),
      sync: z
        .object({
          enabled: z.boolean(),
          mode: z.enum(['workspace', 'dedicated']),
          root: z.string(),
          migrationState: z.enum(['not-required', 'required', 'incomplete', 'migrated']),
          lastReconciledAt: z.string().nullable(),
          pendingLocalChanges: z.number().int().nonnegative(),
          pendingFilesystemChanges: z.number().int().nonnegative(),
          conflicts: z.number().int().nonnegative(),
          error: z.string().nullable(),
        })
        .optional(),
    })
    .optional(),
});
export const InitializeHarnessInputSchema = z.object({ projectId: z.uuid() });
export const PortableMigrationPreviewSchema = z.object({
  mode: z.enum(['workspace', 'dedicated']),
  sourceRoot: z.string(),
  destinationRoot: z.string(),
  mappings: z.array(
    z.object({
      source: z.string(),
      destination: z.string(),
      redacted: z.boolean().optional(),
      ignored: z.boolean().optional(),
      reason: z.string().optional(),
    }),
  ),
  files: z.number().int().nonnegative(),
  bytes: z.number().int().nonnegative(),
  conflicts: z.array(z.string()),
  unsafe: z.array(z.string()),
  ignoredInstructions: z.array(z.string()),
  canMigrate: z.boolean(),
});
export const PreviewPortableMigrationInputSchema = InitializeHarnessInputSchema;
export const ExecutePortableMigrationInputSchema = InitializeHarnessInputSchema;
export const ReconcileHarnessInputSchema = InitializeHarnessInputSchema.extend({
  acpBindings: AcpBindingSelectionSchema.optional(),
});
export const SetHarnessSharingInputSchema = z.object({ projectId: z.uuid(), enabled: z.boolean() });
export const SetHarnessSharingResponseSchema = z.object({
  enabled: z.boolean(),
  preservedHarnessPath: z.string().nullable(),
  status: HarnessStatusResponseSchema,
});
export const EnsureHarnessSharingResponseSchema = SetHarnessSharingResponseSchema.extend({
  adopted: z.boolean(),
});
export const InitializeHarnessResponseSchema = z.object({
  projectId: z.uuid(),
  projectRef: z.string(),
  events: z.number().int().nonnegative(),
  status: HarnessStatusResponseSchema,
});

/**
 * Link a dedicated external harness repository to a project.
 *
 * - `repositoryPath`: absolute path to an existing folder/repository to use as
 *   the harness root. Required unless `cloneUrl` is provided.
 * - `cloneUrl` + `repositoryPath`: clone the remote into `repositoryPath` first,
 *   then link it.
 * - Passing neither (both null) clears the dedicated link and reverts to the
 *   embedded `.agents` layout.
 */
export const SetHarnessRepositoryInputSchema = z.object({
  projectId: z.uuid(),
  repositoryPath: z.string().min(1).nullable(),
  cloneUrl: z.string().min(1).max(2048).optional(),
});
export const SetHarnessRepositoryResponseSchema = z.object({
  harnessRepositoryPath: z.string().nullable(),
  /** Path to a harness left behind at the previous location, now detached from this project. */
  orphanedHarnessPath: z.string().nullable(),
  status: HarnessStatusResponseSchema,
});
export const MigrateHarnessInputSchema = z.object({ projectId: z.uuid(), snapshot: ProjectSnapshotSchema });
export const AppendHarnessEventInputSchema = z.object({ projectId: z.uuid(), event: HarnessEventV1Schema.omit({ projectRef: true }) });
export const AppendHarnessEventResponseSchema = z.object({ path: z.string(), event: HarnessEventV1Schema });
export const DecideHarnessTrustInputSchema = z.object({
  projectId: z.uuid(),
  path: z.string().min(1),
  digest: z.string().regex(/^[a-f0-9]{64}$/i),
  decision: z.enum(['trusted', 'rejected']),
  reason: z.string().max(1000).optional(),
  userId: z.string().max(200).optional(),
});

export type CreateProjectInput = z.infer<typeof CreateProjectSchema>;
export type UpdateProjectInput = z.infer<typeof UpdateProjectSchema>;
export type LinkAgencyInput = z.infer<typeof LinkAgencySchema>;
export type UnlinkAgencyInput = LinkAgencyInput;
export type LinkAgentInput = z.infer<typeof LinkAgentSchema>;
export type UnlinkAgentInput = LinkAgentInput;
export type AddConversationInput = z.infer<typeof AddConversationSchema>;
export type RemoveConversationInput = z.infer<typeof RemoveConversationSchema>;
export type ProjectListItemResponse = z.infer<typeof ProjectListItemResponseSchema>;
export type ProjectDetailResponse = z.infer<typeof ProjectDetailResponseSchema>;
export type ProjectSyncStateResponse = z.infer<typeof ProjectSyncStateResponseSchema>;
export type ImportRemoteProjectInput = z.infer<typeof ImportRemoteProjectSchema>;

export const ProjectFolderCandidateSchema = z.object({
  name: z.string(),
  relativePath: z.string(),
  absolutePath: z.string(),
  hasDotAgents: z.boolean(),
  isRegisteredSubproject: z.boolean(),
  isControlFolder: z.boolean(),
});

export const ProjectFolderCandidatesResponseSchema = z.array(ProjectFolderCandidateSchema);
export type ProjectFolderCandidate = z.infer<typeof ProjectFolderCandidateSchema>;
