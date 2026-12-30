import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import type { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ToolSetBuilderContract } from '@/server/lilka/messages/domain/contracts/tool-set-builder.contract';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { toDotAgentsSlug } from '@/server/shared/dotagents';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import type { EvalSandboxPolicy } from '@/server/shared/types/message-generation.type';
import type { EvalRunEntity } from '../entities/eval-run.entity';
import type { EvalCaseDefinition, EvalTrialVariant, LoadedEvalSuite } from '../eval-suite.types';
import { readHookOrToolSource } from './eval-hook-tool-executor.helper';
import { invokeEvalLanguageModel } from './eval-model-resolver.helper';
import type { EvalExecutionOutput, EvalSandboxExecutorHook } from './eval-runner.service';
import { EvalSandboxEnvironmentService } from './eval-sandbox-environment.service';
import { assertEvalSandboxToolCallAllowed } from './eval-sandbox-policy.helper';

export interface EvalSandboxAgentInvocation {
  readonly sandboxCwd: string;
  readonly policy: EvalSandboxPolicy;
  readonly systemPrompt: string;
  readonly userPrompt: string;
  readonly suite: LoadedEvalSuite;
  readonly evalCase: EvalCaseDefinition;
  readonly variant: EvalTrialVariant;
  readonly proposalChange?: Record<string, unknown> | null;
  readonly assertToolCall: (toolName: string, args: unknown) => { allowed: true } | { allowed: false; reason: string };
  readonly signal?: AbortSignal;
}

export type EvalSandboxAgentInvoker = (input: EvalSandboxAgentInvocation) => Promise<{
  outputText: string;
  toolCalls?: string[];
  triggeredSkills?: string[];
  transcript?: Array<Record<string, unknown>>;
  traceId?: string | null;
  tokensIn?: number;
  tokensOut?: number;
  costUsd?: number;
}>;

async function withSandboxEnv<T>(fn: () => Promise<T>): Promise<T> {
  const prevSandbox = process.env.DOTAGENTS_EVAL_SANDBOX;
  const prevLilka = process.env.LILKA_INTERNAL;
  const prevDotAgents = process.env.DOTAGENTS_INTERNAL;
  process.env.DOTAGENTS_EVAL_SANDBOX = '1';
  process.env.LILKA_INTERNAL = '1';
  process.env.DOTAGENTS_INTERNAL = '1';
  try {
    return await fn();
  } finally {
    if (prevSandbox === undefined) delete process.env.DOTAGENTS_EVAL_SANDBOX;
    else process.env.DOTAGENTS_EVAL_SANDBOX = prevSandbox;
    if (prevLilka === undefined) delete process.env.LILKA_INTERNAL;
    else process.env.LILKA_INTERNAL = prevLilka;
    if (prevDotAgents === undefined) delete process.env.DOTAGENTS_INTERNAL;
    else process.env.DOTAGENTS_INTERNAL = prevDotAgents;
  }
}

function applyCandidatePromptOverride(prompt: string, change: Record<string, unknown>): string {
  if (typeof change.systemPrompt === 'string' && change.systemPrompt.trim()) return change.systemPrompt;
  if (typeof change.systemPromptDelta === 'string' && change.systemPromptDelta.trim()) return `${prompt}\n\n${change.systemPromptDelta.trim()}`;
  if (typeof change.content === 'string' && change.content.trim()) return `${prompt}\n\n## Candidate Change\n${change.content.trim()}`;
  return prompt;
}

type RawStepToolCall = { toolName?: string; input?: unknown; args?: unknown };
type RawStepToolResult = { toolName?: string; output?: unknown; result?: unknown };
type RawGenerationStep = { text?: string; toolCalls?: RawStepToolCall[]; toolResults?: RawStepToolResult[] };

function truncateForTranscript(value: unknown, maxLen = 600): string {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value ?? null);
  return serialized.length > maxLen ? `${serialized.slice(0, maxLen)}…` : serialized;
}

