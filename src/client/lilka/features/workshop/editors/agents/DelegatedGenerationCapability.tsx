import { useEffect, useState } from 'react';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { isSystemOneAgent } from '@/client/lilka/utils/agent-cognitive-kind';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';

type RuntimeModel = {
  id: string;
  name: string;
  interactionKind?: 'generative' | 'choice' | null;
  provider?: { name?: string | null } | null;
};

const rowStyle = {
  display: 'flex',
  flexDirection: 'column' as const,
  gap: 10,
  padding: 12,
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
};

/**
 * System 1 capability: optional generative model used only after a choice selects an action with generated fields.
 */
export function DelegatedGenerationCapability({ agent }: { agent: AgentResponse }) {
  const modelsQuery = trpc.modelRouter.queryModels.useQuery();
  const models = (modelsQuery.data ?? []) as RuntimeModel[];
  const updateAgent = trpc.agentRouter.updateAgent.useMutation();
  const utils = trpc.useUtils();
  const [generationModelId, setGenerationModelId] = useState(agent.generationModelId ?? '');

  // biome-ignore lint/correctness/useExhaustiveDependencies: changing agents resets the local selection even when both persist the same generation model.
  useEffect(() => {
    setGenerationModelId(agent.generationModelId ?? '');
  }, [agent.id, agent.generationModelId]);

  if (!isSystemOneAgent(agent, models)) return null;

  const generativeModels = models.filter((model) => model.interactionKind === 'generative');
  const enabled = Boolean(generationModelId);

  const persist = async (nextId: string | null) => {
    const previous = generationModelId;
    setGenerationModelId(nextId ?? '');
    try {
      await updateAgent.mutateAsync({ id: agent.id, generationModelId: nextId });
      await utils.agentRouter.invalidate();
    } catch {
      setGenerationModelId(previous);
    }
  };

  return (
    <div style={rowStyle} data-capability="delegated-generation">
      <Toggle
        on={enabled}
        disabled={updateAgent.isPending || !generativeModels.length}
        label={uiText('runtime.delegatedGeneration.label')}
        helpText={uiText('runtime.delegatedGeneration.help')}
        onChange={(next) => {
          if (!next) void persist(null);
          else void persist(generativeModels[0]?.id ?? null);
        }}
      />
      {enabled ? (
        <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
          <span style={{ fontWeight: 600, color: 'var(--lk-fg-2)' }}>{uiText('runtime.delegatedGeneration.model')}</span>
          <select
            aria-label={uiText('runtime.delegatedGeneration.defaultModel')}
            disabled={updateAgent.isPending}
            value={generationModelId}
            onChange={(event) => void persist(event.target.value || null)}
            style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--lk-border)', background: 'var(--lk-bg)' }}
          >
            {generativeModels.map((model) => (
              <option key={model.id} value={model.id}>
                {model.name}
                {model.provider?.name ? ` (${model.provider.name})` : ''}
              </option>
            ))}
          </select>
        </label>
      ) : null}
    </div>
  );
}
