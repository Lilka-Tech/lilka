import { memo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';
import { ProvidersTab } from '@/client/lilka/features/console/views/SettingsView/tabs/ProvidersTab';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

export interface ConfigRenderMarker {
  section: 'provider' | 'tier';
  title?: string;
}

const tierListStyle = { display: 'flex', flexDirection: 'column', gap: 8 } as const;
const tierRowStyle = { display: 'flex', alignItems: 'center', gap: 8 } as const;
const tierNameStyle = { width: 80 } as const;
const tierInputStyle = {
  flex: 1,
  height: 28,
  borderRadius: 6,
  border: '1px solid var(--lk-divider)',
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  padding: '0 8px',
} as const;
const cardStyle = { marginTop: 8, padding: 12, border: '1px solid var(--lk-divider)' } as const;
const cardTitleStyle = { marginBottom: 8 } as const;

/**
 * Attempts to parse a tool output string as a `__lilka_render: 'config'`
 * marker. Configuration cards are rendered inline from tool results.
 */
export function parseConfigRenderMarker(output: string | undefined): ConfigRenderMarker | null {
  if (!output) return null;
  try {
    const parsed = JSON.parse(output);
    if (parsed && typeof parsed === 'object' && parsed.__lilka_render === 'config' && (parsed.section === 'provider' || parsed.section === 'tier')) {
      return { section: parsed.section, ...(typeof parsed.title === 'string' ? { title: parsed.title } : {}) };
    }
  } catch {
    // Not JSON or not a render marker.
  }
  return null;
}

function TierCard() {
  const query = trpc.userSettingsRouter.readDotAgentsTiers.useQuery();
  const save = trpc.userSettingsRouter.saveDotAgentsTier.useMutation({ onSuccess: () => void query.refetch() });
  const [draft, setDraft] = useState<Record<string, string>>({});
  const resolved = new Map((query.data ?? []).map((entry) => [entry.tier, entry.reference]));
  return (
    <div style={tierListStyle}>
      {(['default', 'system1', 'reasoning'] as const).map((tier) => {
        const value = draft[tier] ?? resolved.get(tier) ?? '';
        return (
          <div key={tier} style={tierRowStyle}>
            <Text as="span" size={12} style={tierNameStyle}>
              {tier}
            </Text>
            <input
              aria-label={tier}
              value={value}
              placeholder={uiText('configCard.modelReferencePlaceholder')}
              onChange={(event) => setDraft((current) => ({ ...current, [tier]: event.target.value }))}
              style={tierInputStyle}
            />
            <Button size="sm" variant="default" disabled={save.isPending} onClick={() => save.mutate({ tier, value: value.trim() || null })}>
              {uiText('common.save')}
            </Button>
          </div>
        );
      })}
    </div>
  );
}

/** Inline configuration card requested by `request_user_config`. */
export const ConfigCardPreview = memo(function ConfigCardPreview({ section, title }: ConfigRenderMarker) {
  return (
    <Panel as="div" radius={8} style={cardStyle}>
      <Text as="div" size={12} weight={600} style={cardTitleStyle}>
        {title ?? (section === 'provider' ? uiText('home.provider.action') : uiText('memories.dotagents.policy.trigger'))}
      </Text>
      {section === 'provider' ? <ProvidersTab /> : <TierCard />}
    </Panel>
  );
});
