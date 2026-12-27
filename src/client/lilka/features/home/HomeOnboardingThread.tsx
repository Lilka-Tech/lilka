import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { FormSelect } from '@/client/lilka/components/molecules/FormField/FormSelect';
import { UserMsg } from '@/client/lilka/components/molecules/UserMsg/UserMsg';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { readMockUser } from '@/client/lilka/features/account/account-session';
import { readStoredApiAuthSession } from '@/client/lilka/features/account/api-auth-session';
import { CHAT_CONTENT_MAX_WIDTH } from '@/client/lilka/features/chat/chatLayout';
import { ChatComposer, type ChatComposerAttachment, type CommandInvocation } from '@/client/lilka/features/chat/components/ChatComposer';
import { providerDisplayName } from '@/client/lilka/features/console/modelPresentation';
import { LilkaFreeSetupDialog } from '@/client/lilka/features/console/views/AiView/LilkaFreeWizard';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { isChoiceModel } from '@/client/lilka/utils/agent-cognitive-kind';
import { isLilkaFreeConfigured } from '@/client/lilka/utils/lilka-free-setup.client';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { isLilkaFreeModel } from '@/server/shared/helpers/lilka-free-model';
import type { UUID } from '@/server/shared/types/uuid';
import styles from './HomeOnboardingThread.module.css';
import type { HomeOnboardingMode, HomePendingOnboarding } from './home-onboarding-state';
import { hasConfiguredProviderCredentials, isKeylessLocalProvider, isLilkagentConfigured, resolveConfiguredUserName } from './lilkagent-onboarding.helpers';

const CUSTOM_PROVIDER_VALUE = '__custom__';

type OnboardingModelItem = {
  id: string;
  name: string;
  interactionKind?: 'generative' | 'choice' | 'embedding' | 'transcription' | 'media' | null;
  inputModalities?: string[] | null;
  outputModalities?: string[] | null;
  provider?: { id?: string; name?: string | null } | null;
};

type AcpProviderItem = {
  id: string;
  name: string;
  command: string;
  registryId?: string | null;
};

type AcpRegistryItem = {
  id: string;
  name: string;
  description: string;
  distributionType: string;
};

