import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { toDotAgentsSlug } from '@/server/shared/dotagents';
import { EvalRunMode } from '@/server/shared/enums/evals/eval-run-mode.enum';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';
import type { EvalCaseDefinition, EvalGraderSpec, LoadedEvalSuite } from '../eval-suite.types';
import { DotAgentsEvalSuiteStoreService } from './dotagents-eval-suite-store.service';

export interface PromoteTraceToEvalCaseInput {
  readonly projectId: string;
  readonly suiteSlug: string;
  readonly scope?: 'project' | 'user';
  readonly traceId?: string;
  readonly conversationId?: string;
  readonly taskId?: string;
  readonly caseId?: string;
  readonly title?: string;
  readonly targetType?: EvalTargetType;
  readonly targetRef?: string;
  readonly promptOverride?: string;
  readonly expectedContains?: string;
  readonly projectAgentsRoot?: string;
  readonly userAgentsRoot?: string;
}

type TraceEventLike = { type: string; payload?: unknown };

function safeParseJson(value: unknown): Record<string, unknown> | null {
  if (!value) return null;
  if (typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value !== 'string') return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function firstString(payload: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const raw = payload[key];
    if (typeof raw === 'string' && raw.trim()) return raw.trim();
  }
  return '';
}

function extractTraceSignals(events: readonly TraceEventLike[], promptOverride?: string) {
  let prompt = promptOverride?.trim() ?? '';
  const toolNames = new Set<string>();
  let assistantSnippet = '';

  for (const event of events) {
    const payload = safeParseJson(event.payload);
    if (!payload) continue;
    if (!prompt && (event.type.includes('user') || event.type.includes('task.started') || event.type.includes('message'))) {
      const candidate = firstString(payload, ['prompt', 'userPrompt', 'input', 'text', 'content']);
      if (candidate) prompt = candidate.slice(0, 2000);
    }
    if (event.type.includes('tool')) {
      const toolName = firstString(payload, ['toolName', 'name']);
      if (toolName) toolNames.add(toolName);
    }
    if (event.type.includes('assistant') || event.type.includes('completed')) {
      const text = firstString(payload, ['text', 'output']);
      if (text) assistantSnippet = text.slice(0, 200);
    }
  }
  return { prompt, toolNames: [...toolNames].slice(0, 3), assistantSnippet };
}

function buildInferredGraders(expectedContains: string | undefined, toolNames: readonly string[], assistantSnippet: string): EvalGraderSpec[] {
  const graders: EvalGraderSpec[] = [];
  if (expectedContains?.trim()) graders.push({ type: 'contains', value: expectedContains.trim(), caseSensitive: false });
  for (const toolName of toolNames) graders.push({ type: 'tool_called', toolName });
  if (graders.length > 0) return graders;
  return [
    {
      type: 'llm_judge',
      rubric: assistantSnippet
        ? `Verify the response handles the prompt accurately and matches the intent of the reference outcome: ${assistantSnippet}`
        : 'Verify the response satisfies the user prompt accurately with concrete evidence.',
    },
  ];
}

function buildPromotedEvalCase(
  input: PromoteTraceToEvalCaseInput,
  traceData: Awaited<ReturnType<ExecutionTraceService['listEvents']>> | null,
): EvalCaseDefinition {
  const signals = extractTraceSignals(traceData?.events ?? [], input.promptOverride);
  const traceId = traceData?.execution?.id ?? input.traceId ?? null;
  const caseId = toDotAgentsSlug(input.caseId || input.title || `trace-${traceId?.slice(0, 8) ?? Date.now()}`, 80, `case-${Date.now()}`);
  return {
    id: caseId,
    title: input.title?.trim() || `Promoted trace ${caseId}`,
    tags: ['promoted-from-trace'],
    compareSkillLift: false,
    prompt: signals.prompt || `Replay promoted trace ${traceId ?? ''}`.trim(),
    graders: buildInferredGraders(input.expectedContains, signals.toolNames, signals.assistantSnippet),
    setup: {
      sourceTraceId: traceId,
      sourceConversationId: input.conversationId ?? traceData?.execution?.conversationId ?? null,
      sourceTaskId: input.taskId ?? traceData?.execution?.taskId ?? null,
    },
  };
}

@Injectable()
export class PromoteTraceToEvalCaseService {
  constructor(
    private readonly suiteStore: DotAgentsEvalSuiteStoreService,
    @Optional() private readonly modules?: ModuleRef,
  ) {}

  async promote(input: PromoteTraceToEvalCaseInput): Promise<{ suite: LoadedEvalSuite; evalCase: EvalCaseDefinition }> {
    const traceData = await this.loadTrace(input);
    if (!traceData && !input.promptOverride?.trim()) {
      throw new NotFoundException(
        `Execution trace not found for promotion (traceId=${input.traceId ?? 'none'}, conversationId=${input.conversationId ?? 'none'}, taskId=${input.taskId ?? 'none'})`,
      );
    }
    const suiteSlug = toDotAgentsSlug(input.suiteSlug, 80, '');
    if (!suiteSlug) throw new BadRequestException(`Invalid suite slug: "${input.suiteSlug}"`);
    const evalCase = buildPromotedEvalCase(input, traceData);
    const suite = await this.upsertSuiteCase(input, suiteSlug, evalCase);
    return { suite, evalCase };
  }

  private async loadTrace(input: PromoteTraceToEvalCaseInput) {
    const traceService = this.modules?.get(ExecutionTraceService, { strict: false });
    if (!traceService) return null;
    return traceService.listEvents({
      projectId: input.projectId,
      executionId: input.traceId,
      conversationId: input.conversationId,
      taskId: input.taskId,
      limit: 200,
    });
  }

  private async upsertSuiteCase(input: PromoteTraceToEvalCaseInput, suiteSlug: string, evalCase: EvalCaseDefinition): Promise<LoadedEvalSuite> {
    const scope = input.scope ?? 'project';
    const explicitAgentsRoot = scope === 'user' ? input.userAgentsRoot : input.projectAgentsRoot;
    const existing = await this.suiteStore
      .readSuite({
        slug: suiteSlug,
        scope,
        projectId: input.projectId,
        projectAgentsRoot: input.projectAgentsRoot,
        userAgentsRoot: input.userAgentsRoot,
      })
      .catch(() => null);

    if (!existing) {
      await this.suiteStore.saveSuite({
        scope,
        projectId: input.projectId,
        explicitAgentsRoot,
        suite: {
          id: suiteSlug,
          name: suiteSlug,
          description: 'Eval suite created from promoted execution traces.',
          targetType: input.targetType ?? EvalTargetType.AGENT_PROMPT,
          targetRef: input.targetRef ?? 'agent:lilkagent',
          mode: EvalRunMode.LIGHTWEIGHT,
          kind: 'regression',
          trials: 1,
          thresholds: { minPassRate: 1 },
          sandbox: { allowShell: false, allowNetwork: false, copyFixtures: true },
          tags: ['promoted'],
        },
        cases: [evalCase],
      });
    } else {
      await this.suiteStore.saveCase({ scope, projectId: input.projectId, explicitAgentsRoot, suiteSlug, evalCase });
    }

    return this.suiteStore.readSuite({
      slug: suiteSlug,
      scope,
      projectId: input.projectId,
      projectAgentsRoot: input.projectAgentsRoot,
      userAgentsRoot: input.userAgentsRoot,
    });
  }
}
