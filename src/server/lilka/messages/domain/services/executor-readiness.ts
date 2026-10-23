import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { modelWithCredential } from '@/server/lilka/models/domain/services/custom-model.service';
import { ProviderClassifier } from '@/server/lilka/providers/domain/services/provider-classifier.service';
import { CustomModelRouterConfigSchema, routerModelEntries } from '@/server/shared/types/custom-model-router';
import { resolveAgentExecutionEntries } from './agent-execution-sequence';

type ReadinessReason = 'command-missing' | 'credential-missing' | 'endpoint-missing' | 'model-missing' | 'router-invalid';
type ResourceDiagnostic = { id: string; kind: 'model' | 'acp'; status: 'configured' | 'template'; reason?: ReadinessReason };
export type ExecutorDiagnostic = {
  status: 'configured' | 'unavailable';
  source: 'configuration';
  checkedAt: number;
  tested: false;
  resources: ResourceDiagnostic[];
};

function diagnoseConcrete(id: string, model: ModelEntity): ResourceDiagnostic {
  const provider = model.provider;
  const hasCredential = Boolean(provider?.apiKey?.trim() || provider?.authFields?.some((field) => field.value?.trim()));
  const requiresCredential =
    provider && ProviderClassifier.isKnown(provider.name) && ProviderClassifier.needsApiKey(provider.name) && !provider.name.endsWith('-account');
  const endpointMissing = !provider?.baseUrl?.trim() || /(?:^|[/.])(?:example\.(?:com|org|net)|placeholder)(?:[/:]|$)/i.test(provider.baseUrl);
  const reason = endpointMissing
    ? 'endpoint-missing'
    : (provider?.configurationRequired && !hasCredential) || (requiresCredential && !hasCredential)
      ? 'credential-missing'
      : undefined;
  return { id, kind: 'model', status: reason ? 'template' : 'configured', ...(reason ? { reason } : {}) };
}

/** Read-only configuration preflight. Never mistakes configuration for successful inference. */
export function diagnoseExecutor(agent: AgentEntity): ExecutorDiagnostic {
  const dependencies: ResourceDiagnostic[] = [];
  const resources: ResourceDiagnostic[] = resolveAgentExecutionEntries(agent).map((entry) => {
    if (entry.type === 'acp')
      return {
        id: entry.id,
        kind: 'acp',
        status: entry.entity.command?.trim() ? 'configured' : 'template',
        ...(!entry.entity.command?.trim() ? { reason: 'command-missing' as const } : {}),
      };
    const model = entry.entity as ModelEntity;
    if (!model.routerConfig) return diagnoseConcrete(entry.id, model);
    const parsed = CustomModelRouterConfigSchema.safeParse(model.routerConfig);
    if (!parsed.success) return { id: entry.id, kind: 'model', status: 'template', reason: 'router-invalid' };
    const config = parsed.data;
    const participants = routerModelEntries(config).map((selected): ResourceDiagnostic => {
      const concrete = model.routerParticipants?.find((candidate) => candidate.id === selected.id);
      if (!concrete) return { id: selected.id, kind: 'model', status: 'template', reason: 'model-missing' };
      if (
        concrete.routerConfig ||
        concrete.executionSequence != null ||
        ['custom-models', 'lilka-free', 'github-copilot-account'].includes(concrete.provider.name) ||
        (selected !== config.decisionModel && concrete.interactionKind === 'choice')
      )
        return { id: selected.id, kind: 'model', status: 'template', reason: 'router-invalid' };
      try {
        return diagnoseConcrete(selected.id, modelWithCredential(concrete, selected.credentialId));
      } catch {
        return { id: selected.id, kind: 'model', status: 'template', reason: 'credential-missing' };
      }
    });
    dependencies.push(...participants);
    const decision = model.routerParticipants?.find((candidate) => candidate.id === config.decisionModel.id);
    const invalidSynthesis = config.mode !== 'select' && decision?.interactionKind === 'choice' && !config.synthesisModel;
    const failure = participants.find((participant) => participant.status === 'template');
    return {
      id: entry.id,
      kind: 'model',
      status: failure || invalidSynthesis ? 'template' : 'configured',
      ...(failure ? { reason: failure.reason } : invalidSynthesis ? { reason: 'router-invalid' } : {}),
    };
  });
  return {
    status: resources.some((entry) => entry.status === 'configured') ? 'configured' : 'unavailable',
    source: 'configuration',
    checkedAt: Date.now(),
    tested: false,
    resources: [...resources, ...dependencies],
  };
}
