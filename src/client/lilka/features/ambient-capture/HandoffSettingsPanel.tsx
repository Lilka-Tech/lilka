import { useId, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { FormSelect } from '@/client/lilka/components/molecules/FormField/FormSelect';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Grid, Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';
import { projectsHubPath } from '@/client/lilka/features/settings/settings-navigation';
import { t as uiText } from '@/client/lilka/i18n';
import { getElectronAPI } from '@/client/lilka/lib/electron';
import { trpc } from '@/client/lilka/service';
import type {
  HandoffConfig,
  HandoffConfirmationPolicy,
  HandoffOutputMode,
  HandoffPieceId,
  HandoffTopologySummary,
  HandoffVoiceInputMode,
} from '@/shared/models/handoff.schema';
import { type ModelCapability, type ModelCapabilitySubject, modelHasCapability } from '@/shared/models/model-capabilities';
import styles from './HandoffSettingsPanel.module.css';

interface CatalogModelItem extends ModelCapabilitySubject {
  readonly id: string;
  readonly name: string;
  readonly provider?: { readonly name?: string | null } | null;
}

interface McpServerOption {
  readonly id: string;
  readonly name: string;
  readonly connectionStatus?: string | null;
}

interface DesktopProbeResult {
  readonly ok: boolean;
  readonly mode: 'registered_mcp' | 'managed_stdio' | 'unconfigured';
  readonly pid: number | null;
  readonly appCount: number;
  readonly tools: readonly string[];
  readonly error?: string;
}

type HandoffConfigPatch = Partial<HandoffConfig>;

const PIECE_CAPABILITY_ORDER: readonly {
  readonly key: HandoffPieceId;
  readonly capability: ModelCapability;
}[] = [
  { key: 'decisions', capability: 'decisions' },
  { key: 'llm', capability: 'text_generation' },
  { key: 'image', capability: 'image_input' },
  { key: 'voiceStt', capability: 'transcription' },
  { key: 'voiceTts', capability: 'audio_generation' },
  { key: 'live', capability: 'live' },
];

function getPieceLabel(piece: HandoffPieceId): string {
  switch (piece) {
    case 'decisions':
      return uiText('handoff.piece.decisions');
    case 'llm':
      return uiText('handoff.piece.llm');
    case 'image':
      return uiText('handoff.piece.image');
    case 'voiceStt':
      return uiText('handoff.piece.voiceStt');
    case 'voiceTts':
      return uiText('handoff.piece.voiceTts');
    case 'live':
      return uiText('handoff.piece.live');
  }
}

function asOptionalString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asStringArray(value: unknown): string[] | null {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : null;
}

function toCatalogModelItem(row: Record<string, unknown>): CatalogModelItem | null {
  if (typeof row.id !== 'string' || typeof row.name !== 'string') return null;
  const providerRaw = row.provider && typeof row.provider === 'object' ? (row.provider as Record<string, unknown>) : null;
  return {
    id: row.id,
    name: row.name,
    interactionKind: asOptionalString(row.interactionKind),
    inputModalities: asStringArray(row.inputModalities),
    outputModalities: asStringArray(row.outputModalities),
    pipelineTag: asOptionalString(row.pipelineTag),
    provider: providerRaw ? { name: asOptionalString(providerRaw.name) } : null,
  };
}

function normalizeCatalogModels(rows: readonly Record<string, unknown>[] | undefined): CatalogModelItem[] {
  if (!Array.isArray(rows)) return [];
  return rows.map(toCatalogModelItem).filter((item): item is CatalogModelItem => item !== null);
}

function normalizeMcpServers(rows: readonly Record<string, unknown>[] | undefined): McpServerOption[] {
  if (!Array.isArray(rows)) return [];
  const items: McpServerOption[] = [];
  for (const row of rows) {
    if (typeof row.id !== 'string' || typeof row.name !== 'string') continue;
    items.push({
      id: row.id,
      name: row.name,
      connectionStatus: typeof row.connectionStatus === 'string' ? row.connectionStatus : null,
    });
  }
  return items;
}

function formatModelLabel(model: CatalogModelItem): string {
  const providerName = model.provider?.name?.trim();
  return providerName ? `${model.name} (${providerName})` : model.name;
}

function TopologyPreviewCard({
  topology,
  onOpenModels,
  onRefresh,
  isRefreshing,
}: {
  topology: HandoffTopologySummary | undefined;
  onOpenModels: () => void;
  onRefresh?: () => void;
  isRefreshing?: boolean;
}) {
  if (!topology) return null;

  const preflightByPiece = new Map((topology.preflight ?? []).map((entry) => [entry.piece, entry]));

  const capabilities: readonly {
    readonly id: string;
    readonly label: string;
    readonly active: boolean;
  }[] = [
    {
      id: 'freeText',
      label: uiText('handoff.topology.cap.freeText'),
      active: topology.supportsFreeTextGeneration,
    },
    {
      id: 'vision',
      label: uiText('handoff.topology.cap.vision'),
      active: topology.supportsVisualGrounding,
    },
    {
      id: 'live',
      label: uiText('handoff.topology.cap.live'),
      active: topology.supportsLiveStreaming,
    },
    {
      id: 'voice',
      label: uiText('handoff.topology.cap.voice'),
      active: topology.supportsVoiceInput || topology.supportsVoiceOutput,
    },
  ];

  return (
    <div className={styles.topologyCard} data-ready={String(topology.ready)} data-testid="handoff-topology-card">
      <Inline justify="between" align="center" gap={8} wrap>
        <Inline gap={8} wrap>
          <Text size={13} weight={600}>
            {topology.label}
          </Text>
          <Chip tone={topology.ready ? 'ok' : 'run'}>{topology.ready ? uiText('handoff.topology.ready') : uiText('handoff.topology.needsSetup')}</Chip>
        </Inline>
        <Inline gap={6}>
          {onRefresh ? (
            <Button size="sm" variant="ghost" disabled={isRefreshing} onClick={onRefresh}>
              <Icon name="Refresh" size="sm" /> {isRefreshing ? uiText('handoff.topology.validating') : uiText('handoff.topology.validate')}
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" onClick={onOpenModels}>
            <Icon name="Settings" size="sm" /> {uiText('handoff.settings.openModelsDefaults')}
          </Button>
        </Inline>
      </Inline>

      <Text size={12} tone="secondary">
        {topology.description}
      </Text>

      <Inline gap={6} wrap>
        <Text size={11} weight={600} tone="secondary">
          {uiText('handoff.topology.activePieces')}:
        </Text>
        {topology.activePieces.length > 0 ? (
          topology.activePieces.map((piece) => {
            const check = preflightByPiece.get(piece);
            const suffix =
              check?.modelLabel && check.latencyMs > 0 ? ` · ${check.modelLabel} (${check.latencyMs}ms)` : check?.modelLabel ? ` · ${check.modelLabel}` : '';
            return (
              <Chip key={piece} tone="accent">
                {getPieceLabel(piece)}
                {suffix}
              </Chip>
            );
          })
        ) : (
          <Chip tone="default">{uiText('handoff.topology.noneActive')}</Chip>
        )}
      </Inline>

      <Inline gap={6} wrap>
        {capabilities.map((cap) => (
          <Chip key={cap.id} tone={cap.active ? 'info' : 'default'}>
            {cap.label}
          </Chip>
        ))}
      </Inline>

      {topology.warnings.length > 0 ? (
        <ul className={styles.warningList}>
          {topology.warnings.map((warning) => (
            <li key={warning} className={styles.warningItem}>
              <Icon name="TriangleAlert" size="sm" />
              <span>{warning}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function ComposableSlotsSection({
  slots,
  models,
  onSlotChange,
}: {
  slots: HandoffConfig['slots'];
  models: readonly CatalogModelItem[];
  onSlotChange: (piece: HandoffPieceId, value: string) => void;
}) {
  const modelsByPiece = useMemo(() => {
    const map = new Map<HandoffPieceId, CatalogModelItem[]>();
    for (const spec of PIECE_CAPABILITY_ORDER) {
      map.set(
        spec.key,
        models.filter((model) => modelHasCapability(model, spec.capability)),
      );
    }
    return map;
  }, [models]);

  return (
    <div className={styles.section}>
      <Text as="h4" size={13} weight={600}>
        {uiText('handoff.pieces.title')}
      </Text>

      <div className={styles.slotGrid}>
        {PIECE_CAPABILITY_ORDER.map(({ key }) => {
          const currentValue = slots[key] ?? 'default';
          const eligible = modelsByPiece.get(key) ?? [];
          const hasCustomMissing = currentValue !== 'default' && currentValue !== 'disabled' && !eligible.some((model) => model.id === currentValue);

          return (
            <FormSelect
              key={key}
              label={getPieceLabel(key)}
              value={currentValue}
              data-slot-select={key}
              onChange={(event) => onSlotChange(key, event.target.value)}
            >
              <option value="default">{uiText('handoff.slotOption.default')}</option>
              <option value="disabled">{uiText('handoff.slotOption.disabled')}</option>
              {hasCustomMissing ? (
                <option value={currentValue}>
                  {uiText('handoff.slotOption.currentCustom', {
                    modelId: currentValue,
                  })}
                </option>
              ) : null}
              {eligible.map((model) => (
                <option key={model.id} value={model.id}>
                  {formatModelLabel(model)}
                </option>
              ))}
            </FormSelect>
          );
        })}
      </div>
    </div>
  );
}

function ProbeSuccessContent({ result }: { result: DesktopProbeResult }) {
  return (
    <>
      <Inline gap={8} wrap>
        <Chip tone="ok">
          {uiText('handoff.mcp.probeOk', {
            mode: result.mode,
            appCount: result.appCount,
            toolCount: result.tools.length,
          })}
        </Chip>
        {result.pid != null ? <Chip tone="default">{uiText('handoff.mcp.probePid', { pid: result.pid })}</Chip> : null}
      </Inline>
      {result.tools.length > 0 ? (
        <div className={styles.toolList}>
          {result.tools.slice(0, 12).map((tool) => (
            <Chip key={tool} tone="default" className={styles.mono}>
              {tool}
            </Chip>
          ))}
        </div>
      ) : null}
    </>
  );
}

function ProbeFailureContent({ resolvedError }: { resolvedError: string | undefined }) {
  return (
    <Stack gap={6}>
      <Inline gap={8} wrap>
        <Chip tone="err">{uiText('handoff.mcp.probeFailed')}</Chip>
        {resolvedError ? (
          <Text size={12} tone="secondary">
            {resolvedError}
          </Text>
        ) : null}
      </Inline>
      <Text size={11} tone="secondary">
        {uiText('handoff.mcp.tccHint')}
      </Text>
    </Stack>
  );
}

function ProbeResultBox({ result, errorMessage }: { result: DesktopProbeResult | null; errorMessage: string | null }) {
  if (!result && !errorMessage) return null;

  const isOk = Boolean(result?.ok && !errorMessage);

  return (
    <div className={styles.probeResult} data-ok={String(isOk)} role="status" aria-live="polite" data-testid="handoff-probe-result">
      {isOk && result ? <ProbeSuccessContent result={result} /> : <ProbeFailureContent resolvedError={errorMessage || result?.error} />}
    </div>
  );
}

function McpControlSection({
  cfg,
  mcps,
  onPatch,
  onProbe,
  isProbing,
  probeResult,
  probeError,
}: {
  cfg: HandoffConfig;
  mcps: readonly McpServerOption[];
  onPatch: (patch: HandoffConfigPatch) => void;
  onProbe: () => void;
  isProbing: boolean;
  probeResult: DesktopProbeResult | null;
  probeError: string | null;
}) {
  const [commandDraft, setCommandDraft] = useState<string | null>(null);
  const displayedCommand = commandDraft ?? cfg.mcpCommandOverride ?? '';
  const isDirty = commandDraft !== null && commandDraft.trim() !== (cfg.mcpCommandOverride ?? '');

  const saveCommandOverride = () => {
    const trimmed = displayedCommand.trim();
    onPatch({ mcpCommandOverride: trimmed || null });
    setCommandDraft(null);
  };

  return (
    <div className={styles.section}>
      <Inline justify="between" align="center" gap={8} wrap>
        <Text as="h4" size={13} weight={600}>
          {uiText('handoff.mcp.title')}
        </Text>
        <Button size="sm" variant="default" disabled={isProbing} onClick={onProbe}>
          <Icon name="Terminal" size="sm" /> {isProbing ? uiText('handoff.mcp.probing') : uiText('handoff.mcp.probeButton')}
        </Button>
      </Inline>

      <Grid columns={2} gap={12}>
        <FormSelect
          label={uiText('handoff.mcp.serverLabel')}
          value={cfg.mcpServerId ?? ''}
          onChange={(event) => onPatch({ mcpServerId: event.target.value || null })}
        >
          <option value="">{uiText('handoff.mcp.managedDefault')}</option>
          {mcps.map((mcp) => (
            <option key={mcp.id} value={mcp.id}>
              {mcp.connectionStatus === 'connected' ? `${mcp.name} ●` : mcp.name}
            </option>
          ))}
        </FormSelect>

        <div className={styles.inlineForm}>
          <FormField
            label={uiText('handoff.mcp.commandOverrideLabel')}
            placeholder={uiText('handoff.mcp.commandOverridePlaceholder')}
            value={displayedCommand}
            onChange={(event) => setCommandDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && isDirty) {
                event.preventDefault();
                saveCommandOverride();
              }
            }}
          />
          {isDirty ? (
            <Button size="sm" variant="primary" onClick={saveCommandOverride}>
              {uiText('handoff.mcp.saveOverride')}
            </Button>
          ) : null}
        </div>
      </Grid>

      <ProbeResultBox result={probeResult} errorMessage={probeError} />
    </div>
  );
}

function BehaviorAndSafetySection({ cfg, onPatch }: { cfg: HandoffConfig; onPatch: (patch: HandoffConfigPatch) => void }) {
  const [bundleDraft, setBundleDraft] = useState('');
  const bundleInputId = useId();

  const addProtectedBundle = () => {
    const trimmed = bundleDraft.trim();
    if (!trimmed || cfg.protectedBundleIds.includes(trimmed)) return;
    onPatch({ protectedBundleIds: [...cfg.protectedBundleIds, trimmed] });
    setBundleDraft('');
  };

  return (
    <div className={styles.section}>
      <Text as="h4" size={13} weight={600}>
        {uiText('handoff.behavior.title')}
      </Text>

      <Grid columns={3} gap={12}>
        <FormSelect
          label={uiText('handoff.behavior.voiceInputMode')}
          value={cfg.voiceInputMode}
          onChange={(event) =>
            onPatch({
              voiceInputMode: event.target.value as HandoffVoiceInputMode,
            })
          }
        >
          <option value="ptt">{uiText('handoff.behavior.voiceInput.ptt')}</option>
          <option value="toggle">{uiText('handoff.behavior.voiceInput.toggle')}</option>
          <option value="vad">{uiText('handoff.behavior.voiceInput.vad')}</option>
        </FormSelect>

        <FormSelect
          label={uiText('handoff.behavior.outputMode')}
          value={cfg.outputMode}
          onChange={(event) => onPatch({ outputMode: event.target.value as HandoffOutputMode })}
        >
          <option value="text">{uiText('handoff.behavior.output.text')}</option>
          <option value="silent">{uiText('handoff.behavior.output.silent')}</option>
          <option value="voice">{uiText('handoff.behavior.output.voice')}</option>
        </FormSelect>

        <FormSelect
          label={uiText('handoff.behavior.confirmationPolicy')}
          value={cfg.confirmationPolicy}
          onChange={(event) =>
            onPatch({
              confirmationPolicy: event.target.value as HandoffConfirmationPolicy,
            })
          }
        >
          <option value="strict">{uiText('handoff.behavior.confirmation.strict')}</option>
          <option value="balanced">{uiText('handoff.behavior.confirmation.balanced')}</option>
          <option value="fast">{uiText('handoff.behavior.confirmation.fast')}</option>
        </FormSelect>
      </Grid>

      <Stack gap={8}>
        <label htmlFor={bundleInputId}>
          <Text as="span" size={12} weight={600}>
            {uiText('handoff.protectedApps.title', {
              count: cfg.protectedBundleIds.length,
            })}
          </Text>
        </label>

        <div className={styles.inlineForm}>
          <input
            id={bundleInputId}
            className={styles.input}
            placeholder={uiText('handoff.protectedApps.placeholder')}
            value={bundleDraft}
            onChange={(event) => setBundleDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                addProtectedBundle();
              }
            }}
          />
          <Button size="sm" variant="default" onClick={addProtectedBundle}>
            {uiText('handoff.protectedApps.add')}
          </Button>
        </div>

        {cfg.protectedBundleIds.length > 0 ? (
          <ul className={styles.bundleList}>
            {cfg.protectedBundleIds.map((bundleId) => (
              <li key={bundleId} className={styles.bundleRow}>
                <code className={styles.mono}>{bundleId}</code>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    onPatch({
                      protectedBundleIds: cfg.protectedBundleIds.filter((entry) => entry !== bundleId),
                    })
                  }
                >
                  {uiText('handoff.protectedApps.remove')}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <Text size={12} tone="secondary">
            {uiText('handoff.protectedApps.empty')}
          </Text>
        )}
      </Stack>
    </div>
  );
}

export function HandoffSettingsPanel() {
  const navigate = useNavigate();
  const utils = trpc.useUtils();

  const configQuery = trpc.handoffRouter.getConfig.useQuery();
  const topologyQuery = trpc.handoffRouter.previewTopology.useQuery();
  const modelsQuery = trpc.modelRouter.queryModels.useQuery();
  const mcpsQuery = trpc.mcpRouter.queryMcps.useQuery();

  const updateConfig = trpc.handoffRouter.updateConfig.useMutation({
    onSuccess: async () => {
      await Promise.all([utils.handoffRouter.getConfig.invalidate(), utils.handoffRouter.previewTopology.invalidate()]);
      void getElectronAPI()?.ambient?.syncConfig?.();
    },
  });

  const probeMutation = trpc.handoffRouter.probeDesktopControl.useMutation();

  if (configQuery.isLoading || !configQuery.data) {
    return <InlineStatus compact>{uiText('handoff.settings.loading')}</InlineStatus>;
  }

  const cfg = configQuery.data;
  const models = normalizeCatalogModels(modelsQuery.data as readonly Record<string, unknown>[] | undefined);
  const mcps = normalizeMcpServers(mcpsQuery.data as readonly Record<string, unknown>[] | undefined);

  const onPatch = (patch: HandoffConfigPatch) => {
    updateConfig.mutate(patch);
  };

  const onSlotChange = (piece: HandoffPieceId, value: string) => {
    onPatch({ slots: { ...cfg.slots, [piece]: value } });
  };

  const probeError = probeMutation.error instanceof Error ? probeMutation.error.message : null;

  return (
    <Stack gap={16}>
      <Panel radius={12} elevated padding={16}>
        <Stack gap={12}>
          <Text as="h3" size={14} weight={600}>
            {uiText('handoff.settings.title')}
          </Text>
          <TopologyPreviewCard
            topology={topologyQuery.data}
            onOpenModels={() => navigate(projectsHubPath('console', 'models'))}
            onRefresh={() => void topologyQuery.refetch()}
            isRefreshing={topologyQuery.isFetching}
          />
        </Stack>
      </Panel>

      <Panel radius={12} elevated padding={16}>
        <ComposableSlotsSection slots={cfg.slots} models={models} onSlotChange={onSlotChange} />
      </Panel>

      <Panel radius={12} elevated padding={16}>
        <McpControlSection
          cfg={cfg}
          mcps={mcps}
          onPatch={onPatch}
          onProbe={() => probeMutation.mutate()}
          isProbing={probeMutation.isPending}
          probeResult={(probeMutation.data as DesktopProbeResult | undefined) ?? null}
          probeError={probeError}
        />
      </Panel>

      <Panel radius={12} elevated padding={16}>
        <BehaviorAndSafetySection cfg={cfg} onPatch={onPatch} />
      </Panel>
    </Stack>
  );
}
