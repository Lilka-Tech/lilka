import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { TextStreamPart, ToolSet } from 'ai';
import type { SubagentStreamEvent } from '@/server/modules/messages/outbound/types/subagent.type';
import { ExecutionService } from '@/server/modules/execution/domain/services/execution.service';
import { MessageService } from '@/server/modules/messages/domain/services/message.service';
import { StepEntity } from '../entities/step.entity';
import { StepRepository } from '../repositories/step.repository';
import { combineParallelOutputs, mergeParallelStreams } from './parallel-stream-merger';

@Injectable()
export class StepExecutionService {
  constructor(
    private readonly stepRepository: StepRepository,
    private readonly messageService: MessageService,
    private readonly executionService: ExecutionService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async *executeStepSequence(
    agencyId: string,
    initialInput: string,
    options?: { taskId?: string },
  ): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent, string, unknown> {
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
  ): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent, string, unknown> {
    let currentInput = input;

    if (this.hasParallelChildren(step)) {
      currentInput = yield* this.executeParallelChildren(step, input, options);
      await this.persistStepExecution(step, input, currentInput, options?.taskId);
    } else if (this.hasSubAgency(step)) {
      currentInput = yield* this.executeSubAgency(step, input, options);
      await this.persistStepExecution(step, input, currentInput, options?.taskId);
    } else {
      currentInput = yield* this.executeLeafStep(step, currentInput, options);
    }

    if (options?.taskId) {
      this.eventEmitter.emit('step.completed', {
        taskId: options.taskId,
        stepId: step.id,
        agencyId: step.agency?.id,
        output: currentInput,
      });
    }

    return currentInput;
  }

  private async *executeLeafStep(
    step: StepEntity,
    input: string,
    options?: { taskId?: string },
  ): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent, string> {
    if (!step.agent) {
      return input;
    }

    const prompt = step.description ? `${step.description}\n${input}` : input;

    const stream = this.messageService.generateStream(step.agent, {
      userPrompt: prompt,
      conversationId: randomUUID(),
    });

    const output = yield* stream;

    await this.persistStepExecution(step, input, output, options?.taskId);

    return output;
  }

  private async *executeParallelChildren(
    step: StepEntity & { parallelChildren: NonNullable<StepEntity['parallelChildren']> },
    input: string,
    options?: { taskId?: string },
  ): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent, string> {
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
  ): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent, string> {
    return yield* this.executeStepSequence(step.subAgency.id, input, options);
  }

  private async persistStepExecution(
    step: StepEntity,
    input: string,
    output: string,
    taskId?: string,
  ): Promise<void> {
    await this.executionService.createExecution({
      type: 'step',
      stepId: step.id,
      input,
      output,
      taskId,
    });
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
