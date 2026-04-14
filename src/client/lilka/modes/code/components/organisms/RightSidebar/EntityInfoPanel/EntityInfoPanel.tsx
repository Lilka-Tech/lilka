import { trpc } from '@/client/lilka/service';
import type { EntitySelection } from '../EntityPicker';

interface EntityInfoPanelProps {
  selection: EntitySelection | null;
}

export function EntityInfoPanel({ selection }: EntityInfoPanelProps) {
  const { data: agent } = trpc.agentRouter.queryAgentById.useQuery(selection?.id ?? '', {
    enabled: selection?.type === 'agent' && !!selection?.id,
  });

  const { data: agency } = trpc.agencyRouter.queryAgencyById.useQuery(selection?.id ?? '', {
    enabled: selection?.type === 'agency' && !!selection?.id,
  });

  if (!selection) return null;

  if (selection.type === 'agent') {
    if (!agent) return null;
    const model = agent.model as { name?: string; provider?: { name?: string } } | null;
    if (!model?.name) return null;

    return (
      <div className="entity-info">
        <div className="entity-info__model">
          <span className="entity-info__label">Model:</span>
          <span className="entity-info__value">
            {model.name}
            {model.provider?.name ? ` (${model.provider.name})` : ''}
          </span>
        </div>
      </div>
    );
  }

  if (selection.type === 'agency') {
    if (!agency) return null;
    const steps = [...((agency as any).steps ?? [])]
      .filter((s: any) => s.agent)
      .sort((a: any, b: any) => (a.order ?? 0) - (b.order ?? 0));

    if (steps.length === 0) return null;

    return (
      <div className="entity-info">
        <div className="entity-info__steps">
          {steps.map((step: any, i: number) => {
            const model = step.agent?.model as {
              name?: string;
              provider?: { name?: string };
            } | null;
            return (
              <div key={step.id || i} className="entity-info__step">
                <span className="entity-info__step-order">{i + 1}.</span>
                <span className="entity-info__step-name">
                  {step.agent?.name || step.name}
                  {model?.name ? (
                    <span className="entity-info__step-model">
                      {' — '}
                      {model.name}
                      {model.provider?.name ? ` (${model.provider.name})` : ''}
                    </span>
                  ) : (
                    <span className="entity-info__step-model entity-info__step-model--muted">
                      {' — No model'}
                    </span>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return null;
}
