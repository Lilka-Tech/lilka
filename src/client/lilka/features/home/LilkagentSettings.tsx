import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { TopBar, type TopBarTabDef } from '@/client/lilka/components/molecules/TopBar';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { AcpNativeOptions } from '@/client/lilka/features/console/views/AgentsView/tabs/AcpNativeOptions';
import { ConfigTab } from '@/client/lilka/features/console/views/AgentsView/tabs/ConfigTab';
import { PromptTab } from '@/client/lilka/features/console/views/AgentsView/tabs/PromptTab';
import { SkillsTab } from '@/client/lilka/features/console/views/AgentsView/tabs/SkillsTab';
import { AgentDotAgentsBindingsPanel } from '@/client/lilka/features/hooks';
import { projectsHubPath } from '@/client/lilka/features/settings/settings-navigation';
import { AgentRuntimeSection } from '@/client/lilka/features/workshop/editors/agents/AgentRuntimeSection';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { findGlobalLilkagent, isLilkagentConfigured } from './lilkagent-onboarding.helpers';

type LilkagentTabId = 'model' | 'prompt' | 'tools' | 'hooks';

type AcpProviderListItem = {
  id: string;
  name: string;
  command: string;
  args?: string[];
  envData?: Record<string, string>;
};

function activeBackendLabel(agent: AgentResponse): string | null {
  const first = agent.executionSequence?.[0];
  if (typeof first?.name === 'string' && first.name.trim()) return first.name;
  if (typeof agent.model?.name === 'string' && agent.model.name.trim()) return agent.model.name;
  if (typeof agent.acpProvider?.name === 'string' && agent.acpProvider.name.trim()) return agent.acpProvider.name;
  return null;
}

function resolveActiveAcpProviderId(agent: AgentResponse | null): string | null {
  if (!agent) return null;
  const first = agent.executionSequence?.[0];
  if (first) return first.type === 'acp' ? String(first.id) : null;
  if (agent.model?.id) return null;
  return agent.acpProvider?.id ? String(agent.acpProvider.id) : null;
}

export interface LilkagentSettingsProps {
  onBackToChat?: () => void;
}

/**
 * Dedicated configuration surface for the global `lilkagent`, opened from
 * the settings button next to the attachment trigger in the Lil K-agent chat composer.
 */