function extractToolNamesFromCall(call: RawStepToolCall): string[] {
  const names: string[] = [];
  const top = call.toolName?.trim();
  if (top) names.push(top);
  if (top === 'execute_tools' || top === 'execute_tool') {
    const payload = (call.input ?? call.args) as { name?: unknown; calls?: Array<{ name?: unknown }> } | undefined;
    if (typeof payload?.name === 'string' && payload.name.trim()) names.push(payload.name.trim());
    if (Array.isArray(payload?.calls)) {
      for (const entry of payload.calls) {
        if (typeof entry?.name === 'string' && entry.name.trim()) names.push(entry.name.trim());
      }
    }
  }
  return names;
}

function collectSandboxStepDetails(steps: readonly RawGenerationStep[]): {
  toolCalls: string[];
  transcriptSteps: Array<Record<string, unknown>>;
  summary: string;
} {
  const toolCalls: string[] = [];
  const transcriptSteps: Array<Record<string, unknown>> = [];
  const summaryLines: string[] = [];
  steps.forEach((step, stepIndex) => {
    const stepToolCalls = (step.toolCalls ?? []).flatMap((call) => extractToolNamesFromCall(call));
    toolCalls.push(...stepToolCalls);
    const serializedCalls = (step.toolCalls ?? []).map((call) => ({
      toolName: call.toolName ?? 'unknown',
      input: truncateForTranscript(call.input ?? call.args, 400),
    }));
    const serializedResults = (step.toolResults ?? []).map((res) => ({
      toolName: res.toolName ?? 'unknown',
      output: truncateForTranscript(res.output ?? res.result, 600),
    }));
    transcriptSteps.push({
      role: 'assistant_step',
      stepIndex,
      text: typeof step.text === 'string' ? step.text : '',
      toolCalls: serializedCalls,
      toolResults: serializedResults,
    });
    if (serializedCalls.length > 0 || serializedResults.length > 0) {
      summaryLines.push(`Step ${stepIndex + 1} calls: ${serializedCalls.map((c) => `${c.toolName}(${c.input})`).join('; ')}`);
      for (const res of serializedResults) summaryLines.push(`  result[${res.toolName}]: ${res.output}`);
    } else if (step.text?.trim()) {
      summaryLines.push(`Step ${stepIndex + 1} note: ${step.text.trim().slice(0, 400)}`);
    }
  });
  return { toolCalls, transcriptSteps, summary: summaryLines.join('\n').slice(0, 3000) };
}

@Injectable()
export class EvalSandboxRunnerService implements EvalSandboxExecutorHook {
  private customInvoker?: EvalSandboxAgentInvoker;

  constructor(
    private readonly sandboxEnv: EvalSandboxEnvironmentService,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
    @Optional() private readonly ai?: AiPort,
    @Optional() private readonly modules?: ModuleRef,
  ) {}

  setAgentInvoker(invoker: EvalSandboxAgentInvoker | undefined): void {
    this.customInvoker = invoker;
  }

