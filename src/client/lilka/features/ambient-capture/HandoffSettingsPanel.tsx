import { type ReactNode, useId, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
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
  HandoffPiecePreflightStatus,
  HandoffTopologySummary,
  HandoffVoiceInputMode,
} from '@/shared/models/handoff.schema';
import styles from './HandoffSettingsPanel.module.css';
import {
  formatExplicitModelLabel,
  type GlobalCapabilitySlotsSnapshot,
  getEligibleModelsForHandoffPiece,
  type ModelOriginKind,
  partitionHandoffVisionModels,
  type ResolvedHandoffSlot,
  resolveHandoffSlotState,
  type SlotCatalogModel,
  type SlotProviderInfo,
} from './handoff-model-slots';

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

const HANDOFF_SLOT_KEYS: readonly Exclude<HandoffPieceId, 'voiceStt'>[] = ['decisions', 'llm', 'image', 'voiceTts', 'live'];

function getPieceLabel(piece: HandoffPieceId): string {
  switch (piece) {
    case 'decisions':
      return uiText('handoff.piece.decisions');
    case 'llm':
      return uiText('handoff.piece.llm');
    case 'image':
      return uiText('handoff.piece.imageVision');
    case 'voiceStt':
      return uiText('handoff.piece.voiceStt');
    case 'voiceTts':
      return uiText('handoff.piece.voiceTts');
    case 'live':
      return uiText('handoff.piece.live');
  }
}

function originLabel(origin: ModelOriginKind): string {
  switch (origin) {
    case 'local':
      return uiText('handoff.slotOrigin.local');
    case 'acp':
      return uiText('handoff.slotOrigin.acp');
    case 'remote':
      return uiText('handoff.slotOrigin.remote');
  }
}

function formatSlotOriginMeta(resolved: ResolvedHandoffSlot): string {
  if (resolved.status === 'disabled') return uiText('handoff.slotOrigin.disabled');
  if (resolved.status === 'unconfigured') return uiText('handoff.slotOrigin.unconfigured');
  const parts: string[] = [];
  if (resolved.origin) parts.push(originLabel(resolved.origin));
  if (resolved.inheritedFromConsole) parts.push(uiText('handoff.slotOrigin.consoleModels'));
  return parts.join(' · ') || uiText('handoff.slotOrigin.remote');
}

function asOptionalString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asStringArray(value: unknown): string[] | null {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : null;
}

function toCatalogModelItem(row: Record<string, unknown>): SlotCatalogModel | null {
  if (typeof row.id !== 'string' || typeof row.name !== 'string') return null;
  const providerRaw = row.provider && typeof row.provider === 'object' ? (row.provider as Record<string, unknown>) : null;
  return {
    id: row.id,
    name: row.name,
    interactionKind: asOptionalString(row.interactionKind),
    inputModalities: asStringArray(row.inputModalities),
    outputModalities: asStringArray(row.outputModalities),
    pipelineTag: asOptionalString(row.pipelineTag),
    provider: providerRaw
      ? {
          id: asOptionalString(providerRaw.id),
          name: asOptionalString(providerRaw.name),
          billingMode: asOptionalString(providerRaw.billingMode),
        }
      : null,
  };
}

function normalizeCatalogModels(rows: readonly Record<string, unknown>[] | undefined): SlotCatalogModel[] {
  if (!Array.isArray(rows)) return [];
  return rows.map(toCatalogModelItem).filter((item): item is SlotCatalogModel => item !== null);
}