export function LilkagentSettings({ onBackToChat }: LilkagentSettingsProps) {
  const navigate = useNavigate();
  const utils = trpc.useUtils();
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 15_000 });
  const acpProvidersQuery = trpc.acpRouter.queryAcpProviders.useQuery(undefined, { staleTime: 30_000 });
  const updateAgentMutation = trpc.agentRouter.updateAgent.useMutation();
  const lilkagent = useMemo(() => findGlobalLilkagent((agentsQuery.data ?? []) as AgentResponse[]), [agentsQuery.data]);
  const [tab, setTab] = useState<LilkagentTabId>('model');
  const [acpOptionsError, setAcpOptionsError] = useState<string | null>(null);

  const tabs: TopBarTabDef[] = useMemo(
    () => [
      { id: 'model', label: uiText('settings.lilkagent.tab.model'), icon: 'Model' },
      { id: 'prompt', label: uiText('components.system.prompt.8269be'), icon: 'Prompt' },
      { id: 'tools', label: uiText('settings.lilkagent.tab.tools'), icon: 'Tool' },
      { id: 'hooks', label: uiText('console.nav.hooks'), icon: 'Zap' },
    ],
    [],
  );

  const backendLabel = lilkagent ? activeBackendLabel(lilkagent) : null;
  const configured = isLilkagentConfigured(lilkagent);
  const activeAcpProviderId = resolveActiveAcpProviderId(lilkagent);
  const activeAcpProvider = useMemo(() => {
    if (!activeAcpProviderId) return null;
    const providers = (acpProvidersQuery.data ?? []) as AcpProviderListItem[];
    return providers.find((provider) => provider.id === activeAcpProviderId) ?? null;
  }, [acpProvidersQuery.data, activeAcpProviderId]);

  const handleRuntimeSaved = useCallback(() => {
    setAcpOptionsError(null);
    void utils.messageRouter.queryExecutorReadiness.invalidate();
  }, [utils.messageRouter]);

  const handleSaveAcpOptions = useCallback(
    async (options: Record<string, unknown>) => {
      if (!lilkagent) return;
      try {
        await updateAgentMutation.mutateAsync({ id: lilkagent.id, acpOptions: options });
        setAcpOptionsError(null);
        await Promise.all([utils.agentRouter.queryAgents.invalidate(), utils.messageRouter.queryExecutorReadiness.invalidate()]);
      } catch (cause) {
        setAcpOptionsError(cause instanceof Error ? cause.message : uiText('agentRuntime.saveModelFailed'));
      }
    },
    [lilkagent, updateAgentMutation, utils.agentRouter, utils.messageRouter],
  );

  const handleBack = useCallback(() => {
    if (onBackToChat) {
      onBackToChat();
      return;
    }
    navigate(projectsHubPath('home'));
  }, [navigate, onBackToChat]);

  return (
    <ContentShell
      breadcrumbs={[uiText('home.title'), uiText('chat.settings.cfe85a')]}
      title={uiText('settings.lilkagent.nav')}
      description={uiText('settings.lilkagent.description')}
      icon="Agents"
      headerActions={
        <Inline gap={8} align="center">
          {lilkagent ? <Chip tone={configured ? 'ok' : 'default'}>{backendLabel ?? uiText('settings.lilkagent.notConfiguredBadge')}</Chip> : null}
          <Button variant="ghost" size="sm" leftIcon={<Icon name="Chat" size="sm" />} onClick={handleBack} data-testid="lilkagent-settings-back-to-chat">
            {uiText('settings.lilkagent.backToChat')}
          </Button>
        </Inline>
      }
    >
      <Stack gap={16}>
        {agentsQuery.isLoading && !lilkagent ? (
          <InlineStatus icon="Refresh">{uiText('workshop.loading.agent.405a28')}</InlineStatus>
        ) : agentsQuery.isError && !lilkagent ? (
          <EmptyState
            icon="X"
            title={uiText('workshop.failed.to.load.agent.c31140')}
            description={agentsQuery.error?.message ?? uiText('components.try.again.7f7abc')}
            tone="error"
            density="inline"
            actions={[{ label: uiText('components.try.again.04fc24'), onClick: () => void agentsQuery.refetch() }]}
          />
        ) : !lilkagent ? (
          <EmptyState
            icon="Agents"
            title={uiText('console.agent.not.found.3f5bdb')}
            description={uiText('settings.lilkagent.missingDescription')}
            density="inline"
          />
        ) : (
          <>
            {!configured ? (
              <InlineStatus tone="info">
                <Inline gap={10} align="center" wrap>
                  <span>{uiText('settings.lilkagent.notConfiguredHint')}</span>
                  <Button size="sm" variant="default" onClick={() => navigate(projectsHubPath('console', 'providers'))}>
                    {uiText('home.onboarding.tabProviders')}
                  </Button>
                  <Button size="sm" variant="default" onClick={() => navigate(projectsHubPath('console', 'acp'))}>
                    {uiText('home.onboarding.tabAcp')}
                  </Button>
                </Inline>
              </InlineStatus>
            ) : null}

            <TopBar ariaLabel={uiText('settings.lilkagent.tabsAria')} tabs={tabs} activeTab={tab} onTabChange={(id) => setTab(id as LilkagentTabId)} />

            {tab === 'model' ? (
              <Stack gap={16}>
                <CollapsibleCard
                  defaultExpanded
                  title={uiText('agentRuntime.selector.label')}
                  subtitle={uiText('agentRuntime.selector.executionTypeHint')}
                  right={
                    <Inline gap={6}>
                      <Button size="sm" variant="ghost" onClick={() => navigate(projectsHubPath('console', 'providers'))}>
                        {uiText('home.onboarding.tabProviders')}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => navigate(projectsHubPath('console', 'acp'))}>
                        {uiText('home.onboarding.tabAcp')}
                      </Button>
                    </Inline>
                  }
                >
                  <Stack gap={16}>
                    <AgentRuntimeSection agent={lilkagent} embedded onSaved={handleRuntimeSaved} />
                    {activeAcpProvider ? (
                      <>
                        <AcpNativeOptions provider={activeAcpProvider} saved={lilkagent.acpOptions} onChange={(next) => void handleSaveAcpOptions(next)} />
                        {acpOptionsError ? (
                          <InlineStatus tone="error" role="alert">
                            {acpOptionsError}
                          </InlineStatus>
                        ) : null}
                      </>
                    ) : null}
                  </Stack>
                </CollapsibleCard>
                <ConfigTab agent={lilkagent} />
              </Stack>
            ) : null}

            {tab === 'prompt' ? <PromptTab agent={lilkagent} /> : null}

            {tab === 'tools' ? <SkillsTab agent={lilkagent} onOpenMarketplace={() => navigate(projectsHubPath('marketplace'))} /> : null}

            {tab === 'hooks' ? <AgentDotAgentsBindingsPanel projectId={null} agentName={lilkagent.name} /> : null}
          </>
        )}
      </Stack>
    </ContentShell>
  );
}
