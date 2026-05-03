import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { DomainStreamChunk } from '@/server/shared/types/stream-chunk.type';
import type { ExecutableAgencyStep, ExecutionRuntime, ParallelBranchResult, StepRunResult } from '../../domain/use-cases/types';
import { AgencyContract } from '../contracts/agency.contract';
import { MessageContract } from '../contracts/message.contract';
import { TaskCancellationHandler } from './task-cancellation-handler.service';
import { TaskProgressPublisher } from './task-progress-publisher.service';
import { StepPreparationService } from './step-preparation.service';
import { StepStateManager } from './step-state-manager.service';

@Injectable()
export class StepRunner {
  constructor(
    private readonly logger: PinoLogger,
    private readonly messageService: MessageContract,
    private readonly agencyService: AgencyContract,
    private readonly cancellationHandler: TaskCancellationHandler,
    private readonly progressPublisher: TaskProgressPublisher,
    private readonly prep: StepPreparationService,
    private readonly state: StepStateManager,
  ) {}

  async executePlannedStep(runtime: ExecutionRuntime, input: string, step: ExecutableAgencyStep): Promise<StepRunResult> {
    if (step.parallelChildren?.length) return this.executeParallelStep(runtime, input, step);
    if (step.subAgency?.id) return this.executeSubAgencyStep(runtime, input, step);
    if (step.agent?.id) return this.executeAgentStepWithRepeats(runtime, input, step);
    throw new Error(`Step "${step.name}" has no executable agent, sub-agency, or parallel children.`);
  }

  private async executeParallelStep(runtime: ExecutionRuntime, input: string, step: ExecutableAgencyStep): Promise<StepRunResult> {
    const attempt = this.nextAttempt(runtime, step.id);
    this.progressPublisher.publishStepStart(runtime.task.id, step, attempt);
    const children = [...(step.parallelChildren ?? [])].filter((child) => this.prep.isExecutableStep(child)).sort((a, b) => a.order - b.order);
    try {
      const results = await Promise.all(children.map((child) => this.executeParallelChild(runtime, input, child)));
      const failed = this.firstParallelFailure(results);
      if (failed) throw failed.error;
      const output = this.prep.combineParallelOutputs(step, results);
      await this.state.completeStep(runtime, step, input, output, attempt);
      return { output, attempt };
    } catch (error) {
      await this.state.failStep(runtime, step, input, attempt, error);
      throw error;
    }
  }

  private async executeParallelChild(runtime: ExecutionRuntime, input: string, child: ExecutableAgencyStep): Promise<ParallelBranchResult> {
    try {
      return { ok: true, step: child, output: (await this.executePlannedStep(runtime, input, child)).output };
    } catch (error) {
      runtime.abortTask();
      return { ok: false, step: child, error };
    }
  }

  firstParallelFailure(results: ParallelBranchResult[]): Extract<ParallelBranchResult, { ok: false }> | null {
    return (
      results.find((result): result is Extract<ParallelBranchResult, { ok: false }> => !result.ok && !(result.error instanceof Error && result.error.name === 'TaskCancelledError')) ??
      results.find((result): result is Extract<ParallelBranchResult, { ok: false }> => !result.ok) ??
      null
    );
  }

  private async executeSubAgencyStep(runtime: ExecutionRuntime, input: string, step: ExecutableAgencyStep): Promise<StepRunResult> {
    const subAgencyId = step.subAgency?.id;
    if (!subAgencyId) throw new Error(`Step "${step.name}" has no sub-agency configured.`);
    if (runtime.agencyStack.includes(subAgencyId)) throw new Error(`Sub-agency cycle detected while executing "${step.name}".`);

    const attempt = this.nextAttempt(runtime, step.id);
    this.progressPublisher.publishStepStart(runtime.task.id, step, attempt);

    try {
      const [agency, agencyErr] = await this.agencyService.queryAgencyById(subAgencyId);
      if (agencyErr || !agency) throw new Error(`Sub-agency ${subAgencyId} not found`);
      const subSteps = this.prep.rootExecutableSteps(this.prep.prepareExecutableSteps(agency.steps ?? []));
      runtime.agencyStack.push(subAgencyId);
      const { output, bypasses } = await this.executeStepSequence(runtime, subSteps, input, input);
      runtime.agencyStack.pop();
      const finalOutput = this.appendBypassSummary(output, bypasses);
      await this.state.completeStep(runtime, step, input, finalOutput, attempt);
      return { output: finalOutput, attempt };
    } catch (error) {
      if (runtime.agencyStack.at(-1) === subAgencyId) runtime.agencyStack.pop();
      await this.state.failStep(runtime, step, input, attempt, error);
      throw error;
    }
  }

