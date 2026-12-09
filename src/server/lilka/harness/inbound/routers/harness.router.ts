import { NotFoundException } from '@nestjs/common';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { HarnessLocationResolver } from '@/server/lilka/harness/application/services/harness-location-resolver.service';
import {
  type OnboardingAnswer,
  OnboardingAnswerSchema,
  OnboardingInterviewService,
} from '@/server/lilka/harness/application/services/onboarding-interview.service';
import { ProjectHarnessService } from '@/server/lilka/harness/application/services/project-harness.service';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import {
  AppendHarnessEventInputSchema,
  AppendHarnessEventResponseSchema,
  EnsureHarnessSharingResponseSchema,
  HarnessStatusResponseSchema,
  InitializeHarnessInputSchema,
  InitializeHarnessResponseSchema,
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
  constructor(
    private readonly harness: ProjectHarnessService,
    private readonly onboarding: OnboardingInterviewService,
    private readonly projects: ProjectRepository,
    private readonly location: HarnessLocationResolver,
  ) {}

  @Query({ input: QueryProjectByIdInput, output: HarnessStatusResponseSchema })
  status(@Input() input: { id: string }) {
    return this.harness.status(input.id);
  }

  @Mutation({ input: InitializeHarnessInputSchema, output: InitializeHarnessResponseSchema })
  initialize(@Input() input: { projectId: string }) {
    return this.harness.initialize(input.projectId);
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
  reconcile(@Input() input: { projectId: string; acpBindings?: Record<string, string> }) {
    return this.harness.reconcile(input.projectId, input.acpBindings);
  }

  @Mutation({
    input: z.object({ projectId: z.uuid(), answers: z.array(OnboardingAnswerSchema).min(1).max(64) }),
    output: z.object({
      domains: z.array(z.object({ slug: z.string(), path: z.string(), events: z.array(z.string()) })),
      overview: z.string(),
    }),
  })
  async runOnboardingInterview(@Input() input: { projectId: string; answers: OnboardingAnswer[] }) {
    const project = await this.projects.findById(input.projectId);
    if (!project) throw new NotFoundException(`Project not found: ${input.projectId}`);
    const location = await this.location.resolveForProject(project);
    return this.onboarding.apply(location.harnessRoot, input.answers);
  }
}