  async executeTrial(input: {
    run: EvalRunEntity;
    suite: LoadedEvalSuite;
    evalCase: EvalCaseDefinition;
    variant: EvalTrialVariant;
    proposalChange?: Record<string, unknown> | null;
    projectRootOverride?: string | null;
    invoker?: EvalSandboxAgentInvoker;
    signal?: AbortSignal;
  }): Promise<EvalExecutionOutput> {
    const trialId = `${input.evalCase.id}-${input.variant}-${Date.now()}`;
    const handle = await this.sandboxEnv.create({
      projectId: input.run.projectId,
      projectRootOverride: input.projectRootOverride,
      runId: input.run.id,
      trialId,
      fixturesDir: input.suite.fixtureFiles.length > 0 ? input.suite.fixturesDir : undefined,
      copyFixtures: input.suite.suite.sandbox.copyFixtures,
    });

    let cleaned = false;
    const releaseSandbox = async () => {
      if (cleaned) return;
      cleaned = true;
      await handle.cleanup();
    };
    try {
      const policy: EvalSandboxPolicy = {
        enabled: true,
        rootDir: handle.sandboxCwd,
        allowShell: input.suite.suite.sandbox.allowShell,
        allowedTools: input.suite.suite.sandbox.allowedTools,
        allowNetwork: input.suite.suite.sandbox.allowNetwork,
      };

      const systemPrompt = await this.buildEphemeralSystemPrompt(handle.sandboxCwd, input.suite, input.variant, input.proposalChange);
      const invoker = input.invoker ?? this.customInvoker;

      const execResult = await withSandboxEnv(async () => {
        if (input.variant === 'candidate' && input.proposalChange) {
          await this.applyCandidateOverlayToSandbox(handle.sandboxCwd, input.suite.suite.targetType, input.proposalChange);
        }
        if (invoker) {
          return invoker({
            sandboxCwd: handle.sandboxCwd,
            policy,
            systemPrompt,
            userPrompt: input.evalCase.prompt,
            suite: input.suite,
            evalCase: input.evalCase,
            variant: input.variant,
            proposalChange: input.proposalChange,
            assertToolCall: (toolName, args) => assertEvalSandboxToolCallAllowed(policy, toolName, args),
            signal: input.signal,
          });
        }
        return this.executeLiveInSandbox({
          run: input.run,
          suite: input.suite,
          sandboxCwd: handle.sandboxCwd,
          policy,
          systemPrompt,
          userPrompt: input.evalCase.prompt,
          signal: input.signal,
        });
      });

      const { diff } = await handle.captureDiff();
      return {
        outputText: execResult.outputText,
        toolCalls: execResult.toolCalls ?? [],
        triggeredSkills: execResult.triggeredSkills ?? [],
        transcript: execResult.transcript ?? [],
        sandboxCwd: handle.sandboxCwd,
        sandboxDiff: diff,
        traceId: execResult.traceId ?? null,
        tokensIn: execResult.tokensIn ?? 0,
        tokensOut: execResult.tokensOut ?? 0,
        costUsd: execResult.costUsd ?? 0,
        releaseSandbox,
      };
    } catch (error) {
      await releaseSandbox();
      throw error;
    }
  }

  private async executeLiveInSandbox(input: {
    run: EvalRunEntity;
    suite: LoadedEvalSuite;
    sandboxCwd: string;
    policy: EvalSandboxPolicy;
    systemPrompt: string;
    userPrompt: string;
    signal?: AbortSignal;
  }): Promise<Awaited<ReturnType<EvalSandboxAgentInvoker>>> {
    const toolNames = input.policy.allowedTools?.length
      ? input.policy.allowedTools
      : ['file_read', 'file_write', 'file_replace_text', 'file_list', 'dir_list', ...(input.policy.allowShell ? ['run_shell'] : [])];
    const sandboxPermissions = toolNames.map(
      (name) =>
        ({
          id: `sandbox-${name}`,
          kind: ToolCallPermissionKind.TOOL,
          tool: { id: name, name, kind: 'builtin' },
        }) as unknown as ToolCallPermissionEntity,
    );
    const toolSetBuilder = this.modules?.get(ToolSetBuilderContract, { strict: false });
    const tools = toolSetBuilder
      ? await toolSetBuilder.buildToolSet(sandboxPermissions, {
          workspaceCwd: input.sandboxCwd,
          projectId: input.run.projectId ?? undefined,
          evalSandbox: input.policy,
          toolUseMode: AgentCapabilityMode.TOOL_NAMES,
          abortSignal: input.signal,
        })
      : undefined;

    const effectiveSystemPrompt =
      tools && Object.keys(tools).length > 0
        ? `${input.systemPrompt}\n\nAvailable sandbox tools (call via execute_tools({ name, args })): ${toolNames.join(', ')}. After completing any required file edits, stop calling tools and provide your complete written final answer.`
        : input.systemPrompt;

    let toolCalls: string[] = [];
    let transcriptSteps: Array<Record<string, unknown>> = [];
    const invoked = await invokeEvalLanguageModel({
      ai: this.ai,
      dataSource: this.dataSource,
      requestedModel: input.suite.suite.judgeModel,
      signal: input.signal,
      run: async (instance, sdk) => {
        const result = await sdk.generateText({
          model: instance as never,
          system: effectiveSystemPrompt,
          prompt: input.userPrompt,
          ...(tools && Object.keys(tools).length > 0 ? { tools: tools as never, stopWhen: sdk.stepCountIs(6) } : {}),
          temperature: 0,
          maxOutputTokens: 4096,
          maxRetries: 0,
          abortSignal: input.signal,
        });
        const steps = (result.steps ?? []) as RawGenerationStep[];
        const details = collectSandboxStepDetails(steps);
        toolCalls = details.toolCalls;
        transcriptSteps = details.transcriptSteps;
        let finalText = result.text ?? '';
        let tokensIn = result.totalUsage?.inputTokens ?? 0;
        let tokensOut = result.totalUsage?.outputTokens ?? 0;
        if (!finalText.trim() && steps.length > 0) {
          const synthesis = await sdk.generateText({
            model: instance as never,
            system: input.systemPrompt,
            prompt: `${input.userPrompt}\n\n## Actions Completed in Sandbox\n${details.summary || '(no tool output captured)'}\n\nDo not call any tools. Write your complete final answer now.`,
            temperature: 0,
            maxOutputTokens: 2048,
            maxRetries: 0,
            abortSignal: input.signal,
          });
          finalText = synthesis.text ?? '';
          tokensIn += synthesis.totalUsage?.inputTokens ?? 0;
          tokensOut += synthesis.totalUsage?.outputTokens ?? 0;
        }
        return { text: finalText, tokensIn, tokensOut };
      },
    });
    const costUsd = Math.round((invoked.tokensIn * 0.000002 + invoked.tokensOut * 0.000006) * 10_000) / 10_000;
    return {
      outputText: invoked.text,
      toolCalls,
      triggeredSkills: [],
      tokensIn: invoked.tokensIn,
      tokensOut: invoked.tokensOut,
      costUsd,
      transcript: [
        { role: 'system', text: input.systemPrompt },
        { role: 'user', text: input.userPrompt },
        ...transcriptSteps,
        { role: 'assistant', text: invoked.text, model: invoked.modelName, provider: invoked.providerName },
      ],
    };
  }

