import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { TopBar, type TopBarTabDef } from '@/client/lilka/components/molecules/TopBar';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { ConfigTab } from '@/client/lilka/features/console/views/AgentsView/tabs/ConfigTab';
import { PromptTab } from '@/client/lilka/features/console/views/AgentsView/tabs/PromptTab';
import { SkillsTab } from '@/client/lilka/features/console/views/AgentsView/tabs/SkillsTab';
import { findGlobalLilkagent, isLilkagentConfigured } from '@/client/lilka/features/home/lilkagent-onboarding.helpers';
import { AgentRuntimeSection } from '@/client/lilka/features/workshop/editors/agents/AgentRuntimeSection';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { projectsHubPath } from './settings-navigation';

type LilkagentTabId = 'model' | 'prompt' | 'tools';

function activeBackendLabel(agent: AgentResponse): string | null {
  const first = agent.executionSequence?.[0];
  if (typeof first?.name === 'string' && first.name.trim()) return first.name;
  if (typeof agent.model?.name === 'string' && agent.model.name.trim()) return agent.model.name;
  if (typeof agent.acpProvider?.name === 'string' && agent.acpProvider.name.trim()) return agent.acpProvider.name;
  return null;
}

export function LilkagentSettings() {
  const navigate = useNavigate();
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 15_000 });
  const lilkagent = useMemo(() => findGlobalLilkagent((agentsQuery.data ?? []) as AgentResponse[]), [agentsQuery.data]);
  const [tab, setTab] = useState<LilkagentTabId>('model');

  const tabs: TopBarTabDef[] = useMemo(
    () => [
      { id: 'model', label: uiText('settings.lilkagent.tab.model'), icon: 'Model' },
      { id: 'prompt', label: uiText('components.system.prompt.8269be'), icon: 'Prompt' },
      { id: 'tools', label: uiText('settings.lilkagent.tab.tools'), icon: 'Tool' },
    ],
    [],
  );

  const backendLabel = lilkagent ? activeBackendLabel(lilkagent) : null;
  const configured = isLilkagentConfigured(lilkagent);

  return (
    <ContentShell
      breadcrumbs={[uiText('chat.settings.cfe85a'), uiText('settings.lilkagent.nav')]}
      title={uiText('settings.lilkagent.nav')}
      description={uiText('settings.lilkagent.description')}
      icon="Agents"
      headerActions={lilkagent ? <Chip tone={configured ? 'ok' : 'default'}>{backendLabel ?? uiText('settings.lilkagent.notConfiguredBadge')}</Chip> : null}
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
                  <AgentRuntimeSection agent={lilkagent} embedded />
                </CollapsibleCard>
                <ConfigTab agent={lilkagent} />
              </Stack>
            ) : null}

            {tab === 'prompt' ? <PromptTab agent={lilkagent} /> : null}

            {tab === 'tools' ? <SkillsTab agent={lilkagent} onOpenMarketplace={() => navigate(projectsHubPath('marketplace'))} /> : null}
          </>
        )}
      </Stack>
    </ContentShell>
  );
}