export function HomeWelcomeMessage({ onOpenSettings }: { onOpenSettings: () => void }) {
  const auth = useAuth();
  const userSettingsQuery = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const storedApiUserName = useMemo(() => readStoredApiAuthSession()?.user?.name ?? null, []);
  const storedMockUserName = useMemo(() => readMockUser()?.name ?? null, []);
  const authUserEmail = auth.user && 'email' in auth.user ? auth.user.email : null;
  const persistedName = resolveConfiguredUserName({
    localDisplayName: userSettingsQuery.data?.localDisplayName,
    activeAccountName: userSettingsQuery.data?.activeAccountName,
    authUserName: auth.user?.name,
    authUserEmail,
    storedApiUserName,
    storedMockUserName,
  });

  return (
    <div className={styles.scroller}>
      <div className={styles.thread} style={{ maxWidth: CHAT_CONTENT_MAX_WIDTH }}>
        <div className={styles.agentBubble}>
          <div className={styles.agentHeader}>
            <Icon name="Agents" size="sm" />
            <Text as="span" size={12} weight={600}>
              {uiText('settings.lilkagent.nav')}
            </Text>
          </div>
          <Text as="p" size={13} weight={600} tone="default">
            {persistedName
              ? uiText('home.onboarding.chat.welcomeTitleNamed', {
                  name: persistedName,
                })
              : uiText('home.onboarding.chat.welcomeTitle')}
          </Text>
          <Text as="p" size={13} tone="secondary" leading={1.5}>
            {uiText('home.onboarding.chat.welcomeMessage')}
          </Text>
          <div className={styles.actionsRow}>
            <Button variant="ghost" size="sm" onClick={onOpenSettings}>
              {uiText('home.onboarding.chat.configureAction')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function HomeOnboardingThread({
  pending,
  agent,
  onUpdatePending,
  onConfigured,
  onQueueUserMessage,
  onOpenSettings,
}: {
  pending: HomePendingOnboarding;
  agent: AgentResponse | null;
  onUpdatePending: (patch: Partial<HomePendingOnboarding>) => void;
  onConfigured: (agentId: string) => Promise<void> | void;
  onQueueUserMessage?: (payload: { text: string; attachments: ChatComposerAttachment[]; command?: CommandInvocation }) => void;
  onOpenSettings?: () => void;
}) {
  const auth = useAuth();
  const utils = trpc.useUtils();
  const userSettingsQuery = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const providersQuery = trpc.providerRouter.queryProviders.useQuery();
  const modelsQuery = trpc.modelRouter.queryModels.useQuery();
  const acpProvidersQuery = trpc.acpRouter.queryAcpProviders.useQuery();
  const acpRegistryQuery = trpc.acpRouter.queryAcpRegistry.useQuery();
  const freeSetupQuery = trpc.freeSetupRouter.describeFreeSetup.useQuery();

  const updateUserSettings = trpc.userSettingsRouter.updateUserSettings.useMutation({
    onSuccess: () => utils.userSettingsRouter.queryUserSettings.invalidate(),
  });
  const createProvider = trpc.providerRouter.createProvider.useMutation({
    onSuccess: () => utils.providerRouter.queryProviders.invalidate(),
  });
  const updateProvider = trpc.providerRouter.updateProvider.useMutation({
    onSuccess: () => utils.providerRouter.queryProviders.invalidate(),
  });
  const testProvider = trpc.providerRouter.testProvider.useMutation();
  const installAcp = trpc.acpRouter.installFromRegistry.useMutation({
    onSuccess: async () => {
      await utils.acpRouter.queryAcpProviders.invalidate();
      await utils.acpRouter.queryAcpRegistry.invalidate();
    },
  });
  const updateAgent = trpc.agentRouter.updateAgent.useMutation({
    onSuccess: () => utils.agentRouter.queryAgents.invalidate(),
  });

  const storedApiUserName = useMemo(() => readStoredApiAuthSession()?.user?.name ?? null, []);
  const storedMockUserName = useMemo(() => readMockUser()?.name ?? null, []);
  const authUserEmail = auth.user && 'email' in auth.user ? auth.user.email : null;
  const persistedName = resolveConfiguredUserName({
    localDisplayName: userSettingsQuery.data?.localDisplayName,
    activeAccountName: userSettingsQuery.data?.activeAccountName,
    authUserName: auth.user?.name,
    authUserEmail,
    storedApiUserName,
    storedMockUserName,
  });

  const [nameInput, setNameInput] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const nameSavedValue = pending.nameSavedValue;
  const identityResolved = !auth.isLoading && !userSettingsQuery.isLoading && Boolean(userSettingsQuery.data);
  const needsNamePrompt = Boolean(identityResolved && !persistedName && !nameSavedValue);

  const mode: HomeOnboardingMode | null = pending.mode;
  const selectedProviderId = pending.selectedProviderId;
  const isCustomProvider = pending.isCustomProvider;
  const customProviderName = pending.customProviderName;
  const customProviderBaseUrl = pending.customProviderBaseUrl;
  const acpSearch = pending.acpSearch;
  const selectedAcpId = pending.selectedAcpId;

  const [apiKeyInput, setApiKeyInput] = useState('');
  const [customApiKeyInput, setCustomApiKeyInput] = useState('');
  const [providerSaving, setProviderSaving] = useState(false);
  const [providerFeedback, setProviderFeedback] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);
  const [selectedModelId, setSelectedModelId] = useState('');

  const [installingRegistryId, setInstallingRegistryId] = useState<string | null>(null);
  const [acpFeedback, setAcpFeedback] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);

  const [lilkaFreeDialogOpen, setLilkaFreeDialogOpen] = useState(false);

  const [savingAgent, setSavingAgent] = useState(false);
  const [agentError, setAgentError] = useState<string | null>(null);

  const agentAlreadyConfigured = isLilkagentConfigured(agent);

  const selectableProviders = useMemo(
    () => (providersQuery.data ?? []).filter((provider) => provider.name !== ProviderName.LILKA_FREE && provider.name !== 'custom-models'),
    [providersQuery.data],
  );

  const selectedProvider = useMemo(
    () => (isCustomProvider ? null : (selectableProviders.find((provider) => provider.id === selectedProviderId) ?? null)),
    [isCustomProvider, selectableProviders, selectedProviderId],
  );

  const selectedProviderHasAuth = selectedProvider ? hasConfiguredProviderCredentials(selectedProvider) : false;
  const selectedProviderIsLocal = selectedProvider ? isKeylessLocalProvider(selectedProvider) : false;

  const providerModels = useMemo(() => {
    if (!selectedProvider) return [];
    const models = (modelsQuery.data ?? []) as OnboardingModelItem[];
    return models.filter((model) => {
      if (isChoiceModel(model)) return false;
      return model.provider?.id === selectedProvider.id || model.provider?.name === selectedProvider.name;
    });
  }, [modelsQuery.data, selectedProvider]);

  const selectedProviderReady = Boolean(selectedProvider && (selectedProviderHasAuth || (selectedProviderIsLocal && providerModels.length > 0)));

  useEffect(() => {
    if (!providerModels.length) {
      setSelectedModelId('');
      return;
    }
    if (!providerModels.some((model) => model.id === selectedModelId)) {
      setSelectedModelId(providerModels[0]?.id ?? '');
    }
  }, [providerModels, selectedModelId]);

  const lilkaFreeConfigured = isLilkaFreeConfigured(freeSetupQuery.data);
  const lilkaFreeModel = useMemo(() => {
    const models = (modelsQuery.data ?? []) as OnboardingModelItem[];
    return models.find((model) => isLilkaFreeModel(model)) ?? null;
  }, [modelsQuery.data]);

  const installedAcpProviders = useMemo(() => (acpProvidersQuery.data ?? []) as unknown as AcpProviderItem[], [acpProvidersQuery.data]);
  const allRegistryAcpAgents = useMemo(() => {
    const installedRegistryIds = new Set(installedAcpProviders.map((provider) => provider.registryId).filter(Boolean));
    return ((acpRegistryQuery.data?.agents ?? []) as AcpRegistryItem[]).filter(
      (entry) => entry.distributionType !== 'unsupported' && !installedRegistryIds.has(entry.id),
    );
  }, [acpRegistryQuery.data?.agents, installedAcpProviders]);

  const normalizedAcpSearch = acpSearch.trim().toLowerCase();
  const filteredRegistryAcpAgents = useMemo(() => {
    if (!normalizedAcpSearch) return allRegistryAcpAgents;
    return allRegistryAcpAgents.filter(
      (entry) =>
        entry.name.toLowerCase().includes(normalizedAcpSearch) ||
        entry.id.toLowerCase().includes(normalizedAcpSearch) ||
        entry.description.toLowerCase().includes(normalizedAcpSearch),
    );
  }, [allRegistryAcpAgents, normalizedAcpSearch]);

  useEffect(() => {
    if (!selectedAcpId && installedAcpProviders.length > 0) {
      onUpdatePending({ selectedAcpId: installedAcpProviders[0]?.id ?? '' });
    }
  }, [installedAcpProviders, onUpdatePending, selectedAcpId]);

  const handleSaveName = async () => {
    const trimmed = nameInput.trim();
    if (!trimmed || !userSettingsQuery.data) return;
    setNameError(null);
    try {
      await updateUserSettings.mutateAsync({
        id: userSettingsQuery.data.id,
        localDisplayName: trimmed,
      });
      onUpdatePending({ nameSavedValue: trimmed });
    } catch (error) {
      setNameError(error instanceof Error ? error.message : uiText('common.unavailable'));
    }
  };

  const handleSaveProviderKey = async () => {
    if (!selectedProvider) return;
    const trimmedKey = apiKeyInput.trim();
    if (!trimmedKey && !selectedProviderIsLocal) return;
    setProviderSaving(true);
    setProviderFeedback(null);
    try {
      if (trimmedKey) {
        await updateProvider.mutateAsync({
          id: selectedProvider.id,
          name: selectedProvider.name,
          baseUrl: selectedProvider.baseUrl,
          apiKey: trimmedKey,
        });
      }
      const testResult = await testProvider.mutateAsync(selectedProvider.id);
      await utils.providerRouter.queryProviders.invalidate();
      await utils.modelRouter.queryModels.invalidate();
      setApiKeyInput('');
      if (testResult.ok) {
        setProviderFeedback({
          tone: 'success',
          text: uiText('home.onboarding.chat.keySavedModels', {
            count: testResult.modelCount ?? 0,
          }),
        });
      } else {
        setProviderFeedback({
          tone: 'error',
          text: testResult.error ?? uiText('console.provider.test.failed.try.again.4a937c'),
        });
      }
    } catch (error) {
      setProviderFeedback({
        tone: 'error',
        text: error instanceof Error ? error.message : uiText('console.provider.test.failed.1cf592'),
      });
    } finally {
      setProviderSaving(false);
    }
  };

  const handleCreateCustomProvider = async () => {
    const trimmedName = customProviderName.trim();
    const trimmedBaseUrl = customProviderBaseUrl.trim();
    const trimmedKey = customApiKeyInput.trim();
    if (!trimmedName || !trimmedBaseUrl) return;
    setProviderSaving(true);
    setProviderFeedback(null);
    try {
      const created = await createProvider.mutateAsync({
        name: trimmedName,
        baseUrl: trimmedBaseUrl,
        ...(trimmedKey ? { apiKey: trimmedKey } : {}),
      });
      const testResult = await testProvider.mutateAsync(created.id);
      await utils.providerRouter.queryProviders.invalidate();
      await utils.modelRouter.queryModels.invalidate();
      setCustomApiKeyInput('');
      onUpdatePending({
        isCustomProvider: false,
        selectedProviderId: created.id,
        customProviderName: '',
        customProviderBaseUrl: '',
      });
      if (testResult.ok) {
        setProviderFeedback({
          tone: 'success',
          text: uiText('home.onboarding.chat.keySavedModels', {
            count: testResult.modelCount ?? 0,
          }),
        });
      } else {
        setProviderFeedback({
          tone: 'error',
          text: testResult.error ?? uiText('console.provider.test.failed.try.again.4a937c'),
        });
      }
    } catch (error) {
      setProviderFeedback({
        tone: 'error',
        text: error instanceof Error ? error.message : uiText('console.provider.test.failed.1cf592'),
      });
    } finally {
      setProviderSaving(false);
    }
  };

  const handleInstallAcp = async (registryId: string) => {
    setInstallingRegistryId(registryId);
    setAcpFeedback(null);
    try {
      const installed = (await installAcp.mutateAsync({
        registryId,
      })) as unknown as AcpProviderItem;
      if (installed?.id) onUpdatePending({ selectedAcpId: installed.id });
      setAcpFeedback({
        tone: 'success',
        text: uiText('home.onboarding.chat.acpInstalled', {
          name: installed?.name ?? registryId,
        }),
      });
    } catch (error) {
      setAcpFeedback({
        tone: 'error',
        text: error instanceof Error ? error.message : uiText('console.could.not.install.the.acp.agent.39e8d5'),
      });
    } finally {
      setInstallingRegistryId(null);
    }
  };

  const handleApplyAndContinue = async (entry: { type: 'model' | 'acp'; id: UUID }) => {
    if (!agent?.id || savingAgent) return;
    setSavingAgent(true);
    setAgentError(null);
    try {
      await updateAgent.mutateAsync({
        id: agent.id,
        executionSequence: [entry],
      });
      await Promise.all([utils.agentRouter.queryAgents.invalidate(), utils.messageRouter.queryExecutorReadiness.invalidate()]);
      await onConfigured(agent.id);
    } catch (error) {
      setAgentError(error instanceof Error ? error.message : uiText('agentRuntime.saveModelFailed'));
      setSavingAgent(false);
    }
  };

  const handleSendWithExistingConfig = async () => {
    if (!agent?.id || savingAgent) return;
    setSavingAgent(true);
    setAgentError(null);
    try {
      await onConfigured(agent.id);
    } catch (error) {
      setAgentError(error instanceof Error ? error.message : uiText('agentRuntime.saveModelFailed'));
      setSavingAgent(false);
    }
  };

  const hasQueuedMessage = Boolean(pending.text.trim());
  const finishButtonLabel = savingAgent
    ? uiText('common.saving')
    : hasQueuedMessage
      ? uiText('home.onboarding.finishAndSend')
      : uiText('home.onboarding.finish');
  const providerSelectValue = isCustomProvider ? CUSTOM_PROVIDER_VALUE : selectedProviderId;

  return (
    <div className={styles.root}>
      <div className={styles.scroller}>
        <div className={styles.thread} style={{ maxWidth: CHAT_CONTENT_MAX_WIDTH }}>
          {hasQueuedMessage ? <UserMsg text={pending.text} /> : null}

          {/* Message 1: lilkagent explains that a provider, Lilka Free, or ACP must be configured */}
          <div className={styles.agentBubble}>
            <div className={styles.agentHeader}>
              <Icon name="Agents" size="sm" />
              <Text as="span" size={12} weight={600}>
                {uiText('settings.lilkagent.nav')}
              </Text>
            </div>
            <Text as="p" size={13} tone="default" leading={1.5}>
              {hasQueuedMessage ? uiText('home.onboarding.chat.introMessage') : uiText('home.onboarding.chat.proactiveIntroMessage')}
            </Text>
            {agentAlreadyConfigured && hasQueuedMessage ? (
              <div className={styles.actionsRow}>
                <Button variant="primary" size="sm" disabled={savingAgent} onClick={() => void handleSendWithExistingConfig()}>
                  {finishButtonLabel}
                </Button>
              </div>
            ) : null}
          </div>

          {/* Optional name prompt ONLY when identity finished loading and no name is saved yet */}
          {needsNamePrompt || nameSavedValue ? (
            <div className={styles.agentBubble}>
              <Text as="p" size={13} weight={600} tone="default">
                {uiText('home.onboarding.nameLabel')}
              </Text>
              {nameSavedValue ? (
                <InlineStatus tone="success" compact>
                  {uiText('home.onboarding.chat.nameSaved', {
                    name: nameSavedValue,
                  })}
                </InlineStatus>
              ) : (
                <div className={styles.fieldRow}>
                  <div className={styles.fieldGrow}>
                    <FormField
                      label={uiText('settings.username.label')}
                      placeholder={uiText('settings.username.placeholder')}
                      value={nameInput}
                      onChange={(event) => setNameInput(event.target.value)}
                      maxLength={80}
                    />
                  </div>
                  <Button variant="primary" size="sm" disabled={!nameInput.trim() || updateUserSettings.isPending} onClick={() => void handleSaveName()}>
                    {uiText('settings.username.save')}
                  </Button>
                </div>
              )}
              {nameError ? (
                <InlineStatus tone="error" compact>
                  {nameError}
                </InlineStatus>
              ) : null}
            </div>
          ) : null}

          {/* Message 2: selector for Lilka Free vs API Key / Private Provider vs ACP */}
          <div className={styles.agentBubble}>
            <Text as="p" size={13} weight={600} tone="default">
              {uiText('home.onboarding.chat.chooseModeTitle')}
            </Text>
            <div className={styles.modeGrid}>
              <button
                type="button"
                className={styles.modeOption}
                data-selected={mode === 'lilka-free'}
                aria-pressed={mode === 'lilka-free'}
                onClick={() => {
                  onUpdatePending({ mode: 'lilka-free' });
                  setAgentError(null);
                }}
              >
                <div className={styles.modeTitleRow}>
                  <Text as="strong" size={13} weight={600}>
                    {uiText('lilkaFree.name')}
                  </Text>
                  <Chip tone={lilkaFreeConfigured ? 'ok' : 'accent'}>
                    {lilkaFreeConfigured ? uiText('components.configured.949a53') : uiText('home.onboarding.chat.freeBadge')}
                  </Chip>
                </div>
                <Text as="span" size={12} tone="secondary" leading={1.4}>
                  {uiText('home.onboarding.chat.modeLilkaFreeDesc')}
                </Text>
              </button>

              <button
                type="button"
                className={styles.modeOption}
                data-selected={mode === 'api-key'}
                aria-pressed={mode === 'api-key'}
                onClick={() => {
                  onUpdatePending({ mode: 'api-key' });
                  setAgentError(null);
                }}
              >
                <Text as="strong" size={13} weight={600}>
                  {uiText('home.onboarding.chat.modeApiKeyTitle')}
                </Text>
                <Text as="span" size={12} tone="secondary" leading={1.4}>
                  {uiText('home.onboarding.chat.modeApiKeyDesc')}
                </Text>
              </button>

              <button
                type="button"
                className={styles.modeOption}
                data-selected={mode === 'acp'}
                aria-pressed={mode === 'acp'}
                onClick={() => {
                  onUpdatePending({ mode: 'acp' });
                  setAgentError(null);
                }}
              >
                <Text as="strong" size={13} weight={600}>
                  {uiText('home.onboarding.chat.modeAcpTitle')}
                </Text>
                <Text as="span" size={12} tone="secondary" leading={1.4}>
                  {uiText('home.onboarding.chat.modeAcpDesc')}
                </Text>
              </button>
            </div>
          </div>

          {/* Message 3 (Lilka Free): Free provider proxy wizard */}
          {mode === 'lilka-free' ? (
            <div className={styles.agentBubble}>
              <Text as="p" size={13} weight={600} tone="default">
                {uiText('home.onboarding.chat.lilkaFreeStepTitle')}
              </Text>
              <Text as="p" size={12} tone="secondary" leading={1.5}>
                {uiText('home.onboarding.chat.lilkaFreeStepDesc')}
              </Text>
              <Stack gap={12}>
                <InlineStatus tone={lilkaFreeConfigured ? 'success' : 'info'} compact>
                  {lilkaFreeConfigured ? uiText('home.onboarding.chat.lilkaFreeReady') : uiText('home.onboarding.chat.lilkaFreePending')}
                </InlineStatus>
                <div className={styles.actionsRow}>
                  <Button variant={lilkaFreeConfigured ? 'default' : 'primary'} size="sm" onClick={() => setLilkaFreeDialogOpen(true)}>
                    {lilkaFreeConfigured ? uiText('qa.free.manage') : uiText('lilkaFree.setup')}
                  </Button>
                  {lilkaFreeConfigured && lilkaFreeModel ? (
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={!agent?.id || savingAgent}
                      onClick={() =>
                        void handleApplyAndContinue({
                          type: 'model',
                          id: lilkaFreeModel.id as UUID,
                        })
                      }
                    >
                      {finishButtonLabel}
                    </Button>
                  ) : null}
                </div>
              </Stack>
              {agentError ? (
                <InlineStatus tone="error" compact>
                  {agentError}
                </InlineStatus>
              ) : null}
            </div>
          ) : null}

          {/* Message 3 (API Key / Private provider): Provider + API key or Private provider + Model selector */}
          {mode === 'api-key' ? (
            <div className={styles.agentBubble}>
              <Text as="p" size={13} weight={600} tone="default">
                {uiText('home.onboarding.chat.providerStepTitle')}
              </Text>
              <Stack gap={12}>
                <FormSelect
                  label={uiText('home.onboarding.chat.providerLabel')}
                  aria-label={uiText('home.onboarding.chat.providerLabel')}
                  value={providerSelectValue}
                  onChange={(event) => {
                    const value = event.target.value;
                    setApiKeyInput('');
                    setCustomApiKeyInput('');
                    setProviderFeedback(null);
                    setSelectedModelId('');
                    if (value === CUSTOM_PROVIDER_VALUE) {
                      onUpdatePending({
                        isCustomProvider: true,
                        selectedProviderId: '',
                      });
                    } else {
                      onUpdatePending({
                        isCustomProvider: false,
                        selectedProviderId: value,
                      });
                    }
                  }}
                >
                  <option value="">{uiText('home.onboarding.chat.providerPlaceholder')}</option>
                  <option value={CUSTOM_PROVIDER_VALUE}>{uiText('home.onboarding.chat.privateProviderOption')}</option>
                  {selectableProviders.map((provider) => {
                    const configured = hasConfiguredProviderCredentials(provider);
                    return (
                      <option key={provider.id} value={provider.id}>
                        {providerDisplayName(provider.name)}
                        {configured ? ` · ${uiText('components.configured.949a53')}` : ''}
                      </option>
                    );
                  })}
                </FormSelect>

                {isCustomProvider ? (
                  <div className={styles.customProviderBox}>
                    <Text as="p" size={12} weight={600} tone="default">
                      {uiText('home.onboarding.chat.privateProviderTitle')}
                    </Text>
                    <Text as="p" size={12} tone="secondary" leading={1.4}>
                      {uiText('home.onboarding.chat.privateProviderDesc')}
                    </Text>
                    <FormField
                      label={uiText('home.onboarding.chat.privateProviderNameLabel')}
                      placeholder={uiText('home.onboarding.chat.privateProviderNamePlaceholder')}
                      value={customProviderName}
                      onChange={(event) =>
                        onUpdatePending({
                          customProviderName: event.target.value,
                        })
                      }
                      maxLength={80}
                    />
                    <FormField
                      label={uiText('home.onboarding.chat.privateProviderBaseUrlLabel')}
                      placeholder={uiText('home.onboarding.chat.privateProviderBaseUrlPlaceholder')}
                      value={customProviderBaseUrl}
                      onChange={(event) =>
                        onUpdatePending({
                          customProviderBaseUrl: event.target.value,
                        })
                      }
                    />
                    <FormField
                      type="password"
                      label={uiText('home.onboarding.chat.privateProviderKeyLabel')}
                      placeholder={uiText('home.onboarding.chat.apiKeyPlaceholder')}
                      value={customApiKeyInput}
                      onChange={(event) => setCustomApiKeyInput(event.target.value)}
                    />
                    <div className={styles.actionsRow}>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={!customProviderName.trim() || !customProviderBaseUrl.trim() || providerSaving}
                        onClick={() => void handleCreateCustomProvider()}
                      >
                        {providerSaving ? uiText('common.saving') : uiText('home.onboarding.chat.savePrivateProvider')}
                      </Button>
                    </div>
                  </div>
                ) : null}

                {selectedProvider ? (
                  <>
                    <div className={styles.fieldRow}>
                      <div className={styles.fieldGrow}>
                        <FormField
                          type="password"
                          label={selectedProviderHasAuth ? uiText('home.onboarding.chat.replaceKeyLabel') : uiText('home.onboarding.chat.apiKeyLabel')}
                          placeholder={uiText('home.onboarding.chat.apiKeyPlaceholder')}
                          value={apiKeyInput}
                          onChange={(event) => setApiKeyInput(event.target.value)}
                        />
                      </div>
                      <Button
                        variant={selectedProviderHasAuth ? 'default' : 'primary'}
                        size="sm"
                        disabled={(!apiKeyInput.trim() && !selectedProviderIsLocal) || providerSaving}
                        onClick={() => void handleSaveProviderKey()}
                      >
                        {providerSaving ? uiText('common.saving') : uiText('home.onboarding.chat.saveKeyAction')}
                      </Button>
                    </div>

                    {providerFeedback ? (
                      <InlineStatus tone={providerFeedback.tone} compact>
                        {providerFeedback.text}
                      </InlineStatus>
                    ) : null}

                    {selectedProviderReady ? (
                      providerModels.length > 0 ? (
                        <FormSelect
                          label={uiText('home.onboarding.chat.modelLabel')}
                          aria-label={uiText('home.onboarding.chat.modelLabel')}
                          value={selectedModelId}
                          onChange={(event) => setSelectedModelId(event.target.value)}
                        >
                          {providerModels.map((model) => (
                            <option key={model.id} value={model.id}>
                              {model.name}
                            </option>
                          ))}
                        </FormSelect>
                      ) : (
                        <InlineStatus tone="info" compact>
                          {uiText('home.onboarding.chat.noModelsForProvider')}
                        </InlineStatus>
                      )
                    ) : null}

                    <div className={styles.actionsRow}>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={!selectedProviderReady || !selectedModelId || !agent?.id || savingAgent}
                        onClick={() =>
                          void handleApplyAndContinue({
                            type: 'model',
                            id: selectedModelId as UUID,
                          })
                        }
                      >
                        {finishButtonLabel}
                      </Button>
                    </div>
                  </>
                ) : providerFeedback ? (
                  <InlineStatus tone={providerFeedback.tone} compact>
                    {providerFeedback.text}
                  </InlineStatus>
                ) : null}
              </Stack>
              {agentError ? (
                <InlineStatus tone="error" compact>
                  {agentError}
                </InlineStatus>
              ) : null}
            </div>
          ) : null}

          {/* Message 3 (ACP): Full ACP agent selector + full searchable registry catalog */}
          {mode === 'acp' ? (
            <div className={styles.agentBubble}>
              <Text as="p" size={13} weight={600} tone="default">
                {uiText('home.onboarding.chat.acpStepTitle')}
              </Text>
              <Stack gap={12}>
                {installedAcpProviders.length > 0 ? (
                  <FormSelect
                    label={uiText('home.onboarding.chat.acpSelectLabel')}
                    aria-label={uiText('home.onboarding.chat.acpSelectLabel')}
                    value={selectedAcpId}
                    onChange={(event) => onUpdatePending({ selectedAcpId: event.target.value })}
                  >
                    <option value="">{uiText('agentRuntime.selector.acpPlaceholder')}</option>
                    {installedAcpProviders.map((provider) => (
                      <option key={provider.id} value={provider.id}>
                        {provider.name}
                      </option>
                    ))}
                  </FormSelect>
                ) : (
                  <InlineStatus tone="info" compact>
                    {uiText('home.onboarding.chat.noInstalledAcp')}
                  </InlineStatus>
                )}

                {allRegistryAcpAgents.length > 0 ? (
                  <div className={styles.acpList}>
                    <Text as="span" size={12} weight={600} tone="secondary">
                      {uiText('home.onboarding.chat.acpCatalogTitle')} ({filteredRegistryAcpAgents.length})
                    </Text>
                    <FormField
                      label={uiText('home.onboarding.chat.acpSearchLabel')}
                      placeholder={uiText('home.onboarding.chat.acpSearchPlaceholder')}
                      value={acpSearch}
                      onChange={(event) => onUpdatePending({ acpSearch: event.target.value })}
                    />
                    <div className={styles.acpCatalogScroll}>
                      {filteredRegistryAcpAgents.map((entry) => (
                        <div key={entry.id} className={styles.acpItem}>
                          <div className={styles.acpInfo}>
                            <Inline gap={6} align="center">
                              <Text as="span" size={12} weight={600}>
                                {entry.name}
                              </Text>
                              <Chip>{entry.distributionType}</Chip>
                            </Inline>
                            <Text as="span" size={11} tone="secondary">
                              {entry.description}
                            </Text>
                          </div>
                          <Button size="sm" variant="default" disabled={Boolean(installingRegistryId)} onClick={() => void handleInstallAcp(entry.id)}>
                            {installingRegistryId === entry.id ? uiText('common.saving') : uiText('home.onboarding.chat.installAcp')}
                          </Button>
                        </div>
                      ))}
                      {filteredRegistryAcpAgents.length === 0 ? (
                        <InlineStatus tone="info" compact>
                          {uiText('home.onboarding.chat.acpSearchEmpty')}
                        </InlineStatus>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {acpFeedback ? (
                  <InlineStatus tone={acpFeedback.tone} compact>
                    {acpFeedback.text}
                  </InlineStatus>
                ) : null}

                <div className={styles.actionsRow}>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!selectedAcpId || !agent?.id || savingAgent}
                    onClick={() =>
                      void handleApplyAndContinue({
                        type: 'acp',
                        id: selectedAcpId as UUID,
                      })
                    }
                  >
                    {finishButtonLabel}
                  </Button>
                </div>
              </Stack>
              {agentError ? (
                <InlineStatus tone="error" compact>
                  {agentError}
                </InlineStatus>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      <LilkaFreeSetupDialog
        open={lilkaFreeDialogOpen}
        onClose={() => {
          setLilkaFreeDialogOpen(false);
          void utils.freeSetupRouter.describeFreeSetup.invalidate();
          void utils.modelRouter.queryModels.invalidate();
          void utils.providerRouter.queryProviders.invalidate();
        }}
      />

      <ChatComposer
        disabled={hasQueuedMessage || !onQueueUserMessage}
        bypassExecutorPreflight
        onOpenAgentSettings={onOpenSettings}
        onSend={async (text, attachments, command) => {
          if (hasQueuedMessage || !onQueueUserMessage) return;
          if (!text.trim() && attachments.length === 0) return;
          onQueueUserMessage({ text, attachments, command });
        }}
      />
    </div>
  );
}
