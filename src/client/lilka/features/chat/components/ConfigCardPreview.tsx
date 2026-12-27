import { memo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';
import { ProvidersTab } from '@/client/lilka/features/console/views/SettingsView/tabs/ProvidersTab';
import { lilkagentSettingsPath, personalSettingsPath, projectsHubPath } from '@/client/lilka/features/settings/settings-navigation';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

export type ConfigCardSection = 'provider' | 'tier' | 'lilka_free' | 'acp' | 'profile' | 'lilkagent';

export interface ConfigRenderMarker {
  section: ConfigCardSection;
  title?: string;
}

const VALID_SECTIONS = new Set<ConfigCardSection>(['provider', 'tier', 'lilka_free', 'acp', 'profile', 'lilkagent']);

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
const linkRowStyle = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 } as const;
const actionLinkStyle = { fontSize: 12, fontWeight: 500 } as const;

/**
 * Attempts to parse a tool output string as a `__lilka_render: 'config'`
 * marker. Configuration cards are rendered inline from tool results.
 */
export function parseConfigRenderMarker(output: string | undefined): ConfigRenderMarker | null {
  if (!output) return null;
  try {
    const parsed = JSON.parse(output);
    if (parsed && typeof parsed === 'object' && parsed.__lilka_render === 'config' && VALID_SECTIONS.has(parsed.section as ConfigCardSection)) {
      return { section: parsed.section as ConfigCardSection, ...(typeof parsed.title === 'string' ? { title: parsed.title } : {}) };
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

function defaultCardTitle(section: ConfigCardSection): string {
  switch (section) {
    case 'provider':
      return uiText('home.provider.action');
    case 'tier':
      return uiText('memories.dotagents.policy.trigger');
    case 'lilka_free':
      return uiText('configCard.section.lilkaFree');
    case 'acp':
      return uiText('configCard.section.acp');
    case 'profile':
      return uiText('configCard.section.profile');
    case 'lilkagent':
      return uiText('configCard.section.lilkagent');
  }
}

function sectionLinkTarget(section: Exclude<ConfigCardSection, 'provider' | 'tier'>): { to: string; description: string } {
  switch (section) {
    case 'lilka_free':
      return { to: projectsHubPath('console', 'providers'), description: uiText('home.onboarding.chat.lilkaFreeStepDesc') };
    case 'acp':
      return { to: projectsHubPath('console', 'acp'), description: uiText('home.onboarding.chat.modeAcpDesc') };
    case 'profile':
      return { to: personalSettingsPath('account'), description: uiText('home.onboarding.nameHelp') };
    case 'lilkagent':
      return { to: lilkagentSettingsPath(), description: uiText('settings.lilkagent.description') };
  }
}

/** Inline configuration card requested by `request_user_config`. */
export const ConfigCardPreview = memo(function ConfigCardPreview({ section, title }: ConfigRenderMarker) {
  const linkInfo = section !== 'provider' && section !== 'tier' ? sectionLinkTarget(section) : null;
  return (
    <Panel as="div" radius={8} style={cardStyle}>
      <Text as="div" size={12} weight={600} style={cardTitleStyle}>
        {title ?? defaultCardTitle(section)}
      </Text>
      {section === 'provider' ? (
        <ProvidersTab />
      ) : section === 'tier' ? (
        <TierCard />
      ) : linkInfo ? (
        <div style={linkRowStyle}>
          <Text as="span" size={12} tone="muted">
            {linkInfo.description}
          </Text>
          <Link to={linkInfo.to} style={actionLinkStyle}>
            {uiText('configCard.openSurface')}
          </Link>
        </div>
      ) : null}
    </Panel>
  );
});
