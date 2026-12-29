import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { CapabilityModelSlot } from '@/shared/models/capability-defaults.schema';
import styles from './LocalModelDownloadDialog.module.css';

interface LocalModelItem {
  readonly id: string;
  readonly engine: 'local-onnx' | 'ollama';
  readonly modelName: string;
  readonly displayName: string;
  readonly slot: CapabilityModelSlot;
  readonly descriptionKey: string;
  readonly sizeLabel: string;
  readonly approximateBytes: number;
  readonly recommended: boolean;
  readonly dimension: number | null;
  readonly languages: string | null;
  readonly installed: boolean;
  readonly catalogModelId: string | null;
  readonly isActiveDefault: boolean;
  readonly downloading: boolean;
  readonly stage: 'idle' | 'installing-runtime' | 'downloading' | 'warming-up' | 'error';
  readonly progress: number;
  readonly receivedBytes: number;
  readonly totalBytes: number | null;
  readonly error: string | null;
}

export interface LocalModelDownloadDialogProps {
  open: boolean;
  slot: CapabilityModelSlot;
  onClose: () => void;
  onActivated?: () => void;
}

function formatMegabytes(bytes: number): string {
  return `${Math.max(0, Math.round(bytes / (1024 * 1024)))} MB`;
}

function stageLabel(stage: LocalModelItem['stage']): string {
  if (stage === 'installing-runtime') return uiText('localModels.stage.installingRuntime');
  if (stage === 'warming-up') return uiText('localModels.stage.warmingUp');
  return uiText('localModels.stage.downloading');
}

function LocalModelActions({
  item,
  busy,
  onDownloadAndUse,
  onActivate,
  onCancel,
  onDelete,
}: {
  item: LocalModelItem;
  busy: boolean;
  onDownloadAndUse: () => void;
  onActivate: () => void;
  onCancel: () => void;
  onDelete: () => void;
}) {
  if (item.downloading) {
    return (
      <Button type="button" size="sm" variant="default" disabled={busy} onClick={onCancel}>
        {uiText('localModels.action.cancel')}
      </Button>
    );
  }
  if (item.installed) {
    return (
      <>
        {!item.isActiveDefault ? (
          <Button type="button" size="sm" variant="primary" disabled={busy} onClick={onActivate}>
            {uiText('localModels.action.useNow')}
          </Button>
        ) : null}
        <Button type="button" size="sm" variant="ghost" iconOnly disabled={busy} aria-label={uiText('localModels.action.remove')} onClick={onDelete}>
          <Icon name="Trash" size="sm" />
        </Button>
      </>
    );
  }
  return (
    <Button type="button" size="sm" variant="primary" disabled={busy} leftIcon={<Icon name="Download" size="sm" />} onClick={onDownloadAndUse}>
      {uiText('localModels.action.downloadAndUse')}
    </Button>
  );
}

function LocalModelProgress({ item }: { item: LocalModelItem }) {
  const bytesLabel = item.totalBytes ? `${formatMegabytes(item.receivedBytes)} / ${formatMegabytes(item.totalBytes)} (${item.progress}%)` : `${item.progress}%`;
  return (
    <div className={styles.progressWrap}>
      <div className={styles.progressTrack} role="progressbar" aria-valuenow={item.progress} aria-valuemin={0} aria-valuemax={100}>
        <div className={styles.progressFill} style={{ width: `${Math.max(2, item.progress)}%` }} />
      </div>
      <div className={styles.progressMeta}>
        <span>{stageLabel(item.stage)}</span>
        <span>{bytesLabel}</span>
      </div>
    </div>
  );
}

function LocalModelPresetInfo({ item }: { item: LocalModelItem }) {
  const showInactiveInstalled = item.installed && !item.isActiveDefault;
  return (
    <div className={styles.rowInfo}>
      <div className={styles.titleLine}>
        <Text as="span" size={13} weight={600}>
          {item.displayName}
        </Text>
        {item.recommended ? <Chip tone="accent">{uiText('localModels.badge.recommended')}</Chip> : null}
        {item.isActiveDefault ? <Chip tone="ok">{uiText('localModels.badge.active')}</Chip> : null}
        {showInactiveInstalled ? <Chip tone="info">{uiText('localModels.badge.installed')}</Chip> : null}
      </div>
      <Text as="p" size={11} tone="muted" style={{ margin: 0 }}>
        {uiText(item.descriptionKey as never)}
      </Text>
      <div className={styles.metaLine}>
        <span className="lk-mono">{item.sizeLabel}</span>
        {item.dimension ? <span className="lk-mono">{`${item.dimension}d`}</span> : null}
        {item.languages ? <span>{item.languages}</span> : null}
        <span className="lk-mono">{item.modelName}</span>
      </div>
    </div>
  );
}

