import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { TypeSafeQuestionCodec } from '@/server/lilka/messages/outbound/adapters/typesafe-question.codec';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { LocalSecretVaultService } from '@/server/lilka/secrets/domain/services/local-secret-vault.service';
import type { HookDecisionPrelude } from '@/server/shared/hooks/hook-decision-prelude.schema';
import {
  ProjectSystemOneSettingsSchema,
  resolveSystemOneEndpoint,
  type ProjectSystemOneSettings,
} from '@/server/shared/hooks/project-system-one-settings.schema';
import { resolveAgentPromptTemplate } from '@/server/shared/hooks/agent-prompt-template';
import type { HookEventName } from '@/server/shared/hooks';
import type { HookPlanDefinition } from '../../application/planning/effective-hook-plan-resolver';
import type { SinkLifecycleEvent } from '../../application/runtime/scoped-lifecycle-sink';
import { decisionAnswersToHookMetadata } from './hook-decision-metadata.mapper';
import { hookDecisionQuestionsToCodec } from './hook-decision-question.mapper';

const NO_PROJECT = '00000000-0000-0000-0000-000000000000';
const codec = new TypeSafeQuestionCodec();

export type HookDecisionEnrichInput = {
  projectId: string | undefined;
  eventName: HookEventName;
  event: SinkLifecycleEvent;
  state: Record<string, unknown>;
  definitions: HookPlanDefinition[];
};

@Injectable()
export class HookDecisionEvaluationService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly secrets: LocalSecretVaultService,
  ) {}

  async enrichMetadata(input: HookDecisionEnrichInput): Promise<Record<string, unknown>> {
    const projectId = input.projectId;
    if (!projectId || projectId === NO_PROJECT) return {};
    const settings = await this.loadSettings(projectId);
    if (!settings?.enabled) return {};

    const candidates = input.definitions.filter(
      (definition) => definition.event === input.eventName && definition.decisionPrelude && definition.decisionPrelude.questions.length > 0,
    );
    if (candidates.length === 0) return {};

    const apiKey = await this.resolveApiKey(projectId, settings.secretName);
    if (!apiKey) {
      return this.onMissingCredentials(settings);
    }

    const groups = groupPreludeBatches(candidates, input.eventName, input.event, input.state);
    const merged: Record<string, unknown> = {};
    for (const group of groups) {
      try {
        const request = codec.encodeMany(group.state, hookDecisionQuestionsToCodec(group.questions), settings.model);
        const response = await this.postDecision(settings, apiKey, request);
        const answers = codec.decodeMany(response, hookDecisionQuestionsToCodec(group.questions));
        const metadata = decisionAnswersToHookMetadata(answers);
        Object.assign(merged, metadata);
      } catch {
        if (settings.onProviderError === 'failClosed') {
          return { decision: {} };
        }
      }
    }
    return Object.keys(merged).length ? { decision: merged } : {};
  }

  private async loadSettings(projectId: string): Promise<ProjectSystemOneSettings | null> {
    const project = await this.dataSource.getRepository(ProjectEntity).findOne({ where: { id: projectId }, select: ['id', 'systemOneSettings'] });
    if (!project?.systemOneSettings) return null;
    const parsed = ProjectSystemOneSettingsSchema.safeParse(project.systemOneSettings);
    return parsed.success ? parsed.data : null;
  }

  private async resolveApiKey(projectId: string, secretName: string): Promise<string | null> {
    const principalId = await this.secrets.resolvePrincipalId();
    const value = await this.secrets.resolveUserProjectByName(principalId, projectId, secretName);
    return value?.trim() ? value.trim() : null;
  }

  private onMissingCredentials(settings: ProjectSystemOneSettings): Record<string, unknown> {
    return settings.onProviderError === 'failClosed' ? { decision: {} } : {};
  }

  private async postDecision(settings: ProjectSystemOneSettings, apiKey: string, body: Record<string, unknown>): Promise<unknown> {
    const url = resolveSystemOneEndpoint(settings);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), settings.timeoutMs);
    try {
      const payload =
        settings.provider === 'openai-decisions'
          ? openAiDecisionsPayload(body)
          : body;
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`SYSTEM_ONE_HTTP_${response.status}`);
      return response.json();
    } finally {
      clearTimeout(timeout);
    }
  }
}

type PreludeBatch = {
  state: string;
  questions: HookDecisionPrelude['questions'];
};

function groupPreludeBatches(
  definitions: HookPlanDefinition[],
  eventName: HookEventName,
  event: SinkLifecycleEvent,
  state: Record<string, unknown>,
): PreludeBatch[] {
  const byInput = new Map<string, PreludeBatch>();
  for (const definition of definitions) {
    const prelude = definition.decisionPrelude;
    if (!prelude) continue;
    const rendered = resolveAgentPromptTemplate(prelude.inputTemplate, {
      name: eventName,
      prompt: typeof state.prompt === 'string' ? state.prompt : undefined,
      toolOutput: state.toolOutput,
      conversationId: event.conversationId,
    });
    const key = createHash('sha256').update(rendered).digest('hex');
    const existing = byInput.get(key);
    if (!existing) {
      byInput.set(key, { state: rendered, questions: [...prelude.questions] });
      continue;
    }
    mergeQuestions(existing, prelude.questions, definition.id);
  }
  return [...byInput.values()];
}

function mergeQuestions(batch: PreludeBatch, incoming: HookDecisionPrelude['questions'], definitionId: string): void {
  const ids = new Set(batch.questions.map((question) => question.id));
  for (const question of incoming) {
    let id = question.id;
    if (ids.has(id)) id = `${definitionId.slice(0, 8)}_${question.id}`;
    ids.add(id);
    batch.questions.push({ ...question, id });
  }
}

function openAiDecisionsPayload(body: Record<string, unknown>): Record<string, unknown> {
  const state = body.state;
  const questions = body.questions as Record<string, { type: string; instructions: string; criteria?: unknown }>;
  return {
    model: body.model,
    input: typeof state === 'string' ? state : JSON.stringify(state),
    questions: Object.entries(questions ?? {}).map(([name, question]) => {
      if (question.type === 'noul') return { type: 'predicate', name, instructions: question.instructions };
      if (question.type === 'choice') {
        const criteria = question.criteria as Record<string, string>;
        return {
          type: 'choice',
          name,
          instructions: question.instructions,
          choices: Object.entries(criteria).map(([value, description]) => ({ value, description })),
        };
      }
      const levels = question.criteria as string[];
      return {
        type: 'score',
        name,
        instructions: question.instructions,
        levels: levels.map((label) => ({ label })),
      };
    }),
  };
}
