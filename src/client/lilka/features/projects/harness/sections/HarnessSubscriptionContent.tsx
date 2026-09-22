import { type CSSProperties, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useSubscription } from '@/client/lilka/features/billing/useSubscription';
import { t as uiText } from '@/client/lilka/i18n';

const rootStyle: CSSProperties = {
  display: 'grid',
  gap: 20,
  maxWidth: 860,
};

const planGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
  gap: 16,
};

const planCardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 12,
  background: 'var(--lk-panel)',
  padding: 18,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  minWidth: 0,
};

const planCardActiveStyle: CSSProperties = {
  ...planCardStyle,
  borderColor: 'color-mix(in oklab, var(--lk-accent) 55%, var(--lk-border))',
  boxShadow: '0 0 0 1px color-mix(in oklab, var(--lk-accent) 30%, transparent)',
};

const priceStyle: CSSProperties = {
  fontSize: 24,
  fontWeight: 700,
  color: 'var(--lk-fg)',
  lineHeight: 1.1,
};

const priceCaptionStyle: CSSProperties = {
  fontSize: 12,
  fontWeight: 500,
  color: 'var(--lk-fg-3)',
};

const benefitListStyle: CSSProperties = {
  listStyle: 'none',
  margin: 0,
  padding: 0,
  display: 'grid',
  gap: 10,
};

const benefitRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: 10,
  fontSize: 12.5,
  lineHeight: 1.4,
  color: 'var(--lk-fg-2)',
};

const gatedGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
  gap: 12,
};

const gatedCardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  background: 'var(--lk-bg-2)',
  padding: 14,
  display: 'grid',
  gap: 6,
  minWidth: 0,
};

const sectionTitleStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 700,
  color: 'var(--lk-fg)',
  margin: 0,
};

const sectionHintStyle: CSSProperties = {
  fontSize: 11.5,
  color: 'var(--lk-fg-3)',
  margin: 0,
  maxWidth: '65ch',
};

interface PaidFeature {
  icon: IconName;
  title: string;
  description: string;
}

function proBenefits(): string[] {
  return [
    uiText('subscription.benefit.everything.in.plus.a1f206'),
    uiText('subscription.benefit.managed.secrets.a1f207'),
    uiText('subscription.benefit.secret.sharing.a1f208'),
    uiText('subscription.benefit.priority.support.a1f205'),
  ];
}

function plusBenefits(): string[] {
  return [
    uiText('subscription.benefit.webhook.triggers.a1f201'),
    uiText('subscription.benefit.cloud.agencies.a1f202'),
    uiText('subscription.benefit.cloud.indicator.a1f203'),
    uiText('subscription.benefit.higher.quotas.a1f204'),
  ];
}

function freeBenefits(): string[] {
  return [
    uiText('subscription.benefit.local.agents.a1f210'),
    uiText('subscription.benefit.local.triggers.a1f211'),
    uiText('subscription.benefit.core.workspace.a1f212'),
  ];
}

function paidFeatures(): PaidFeature[] {
  return [
    {
      icon: 'Web',
      title: uiText('subscription.feature.webhook.triggers.title.a1f220'),
      description: uiText('subscription.feature.webhook.triggers.desc.a1f221'),
    },
    {
      icon: 'Agency',
      title: uiText('subscription.feature.cloud.agencies.title.a1f222'),
      description: uiText('subscription.feature.cloud.agencies.desc.a1f223'),
    },
    {
      icon: 'Lock',
      title: uiText('subscription.feature.secrets.title.a1f226'),
      description: uiText('subscription.feature.secrets.desc.a1f227'),
    },
  ];
}

