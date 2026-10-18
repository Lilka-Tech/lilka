import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ProviderClassifier } from '@/server/lilka/providers/domain/services/provider-classifier.service';
import { resolveAgentExecutionEntries } from './agent-execution-sequence';

export type ExecutorDiagnostic = {
  status: 'configured' | 'unavailable';
  source: 'configuration';
  checkedAt: number;
  tested: false;
  resources: Array<{ id: string; kind: 'model' | 'acp'; status: 'configured' | 'template'; reason?: 'command-missing' | 'credential-missing' | 'endpoint-missing' }>;
};
/** Read-only configuration preflight. Never mistakes configuration for successful inference. */
export function diagnoseExecutor(agent: AgentEntity): ExecutorDiagnostic {
  const resources: ExecutorDiagnostic['resources'] = resolveAgentExecutionEntries(agent).map((entry) => {
    if (entry.type === 'acp') return { id: entry.id, kind: 'acp', status: entry.entity.command?.trim() ? 'configured' : 'template', ...(!entry.entity.command?.trim() ? { reason: 'command-missing' as const } : {}) };
    const provider = entry.entity.provider;
    const hasCredential = Boolean(provider?.apiKey?.trim() || provider?.authFields?.some((field) => field.value?.trim()));
    const requiresCredential = provider && ProviderClassifier.isKnown(provider.name) && ProviderClassifier.needsApiKey(provider.name) && !provider.name.endsWith('-account');
    const endpointMissing = !provider?.baseUrl?.trim() || /(?:^|[/.])(?:example\.(?:com|org|net)|placeholder)(?:[/:]|$)/i.test(provider.baseUrl);
    const reason = endpointMissing ? 'endpoint-missing' : (provider?.configurationRequired && !hasCredential) || (requiresCredential && !hasCredential) ? 'credential-missing' : undefined;
    return { id: entry.id, kind: 'model', status: reason ? 'template' : 'configured', ...(reason ? { reason } : {}) };
  });
  return { status: resources.some((entry) => entry.status === 'configured') ? 'configured' : 'unavailable', source: 'configuration', checkedAt: Date.now(), tested: false, resources };
}