function LocalModelPresetRow({
  item,
  busy,
  onDownloadAndUse,
  onActivate,
  onCancel,
  onDelete,
}: {
  item: LocalModelItem;
  busy: boolean;
  onDownloadAndUse: () => void;
  onActivate: () => void;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const showError = !item.downloading && Boolean(item.error);
  return (
    <div className={styles.row} data-testid={`local-model-row-${item.id}`}>
      <div className={styles.rowTop}>
        <LocalModelPresetInfo item={item} />
        <div className={styles.actions}>
          <LocalModelActions item={item} busy={busy} onDownloadAndUse={onDownloadAndUse} onActivate={onActivate} onCancel={onCancel} onDelete={onDelete} />
        </div>
      </div>
      {item.downloading ? <LocalModelProgress item={item} /> : null}
      {showError ? (
        <InlineStatus tone="error" compact>
          {item.error}
        </InlineStatus>
      ) : null}
    </div>
  );
}

function LocalModelGroupSection({
  title,
  description,
  items,
  busy,
  onDownload,
  onActivate,
  onCancel,
  onDelete,
}: {
  title: string;
  description: string;
  items: readonly LocalModelItem[];
  busy: boolean;
  onDownload: (presetId: string) => void;
  onActivate: (presetId: string) => void;
  onCancel: (presetId: string) => void;
  onDelete: (presetId: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <section className={styles.groupSection}>
      <div className={styles.groupHeader}>
        <Text as="div" size={13} weight={600}>
          {title}
        </Text>
        <Text as="div" size={11} tone="muted">
          {description}
        </Text>
      </div>
      <div className={styles.list}>
        {items.map((item) => (
          <LocalModelPresetRow
            key={item.id}
            item={item}
            busy={busy}
            onDownloadAndUse={() => onDownload(item.id)}
            onActivate={() => onActivate(item.id)}
            onCancel={() => onCancel(item.id)}
            onDelete={() => onDelete(item.id)}
          />
        ))}
      </div>
    </section>
  );
}

function useDownloadCompletionSync(
  models: readonly LocalModelItem[],
  setHasActiveDownload: (value: boolean) => void,
  invalidateModelConsumers: () => Promise<void>,
  onActivated?: () => void,
) {
  const prevActiveIdsRef = useRef<Set<string>>(new Set());
  const prevDownloadingRef = useRef(false);

  useEffect(() => {
    const downloadingNow = models.some((item) => item.downloading);
    setHasActiveDownload(downloadingNow);
    const activeIdsNow = new Set(models.filter((item) => item.isActiveDefault).map((item) => item.id));
    const newlyActivated = [...activeIdsNow].some((id) => !prevActiveIdsRef.current.has(id));
    if (prevDownloadingRef.current && (!downloadingNow || newlyActivated)) {
      void invalidateModelConsumers();
      if (newlyActivated) onActivated?.();
    }
    prevDownloadingRef.current = downloadingNow;
    prevActiveIdsRef.current = activeIdsNow;
  }, [models, setHasActiveDownload, invalidateModelConsumers, onActivated]);
}

function useLocalModelCatalogActions(slot: CapabilityModelSlot, open: boolean, onActivated?: () => void) {
  const utils = trpc.useUtils();
  const [hasActiveDownload, setHasActiveDownload] = useState(false);

  const catalogQuery = trpc.modelRouter.listLocalModels.useQuery({ slot }, { enabled: open, refetchInterval: open && hasActiveDownload ? 1_000 : false });
  const invalidateModelConsumers = useCallback(
    () =>
      Promise.all([
        utils.modelRouter.queryModels.invalidate(),
        utils.userSettingsRouter.queryUserSettings.invalidate(),
        utils.knowledgeLabsRouter.getEmbeddingSettings.invalidate(),
        utils.knowledgeLabsRouter.getProjectIndexStatus.invalidate(),
      ]).then(() => undefined),
    [utils],
  );
  const refetchAndInvalidate = () => Promise.all([catalogQuery.refetch(), invalidateModelConsumers()]);

  const downloadMutation = trpc.modelRouter.downloadLocalModel.useMutation({
    onSuccess: async () => {
      setHasActiveDownload(true);
      await catalogQuery.refetch();
    },
  });
  const cancelMutation = trpc.modelRouter.cancelLocalModelDownload.useMutation({ onSuccess: () => void catalogQuery.refetch() });
  const activateMutation = trpc.modelRouter.activateLocalModel.useMutation({
    onSuccess: async () => {
      await refetchAndInvalidate();
      onActivated?.();
    },
  });
  const deleteMutation = trpc.modelRouter.deleteLocalModel.useMutation({ onSuccess: () => void refetchAndInvalidate() });

  const models = useMemo(() => (catalogQuery.data?.models ?? []) as LocalModelItem[], [catalogQuery.data?.models]);
  const onnxModels = useMemo(() => models.filter((item) => item.engine === 'local-onnx'), [models]);
  const ollamaModels = useMemo(() => models.filter((item) => item.engine === 'ollama'), [models]);
  useDownloadCompletionSync(models, setHasActiveDownload, invalidateModelConsumers, onActivated);

  const busy = [downloadMutation, cancelMutation, activateMutation, deleteMutation].some((m) => m.isPending);
  const mutationError = [downloadMutation, cancelMutation, activateMutation, deleteMutation].map((m) => m.error).find(Boolean)?.message ?? null;

  return {
    isLoading: catalogQuery.isLoading,
    loadError: catalogQuery.isError ? catalogQuery.error.message : null,
    ollamaAvailable: catalogQuery.data?.ollamaAvailable ?? false,
    onnxModels,
    ollamaModels,
    busy,
    mutationError,
    onDownload: (presetId: string) => downloadMutation.mutate({ presetId, activateAsDefault: true }),
    onActivate: (presetId: string) => activateMutation.mutate({ presetId }),
    onCancel: (presetId: string) => cancelMutation.mutate({ presetId }),
    onDelete: (presetId: string) => deleteMutation.mutate({ presetId }),
  };
}

/**
 * Modal for downloading and activating zero-dependency local ONNX models
 * (`@huggingface/transformers`) and optional Ollama models directly inside Lilka.
 */
export function LocalModelDownloadDialog({ open, slot, onClose, onActivated }: LocalModelDownloadDialogProps) {
  const state = useLocalModelCatalogActions(slot, open, onActivated);
  const showOllamaOffline = !state.ollamaAvailable && state.onnxModels.length === 0 && state.ollamaModels.length > 0;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={uiText('localModels.dialog.title')}
      description={uiText('localModels.dialog.description')}
      footer={
        <Button type="button" size="sm" variant="default" onClick={onClose}>
          {uiText('localModels.action.close')}
        </Button>
      }
    >
      <div className={styles.root}>
        {state.isLoading ? (
          <InlineStatus compact>{uiText('localModels.loading')}</InlineStatus>
        ) : state.loadError ? (
          <InlineStatus tone="error" compact>
            {state.loadError}
          </InlineStatus>
        ) : (
          <>
            {state.mutationError ? (
              <InlineStatus tone="error" compact>
                {state.mutationError}
              </InlineStatus>
            ) : null}
            <LocalModelGroupSection
              title={uiText('localModels.group.onnxTitle')}
              description={uiText('localModels.group.onnxDescription')}
              items={state.onnxModels}
              busy={state.busy}
              onDownload={state.onDownload}
              onActivate={state.onActivate}
              onCancel={state.onCancel}
              onDelete={state.onDelete}
            />
            {state.ollamaAvailable ? (
              <LocalModelGroupSection
                title={uiText('localModels.group.ollamaTitle')}
                description={uiText('localModels.group.ollamaDescription')}
                items={state.ollamaModels}
                busy={state.busy}
                onDownload={state.onDownload}
                onActivate={state.onActivate}
                onCancel={state.onCancel}
                onDelete={state.onDelete}
              />
            ) : null}
            {showOllamaOffline ? (
              <InlineStatus tone="info" compact>
                {uiText('localModels.ollamaOfflineNotice')}
              </InlineStatus>
            ) : null}
          </>
        )}
      </div>
    </Dialog>
  );
}