export function HarnessSubscriptionContent() {
  const subscription = useSubscription();
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<'checkout' | 'portal' | null>(null);

  const runAction = async (action: 'checkout' | 'portal') => {
    setActionError(null);
    setPendingAction(action);
    try {
      if (action === 'checkout') await subscription.subscribe();
      else await subscription.manageBilling();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : String(cause));
      setPendingAction(null);
    }
  };

  const { isPaid, isLoading, isError, plan, capabilities } = subscription;
  // Resolve the active tier precisely so the correct card is highlighted. A paid plan that isn't
  // recognized still counts as "pro-level" for the highlight fallback.
  const isPlus = plan === 'plus';
  const isPro = plan === 'pro' || (isPaid && !isPlus);
  // Pro is the tier that manages secrets and sharing.
  const hasSecrets = capabilities.includes('project_secrets');

  return (
    <div style={rootStyle}>
      {isError ? (
        <InlineStatus tone="warning" compact>
          {uiText('subscription.sign.in.to.manage.your.subscription.a1f230')}
        </InlineStatus>
      ) : null}

      <CurrentPlan isPaid={isPaid} isLoading={isLoading} isPlus={isPlus} isPro={isPro} plan={plan} />
      <PlanCards isPaid={isPaid} isPlus={isPlus} isPro={isPro} pendingAction={pendingAction} onAction={runAction} />

      {actionError ? (
        <InlineStatus tone="error" compact>
          {actionError}
        </InlineStatus>
      ) : null}

      <PaidFeatures isPaid={isPaid} hasSecrets={hasSecrets} />
    </div>
  );
}

function CurrentPlan({
  isPaid,
  isLoading,
  isPlus,
  isPro,
  plan,
}: {
  isPaid: boolean;
  isLoading: boolean;
  isPlus: boolean;
  isPro: boolean;
  plan: string | null;
}) {
  const planLabel = isLoading
    ? uiText('components.loading.bca482')
    : isPlus
      ? uiText('subscription.plan.plus.a1f260')
      : isPro
        ? uiText('subscription.plan.pro.a1f232')
        : uiText('subscription.plan.free.a1f233');
  const isNamedPlan = plan === 'free' || plan === 'pro' || plan === 'plus';
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        flexWrap: 'wrap',
      }}
    >
      <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)' }}>{uiText('subscription.current.plan.a1f231')}</span>
      <Chip tone={isPaid ? 'accent' : 'default'}>{planLabel}</Chip>
      {plan && !isNamedPlan ? <Chip tone="info">{plan}</Chip> : null}
    </div>
  );
}

function PlanCards({
  isPaid,
  isPlus,
  isPro,
  pendingAction,
  onAction,
}: {
  isPaid: boolean;
  isPlus: boolean;
  isPro: boolean;
  pendingAction: 'checkout' | 'portal' | null;
  onAction: (action: 'checkout' | 'portal') => Promise<void>;
}) {
  return (
    <div style={planGridStyle}>
      <FreePlanCard active={!isPaid} />
      <PlusPlanCard active={isPlus} />
      <ProPlanCard active={isPro} isPaid={isPaid} pendingAction={pendingAction} onAction={onAction} />
    </div>
  );
}

function FreePlanCard({ active }: { active: boolean }) {
  return (
    <article style={active ? planCardActiveStyle : planCardStyle} aria-label={uiText('subscription.plan.free.a1f233')}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <strong style={{ fontSize: 14 }}>{uiText('subscription.plan.free.a1f233')}</strong>
        {active ? <Chip tone="ok">{uiText('subscription.current.badge.a1f234')}</Chip> : null}
      </div>
      <div>
        <span style={priceStyle}>{uiText('subscription.price.free.a1f235')}</span>
      </div>
      <ul style={benefitListStyle}>
        {freeBenefits().map((benefit) => (
          <li key={benefit} style={benefitRowStyle}>
            <Icon name="Check" size="sm" style={{ marginTop: 2, color: 'var(--lk-fg-3)' }} />
            <span>{benefit}</span>
          </li>
        ))}
      </ul>
    </article>
  );
}

function PlusPlanCard({ active }: { active: boolean }) {
  return (
    <article style={active ? planCardActiveStyle : planCardStyle} aria-label={uiText('subscription.plan.plus.a1f260')}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <strong style={{ fontSize: 14 }}>{uiText('subscription.plan.plus.a1f260')}</strong>
        {active ? <Chip tone="ok">{uiText('subscription.current.badge.a1f234')}</Chip> : null}
      </div>
      <div>
        <span style={priceStyle}>{uiText('subscription.price.plus.a1f261')}</span>{' '}
        <span style={priceCaptionStyle}>{uiText('subscription.price.per.month.a1f238')}</span>
      </div>
      <p style={{ margin: 0, fontSize: 11.5, color: 'var(--lk-fg-3)' }}>{uiText('subscription.plan.plus.tagline.a1f262')}</p>
      <ul style={benefitListStyle}>
        {plusBenefits().map((benefit) => (
          <li key={benefit} style={benefitRowStyle}>
            <Icon name="Check" size="sm" style={{ marginTop: 2, color: 'var(--lk-fg-3)' }} />
            <span>{benefit}</span>
          </li>
        ))}
      </ul>
    </article>
  );
}