  private async buildEphemeralSystemPrompt(
    sandboxCwd: string,
    loaded: LoadedEvalSuite,
    variant: EvalTrialVariant,
    proposalChange?: Record<string, unknown> | null,
  ): Promise<string> {
    const colon = loaded.suite.targetRef.indexOf(':');
    const targetId = colon >= 0 ? loaded.suite.targetRef.slice(colon + 1) : loaded.suite.targetRef;
    const basePrompt = `Sandbox workspace: ${sandboxCwd}. Confine all operations strictly inside this directory.`;
    const withTarget = await this.applyTargetSystemPrompt(basePrompt, loaded.suite.targetType, targetId, loaded.slug, variant);
    return variant === 'candidate' && proposalChange ? applyCandidatePromptOverride(withTarget, proposalChange) : withTarget;
  }

  private async applyTargetSystemPrompt(
    basePrompt: string,
    targetType: EvalTargetType,
    targetId: string,
    suiteSlug: string,
    variant: EvalTrialVariant,
  ): Promise<string> {
    if (!targetId || !this.dataSource) return basePrompt;
    const wanted = new Set([toDotAgentsSlug(targetId, 80, ''), toDotAgentsSlug(suiteSlug, 80, '')].filter(Boolean));
    if (targetType === EvalTargetType.AGENT_PROMPT) {
      const prompt = await this.lookupAgentPrompt(targetId, wanted);
      return prompt ? `${prompt}\n\n${basePrompt}` : basePrompt;
    }
    if (targetType === EvalTargetType.AGENCY) {
      const header = await this.lookupAgencyPrompt(targetId, wanted);
      return header ? `${header}\n\n${basePrompt}` : basePrompt;
    }
    if (targetType === EvalTargetType.SKILL && variant !== 'without_skill') {
      const skillBlock = await this.lookupSkillPrompt(targetId, wanted);
      return skillBlock ? `${basePrompt}\n\n${skillBlock}` : basePrompt;
    }
    if (targetType === EvalTargetType.HOOK || targetType === EvalTargetType.TOOL) {
      const source = await readHookOrToolSource({
        suite: { suite: { targetType, targetRef: `${targetType}:${targetId}` } } as LoadedEvalSuite,
        variant,
        projectRoot: basePrompt.replace(/^Sandbox workspace:\s*|\.\s*Confine all operations.*$/g, ''),
      });
      return source ? `${basePrompt}\n\n## Target Source\n\`\`\`ts\n${source}\n\`\`\`` : basePrompt;
    }
    return basePrompt;
  }

