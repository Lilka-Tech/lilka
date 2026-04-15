import { cn } from '@/client/lilka/lib/utils';
import { trpc } from '@/client/lilka/service';
import type { EntitySelection } from './EntityPicker';

const WRAPPER_CLASS =
  'border-b border-[color:var(--outline-variant)] px-2 py-1 text-[10px] leading-[1.4] text-[color:var(--on-surface-variant)]';

export function EntityInfoPanel({ selection }: { selection: EntitySelection | null }) {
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
      <div className={WRAPPER_CLASS}>
        <div className="flex items-center gap-1">
          <span className="font-medium text-[color:var(--on-surface-variant)] opacity-50">
            Model:
          </span>
          <span className="font-[var(--font-family-mono)] text-[9px] text-[color:var(--on-surface)]">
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
      <div className={WRAPPER_CLASS}>
        <div className="flex flex-col gap-[1px]">
          {steps.map((step: any, i: number) => {
            const model = step.agent?.model as {
              name?: string;
              provider?: { name?: string };
            } | null;
            return (
              <div key={step.id || i} className="flex items-center gap-1 text-[9px]">
                <span className="min-w-[12px] font-[var(--font-family-mono)] text-[color:var(--on-surface-variant)] opacity-40">
                  {i + 1}.
                </span>
                <span className="text-[color:var(--on-surface)]">
                  {step.agent?.name || step.name}
                  {model?.name ? (
                    <span className="font-[var(--font-family-mono)] text-[9px] text-[color:var(--on-surface-variant)] opacity-50">
                      {' — '}
                      {model.name}
                      {model.provider?.name ? ` (${model.provider.name})` : ''}
                    </span>
                  ) : (
                    <span
                      className={cn(
                        'font-[var(--font-family-mono)] text-[9px] text-[color:var(--on-surface-variant)] opacity-50',
                        'italic opacity-40',
                      )}
                    >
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
