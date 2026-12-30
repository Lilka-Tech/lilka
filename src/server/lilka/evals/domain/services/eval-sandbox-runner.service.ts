import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ToolSetBuilderContract } from '@/server/lilka/messages/domain/contracts/tool-set-builder.contract';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import type { EvalSandboxPolicy } from '@/server/shared/types/message-generation.type';
import type { EvalRunEntity } from '../entities/eval-run.entity';
import type { EvalCaseDefinition, EvalTrialVariant, LoadedEvalSuite } from '../eval-suite.types';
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
    if (!this.ai || !this.dataSource?.hasMetadata(ModelEntity) || !this.dataSource?.hasMetadata(ProviderEntity)) {
      throw new BadRequestException('No model runtime or custom invoker configured for sandbox eval execution');
    }
    const model = await this.dataSource.getRepository(ModelEntity).findOne({
      where: {},
      relations: { provider: true },
      order: { createdAt: 'ASC' } as never,
    });
    if (!model) throw new BadRequestException('No configured model found for sandbox eval execution');
    const provider = model.provider ?? (await this.dataSource.getRepository(ProviderEntity).findOne({ where: {} }));
    if (!provider) throw new BadRequestException('Model provider unavailable for sandbox eval execution');
    const instance = await this.ai.getModelInstanceAsync({
      name: model.name,
      provider: { name: provider.name, apiKey: provider.apiKey ?? '', baseUrl: provider.baseUrl ?? '', authFields: provider.authFields ?? [] },
    });

    const toolSetBuilder = this.modules?.get(ToolSetBuilderContract, { strict: false });
    const tools = toolSetBuilder
      ? await toolSetBuilder.buildToolSet([], {
          workspaceCwd: input.sandboxCwd,
          projectId: input.run.projectId ?? undefined,
          evalSandbox: input.policy,
          abortSignal: input.signal,
        })
      : undefined;

    const sdk = await loadAiRuntime();
    const result = await sdk.generateText({
      model: instance as never,
      system: input.systemPrompt,
      prompt: input.userPrompt,
      ...(tools && Object.keys(tools).length > 0 ? { tools: tools as never, stopWhen: sdk.stepCountIs(8) } : {}),
      temperature: 0,
      maxOutputTokens: 4096,
      maxRetries: 0,
      abortSignal: input.signal,
    });
    const tokensIn = result.totalUsage?.inputTokens ?? 0;
    const tokensOut = result.totalUsage?.outputTokens ?? 0;
    const costUsd = Math.round((tokensIn * 0.000002 + tokensOut * 0.000006) * 10_000) / 10_000;
    const toolCalls = (result.steps ?? []).flatMap((step) =>
      ((step as { toolCalls?: Array<{ toolName?: string }> }).toolCalls ?? []).map((call) => call.toolName ?? '').filter(Boolean),
    );
    return {
      outputText: result.text,
      toolCalls,
      triggeredSkills: [],
      tokensIn,
      tokensOut,
      costUsd,
      transcript: [
        { role: 'system', text: input.systemPrompt },
        { role: 'user', text: input.userPrompt },
        { role: 'assistant', text: result.text },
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
    const withTarget = await this.applyTargetSystemPrompt(basePrompt, loaded.suite.targetType, targetId, variant);
    return variant === 'candidate' && proposalChange ? applyCandidatePromptOverride(withTarget, proposalChange) : withTarget;
  }

  private async applyTargetSystemPrompt(basePrompt: string, targetType: EvalTargetType, targetId: string, variant: EvalTrialVariant): Promise<string> {
    if (!targetId || !this.dataSource) return basePrompt;
    if (targetType === EvalTargetType.AGENT_PROMPT && this.dataSource.hasMetadata(AgentEntity)) {
      const agent = await this.dataSource.getRepository(AgentEntity).findOne({ where: [{ id: targetId as never }, { name: targetId }] });
      return agent?.systemPrompt ? `${agent.systemPrompt}\n\n${basePrompt}` : basePrompt;
    }
    if (targetType === EvalTargetType.AGENCY && this.dataSource.hasMetadata(AgencyEntity)) {
      const agency = await this.dataSource.getRepository(AgencyEntity).findOne({
        where: [{ id: targetId as never }, { name: targetId }],
        relations: { steps: true },
      });
      if (!agency) return basePrompt;
      const stationLines = (agency.steps ?? []).map((step, index) => `${index + 1}. ${step.name}${step.description ? `: ${step.description}` : ''}`).join('\n');
      return `Line "${agency.name}"${agency.description ? `: ${agency.description}` : ''}${stationLines ? `\nStations:\n${stationLines}` : ''}\n\n${basePrompt}`;
    }
    if (targetType === EvalTargetType.SKILL && variant !== 'without_skill' && this.dataSource.hasMetadata(SkillEntity)) {
      const skill = await this.dataSource.getRepository(SkillEntity).findOne({
        where: [{ id: targetId as never }, { name: targetId }],
        relations: { files: true },
      });
      const skillMd = skill?.files?.find((file) => file.path.toLowerCase() === 'skill.md');
      return skillMd?.content ? `${basePrompt}\n\n## Active Skill (${skill?.name})\n${skillMd.content}` : basePrompt;
    }
    return basePrompt;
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
    } else if (typeof change.path === 'string' && typeof change.body === 'string') {
      const dest = resolve(sandboxCwd, change.path);
      if (!dest.startsWith(resolve(sandboxCwd))) return;
      const existing = await readFile(dest, 'utf8').catch(() => '');
      if (existing !== change.body) {
        await mkdir(dirname(dest), { recursive: true });
        await writeFile(dest, change.body, 'utf8');
      }
    }
  }
}