function normalizeProviders(rows: readonly Record<string, unknown>[] | undefined): SlotProviderInfo[] {
  if (!Array.isArray(rows)) return [];
  const items: SlotProviderInfo[] = [];
  for (const row of rows) {
    if (typeof row.id !== 'string' || typeof row.name !== 'string') continue;
    items.push({
      id: row.id,
      name: row.name,
      baseUrl: asOptionalString(row.baseUrl),
      billingMode: asOptionalString(row.billingMode),
      hasApiKey: typeof row.hasApiKey === 'boolean' ? row.hasApiKey : undefined,
    });
  }
  return items;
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

  return (
    <div className={styles.topologyCard} data-ready={String(topology.ready)} data-testid="handoff-topology-card">
      <div className={styles.topologyHeader}>
        <div className={styles.topologyTitleGroup}>
          <span className={styles.statusDot} data-tone={topology.ready ? 'ready' : 'warn'} aria-hidden="true" />
          <Text size={13} weight={600}>
            {topology.label}
          </Text>
          <span className={styles.statusMeta}>{topology.ready ? uiText('handoff.topology.ready') : uiText('handoff.topology.needsSetup')}</span>
        </div>
        <Inline gap={6}>
          {onRefresh ? (
            <Button size="sm" variant="ghost" disabled={isRefreshing} onClick={onRefresh}>
              <Icon name="Refresh" size="sm" /> {isRefreshing ? uiText('handoff.topology.validating') : uiText('handoff.topology.validate')}
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" onClick={onOpenModels}>
            <Icon name="Model" size="sm" /> {uiText('handoff.slotAction.openModels')}
          </Button>
        </Inline>
      </div>

      <Text size={12} tone="secondary">
        {topology.description}
      </Text>

      <div className={styles.activePieceList}>
        <Text size={11} weight={600} tone="muted">
          {uiText('handoff.topology.activePieces')}:
        </Text>
        {topology.activePieces.length > 0 ? (
          topology.activePieces.map((piece) => {
            const check = preflightByPiece.get(piece);
            const detail =
              check?.modelLabel && check.latencyMs > 0 ? ` · ${check.modelLabel} (${check.latencyMs}ms)` : check?.modelLabel ? ` · ${check.modelLabel}` : '';
            return (
              <span key={piece} className={styles.pieceSummary}>
                {getPieceLabel(piece)}
                {detail}
              </span>
            );
          })
        ) : (
          <span className={styles.pieceSummary}>{uiText('handoff.topology.noneActive')}</span>
        )}
      </div>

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

function SlotDiagnosticRow({
  resolved,
  isTesting,
  onOpenModels,
  onTest,
  onClear,
}: {
  resolved: ResolvedHandoffSlot;
  isTesting: boolean;
  onOpenModels: () => void;
  onTest: () => void;
  onClear: () => void;
}) {
  const hasError = resolved.status === 'error' || resolved.status === 'unavailable';
  const errorText = resolved.status === 'unavailable' ? (resolved.errorReason ?? uiText('handoff.slotStatus.unavailable')) : resolved.errorReason;

  if (hasError) {
    return (
      <div className={styles.slotFeedback} data-tone="error" data-testid={`handoff-slot-status-${resolved.piece}`}>
        <span className={styles.slotFeedbackText}>{errorText}</span>
        <div className={styles.slotActions}>
          <button type="button" className={styles.slotActionBtn} onClick={onOpenModels}>
            {uiText('handoff.slotAction.openModels')}
          </button>
          <button type="button" className={styles.slotActionBtn} disabled={isTesting} onClick={onTest}>
            {uiText('handoff.slotAction.test')}
          </button>
          {resolved.canClear ? (
            <button type="button" className={styles.slotActionBtn} onClick={onClear}>
              {uiText('handoff.slotAction.clear')}
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  if (resolved.status === 'ready' || resolved.status === 'configured') {
    const readyMeta =
      resolved.status === 'ready'
        ? resolved.latencyMs
          ? `${uiText('handoff.slotStatus.ready')} · ${resolved.latencyMs}ms`
          : uiText('handoff.slotStatus.ready')
        : null;
    return (
      <div className={styles.slotFeedback} data-tone="ok" data-testid={`handoff-slot-status-${resolved.piece}`}>
        <span className={styles.slotFeedbackText}>{readyMeta ?? ''}</span>
        <div className={styles.slotActions}>
          <button type="button" className={styles.slotActionBtn} disabled={isTesting} onClick={onTest}>
            {uiText('handoff.slotAction.test')}
          </button>
          {resolved.canClear ? (
            <button type="button" className={styles.slotActionBtn} onClick={onClear}>
              {uiText('handoff.slotAction.clear')}
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  if (resolved.status === 'unconfigured') {
    return (
      <div className={styles.slotFeedback} data-tone="muted" data-testid={`handoff-slot-status-${resolved.piece}`}>
        <span className={styles.slotFeedbackText}>{uiText('handoff.slotOrigin.unconfigured')}</span>
        <div className={styles.slotActions}>
          <button type="button" className={styles.slotActionBtn} onClick={onOpenModels}>
            {uiText('handoff.slotAction.openModels')}
          </button>
        </div>
      </div>
    );
  }

  return null;
}

function VisionOptGroups({ dedicated, multimodal }: { dedicated: readonly SlotCatalogModel[]; multimodal: readonly SlotCatalogModel[] }) {
  return (
    <>
      <optgroup label={uiText('handoff.slotGroup.dedicatedVision')}>
        {dedicated.map((model) => (
          <option key={model.id} value={model.id}>
            {formatExplicitModelLabel(model)}
          </option>
        ))}
      </optgroup>
      <optgroup label={uiText('handoff.slotGroup.multimodalVision')}>
        {multimodal.map((model) => (
          <option key={model.id} value={model.id}>
            {formatExplicitModelLabel(model)}
          </option>
        ))}
      </optgroup>
    </>
  );
}

function resolveSlotOptionExtras(resolved: ResolvedHandoffSlot, eligible: readonly SlotCatalogModel[]) {
  const inEligible = (id: string) => eligible.some((model) => model.id === id);
  const missingId = resolved.status === 'unavailable' && resolved.selectValue && !inEligible(resolved.selectValue) ? resolved.selectValue : null;
  const extraModel = resolved.selectedModel && !inEligible(resolved.selectedModel.id) ? resolved.selectedModel : null;
  return { missingId, extraModel, emptyLabel: resolved.runtimeModelLabel || uiText('handoff.slotOption.unconfigured') };
}

function ModelSlotOptions({
  piece,
  resolved,
  eligible,
}: {
  piece: Exclude<HandoffPieceId, 'voiceStt'>;
  resolved: ResolvedHandoffSlot;
  eligible: readonly SlotCatalogModel[];
}) {
  const visionGroups = useMemo(() => (piece === 'image' ? partitionHandoffVisionModels(eligible) : null), [eligible, piece]);
  const showVisionGroups = Boolean(visionGroups?.dedicated.length && visionGroups?.multimodal.length);
  const { missingId, extraModel, emptyLabel } = resolveSlotOptionExtras(resolved, eligible);

  return (
    <>
      {resolved.selectValue === '' ? <option value="">{emptyLabel}</option> : null}
      <option value="disabled">{uiText('handoff.slotOption.disabled')}</option>
      {missingId ? <option value={missingId}>{`${uiText('handoff.slotStatus.unavailable')} (${missingId})`}</option> : null}
      {extraModel ? <option value={extraModel.id}>{formatExplicitModelLabel(extraModel)}</option> : null}
      {showVisionGroups && visionGroups ? (
        <VisionOptGroups dedicated={visionGroups.dedicated} multimodal={visionGroups.multimodal} />
      ) : (
        eligible.map((model) => (
          <option key={model.id} value={model.id}>
            {formatExplicitModelLabel(model)}
          </option>
        ))
      )}
    </>
  );
}

function ModelSlotCard({
  piece,
  resolved,
  eligible,
  isTesting,
  onSlotChange,
  onOpenModels,
  onTest,
}: {
  piece: Exclude<HandoffPieceId, 'voiceStt'>;
  resolved: ResolvedHandoffSlot;
  eligible: readonly SlotCatalogModel[];
  isTesting: boolean;
  onSlotChange: (piece: HandoffPieceId, value: string) => void;
  onOpenModels: () => void;
  onTest: () => void;
}) {
  const selectId = useId();
  const label = getPieceLabel(piece);
  const originMeta = formatSlotOriginMeta(resolved);

  return (
    <div className={styles.slotCard} data-status={resolved.status} data-testid={`handoff-slot-card-${piece}`}>
      <div className={styles.slotHeader}>
        <label htmlFor={selectId} className={styles.slotLabel}>
          {label}
        </label>
        <span className={styles.slotOrigin} data-testid={`handoff-slot-origin-${piece}`}>
          {originMeta}
        </span>
      </div>

      <FormSelect
        id={selectId}
        aria-label={label}
        value={resolved.selectValue}
        data-slot-select={piece}
        onChange={(event) => onSlotChange(piece, event.target.value || 'disabled')}
      >
        <ModelSlotOptions piece={piece} resolved={resolved} eligible={eligible} />
      </FormSelect>

      <SlotDiagnosticRow
        resolved={resolved}
        isTesting={isTesting}
        onOpenModels={onOpenModels}
        onTest={onTest}
        onClear={() => onSlotChange(piece, 'disabled')}
      />
    </div>
  );
}

function ComposableSlotsSection({
  slots,
  globalSlots,
  models,
  providers,
  preflight,
  isTesting,
  onSlotChange,
  onOpenModels,
  onTest,
}: {
  slots: HandoffConfig['slots'];
  globalSlots: GlobalCapabilitySlotsSnapshot | undefined;
  models: readonly SlotCatalogModel[];
  providers: readonly SlotProviderInfo[];
  preflight: readonly HandoffPiecePreflightStatus[] | undefined;
  isTesting: boolean;
  onSlotChange: (piece: HandoffPieceId, value: string) => void;
  onOpenModels: () => void;
  onTest: () => void;
}) {
  const modelsByPiece = useMemo(() => {
    const map = new Map<HandoffPieceId, SlotCatalogModel[]>();
    for (const key of HANDOFF_SLOT_KEYS) {
      map.set(key, getEligibleModelsForHandoffPiece(key, models));
    }
    return map;
  }, [models]);

  const preflightByPiece = useMemo(() => new Map((preflight ?? []).map((entry) => [entry.piece, entry])), [preflight]);

  return (
    <div className={styles.section}>
      <Inline justify="between" align="center" gap={8} wrap>
        <Text as="h4" size={13} weight={600}>
          {uiText('handoff.pieces.title')}
        </Text>
        <Button size="sm" variant="ghost" onClick={onOpenModels}>
          <Icon name="Model" size="sm" /> {uiText('handoff.slotAction.openModels')}
        </Button>
      </Inline>

      <div className={styles.slotGrid}>
        {HANDOFF_SLOT_KEYS.map((key) => {
          const resolved = resolveHandoffSlotState({
            piece: key,
            rawBinding: slots[key],
            globalSlots,
            models,
            providers,
            preflight: preflightByPiece.get(key),
          });
          return (
            <ModelSlotCard
              key={key}
              piece={key}
              resolved={resolved}
              eligible={modelsByPiece.get(key) ?? []}
              isTesting={isTesting}
              onSlotChange={onSlotChange}
              onOpenModels={onOpenModels}
              onTest={onTest}
            />
          );
        })}
      </div>
    </div>
  );
}

function ProbeSuccessContent({ result }: { result: DesktopProbeResult }) {
  return (
    <>
      <div className={styles.probeLine}>
        <span className={styles.statusDot} data-tone="ready" aria-hidden="true" />
        <Text size={12} weight={600}>
          {uiText('handoff.mcp.probeOk', {
            mode: result.mode,
            appCount: result.appCount,
            toolCount: result.tools.length,
          })}
        </Text>
        {result.pid != null ? <span className={styles.statusMeta}>{uiText('handoff.mcp.probePid', { pid: result.pid })}</span> : null}
      </div>
      {result.tools.length > 0 ? (
        <div className={styles.toolList}>
          {result.tools.slice(0, 12).map((tool) => (
            <code key={tool} className={styles.toolTag}>
              {tool}
            </code>
          ))}
        </div>
      ) : null}
    </>
  );
}

function ProbeFailureContent({ resolvedError }: { resolvedError: string | undefined }) {
  return (
    <Stack gap={6}>
      <div className={styles.probeLine}>
        <span className={styles.statusDot} data-tone="error" aria-hidden="true" />
        <Text size={12} weight={600}>
          {uiText('handoff.mcp.probeFailed')}
        </Text>
        {resolvedError ? (
          <Text size={12} tone="secondary">
            {resolvedError}
          </Text>
        ) : null}
      </div>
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

function BehaviorAndSafetySection({ cfg, onPatch, hotkeySlot }: { cfg: HandoffConfig; onPatch: (patch: HandoffConfigPatch) => void; hotkeySlot?: ReactNode }) {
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

      {hotkeySlot}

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

export function HandoffSettingsPanel({ hotkeySlot }: { hotkeySlot?: ReactNode } = {}) {
  const navigate = useNavigate();
  const utils = trpc.useUtils();

  const configQuery = trpc.handoffRouter.getConfig.useQuery();
  const topologyQuery = trpc.handoffRouter.previewTopology.useQuery();
  const globalSlotsQuery = trpc.ambientCaptureRouter?.getGlobalModelSlots?.useQuery?.();
  const modelsQuery = trpc.modelRouter.queryModels.useQuery();
  const providersQuery = trpc.providerRouter?.queryProviders?.useQuery?.();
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
  const providers = normalizeProviders(providersQuery?.data as readonly Record<string, unknown>[] | undefined);
  const mcps = normalizeMcpServers(mcpsQuery.data as readonly Record<string, unknown>[] | undefined);

  const onPatch = (patch: HandoffConfigPatch) => {
    updateConfig.mutate(patch);
  };

  const onSlotChange = (piece: HandoffPieceId, value: string) => {
    onPatch({ slots: { ...cfg.slots, [piece]: value } });
  };

  const openModels = () => navigate(projectsHubPath('console', 'models'));
  const retestTopology = () => void topologyQuery.refetch();
  const probeError = probeMutation.error instanceof Error ? probeMutation.error.message : null;

  return (
    <Stack gap={16}>
      <Panel radius={12} elevated padding={16}>
        <Stack gap={12}>
          <Text as="h3" size={14} weight={600}>
            {uiText('handoff.settings.title')}
          </Text>
          <TopologyPreviewCard topology={topologyQuery.data} onOpenModels={openModels} onRefresh={retestTopology} isRefreshing={topologyQuery.isFetching} />
        </Stack>
      </Panel>

      <Panel radius={12} elevated padding={16}>
        <ComposableSlotsSection
          slots={cfg.slots}
          globalSlots={globalSlotsQuery?.data}
          models={models}
          providers={providers}
          preflight={topologyQuery.data?.preflight}
          isTesting={Boolean(topologyQuery.isFetching)}
          onSlotChange={onSlotChange}
          onOpenModels={openModels}
          onTest={retestTopology}
        />
      </Panel>

      <Panel radius={12} elevated padding={16}>
        <BehaviorAndSafetySection cfg={cfg} onPatch={onPatch} hotkeySlot={hotkeySlot} />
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
    </Stack>
  );
}
