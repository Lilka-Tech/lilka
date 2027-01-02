import { useEffect, useId, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { FormSelect } from '@/client/lilka/components/molecules/FormField/FormSelect';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Grid, Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';
import { resolveLocalApiUrl } from '@/client/lilka/config';
import styles from '@/client/lilka/features/ambient-capture/HandoffSettingsPanel.module.css';
import {
  classifyModelOrigin,
  formatExplicitModelLabel,
  type ModelOriginKind,
  type SlotCatalogModel,
  type SlotProviderInfo,
} from '@/client/lilka/features/ambient-capture/handoff-model-slots';
import { type ModelListItem, providerDisplayName } from '@/client/lilka/features/console/modelPresentation';
import { LocalModelDownloadDialog } from '@/client/lilka/features/console/views/SettingsView/tabs/LocalModelDownloadDialog';
import { queryTranscriptionHealth } from '@/client/lilka/features/console/views/SettingsView/tabs/transcription-health';
import { projectsHubPath } from '@/client/lilka/features/settings/settings-navigation';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { modelHasCapability } from '@/shared/models/model-capabilities';

type LocalWhisperCatalogEntry = {
  model: string;
  available: boolean;
  source: string;
  downloading: boolean;
  receivedBytes: number;
  totalBytes: number | null;
  error: string | null;
};

function formatOriginMeta(origin: ModelOriginKind | null, inheritedFromConsole: boolean): string {
  if (!origin) return uiText('handoff.slotOrigin.unconfigured');
  const base =
    origin === 'local' ? uiText('handoff.slotOrigin.local') : origin === 'acp' ? uiText('handoff.slotOrigin.acp') : uiText('handoff.slotOrigin.remote');
  return inheritedFromConsole ? `${base} · ${uiText('handoff.slotOrigin.consoleModels')}` : base;
}

function LocalWhisperReadinessPanel({
  activeWhisperModelName,
  localWeight,
  localModelError,
  health,
  healthError,
  disabled,
  onDownloadOrCancel,
  onRetest,
}: {
  activeWhisperModelName: string;
  localWeight: LocalWhisperCatalogEntry | undefined;
  localModelError: string | null;
  health: { ffmpeg: boolean; whisper: boolean } | null;
  healthError: boolean;
  disabled: boolean;
  onDownloadOrCancel: (downloading: boolean) => void;
  onRetest: () => void;
}) {
  const missingDeps = health ? [!health.ffmpeg && 'ffmpeg', !health.whisper && 'Whisper'].filter(Boolean).join(', ') : '';
  const healthMessage = healthError
    ? uiText('qa.audio.health.unreachable')
    : health === null
      ? uiText('components.checking.ffmpeg.and.whisper.9be292')
      : health.ffmpeg && health.whisper
        ? uiText('console.ffmpeg.and.whisper.are.available.on.this.mac.2bb73b')
        : uiText('console.missing.dependencies.install.them.to.use.local.transcription.bdb072', { value0: missingDeps });

  return (
    <Panel as="section" radius={12} padding={16}>
      <Stack gap={12}>
        <Inline align="center" justify="between" wrap gap={8}>
          <div>
            <Text as="div" size={13} weight={600}>
              {uiText('settings.transcription.localWhisperPrefix')} {activeWhisperModelName}
            </Text>
            <Text as="div" size={12} tone="muted">
              {uiText('settings.transcription.localInstalledNotice')}
            </Text>
          </div>
          <span className={styles.statusMeta}>{localWeight?.available ? uiText('voice.model.available') : uiText('voice.model.missing')}</span>
        </Inline>

        {localWeight ? (
          <Inline gap={10} align="center" wrap>
            {localWeight.downloading ? (
              <Text as="span" size={12} tone="muted">
                {uiText('voice.model.downloading')} {Math.round(localWeight.receivedBytes / 1048576)} {uiText('units.megabytes')}
                {localWeight.totalBytes ? ` / ${Math.round(localWeight.totalBytes / 1048576)} ${uiText('units.megabytes')}` : ''}
              </Text>
            ) : null}
            {!localWeight.available || localWeight.downloading ? (
              <Button type="button" size="sm" variant="default" disabled={disabled} onClick={() => onDownloadOrCancel(localWeight.downloading)}>
                {uiText(localWeight.downloading ? 'voice.model.cancel' : 'voice.model.download')}
              </Button>
            ) : null}
            <a href={localWeight.source} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>
              {uiText('voice.model.source')}
            </a>
            {localWeight.error ? <InlineStatus tone="error">{uiText('voice.model.downloadError')}</InlineStatus> : null}
          </Inline>
        ) : null}
        {localModelError ? <InlineStatus tone="error">{localModelError}</InlineStatus> : null}

        <Inline gap={8} align="center" wrap>
          <InlineStatus tone={healthError || (health && (!health.ffmpeg || !health.whisper)) ? 'error' : undefined} compact>
            {healthMessage}
          </InlineStatus>
          <Button type="button" size="sm" variant="ghost" onClick={onRetest}>
            {uiText('qa.retest')}
          </Button>
        </Inline>
      </Stack>
    </Panel>
  );
}

/**
 * Selects which transcription model (from `Console › Models`) is active for
 * voice prompts, audio transcription tools and recordings — with explicit
 * provider/origin visibility and no opaque default fallback.
 */
export function TranscriptionSettingsBody() {
  const navigate = useNavigate();
  const utils = trpc.useUtils();
  const modelSelectId = useId();
  const settings = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const modelsQuery = trpc.modelRouter.queryModels.useQuery(undefined, { staleTime: 30_000 });
  const providersQuery = trpc.providerRouter.queryProviders.useQuery(undefined, { staleTime: 30_000 });

  const update = trpc.userSettingsRouter.updateUserSettings.useMutation({
    onSuccess: () => void utils.userSettingsRouter.queryUserSettings.invalidate(),
  });

  const inheritedConsoleModelId = settings.data?.defaultCapabilityModels?.transcription?.modelId ?? '';
  const effectivePersistedModelId = settings.data?.transcriptionModelId ?? inheritedConsoleModelId;

  const [selectedModelId, setSelectedModelId] = useState(() => effectivePersistedModelId);
  const [credentialId, setCredentialId] = useState(() => settings.data?.transcriptionCredentialId ?? '');
  const [language, setLanguage] = useState(() => settings.data?.transcriptionLanguage ?? '');

  useEffect(() => {
    if (!settings.data) return;
    setSelectedModelId(settings.data.transcriptionModelId ?? settings.data.defaultCapabilityModels?.transcription?.modelId ?? '');
    setCredentialId(settings.data.transcriptionCredentialId ?? '');
    setLanguage(settings.data.transcriptionLanguage ?? '');
  }, [settings.data]);

  const transcriptionModels = useMemo(() => {
    const raw = (modelsQuery.data ?? []) as unknown as ModelListItem[];
    return raw
      .filter((model) => modelHasCapability(model, 'transcription'))
      .sort((left, right) => {
        const providerCmp = providerDisplayName(left.provider?.name).localeCompare(providerDisplayName(right.provider?.name));
        return providerCmp !== 0 ? providerCmp : left.name.localeCompare(right.name);
      });
  }, [modelsQuery.data]);

  const selectedModel = useMemo(() => transcriptionModels.find((model) => model.id === selectedModelId) ?? null, [selectedModelId, transcriptionModels]);
  const selectedProvider = useMemo(
    () => (providersQuery.data ?? []).find((provider) => provider.id === selectedModel?.provider?.id) ?? null,
    [providersQuery.data, selectedModel?.provider?.id],
  );

  const isLocalWhisper = selectedModel?.provider?.name === 'whisper-local';
  const isLocalOnnx = selectedModel?.provider?.name === 'local-onnx';
  const isAnyLocal = isLocalWhisper || isLocalOnnx;
  const activeWhisperModelName = isLocalWhisper && selectedModel ? selectedModel.name : '';
  const isMissingFromCatalog = Boolean(selectedModelId && !modelsQuery.isLoading && !selectedModel);
  const isInheritedFromConsole = Boolean(!settings.data?.transcriptionModelId && inheritedConsoleModelId && selectedModelId === inheritedConsoleModelId);

  const configuredCredentials = useMemo(() => (selectedProvider?.credentials ?? []).filter((cred) => cred.configured), [selectedProvider]);
  const primaryNeedsSelection = Boolean(
    selectedModel &&
      !isAnyLocal &&
      selectedProvider?.credentials?.length &&
      !selectedProvider.hasApiKey &&
      !selectedProvider.authFields?.some((field) => field.configured),
  );
  const remoteMissingAuth = Boolean(
    selectedModel &&
      !isAnyLocal &&
      selectedProvider &&
      !selectedProvider.hasApiKey &&
      !selectedProvider.authFields?.some((field) => field.configured) &&
      configuredCredentials.length === 0,
  );
  const credentialValid =
    !selectedModel ||
    isAnyLocal ||
    (!credentialId && !primaryNeedsSelection) ||
    Boolean(credentialId && configuredCredentials.some((cred) => cred.id === credentialId));

  const origin = selectedModel
    ? classifyModelOrigin(selectedModel as unknown as SlotCatalogModel, selectedProvider as unknown as SlotProviderInfo | null)
    : null;
  const originMeta = formatOriginMeta(origin, isInheritedFromConsole);

  // Local Whisper readiness + model weights status (only polled when a local Whisper model is explicitly selected).
  const [health, setHealth] = useState<{ ffmpeg: boolean; whisper: boolean } | null>(null);
  const [healthError, setHealthError] = useState(false);
  const [healthAttempt, setHealthAttempt] = useState(0);
  const [localModels, setLocalModels] = useState<LocalWhisperCatalogEntry[]>([]);
  const [localModelError, setLocalModelError] = useState<string | null>(null);
  const [localModelAttempt, setLocalModelAttempt] = useState(0);
  const [pendingModelDownload, setPendingModelDownload] = useState(false);
  const [onnxDialogOpen, setOnnxDialogOpen] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: explicit retry triggers refresh.
  useEffect(() => {
    if (!settings.data?.id || !isLocalWhisper) return;
    const controller = new AbortController();
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const response = await fetch(resolveLocalApiUrl('/api/audio-prompts/models'), { signal: controller.signal });
        if (!response.ok) throw new Error(uiText('voice.model.catalogError'));
        const data = await response.json();
        if (!Array.isArray(data)) throw new Error(uiText('voice.model.catalogError'));
        if (active) {
          setLocalModels(data);
          setLocalModelError(null);
        }
      } catch {
        if (active) setLocalModelError(uiText('voice.model.catalogError'));
      } finally {
        if (active) timer = setTimeout(() => void load(), 2000);
      }
    };
    void load();
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [isLocalWhisper, localModelAttempt, settings.data?.id]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: explicit retry triggers health re-check.
  useEffect(() => {
    if (!settings.data?.id || !isLocalWhisper) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    let active = true;
    setHealth(null);
    setHealthError(false);
    void queryTranscriptionHealth(resolveLocalApiUrl('/api/audio-prompts/health'), controller.signal)
      .then((value) => {
        if (active) setHealth(value);
      })
      .catch(() => {
        if (active) setHealthError(true);
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [healthAttempt, isLocalWhisper, settings.data?.id]);

  const modelDownloadAction = async (cancel: boolean) => {
    if (!activeWhisperModelName) return;
    try {
      const response = await fetch(resolveLocalApiUrl(`/api/audio-prompts/models/${activeWhisperModelName}/download`), {
        method: cancel ? 'DELETE' : 'POST',
        ...(cancel
          ? {}
          : {
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ confirmDownload: true }),
            }),
      });
      if (!response.ok) throw new Error(uiText('voice.model.catalogError'));
      setLocalModelAttempt((value) => value + 1);
    } catch {
      setLocalModelError(uiText('voice.model.catalogError'));
    }
  };

  if (!settings.data) {
    return (
      <InlineStatus compact>
        {settings.isError ? uiText('console.failed.to.load.preferences.28b52e') : uiText('console.loading.preferences.1c0f4e')}
      </InlineStatus>
    );
  }

  const localWeight = localModels.find((item) => item.model === activeWhisperModelName);
  const dirty =
    (selectedModelId || null) !== (settings.data.transcriptionModelId ?? null) ||
    (credentialId || null) !== (settings.data.transcriptionCredentialId ?? null) ||
    (language.trim() || null) !== (settings.data.transcriptionLanguage ?? null);

  const save = () => {
    if (!settings.data || !credentialValid) return;
    update.mutate({
      id: settings.data.id,
      transcriptionModelId: selectedModelId || null,
      transcriptionCredentialId: !isAnyLocal && credentialId ? credentialId : null,
      transcriptionLanguage: language.trim() || null,
    });
  };

  const clearSelection = () => {
    setSelectedModelId('');
    setCredentialId('');
    if (settings.data) {
      update.mutate({
        id: settings.data.id,
        transcriptionModelId: null,
        transcriptionCredentialId: null,
        transcriptionLanguage: language.trim() || null,
      });
    }
  };

  const openModels = () => navigate(projectsHubPath('console', 'models'));
  const slotErrorReason = isMissingFromCatalog
    ? uiText('handoff.slotStatus.unavailable')
    : remoteMissingAuth || !credentialValid
      ? uiText('handoff.slotStatus.credentialMissing')
      : null;

  return (
    <Stack gap={16}>
      <Panel as="section" radius={12} padding={16}>
        <Grid gap={12}>
          <div className={styles.slotCard} data-status={slotErrorReason ? 'error' : selectedModel ? 'ready' : 'unconfigured'}>
            <div className={styles.slotHeader}>
              <label htmlFor={modelSelectId} className={styles.slotLabel}>
                {uiText('voice.backend.model')}
              </label>
              <span className={styles.slotOrigin} data-testid="transcription-model-origin">
                {originMeta}
              </span>
            </div>

            <FormSelect
              id={modelSelectId}
              aria-label={uiText('voice.backend.model')}
              value={selectedModelId}
              disabled={update.isPending || modelsQuery.isLoading}
              onChange={(event) => {
                setSelectedModelId(event.target.value);
                setCredentialId('');
              }}
            >
              <option value="">{uiText('settings.transcription.unconfigured')}</option>
              {isMissingFromCatalog ? <option value={selectedModelId}>{`${uiText('handoff.slotStatus.unavailable')} (${selectedModelId})`}</option> : null}
              {transcriptionModels.map((model) => (
                <option key={model.id} value={model.id}>
                  {formatExplicitModelLabel(model)}
                </option>
              ))}
            </FormSelect>

            <div className={styles.slotFeedback} data-tone={slotErrorReason ? 'error' : selectedModel ? 'ok' : 'muted'}>
              <span className={styles.slotFeedbackText}>
                {slotErrorReason ?? (selectedModel ? formatExplicitModelLabel(selectedModel) : uiText('handoff.slotOrigin.unconfigured'))}
              </span>
              <div className={styles.slotActions}>
                <button type="button" className={styles.slotActionBtn} onClick={() => setOnnxDialogOpen(true)}>
                  {uiText('localModels.action.downloadAndUseLocal')}
                </button>
                <button type="button" className={styles.slotActionBtn} onClick={openModels}>
                  {uiText('handoff.slotAction.openModels')}
                </button>
                {isLocalWhisper ? (
                  <button type="button" className={styles.slotActionBtn} onClick={() => setHealthAttempt((value) => value + 1)}>
                    {uiText('handoff.slotAction.test')}
                  </button>
                ) : null}
                {selectedModelId ? (
                  <button type="button" className={styles.slotActionBtn} disabled={update.isPending} onClick={clearSelection}>
                    {uiText('handoff.slotAction.clear')}
                  </button>
                ) : null}
              </div>
            </div>
          </div>

          {!isAnyLocal && configuredCredentials.length > 0 ? (
            <FormSelect
              label={uiText('agentRuntime.singleModel.credential')}
              aria-label={uiText('agentRuntime.singleModel.credential')}
              value={credentialId}
              disabled={update.isPending}
              onChange={(event) => setCredentialId(event.target.value)}
            >
              <option value="" disabled={primaryNeedsSelection}>
                {uiText('agentRuntime.singleModel.primaryCredential')}
              </option>
              {configuredCredentials.map((cred) => (
                <option key={cred.id} value={cred.id}>
                  {cred.name}
                </option>
              ))}
            </FormSelect>
          ) : null}

          <FormField
            label={uiText('components.language.009433')}
            aria-label={uiText('console.default.transcription.language.fcdc95')}
            helperText={uiText('console.leave.blank.to.detect.automatically.examples.pt.en.d6d8fc')}
            placeholder={uiText('console.automatic.c9c992')}
            value={language}
            disabled={update.isPending}
            onChange={(event) => setLanguage(event.target.value)}
            maxLength={35}
          />

          <Inline gap={8} align="center" wrap>
            <Button variant="primary" size="sm" disabled={!dirty || !credentialValid || update.isPending} onClick={save}>
              {update.isPending ? uiText('settings.transcription.saving') : uiText('settings.transcription.save')}
            </Button>
            <Button variant="default" size="sm" leftIcon={<Icon name="Download" size="sm" />} onClick={() => setOnnxDialogOpen(true)}>
              {uiText('localModels.action.downloadAndUseLocal')}
            </Button>
            <Button variant="ghost" size="sm" onClick={openModels} leftIcon={<Icon name="Model" size="sm" />}>
              {uiText('settings.transcription.viewModelsLink')}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => navigate(projectsHubPath('console', 'providers'))} leftIcon={<Icon name="Tool" size="sm" />}>
              {uiText('home.onboarding.tabProviders')}
            </Button>
          </Inline>

          {update.isError ? <InlineStatus tone="error">{update.error.message}</InlineStatus> : null}
          {update.isSuccess && !dirty ? (
            <InlineStatus tone="success" compact>
              {uiText('settings.transcription.saved')}
            </InlineStatus>
          ) : null}
        </Grid>
      </Panel>

      {isLocalWhisper ? (
        <LocalWhisperReadinessPanel
          activeWhisperModelName={activeWhisperModelName}
          localWeight={localWeight}
          localModelError={localModelError}
          health={health}
          healthError={healthError}
          disabled={update.isPending}
          onDownloadOrCancel={(downloading) => (downloading ? void modelDownloadAction(true) : setPendingModelDownload(true))}
          onRetest={() => setHealthAttempt((value) => value + 1)}
        />
      ) : null}

      <ConfirmDialog
        isOpen={pendingModelDownload}
        title={uiText('voice.model.download')}
        message={uiText('voice.model.confirm')}
        confirmLabel={uiText('voice.model.download')}
        variant="primary"
        onCancel={() => setPendingModelDownload(false)}
        onConfirm={() => {
          setPendingModelDownload(false);
          void modelDownloadAction(false);
        }}
      />

      <LocalModelDownloadDialog open={onnxDialogOpen} slot="transcription" onClose={() => setOnnxDialogOpen(false)} />
    </Stack>
  );
}
