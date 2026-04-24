import { trpc } from '@/client/lilka/service';
import { Button } from '../../../components/atoms/Button/index.js';
import { Chip } from '../../../components/atoms/Chip/index.js';
import { Icon } from '../../../components/atoms/Icon/index.js';

export function BillingTab() {
  const quota = trpc.userProfileRouter.queryPlanQuota.useQuery(undefined, { refetchInterval: 60_000 });
  const checkout = trpc.billingRouter.createCheckoutSession.useMutation();
  const cancel = trpc.billingRouter.cancelSubscription.useMutation({
    onSuccess: () => quota.refetch(),
  });

  const openCheckout = async (plan: 'pro' | 'team') => {
    const result = await checkout.mutateAsync({ plan });
    window.location.href = result.url;
  };

  const current = quota.data;
  const maxPercent = current ? Math.max(current.percentages.executions, current.percentages.tokens, current.percentages.costUsd) : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600, fontSize: 13 }}>Billing</div>
          <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>Plano, quota mensal e assinatura Stripe.</div>
        </div>
        <Chip tone={maxPercent >= 90 ? 'err' : maxPercent >= 70 ? 'info' : 'ok'}>{current ? `${current.plan} · ${maxPercent}%` : 'carregando'}</Chip>
      </div>

      {current && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          <Usage label="Execuções" value={current.usage.executions} limit={current.limits.executionsPerMonth} />
          <Usage label="Tokens" value={current.usage.tokensTotal} limit={current.limits.tokensPerMonth} />
          <Usage label="Custo" value={current.usage.costUsdTotal} limit={current.limits.costUsdPerMonth} prefix="$" />
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <PlanAction
          title="Pro"
          description="Mais execuções e tokens para uso individual."
          onClick={() => void openCheckout('pro')}
          disabled={checkout.isPending}
        />
        <PlanAction
          title="Team"
          description="Limites maiores para times e automações."
          onClick={() => void openCheckout('team')}
          disabled={checkout.isPending}
        />
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Button variant="ghost" size="sm" onClick={() => cancel.mutate()} disabled={cancel.isPending} leftIcon={<Icon name="X" size="sm" />}>
          Cancelar assinatura
        </Button>
      </div>

      {(checkout.error || cancel.error) && <div style={{ fontSize: 11.5, color: 'var(--lk-err)' }}>{checkout.error?.message ?? cancel.error?.message}</div>}
    </div>
  );
}

function Usage({ label, value, limit, prefix = '' }: { label: string; value: number; limit: number; prefix?: string }) {
  return (
    <div style={{ padding: 10, border: '1px solid var(--lk-border)', borderRadius: 'var(--lk-r-sm)', background: 'var(--lk-bg-2)' }}>
      <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>{label}</div>
      <div className="lk-mono" style={{ marginTop: 4, fontSize: 12.5 }}>
        {prefix}
        {value.toLocaleString()} / {prefix}
        {limit.toLocaleString()}
      </div>
    </div>
  );
}

function PlanAction({ title, description, onClick, disabled }: { title: string; description: string; onClick: () => void; disabled: boolean }) {
  return (
    <div style={{ padding: 12, border: '1px solid var(--lk-border)', borderRadius: 'var(--lk-r-sm)', background: 'var(--lk-bg-2)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Icon name="Sparkles" size="sm" />
        <div style={{ fontSize: 13, fontWeight: 600, flex: 1 }}>{title}</div>
        <Button variant="primary" size="sm" onClick={onClick} disabled={disabled}>
          Upgrade
        </Button>
      </div>
      <div style={{ marginTop: 6, fontSize: 11.5, color: 'var(--lk-fg-3)' }}>{description}</div>
    </div>
  );
}
