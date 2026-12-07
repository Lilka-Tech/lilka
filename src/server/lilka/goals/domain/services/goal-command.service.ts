import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { buildGoalKickoffPrompt } from '@/server/shared/prompts/goal-continuation.prompt';
import { GOAL_MAX_OBJECTIVE_CHARS, type GoalDocument, type GoalProjectLocation, isGoalControlWord } from '../types/goal.types';
import { GoalFileService } from './goal-file.service';

const GOAL_COMMAND_PATTERN = /^\/goal(?:\s+([\s\S]+))?$/i;

export interface GoalCommandResolution {
  /** Prompt sent to the model for the first goal turn. */
  prompt: string;
  /** Original `/goal ...` text persisted in the transcript so the chat records the command. */
  displayPrompt: string;
}

type GoalCommandInput = {
  prompt: string;
  conversationId: string;
  conversationKind: ConversationKind;
  projectId: string | null;
  runId: string;
  hasExplicitCommand: boolean;
};

@Injectable()
export class GoalCommandService {
  constructor(
    @InjectPinoLogger(GoalCommandService.name)
    private readonly logger: PinoLogger,
    private readonly goals: GoalFileService,
    private readonly projects: ProjectRepository,
  ) {}

  async resolve(input: GoalCommandInput): Promise<GoalCommandResolution | null> {
    if (input.hasExplicitCommand) return null;
    const objective = this.parseObjective(input.prompt);
    if (!objective) return null;
    const project = await this.resolveProject(input);
    this.logger.info(`Starting goal for conversation ${input.conversationId}: ${objective.slice(0, 120)}`);
    await this.startOrResume(project, input.conversationId, objective, input.runId);
    return {
      prompt: buildGoalKickoffPrompt(objective),
      displayPrompt: input.prompt.trim(),
    };
  }

  private parseObjective(prompt: string): string | null {
    const match = prompt.trim().match(GOAL_COMMAND_PATTERN);
    if (!match) return null;
    const objective = match[1]?.trim() ?? '';
    if (isGoalControlWord(objective)) throw new BadRequestException('GOAL_CONTROL_VIA_UI');
    if (!objective) throw new BadRequestException('GOAL_OBJECTIVE_REQUIRED');
    if (objective.length > GOAL_MAX_OBJECTIVE_CHARS) throw new BadRequestException('GOAL_OBJECTIVE_TOO_LARGE');
    return objective;
  }

  private async resolveProject(input: GoalCommandInput): Promise<GoalProjectLocation> {
    if (input.conversationKind !== ConversationKind.AGENT) throw new BadRequestException('GOAL_REQUIRES_AGENT_CONVERSATION');
    if (!input.projectId) throw new BadRequestException('GOAL_REQUIRES_PROJECT');
    const project = await this.projects.findById(input.projectId);
    if (!project) throw new NotFoundException('GOAL_PROJECT_NOT_FOUND');
    if (!project.harnessSharingEnabled || project.harnessAdoptionStatus !== 'adopted') {
      throw new BadRequestException('GOAL_REQUIRES_HARNESS_SHARING');
    }
    return project;
  }

  private async startOrResume(project: GoalProjectLocation, conversationId: string, objective: string, runId: string): Promise<void> {
    const existing: GoalDocument | null = await this.goals.read(project, conversationId);
    if (existing && existing.status !== 'completed' && existing.status !== 'stopped') {
      if (existing.objective !== objective) throw new ConflictException('GOAL_ALREADY_ACTIVE');
      if (existing.status !== 'active') await this.goals.updateStatus({ project, conversationId, status: 'active' });
      await this.goals.markRunStarted({ project, conversationId, runId, trigger: 'start' });
      return;
    }
    await this.goals.create({ project, conversationId, objective, runId });
  }
}
