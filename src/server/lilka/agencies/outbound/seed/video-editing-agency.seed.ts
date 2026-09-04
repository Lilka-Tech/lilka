import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { QueryAgenciesUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agencies.use-case';
import { VIDEO_EDITOR_AGENT_NAME } from '@/server/lilka/agents/outbound/seed/video-editor-agent.seed';
import {
  AUDIO_STEP_MISSION,
  BUILD_VIDEO_STEP_MISSION,
  EDIT_STEP_MISSION,
  REVIEW_STEP_MISSION,
  UNDERSTAND_STEP_MISSION,
  VISUALS_STEP_MISSION,
} from '@/server/lilka/agents/outbound/seed/video-editor-agent.prompt';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { EnsureDefaultProjectUseCase } from '@/server/lilka/projects/domain/use-cases/ensure-default-project.use-case';
import { StepRepository } from '@/server/lilka/steps/domain/repositories/step.repository';
import { AgencyFinalStepService } from '@/server/lilka/steps/domain/services/agency-final-step.service';
import type { UUID } from '@/server/shared/types/uuid';

export const AUTOMATED_VIDEO_EDITING_AGENCY_NAME = 'Automated Video Editing';
export const AUTOMATED_VIDEO_EDITING_AGENCY_ID = '00000000-0000-4000-8000-000000000201';

export const STEP_UNDERSTAND = 'Understand';
export const STEP_EDITORIAL_PARALLEL = 'Editorial Parallel';
export const STEP_EDIT = 'Edit';
export const STEP_VISUALS = 'Visuals';
export const STEP_AUDIO = 'Audio';
export const STEP_BUILD_VIDEO = 'Build Video';
export const STEP_REVIEW = 'Review';

type VideoEditingAgencyStepDefinition = {
  name: string;
  description: string;
  maxRetries?: number;
  stepKind?: 'normal' | 'quality_gate';
  parallelChildren?: Array<{ name: string; description: string; maxRetries?: number }>;
};

const VIDEO_EDITING_STEPS: VideoEditingAgencyStepDefinition[] = [
  { name: STEP_UNDERSTAND, description: UNDERSTAND_STEP_MISSION, maxRetries: 2 },
  {
    name: STEP_EDITORIAL_PARALLEL,
    description:
      'Parallel editorial specialization after material understanding. Branches run concurrently on the same MaterialAnalysis input. On repair iterations, only branches named in the Review handoff should change artifacts; others preserve prior versions.',
    parallelChildren: [
      { name: STEP_EDIT, description: EDIT_STEP_MISSION, maxRetries: 2 },
      { name: STEP_VISUALS, description: VISUALS_STEP_MISSION, maxRetries: 2 },
      { name: STEP_AUDIO, description: AUDIO_STEP_MISSION, maxRetries: 2 },
    ],
  },
  { name: STEP_BUILD_VIDEO, description: BUILD_VIDEO_STEP_MISSION, maxRetries: 2 },
  { name: STEP_REVIEW, description: REVIEW_STEP_MISSION, maxRetries: 3, stepKind: 'quality_gate' },
];

@Injectable()
export class VideoEditingAgencySeed implements OnApplicationBootstrap {
  constructor(
    @InjectPinoLogger(VideoEditingAgencySeed.name)
    private readonly logger: PinoLogger,
    private readonly ensureDefaultProjectUseCase: EnsureDefaultProjectUseCase,
    private readonly queryAgenciesUseCase: QueryAgenciesUseCase,
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    private readonly createAgencyUseCase: CreateAgencyUseCase,
    private readonly stepRepository: StepRepository,
    private readonly agencyRepository: AgencyRepository,
    private readonly agencyFinalStepService: AgencyFinalStepService,
  ) {}

  async onApplicationBootstrap() {
    const defaultProject = await this.ensureDefaultProjectUseCase.execute();
    const agents = await this.queryAgentsUseCase.execute();
    const agent = agents.find((candidate) => candidate.name === VIDEO_EDITOR_AGENT_NAME);
    if (!agent) {
      this.logger.warn(`Skipping "${AUTOMATED_VIDEO_EDITING_AGENCY_NAME}" — agent "${VIDEO_EDITOR_AGENT_NAME}" not found`);
      return;
    }

    const agencies = (await this.queryAgenciesUseCase.execute()).filter((agency) => agency.projectId === defaultProject.id);
    const existing =
      agencies.find((agency) => agency.id === AUTOMATED_VIDEO_EDITING_AGENCY_ID) ??
      agencies.find((agency) => agency.name === AUTOMATED_VIDEO_EDITING_AGENCY_NAME);

    if (existing) {
      await this.ensureAgencyStructure(existing, agent.id);
      return;
    }

    await this.seedAgency(defaultProject.id, agent.id);
  }

  private async seedAgency(projectId: string, agentId: string): Promise<void> {
    const agency = await this.createAgencyUseCase.execute({
      id: AUTOMATED_VIDEO_EDITING_AGENCY_ID as never,
      name: AUTOMATED_VIDEO_EDITING_AGENCY_NAME,
      description:
        'Automated talking-head video editing: understand raw material, specialize in parallel (edit/visuals/audio), compile to VideoIR, render preview, review, and iterate repairs before final delivery.',
      emoji: '🎬',
      projectId: projectId as never,
    });

    await this.createSteps(agency.id, agentId);
    await this.wireRoutes(agency.id);
    await this.agencyFinalStepService.ensureTerminalSteps(agency.id as UUID);

    const steps = await this.stepRepository.findSequenceByAgency(agency.id);
    const understand = steps.find((step) => step.name === STEP_UNDERSTAND && !step.parentId);
    if (understand) await this.agencyRepository.update(agency.id as never, { entryStepId: understand.id });

    this.logger.info(`Seeded agency "${AUTOMATED_VIDEO_EDITING_AGENCY_NAME}"`);
  }

  private async ensureAgencyStructure(agency: AgencyEntity, agentId: string): Promise<void> {
    const steps = await this.stepRepository.findSequenceByAgency(agency.id);
    const rootSteps = steps.filter((step) => !step.parentId && step.stepKind !== 'final' && step.stepKind !== 'fail');

    if (rootSteps.length === 0) {
      await this.createSteps(agency.id, agentId);
    } else {
      await this.reconcileSteps(agency.id, agentId, steps);
    }

    await this.wireRoutes(agency.id);
    await this.agencyFinalStepService.ensureTerminalSteps(agency.id as UUID);

    const refreshed = await this.stepRepository.findSequenceByAgency(agency.id);
    const understand = refreshed.find((step) => step.name === STEP_UNDERSTAND && !step.parentId);
    if (understand && agency.entryStepId !== understand.id) {
      await this.agencyRepository.update(agency.id as never, { entryStepId: understand.id });
    }

    this.logger.info(`Reconciled agency "${AUTOMATED_VIDEO_EDITING_AGENCY_NAME}"`);
  }

  private async createSteps(agencyId: string, agentId: string): Promise<void> {
    for (const definition of VIDEO_EDITING_STEPS) {
      const parent = await this.stepRepository.create({
        agencyId,
        agentId: definition.parallelChildren ? undefined : agentId,
        name: definition.name,
        description: definition.description,
        maxRetries: definition.maxRetries,
        stepKind: definition.stepKind,
      });

      for (const child of definition.parallelChildren ?? []) {
        await this.stepRepository.create({
          agencyId,
          agentId,
          name: child.name,
          description: child.description,
          parentId: parent.id,
          maxRetries: child.maxRetries,
        });
      }
    }
  }

  private async reconcileSteps(agencyId: string, agentId: string, steps: Awaited<ReturnType<StepRepository['findSequenceByAgency']>>): Promise<void> {
    for (const definition of VIDEO_EDITING_STEPS) {
      let parent = steps.find((step) => !step.parentId && step.name === definition.name);
      if (!parent) {
        parent = await this.stepRepository.create({
          agencyId,
          agentId: definition.parallelChildren ? undefined : agentId,
          name: definition.name,
          description: definition.description,
          maxRetries: definition.maxRetries,
          stepKind: definition.stepKind,
        });
      } else {
        await this.stepRepository.update({
          id: parent.id,
          description: definition.description,
          agentId: definition.parallelChildren ? null : agentId,
          maxRetries: definition.maxRetries,
          stepKind: definition.stepKind,
        });
      }

      for (const childDef of definition.parallelChildren ?? []) {
        const child = steps.find((step) => step.parentId === parent.id && step.name === childDef.name);
        if (!child) {
          await this.stepRepository.create({
            agencyId,
            agentId,
            name: childDef.name,
            description: childDef.description,
            parentId: parent.id,
            maxRetries: childDef.maxRetries,
          });
        } else {
          await this.stepRepository.update({
            id: child.id,
            description: childDef.description,
            agentId,
            maxRetries: childDef.maxRetries,
          });
        }
      }
    }
  }

  private async wireRoutes(agencyId: string): Promise<void> {
    const steps = await this.stepRepository.findSequenceByAgency(agencyId);
    const byName = new Map(steps.map((step) => [step.name, step]));
    const finalStep = steps.find((step) => step.stepKind === 'final');

    const understand = byName.get(STEP_UNDERSTAND);
    const parallel = byName.get(STEP_EDITORIAL_PARALLEL);
    const build = byName.get(STEP_BUILD_VIDEO);
    const review = byName.get(STEP_REVIEW);

    if (understand && parallel) {
      await this.stepRepository.update({ id: understand.id, allowedNextStepIds: [parallel.id] });
    }

    if (parallel && build) {
      await this.stepRepository.update({ id: parallel.id, allowedNextStepIds: [build.id] });
    }

    if (build && review) {
      await this.stepRepository.update({ id: build.id, allowedNextStepIds: [review.id] });
    }

    if (review && parallel && build && finalStep) {
      await this.stepRepository.update({
        id: review.id,
        allowedNextStepIds: [parallel.id, build.id, finalStep.id],
        maxRetries: 3,
        stepKind: 'quality_gate',
      });
    }
  }
}
