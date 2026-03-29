import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { TextStreamPart, ToolSet } from 'ai';
import type { SubagentStreamEvent } from '@/server/modules/messages/outbound/types/subagent.type';
import type { StepContextEvent } from '@/shared/stream-events';
import { MessageService } from '@/server/modules/messages/domain/services/message.service';
import { StepEntity } from '../entities/step.entity';
import { StepRepository } from '../repositories/step.repository';
import { combineParallelOutputs, mergeParallelStreams } from './parallel-stream-merger';
import { StepExecutionLifecycleService } from './step-execution-lifecycle.service';

type ExecutionChunk = TextStreamPart<ToolSet> | SubagentStreamEvent | StepContextEvent;

@Injectable()
export class StepExecutionService {
  constructor(
    private readonly stepRepository: StepRepository,
    private readonly messageService: MessageService,
    private readonly lifecycleService: StepExecutionLifecycleService,
  ) {}

  async *executeStepSequence(
    agencyId: string,
    initialInput: string,
    options?: { taskId?: string },
  ): AsyncGenerator<ExecutionChunk, string, unknown> {
    const steps = await this.stepRepository.findSequenceByAgency(agencyId);

    let currentInput = initialInput;

    for (const step of steps) {
      currentInput = yield* this.executeStepNode(step, currentInput, options);
    }

    return currentInput;
  }

  private async *executeStepNode(
    step: StepEntity,
    input: string,
    options?: { taskId?: string },
  ): AsyncGenerator<ExecutionChunk, string, unknown> {
    this.lifecycleService.publishStepStart(step, options?.taskId);
    yield { type: 'step-context' as const, stepId: step.id };

    let currentInput = input;

    if (this.hasParallelChildren(step)) {
      currentInput = yield* this.executeParallelChildren(step, input, options);
      await this.lifecycleService.persistStepExecution(step, input, currentInput, options?.taskId);
    } else if (this.hasSubAgency(step)) {
      currentInput = yield* this.executeSubAgency(step, input, options);
      await this.lifecycleService.persistStepExecution(step, input, currentInput, options?.taskId);
    } else {
      currentInput = yield* this.executeLeafStep(step, currentInput, options);
    }

    this.lifecycleService.publishStepDone(step, options?.taskId, currentInput);

    return currentInput;
  }

  private async *executeLeafStep(
    step: StepEntity,
    input: string,
    options?: { taskId?: string },
  ): AsyncGenerator<ExecutionChunk, string> {
    if (!step.agent) {
      return input;
    }

    const prompt = step.description ? `${step.description}\n${input}` : input;

    const stream = this.messageService.generateStream(step.agent, {
      userPrompt: prompt,
      conversationId: randomUUID(),
    });

    const output = yield* stream;

    await this.lifecycleService.persistStepExecution(step, input, output, options?.taskId);

    return output;
  }

  private async *executeParallelChildren(
    step: StepEntity & { parallelChildren: NonNullable<StepEntity['parallelChildren']> },
    input: string,
    options?: { taskId?: string },
  ): AsyncGenerator<ExecutionChunk, string> {
    const streams = step.parallelChildren.map((child) =>
      this.executeStepNode(child, input, options),
    );

    const results = yield* mergeParallelStreams(streams);

    return combineParallelOutputs(results);
  }

  private async *executeSubAgency(
    step: StepEntity & { subAgency: NonNullable<StepEntity['subAgency']> },
    input: string,
    options?: { taskId?: string },
  ): AsyncGenerator<ExecutionChunk, string> {
    return yield* this.executeStepSequence(step.subAgency.id, input, options);
  }

  private hasParallelChildren(
    step: StepEntity,
  ): step is StepEntity & { parallelChildren: NonNullable<StepEntity['parallelChildren']> } {
    return !!step.parallelChildren?.length;
  }

  private hasSubAgency(
    step: StepEntity,
  ): step is StepEntity & { subAgency: NonNullable<StepEntity['subAgency']> } {
    return !!step.subAgency;
  }
}