  private async executeAgentStepWithRepeats(runtime: ExecutionRuntime, input: string, step: ExecutableAgencyStep): Promise<StepRunResult> {
    const repeatCount = step.isQualityGate ? 1 : this.prep.executionCount(step);
    let currentInput = input;
    let lastAttempt = 0;

    for (let repeat = 0; repeat < repeatCount; repeat += 1) {
      await this.cancellationHandler.throwIfCancelled(runtime.task.id, runtime.abortSignal);
      const attempt = this.nextAttempt(runtime, step.id);
      lastAttempt = attempt;
      this.progressPublisher.publishStepStart(runtime.task.id, step, attempt);
      try {
        const output = await this.executeAgentStep(runtime.task.id, currentInput, step, runtime.usage, runtime.abortSignal);
        await this.state.completeStep(runtime, step, currentInput, output, attempt);
        currentInput = output;
      } catch (error) {
        await this.state.failStep(runtime, step, currentInput, attempt, error);
        throw error;
      }
    }

    return { output: currentInput, attempt: lastAttempt };
  }

  async executeAgentStep(
    taskId: string,
    input: string,
    step: ExecutableAgencyStep,
    usage: { tokensIn: number; tokensOut: number; costUsd: number | null },
    abortSignal: AbortSignal,
  ): Promise<string> {
    if (!step.agent?.id) throw new Error(`Step "${step.name}" has no agent configured.`);
    const stream = this.messageService.generateStream({ taskId, userPrompt: input, agentId: step.agent.id, abortSignal });
    const iterator = stream[Symbol.asyncIterator]();
    let nextInput = input;
    try {
      while (true) {
        this.cancellationHandler.throwIfCancelled(taskId, abortSignal);
        const { value, done } = await this.cancellationHandler.nextWithAbort(iterator, taskId, abortSignal);
        if (done) { nextInput = value; break; }
        this.cancellationHandler.throwIfCancelled(taskId, abortSignal);
        this.progressPublisher.forwardChunk(taskId, value, step);
        this.progressPublisher.accumulateUsage(value, usage);
      }
    } finally {
      await this.cancellationHandler.returnWithAbort(iterator, taskId, nextInput, abortSignal);
    }
    return nextInput;
  }

  private nextAttempt(runtime: ExecutionRuntime, stepId: string): number {
    const next = (runtime.attemptsByStep.get(stepId) ?? 0) + 1;
    runtime.attemptsByStep.set(stepId, next);
    return next;
  }

  async executeStepSequence(
    runtime: ExecutionRuntime,
    steps: ExecutableAgencyStep[],
    initialInput: string,
    originalInput: string,
  ): Promise<{ output: string; bypasses: import('../../domain/use-cases/types').QualityGateBypass[] }> {
    const stepIndexById = new Map(steps.map((step, index) => [step.id, index]));
    const qualityGateBypasses: import('../../domain/use-cases/types').QualityGateBypass[] = [];
    let currentInput = initialInput;
    let stepIndex = 0;

    while (stepIndex < steps.length) {
      const step = steps[stepIndex];
      await this.cancellationHandler.throwIfCancelled(runtime.task.id, runtime.abortSignal);
      const result = await this.executePlannedStep(runtime, currentInput, step);
      currentInput = result.output;

      if (step.isQualityGate) {
        const gate = this.evaluateQualityGate(currentInput);
        await this.state.markQualityGateValidation(runtime, step, result.attempt, gate.passed, gate.feedback);
        this.progressPublisher.publishQualityGateResult(runtime.task.id, step, gate, result.attempt);
        if (!gate.passed) {
          const maxRetries = step.maxRetries ?? 3;
          if (result.attempt >= maxRetries) {
            qualityGateBypasses.push({ stepName: step.name, attempt: result.attempt, maxRetries, feedback: gate.feedback });
            currentInput = this.buildBypassInput(originalInput, gate.feedback, currentInput, step.name, result.attempt, maxRetries);
            stepIndex += 1;
            continue;
          }
          const returnIndex = step.returnToStepId ? stepIndexById.get(step.returnToStepId) : undefined;
          if (returnIndex === undefined) throw new Error(`Quality gate "${step.name}" failed but has no valid return step configured.`);
          currentInput = this.buildRetryInput(originalInput, gate.feedback, currentInput);
          stepIndex = returnIndex;
          continue;
        }
      }
      stepIndex += 1;
    }
    return { output: currentInput, bypasses: qualityGateBypasses };
  }