function ProPlanCard({
  active,
  isPaid,
  pendingAction,
  onAction,
}: {
  active: boolean;
  isPaid: boolean;
  pendingAction: 'checkout' | 'portal' | null;
  onAction: (action: 'checkout' | 'portal') => Promise<void>;
}) {
  return (
    <article style={active ? planCardActiveStyle : planCardStyle} aria-label={uiText('subscription.plan.pro.a1f232')}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <strong style={{ fontSize: 14 }}>{uiText('subscription.plan.pro.a1f232')}</strong>
        {active ? <Chip tone="ok">{uiText('subscription.current.badge.a1f234')}</Chip> : <Chip tone="accent">{uiText('subscription.recommended.a1f236')}</Chip>}
      </div>
      <div>
        <span style={priceStyle}>{uiText('subscription.price.pro.a1f237')}</span>{' '}
        <span style={priceCaptionStyle}>{uiText('subscription.price.per.month.a1f238')}</span>
      </div>
      <p style={{ margin: 0, fontSize: 11.5, color: 'var(--lk-fg-3)' }}>{uiText('subscription.plan.pro.tagline.a1f263')}</p>
      <ul style={benefitListStyle}>
        {proBenefits().map((benefit) => (
          <li key={benefit} style={benefitRowStyle}>
            <Icon name="Check" size="sm" style={{ marginTop: 2, color: 'var(--lk-accent)' }} />
            <span>{benefit}</span>
          </li>
        ))}
      </ul>
      <div style={{ display: 'flex', gap: 8, marginTop: 'auto', flexWrap: 'wrap' }}>
        {isPaid ? (
          <Button size="sm" leftIcon={<Icon name="Settings" size="sm" />} disabled={pendingAction !== null} onClick={() => void onAction('portal')}>
            {pendingAction === 'portal' ? uiText('components.loading.bca482') : uiText('subscription.manage.billing.a1f239')}
          </Button>
        ) : (
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Icon name="Sparkles" size="sm" />}
            disabled={pendingAction !== null}
            onClick={() => void onAction('checkout')}
          >
            {pendingAction === 'checkout' ? uiText('components.loading.bca482') : uiText('subscription.subscribe.to.pro.a1f240')}
          </Button>
        )}
      </div>
    </article>
  );
}

function PaidFeatures({ isPaid, hasSecrets }: { isPaid: boolean; hasSecrets: boolean }) {
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'grid', gap: 4 }}>
        <h3 style={sectionTitleStyle}>{uiText('subscription.paid.features.title.a1f241')}</h3>
        <p style={sectionHintStyle}>{isPaid ? uiText('subscription.paid.features.unlocked.a1f242') : uiText('subscription.paid.features.locked.a1f243')}</p>
      </div>
      <div style={gatedGridStyle}>
        {paidFeatures().map((feature) => {
          // Secrets/sharing require the Pro capability specifically; other paid features unlock on any paid plan.
          const enabled = feature.icon === 'Lock' ? hasSecrets : isPaid;
          return (
            <div key={feature.title} style={gatedCardStyle}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Icon
                  name={feature.icon}
                  size="sm"
                  style={{
                    color: enabled ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
                  }}
                />
                <span
                  style={{
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: 'var(--lk-fg)',
                  }}
                >
                  {feature.title}
                </span>
                <Chip tone={enabled ? 'ok' : 'default'}>
                  {enabled ? uiText('subscription.status.enabled.a1f244') : uiText('subscription.status.locked.a1f245')}
                </Chip>
              </div>
              <p
                style={{
                  margin: 0,
                  fontSize: 11.5,
                  lineHeight: 1.4,
                  color: 'var(--lk-fg-3)',
                }}
              >
                {feature.description}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
