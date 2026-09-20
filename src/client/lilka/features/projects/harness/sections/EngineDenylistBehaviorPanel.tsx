import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

type EngineDenylistBehaviorPanelProps = {
  prompts: Record<string, string>;
  projectId: string;
  onChange: (prompts: Record<string, string>) => void;
};

function parseDenied(prompts: Record<string, string>): Set<string> {
  return new Set(
    (prompts.deniedRefs ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  );
}

export function EngineDenylistBehaviorPanel({ prompts, projectId, onChange }: EngineDenylistBehaviorPanelProps) {
  const modelsQuery = trpc.modelRouter.queryModels.useQuery(undefined, { enabled: Boolean(projectId) });
  const decisionsQuery = trpc.agentRouter.queryDecisionModels.useQuery(undefined, { enabled: Boolean(projectId) });
  const denied = parseDenied(prompts);
  const engines = [
    ...((modelsQuery.data ?? []) as Array<{ id: string; name: string }>).map((model) => ({
      key: `model:${model.id}`,
      label: `${model.name} (LLM)`,
    })),
    ...((decisionsQuery.data ?? []) as Array<{ id: string; name: string }>).map((model) => ({
      key: `decision:${model.id}`,
      label: `${model.name} (decision)`,
    })),
  ];

  const toggle = (key: string, on: boolean) => {
    const next = new Set(denied);
    if (on) next.add(key);
    else next.delete(key);
    onChange({ ...prompts, deniedRefs: [...next].join(',') });
  };

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <p style={{ margin: 0, fontSize: 11, lineHeight: 1.45, color: 'var(--lk-fg-3)' }}>{uiText('projects.runtimeContext.engineDenylist.help')}</p>
      {engines.map((engine) => (
        <Toggle key={engine.key} on={denied.has(engine.key)} label={engine.label} onChange={(on) => toggle(engine.key, on)} />
      ))}
    </div>
  );
}