  private async lookupAgentPrompt(targetId: string, wanted: Set<string>): Promise<string | null> {
    if (!this.dataSource?.hasMetadata(AgentEntity)) return null;
    const repo = this.dataSource.getRepository(AgentEntity);
    const agent =
      (await repo.findOne({ where: [{ id: targetId as never }, { name: targetId }] })) ??
      (await repo.find()).find((item) => wanted.has(toDotAgentsSlug(item.name, 80, ''))) ??
      null;
    return agent?.systemPrompt ?? null;
  }

  private async lookupAgencyPrompt(targetId: string, wanted: Set<string>): Promise<string | null> {
    if (!this.dataSource?.hasMetadata(AgencyEntity)) return null;
    const repo = this.dataSource.getRepository(AgencyEntity);
    const agency =
      (await repo.findOne({ where: [{ id: targetId as never }, { name: targetId }], relations: { steps: true } })) ??
      (await repo.find({ relations: { steps: true } })).find((item) => wanted.has(toDotAgentsSlug(item.name, 80, ''))) ??
      null;
    if (!agency) return null;
    const stationLines = (agency.steps ?? []).map((step, index) => `${index + 1}. ${step.name}${step.description ? `: ${step.description}` : ''}`).join('\n');
    return `Line "${agency.name}"${agency.description ? `: ${agency.description}` : ''}${stationLines ? `\nStations:\n${stationLines}` : ''}`;
  }

  private async lookupSkillPrompt(targetId: string, wanted: Set<string>): Promise<string | null> {
    if (!this.dataSource?.hasMetadata(SkillEntity)) return null;
    const repo = this.dataSource.getRepository(SkillEntity);
    const skill =
      (await repo.findOne({ where: [{ id: targetId as never }, { name: targetId }], relations: { files: true } })) ??
      (await repo.find({ relations: { files: true } })).find((item) => wanted.has(toDotAgentsSlug(item.name, 80, ''))) ??
      null;
    const skillMd = skill?.files?.find((file) => file.path.toLowerCase() === 'skill.md');
    return skillMd?.content ? `## Active Skill (${skill?.name})\n${skillMd.content}` : null;
  }

  private async applyCandidateOverlayToSandbox(sandboxCwd: string, targetType: EvalTargetType, change: Record<string, unknown>): Promise<void> {
    if (targetType === EvalTargetType.SKILL && Array.isArray(change.files)) {
      const skillName = typeof change.name === 'string' ? change.name : 'candidate-skill';
      for (const file of change.files) {
        if (!file || typeof file !== 'object') continue;
        const path = (file as { path?: unknown }).path;
        const content = (file as { content?: unknown }).content;
        if (typeof path !== 'string' || typeof content !== 'string') continue;
        const dest = resolve(sandboxCwd, '.agents', 'skills', skillName, path);
        if (!dest.startsWith(resolve(sandboxCwd))) continue;
        await mkdir(dirname(dest), { recursive: true });
        await writeFile(dest, content, 'utf8');
      }
    } else if (typeof change.path === 'string' && typeof (change.source ?? change.body) === 'string') {
      const dest = resolve(sandboxCwd, change.path);
      if (!dest.startsWith(resolve(sandboxCwd))) return;
      const nextContent = String(change.source ?? change.body);
      const existing = await readFile(dest, 'utf8').catch(() => '');
      if (existing !== nextContent) {
        await mkdir(dirname(dest), { recursive: true });
        await writeFile(dest, nextContent, 'utf8');
      }
    }
  }
}
