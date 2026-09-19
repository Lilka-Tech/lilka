import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { ProjectHarnessService } from '@/server/lilka/harness/application/services/project-harness.service';
import {
  AppendHarnessEventInputSchema,
  AppendHarnessEventResponseSchema,
  DecideHarnessTrustInputSchema,
  EnsureHarnessSharingResponseSchema,
  ExecutePortableMigrationInputSchema,
  HarnessStatusResponseSchema,
  InitializeHarnessInputSchema,
  InitializeHarnessResponseSchema,
  MigrateHarnessInputSchema,
  PortableMigrationPreviewSchema,
  PreviewPortableMigrationInputSchema,
  QueryProjectByIdInput,
  ReconcileHarnessInputSchema,
  SetHarnessRepositoryInputSchema,
  SetHarnessRepositoryResponseSchema,
  SetHarnessSharingInputSchema,
  SetHarnessSharingResponseSchema,
} from '@/server/lilka/projects/inbound/dtos/project.dto';
import { type HarnessEventV1, HarnessReconciliationResultSchema } from '@/server/shared/schemas/harness-git.schema';

@Router()
export class HarnessRouter {
  constructor(private readonly harness: ProjectHarnessService) {}

  @Query({ input: QueryProjectByIdInput, output: HarnessStatusResponseSchema })
  status(@Input() input: { id: string }) {
    return this.harness.status(input.id);
  }

  @Mutation({ input: InitializeHarnessInputSchema, output: InitializeHarnessResponseSchema })
  initialize(@Input() input: { projectId: string }) {
    return this.harness.initialize(input.projectId);
  }

  @Mutation({ input: MigrateHarnessInputSchema, output: InitializeHarnessResponseSchema })
  migrateV4(@Input() input: { projectId: string; snapshot: unknown }) {
    return this.harness.migrate(input.projectId, input.snapshot);
  }

  @Query({ input: PreviewPortableMigrationInputSchema, output: PortableMigrationPreviewSchema })
  previewPortableMigration(@Input() input: { projectId: string }) {
    return this.harness.previewPortableMigration(input.projectId);
  }

  @Mutation({ input: ExecutePortableMigrationInputSchema, output: InitializeHarnessResponseSchema })
  executePortableMigration(@Input() input: { projectId: string }) {
    return this.harness.executePortableMigration(input.projectId);
  }

  @Mutation({ input: SetHarnessRepositoryInputSchema, output: SetHarnessRepositoryResponseSchema })
  setHarnessRepository(@Input() input: { projectId: string; repositoryPath: string | null; cloneUrl?: string }) {
    return this.harness.setHarnessRepository(input);
  }

  @Mutation({ input: SetHarnessSharingInputSchema, output: SetHarnessSharingResponseSchema })
  setSharing(@Input() input: { projectId: string; enabled: boolean }) {
    return this.harness.setSharing(input);
  }

  @Mutation({ input: InitializeHarnessInputSchema, output: EnsureHarnessSharingResponseSchema })
  ensureSharingFromDisk(@Input() input: { projectId: string }) {
    return this.harness.ensureSharingFromDisk(input.projectId);
  }

  @Mutation({ input: AppendHarnessEventInputSchema, output: AppendHarnessEventResponseSchema })
  appendEvent(@Input() input: { projectId: string; event: Omit<HarnessEventV1, 'projectRef'> }) {
    return this.harness.append(input.projectId, input.event);
  }

  @Mutation({ input: ReconcileHarnessInputSchema, output: HarnessReconciliationResultSchema })
  reconcile(@Input() input: { projectId: string; acpBindings?: Record<string, string>; decisionBindings?: Record<string, string> }) {
    return this.harness.reconcile(input.projectId, input.acpBindings, input.decisionBindings);
  }

  @Mutation({ input: DecideHarnessTrustInputSchema, output: HarnessStatusResponseSchema })
  decideTrust(@Input() input: { projectId: string; path: string; digest: string; decision: 'trusted' | 'rejected'; reason?: string; userId?: string }) {
    const { projectId, ...decision } = input;
    return this.harness.decideTrust(projectId, decision);
  }
}