  private evaluateQualityGate(output: string): import('../../domain/use-cases/types').QualityGateResult {
    const text = output.trim();
    const lowered = text.toLowerCase();
    const jsonDecision = this.extractQualityGateJson(text);
    if (jsonDecision) return jsonDecision;
    const fail = /(?:review_status|status|veredito|resultado)\s*[:=]\s*(?:fail|failed|reprovado|rejected|changes_required|request_changes)/i.test(text);
    const pass = /(?:review_status|status|veredito|resultado)\s*[:=]\s*(?:pass|passed|aprovado|approved|ok)/i.test(text);
    const rejected = lowered.includes('changes_required') || lowered.includes('request changes') || lowered.includes('reprovado');
    const approved = lowered.includes('approved') || lowered.includes('aprovado');
    const passed = (pass || approved) && !fail && !rejected;
    return { passed, feedback: text || 'Quality gate did not produce review feedback.' };
  }

  private extractQualityGateJson(text: string): import('../../domain/use-cases/types').QualityGateResult | null {
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    try {
      const parsed = JSON.parse(jsonMatch[0]) as { passed?: unknown; approved?: unknown; feedback?: unknown; status?: unknown };
      const explicitPass = typeof parsed.passed === 'boolean' ? parsed.passed : typeof parsed.approved === 'boolean' ? parsed.approved : undefined;
      if (explicitPass === undefined && typeof parsed.status !== 'string') return null;
      const status = typeof parsed.status === 'string' ? parsed.status.toLowerCase() : '';
      const passed = explicitPass ?? ['pass', 'passed', 'approved', 'aprovado', 'ok'].includes(status);
      const feedback = typeof parsed.feedback === 'string' ? parsed.feedback : text;
      return { passed, feedback };
    } catch { return null; }
  }

  private buildRetryInput(originalInput: string, feedback: string, failedReviewOutput: string): string {
    return ['A etapa de review reprovou a tentativa anterior.', '', 'Solicitação original:', originalInput, '', 'Feedback do review:', feedback, '', 'Saída completa do review:', failedReviewOutput, '', 'Retome a partir deste feedback e produza uma nova versão corrigida.'].join('\n');
  }

  private buildBypassInput(originalInput: string, feedback: string, failedReviewOutput: string, stepName: string, attempt: number, maxRetries: number): string {
    return ['A etapa de condição atingiu o limite de retries e foi liberada por bypass.', '', `Step de condição: ${stepName}`, `Tentativas: ${attempt}/${maxRetries}`, '', 'Solicitação original:', originalInput, '', 'Feedback final da condição:', feedback, '', 'Saída completa da condição:', failedReviewOutput, '', 'Continue para o próximo passo e mantenha explícito no resultado final que houve bypass da condição.'].join('\n');
  }

  appendBypassSummary(output: string, bypasses: import('../../domain/use-cases/types').QualityGateBypass[]): string {
    if (bypasses.length === 0) return output;
    return [output, '', '---', 'Bypass de condição aplicado:', ...bypasses.map((b) => `- ${b.stepName}: falhou ${b.attempt}/${b.maxRetries} tentativa(s) e foi liberado por bypass. Feedback final: ${b.feedback}`)].join('\n');
  }
}
