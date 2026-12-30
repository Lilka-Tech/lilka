import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { FormSelect } from '@/client/lilka/components/molecules/FormField/FormSelect';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Grid, Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';
import { DEFAULT_HANDOFF_SETTINGS_TAB, type HandoffSettingsTab } from '@/client/lilka/features/settings/settings-navigation';
import { TranscriptionSettingsBody } from '@/client/lilka/features/settings/TranscriptionSettings';
import { t as uiText } from '@/client/lilka/i18n';
import { getElectronAPI } from '@/client/lilka/lib/electron';
import { trpc } from '@/client/lilka/service';
import type {
  AmbientCaptureConfig,
  AmbientCaptureConfigPatch,
  CleanupMode,
  HotkeyBinding,
  HotkeyTriggerMode,
  MeetingDetectionMode,
  MeetingPolicy,
} from '@/shared/models/ambient-capture.schema';
import { MEETING_CATALOG_PROVIDERS, type MeetingCatalogProvider } from '@/shared/models/meeting-catalog';
import styles from './AmbientCaptureSettingsSection.module.css';
import { HandoffSettingsPanel } from './HandoffSettingsPanel';
import { buildBindingFromNativeCapture, captureHotkeyFromKeyboardEvent, formatHotkeyShortcutBadge } from './macos-hotkey-capture';

type PatchFn = (patch: Partial<AmbientCaptureConfigPatch>) => void;

type HotkeyRowId = 'dictation' | 'handoff' | 'handoffVoice' | 'annotate' | 'meeting' | 'pasteLast';

interface HotkeyRowSpec {
  readonly id: HotkeyRowId;
  readonly label: string;
  readonly binding: HotkeyBinding | null;
  readonly defaultTrigger: HotkeyTriggerMode;
  readonly toPatch: (binding: HotkeyBinding | null) => Partial<AmbientCaptureConfigPatch>;
}

const HOTKEY_TRIGGER_OPTIONS: readonly { readonly mode: HotkeyTriggerMode; readonly labelKey: string }[] = [
  { mode: 'tap', labelKey: 'handoff.hotkey.trigger.tap' },
  { mode: 'double_tap', labelKey: 'handoff.hotkey.trigger.doubleTap' },
  { mode: 'hold', labelKey: 'handoff.hotkey.trigger.hold' },
];

function makeHotkeyRow(
  id: HotkeyRowId,
  label: string,
  binding: HotkeyBinding | null | undefined,
  defaultTrigger: HotkeyTriggerMode,
  toPatch: (binding: HotkeyBinding | null) => Partial<AmbientCaptureConfigPatch>,
): HotkeyRowSpec {
  return { id, label, binding: binding ?? null, defaultTrigger, toPatch };
}

function buildHotkeyRowMap(cfg: AmbientCaptureConfig): Record<HotkeyRowId, HotkeyRowSpec> {
  return {
    dictation: makeHotkeyRow(
      'dictation',
      uiText('handoff.titlebar.transcribe'),
      cfg.dictationHotkey,
      cfg.dictationMode === 'toggle' ? 'tap' : 'hold',
      (binding) => ({
        dictationHotkey: binding,
        ...(binding ? { dictationMode: binding.trigger === 'hold' ? 'hold' : 'toggle' } : {}),
      }),
    ),
    handoff: makeHotkeyRow('handoff', uiText('handoff.hotkey.label'), cfg.handoff?.hotkey, 'tap', (binding) => ({
      handoff: { hotkey: binding },
    })),
    handoffVoice: makeHotkeyRow('handoffVoice', uiText('handoff.hotkey.voiceLabel'), cfg.handoff?.voiceHotkey, 'hold', (binding) => ({
      handoff: { voiceHotkey: binding },
    })),
    annotate: makeHotkeyRow('annotate', uiText('handoff.titlebar.annotate'), cfg.annotateHotkey, 'tap', (binding) => ({
      annotateHotkey: binding,
    })),
    meeting: makeHotkeyRow('meeting', uiText('handoff.titlebar.meetings'), cfg.meetingToggleHotkey, 'tap', (binding) => ({
      meetingToggleHotkey: binding,
    })),
    pasteLast: makeHotkeyRow('pasteLast', 'Colar último ditado', cfg.pasteLastHotkey, 'tap', (binding) => ({
      pasteLastHotkey: binding,
    })),
  };
}

function useHotkeyRecorder(rows: Record<HotkeyRowId, HotkeyRowSpec> | null, onCommit: (id: HotkeyRowId, binding: HotkeyBinding) => void) {
  const [recordingId, setRecordingId] = useState<HotkeyRowId | null>(null);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState<string | null>(null);
  const onCommitRef = useRef(onCommit);
  const rowsRef = useRef(rows);
  const pendingModifierRef = useRef<HotkeyBinding | null>(null);
  const committedRef = useRef(false);
  onCommitRef.current = onCommit;
  rowsRef.current = rows;

  useEffect(() => {
    if (!recordingId) return;

    const activeId = recordingId;
    const activeRow = rowsRef.current?.[activeId];
    const effectiveTrigger: HotkeyTriggerMode = activeRow?.binding?.trigger ?? activeRow?.defaultTrigger ?? 'tap';
    pendingModifierRef.current = null;
    committedRef.current = false;

    const finalizeCancel = () => {
      if (committedRef.current) return;
      committedRef.current = true;
      pendingModifierRef.current = null;
      setRecordingId(null);
      setPreview('');
      setError(null);
    };

    const finalizeCommit = (binding: HotkeyBinding) => {
      if (committedRef.current) return;
      committedRef.current = true;
      pendingModifierRef.current = null;
      setRecordingId(null);
      setPreview('');
      setError(null);
      onCommitRef.current(activeId, binding);
    };

    const ambientApi = getElectronAPI()?.ambient;
    void ambientApi?.triggerAction('hotkey_capture_start');

    const unsubscribeNative = ambientApi?.onHotkeyCaptured?.((captured) => {
      const outcome = buildBindingFromNativeCapture(captured, effectiveTrigger);
      if (outcome.status === 'cancel') {
        finalizeCancel();
        return;
      }
      if (outcome.status === 'captured') {
        finalizeCommit(outcome.binding);
      }
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;

      const outcome = captureHotkeyFromKeyboardEvent(event, effectiveTrigger);
      if (outcome.status === 'cancel') {
        finalizeCancel();
        return;
      }
      if (outcome.status === 'pending') {
        pendingModifierRef.current = outcome.pendingBinding;
        setPreview(outcome.preview);
        setError(null);
        return;
      }
      if (outcome.status === 'invalid') {
        pendingModifierRef.current = null;
        setPreview('');
        setError(uiText('handoff.hotkey.unsupportedKey'));
        return;
      }

      finalizeCommit(outcome.binding);
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      const pending = pendingModifierRef.current;
      if (pending && !committedRef.current) {
        event.preventDefault();
        event.stopPropagation();
        finalizeCommit(pending);
        return;
      }
      if (!event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey) {
        setPreview('');
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);

    return () => {
      unsubscribeNative?.();
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
      pendingModifierRef.current = null;
      void ambientApi?.triggerAction('hotkey_capture_end');
    };
  }, [recordingId]);

  const startRecording = (id: HotkeyRowId) => {
    setRecordingId(id);
    setPreview('');
    setError(null);
  };

  const cancelRecording = () => {
    pendingModifierRef.current = null;
    committedRef.current = true;
    setRecordingId(null);
    setPreview('');
    setError(null);
  };

  return { recordingId, preview, error, startRecording, cancelRecording };
}

function HotkeyTriggerRadioGroup({
  row,
  activeTrigger,
  onTriggerChange,
}: {
  row: HotkeyRowSpec;
  activeTrigger: HotkeyTriggerMode;
  onTriggerChange: (row: HotkeyRowSpec, trigger: HotkeyTriggerMode) => void;
}) {
  const groupName = useId();
  return (
    <fieldset className={styles.triggerGroup}>
      <legend className={styles.srOnly}>{uiText('handoff.hotkey.trigger.ariaLabel', { label: row.label })}</legend>
      {HOTKEY_TRIGGER_OPTIONS.map((option) => {
        const inputId = `${groupName}-${option.mode}`;
        const checked = activeTrigger === option.mode;
        return (
          <label key={option.mode} htmlFor={inputId} className={styles.triggerOption} data-checked={String(checked)}>
            <input
              id={inputId}
              type="radio"
              name={groupName}
              value={option.mode}
              checked={checked}
              data-testid={`hotkey-trigger-${row.id}-${option.mode}`}
              className={styles.srOnly}
              onChange={() => onTriggerChange(row, option.mode)}
            />
            {uiText(option.labelKey as never)}
          </label>
        );
      })}
    </fieldset>
  );
}

function HotkeyRowControls({
  row,
  isRecording,
  onStart,
  onCancel,
  onClear,
}: {
  row: HotkeyRowSpec;
  isRecording: boolean;
  onStart: (id: HotkeyRowId) => void;
  onCancel: () => void;
  onClear: (row: HotkeyRowSpec) => void;
}) {
  if (isRecording) {
    return (
      <Button size="sm" variant="ghost" data-testid={`hotkey-cancel-${row.id}`} onClick={onCancel}>
        {uiText('handoff.hotkey.cancel')}
      </Button>
    );
  }
  return (
    <>
      <Button
        size="sm"
        variant="default"
        data-testid={`hotkey-configure-${row.id}`}
        onClick={(event) => {
          event.currentTarget.blur();
          onStart(row.id);
        }}
      >
        {uiText('handoff.hotkey.configure')}
      </Button>
      {row.binding ? (
        <Button size="sm" variant="ghost" data-testid={`hotkey-clear-${row.id}`} onClick={() => onClear(row)}>
          {uiText('handoff.hotkey.clear')}
        </Button>
      ) : null}
    </>
  );
}

function HotkeyRecordingHint({ isRecording, error }: { isRecording: boolean; error: string | null }) {
  if (!isRecording) return null;
  return (
    <div role="status" aria-live="polite" className={error ? styles.hotkeyError : styles.hotkeyHint}>
      {error ?? uiText('handoff.hotkey.recordingHint')}
    </div>
  );
}

function HotkeyRecorderRow({
  row,
  isRecording,
  preview,
  error,
  onStart,
  onCancel,
  onClear,
  onTriggerChange,
}: {
  row: HotkeyRowSpec;
  isRecording: boolean;
  preview: string;
  error: string | null;
  onStart: (id: HotkeyRowId) => void;
  onCancel: () => void;
  onClear: (row: HotkeyRowSpec) => void;
  onTriggerChange: (row: HotkeyRowSpec, trigger: HotkeyTriggerMode) => void;
}) {
  const badgeLabel = isRecording ? preview || uiText('handoff.hotkey.recording') : (formatHotkeyShortcutBadge(row.binding) ?? uiText('handoff.hotkey.unset'));
  const showTrigger = Boolean(row.binding && !isRecording);
  const rowClassName = isRecording ? `${styles.hotkeyRow} ${styles.hotkeyRowRecording}` : styles.hotkeyRow;
  const kbdClassName = isRecording ? `${styles.kbd} ${styles.kbdRecording}` : styles.kbd;

  return (
    <div data-testid={`hotkey-row-${row.id}`} className={rowClassName}>
      <div className={styles.hotkeyInfo}>
        <span>{row.label}</span>
        <HotkeyRecordingHint isRecording={isRecording} error={error} />
      </div>
      <div className={styles.hotkeyActions}>
        {showTrigger ? (
          <HotkeyTriggerRadioGroup row={row} activeTrigger={row.binding?.trigger ?? row.defaultTrigger} onTriggerChange={onTriggerChange} />
        ) : null}
        <span data-testid={`hotkey-badge-${row.id}`} className={kbdClassName}>
          {badgeLabel}
        </span>
        <HotkeyRowControls row={row} isRecording={isRecording} onStart={onStart} onCancel={onCancel} onClear={onClear} />
      </div>
    </div>
  );
}

function PermissionCard({
  title,
  description,
  granted,
  grantedLabel,
  pendingLabel,
  onOpen,
}: {
  title: string;
  description: string;
  granted: boolean;
  grantedLabel: string;
  pendingLabel: string;
  onOpen: () => void;
}) {
  return (
    <div className={styles.permCard}>
      <div className={styles.permHeader}>
        <Text size={12} weight={600}>
          {title}
        </Text>
        <span className={styles.permStatus} data-granted={String(granted)}>
          {granted ? grantedLabel : pendingLabel}
        </span>
      </div>
      <Text size={11} tone="secondary">
        {description}
      </Text>
      <Button size="sm" variant="default" onClick={onOpen}>
        Abrir Ajustes
      </Button>
    </div>
  );
}

function PermissionsPanel() {
  const permissionsQuery = trpc.ambientCaptureRouter.getPermissions.useQuery();
  const openPane = trpc.ambientCaptureRouter.openSystemSettingsPane.useMutation();
  const perms = permissionsQuery.data;

  return (
    <Panel radius={12} elevated padding={16}>
      <Stack gap={12}>
        <Inline justify="between" align="center">
          <Text as="h3" size={14} weight={600}>
            Permissões do macOS
          </Text>
          <Button size="sm" variant="ghost" onClick={() => void permissionsQuery.refetch()}>
            Revalidar
          </Button>
        </Inline>
        <div className={styles.cardGrid}>
          <PermissionCard
            title="Acessibilidade"
            description="Atalhos globais e colagem no cursor."
            granted={Boolean(perms?.accessibility)}
            grantedLabel="Concedida"
            pendingLabel="Pendente"
            onOpen={() => openPane.mutate({ kind: 'accessibility' })}
          />
          <PermissionCard
            title="Gravação de Tela"
            description="Vídeo e prints na captura anotada."
            granted={Boolean(perms?.screenRecording)}
            grantedLabel="Concedida"
            pendingLabel="Pendente"
            onOpen={() => openPane.mutate({ kind: 'screen_recording' })}
          />
          <PermissionCard
            title="Áudio do Sistema"
            description="Captura de áudio de reuniões."
            granted={Boolean(perms?.systemAudioSupported)}
            grantedLabel="Suportado"
            pendingLabel="macOS 14.2+"
            onOpen={() => openPane.mutate({ kind: 'system_audio' })}
          />
        </div>
      </Stack>
    </Panel>
  );
}

function CleanupSettingsPanel({ cfg, onPatch }: { cfg: AmbientCaptureConfig; onPatch: PatchFn }) {
  const caps = trpc.ambientCaptureRouter.getCleanupCapabilities.useQuery().data;
  const [vocabTerm, setVocabTerm] = useState('');
  const [vocabAlias, setVocabAlias] = useState('');
  const [repFrom, setRepFrom] = useState('');
  const [repTo, setRepTo] = useState('');

  const addVocabulary = () => {
    const term = vocabTerm.trim();
    if (!term) return;
    const aliases = vocabAlias
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    onPatch({
      vocabulary: [...cfg.vocabulary, { term, ...(aliases.length > 0 ? { soundsLike: aliases } : {}) }],
    });
    setVocabTerm('');
    setVocabAlias('');
  };

  const addReplacement = () => {
    const from = repFrom.trim();
    if (!from) return;
    onPatch({
      replacements: [...cfg.replacements, { from, to: repTo, caseSensitive: false }],
    });
    setRepFrom('');
    setRepTo('');
  };

  return (
    <Panel radius={12} elevated padding={16}>
      <Stack gap={12}>
        <Inline justify="between" align="center" wrap gap={8}>
          <Text as="h3" size={14} weight={600}>
            Limpeza de transcrições
          </Text>
          <span className={styles.permStatus} data-granted={String(Boolean(caps?.appleIntelligence.available))}>
            {caps?.appleIntelligence.available ? 'Apple Intelligence disponível' : `Apple Intelligence: ${caps?.appleIntelligence.code ?? 'indisponível'}`}
          </span>
        </Inline>
        <Grid columns={2} gap={12}>
          <FormSelect label="Motor de limpeza" value={cfg.cleanupMode} onChange={(e) => onPatch({ cleanupMode: e.target.value as CleanupMode })}>
            <option value="auto">Automático</option>
            <option value="apple_intelligence">Apple Intelligence (local)</option>
            <option value="catalog_model">Modelo do catálogo</option>
            <option value="off">Somente determinístico</option>
          </FormSelect>
          <FormField
            label="Pular LLM abaixo de N palavras"
            type="number"
            min={0}
            max={50}
            value={cfg.cleanupSkipUnderWords}
            onChange={(e) =>
              onPatch({
                cleanupSkipUnderWords: Math.max(0, Math.min(50, Number(e.target.value) || 0)),
              })
            }
          />
        </Grid>
        <Toggle on={cfg.removeFillerWords} onChange={(checked) => onPatch({ removeFillerWords: checked })} label="Remover hesitações (ãh, ééé, humm)" />
        <Stack gap={8}>
          <Text size={12} weight={600}>
            Vocabulário personalizado ({cfg.vocabulary.length})
          </Text>
          <div className={styles.inlineForm}>
            <input
              className={styles.input}
              placeholder="Termo correto (ex.: TypeORM, Lilka)"
              value={vocabTerm}
              onChange={(e) => setVocabTerm(e.target.value)}
            />
            <input
              className={styles.input}
              placeholder="Variações fonéticas separadas por vírgula"
              value={vocabAlias}
              onChange={(e) => setVocabAlias(e.target.value)}
            />
            <Button size="sm" variant="default" onClick={addVocabulary}>
              Adicionar
            </Button>
          </div>
          {cfg.vocabulary.map((entry, idx) => (
            <div key={entry.term} className={styles.listRow}>
              <span>
                <strong>{entry.term}</strong>
                {entry.soundsLike?.length ? ` ← ${entry.soundsLike.join(', ')}` : ''}
              </span>
              <Button size="sm" variant="ghost" onClick={() => onPatch({ vocabulary: cfg.vocabulary.filter((_, i) => i !== idx) })}>
                Remover
              </Button>
            </div>
          ))}
        </Stack>
        <Stack gap={8}>
          <Text size={12} weight={600}>
            Substituições literais ({cfg.replacements.length})
          </Text>
          <div className={styles.inlineForm}>
            <input className={styles.input} placeholder="Substituir texto (de)" value={repFrom} onChange={(e) => setRepFrom(e.target.value)} />
            <input className={styles.input} placeholder="Por (para)" value={repTo} onChange={(e) => setRepTo(e.target.value)} />
            <Button size="sm" variant="default" onClick={addReplacement}>
              Adicionar
            </Button>
          </div>
          {cfg.replacements.map((rep, idx) => (
            <div key={`${rep.from}=>${rep.to}`} className={styles.listRow}>
              <span>
                <code>{rep.from}</code> → <code>{rep.to}</code>
              </span>
              <Button size="sm" variant="ghost" onClick={() => onPatch({ replacements: cfg.replacements.filter((_, i) => i !== idx) })}>
                Remover
              </Button>
            </div>
          ))}
        </Stack>
      </Stack>
    </Panel>
  );
}

function DictationControlsPanel({
  cfg,
  onPatch,
  rows,
  recorder,
  onTriggerChange,
}: {
  cfg: AmbientCaptureConfig;
  onPatch: PatchFn;
  rows: Record<HotkeyRowId, HotkeyRowSpec>;
  recorder: ReturnType<typeof useHotkeyRecorder>;
  onTriggerChange: (row: HotkeyRowSpec, trigger: HotkeyTriggerMode) => void;
}) {
  const audioInputs = trpc.ambientCaptureRouter.listAudioInputs.useQuery().data ?? [];
  const dictationRows = [rows.dictation, rows.pasteLast];

  return (
    <Panel radius={12} elevated padding={16}>
      <Stack gap={12}>
        <Text as="h3" size={14} weight={600}>
          Ditado e atalhos
        </Text>
        <FormSelect label="Microfone" value={cfg.preferredMicDevice ?? ''} onChange={(e) => onPatch({ preferredMicDevice: e.target.value || null })}>
          <option value="">Padrão do sistema</option>
          {audioInputs.map((dev) => (
            <option key={dev.id} value={dev.name}>
              {dev.name}
              {dev.isDefault ? ' (padrão)' : ''}
              {'clamshellMuted' in dev && dev.clamshellMuted ? ' · tampa fechada' : ''}
            </option>
          ))}
        </FormSelect>
        <Toggle on={cfg.preserveClipboard} onChange={(checked) => onPatch({ preserveClipboard: checked })} label="Preservar área de transferência ao colar" />
        <Stack gap={6}>
          {dictationRows.map((row) => (
            <HotkeyRecorderRow
              key={row.id}
              row={row}
              isRecording={recorder.recordingId === row.id}
              preview={recorder.preview}
              error={recorder.error}
              onStart={recorder.startRecording}
              onCancel={recorder.cancelRecording}
              onClear={(target) => onPatch(target.toPatch(null))}
              onTriggerChange={onTriggerChange}
            />
          ))}
        </Stack>
      </Stack>
    </Panel>
  );
}

function AnnotateSettingsPanel({
  cfg,
  onPatch,
  rows,
  recorder,
  onTriggerChange,
}: {
  cfg: AmbientCaptureConfig;
  onPatch: PatchFn;
  rows: Record<HotkeyRowId, HotkeyRowSpec>;
  recorder: ReturnType<typeof useHotkeyRecorder>;
  onTriggerChange: (row: HotkeyRowSpec, trigger: HotkeyTriggerMode) => void;
}) {
  const [templateDraft, setTemplateDraft] = useState<string | null>(null);

  return (
    <Panel radius={12} elevated padding={16}>
      <Stack gap={12}>
        <Text as="h3" size={14} weight={600}>
          Captura anotada
        </Text>
        <HotkeyRecorderRow
          row={rows.annotate}
          isRecording={recorder.recordingId === rows.annotate.id}
          preview={recorder.preview}
          error={recorder.error}
          onStart={recorder.startRecording}
          onCancel={recorder.cancelRecording}
          onClear={(target) => onPatch(target.toPatch(null))}
          onTriggerChange={onTriggerChange}
        />
        <Toggle on={cfg.autoRunImageInput} onChange={(checked) => onPatch({ autoRunImageInput: checked })} label="Análise automática de imagem (imageInput)" />
        <Toggle on={cfg.autoRunVideoInput} onChange={(checked) => onPatch({ autoRunVideoInput: checked })} label="Análise automática de vídeo (videoInput)" />
        <Toggle on={cfg.copyPromptAfterAnnotate} onChange={(checked) => onPatch({ copyPromptAfterAnnotate: checked })} label="Copiar prompt ao encerrar" />
        <Stack gap={6}>
          <Text size={12} weight={600}>
            Template do prompt (opcional)
          </Text>
          <textarea
            className={styles.textarea}
            value={templateDraft ?? cfg.clipboardPromptTemplate ?? ''}
            onChange={(e) => setTemplateDraft(e.target.value)}
            placeholder="Vazio = padrão Lilka ({{summaryPath}}, {{transcriptPath}}, {{contactSheetPath}})"
          />
        </Stack>
        {templateDraft !== null ? (
          <Inline gap={8}>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                onPatch({
                  clipboardPromptTemplate: templateDraft.trim() || null,
                });
                setTemplateDraft(null);
              }}
            >
              Salvar template
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setTemplateDraft(null)}>
              Cancelar
            </Button>
          </Inline>
        ) : null}
      </Stack>
    </Panel>
  );
}

const MEETING_MODE_OPTIONS: readonly { readonly mode: MeetingDetectionMode; readonly labelKey: string }[] = [
  { mode: 'auto', labelKey: 'handoff.meetings.mode.auto' },
  { mode: 'ask', labelKey: 'handoff.meetings.mode.ask' },
];

function formatMeetingProviderChannel(provider: MeetingCatalogProvider): string {
  const channelLabel =
    provider.channel === 'desktop'
      ? uiText('handoff.meetings.channel.desktop')
      : provider.channel === 'browser'
        ? uiText('handoff.meetings.channel.browser')
        : uiText('handoff.meetings.channel.both');
  const domainHint = provider.domains?.[0];
  return domainHint ? `${channelLabel} · ${domainHint}` : channelLabel;
}

function buildMeetingProviderRows(policies: Record<string, MeetingPolicy>): MeetingCatalogProvider[] {
  const knownKeys = new Set(MEETING_CATALOG_PROVIDERS.map((entry) => entry.providerKey));
  const customEntries: MeetingCatalogProvider[] = Object.keys(policies)
    .filter((key) => !knownKeys.has(key))
    .sort()
    .map((key) => ({ providerKey: key, label: key, channel: 'desktop' }));
  return [...MEETING_CATALOG_PROVIDERS, ...customEntries];
}

function MeetingsSettingsPanel({
  cfg,
  onPatch,
  rows,
  recorder,
  onTriggerChange,
}: {
  cfg: AmbientCaptureConfig;
  onPatch: PatchFn;
  rows: Record<HotkeyRowId, HotkeyRowSpec>;
  recorder: ReturnType<typeof useHotkeyRecorder>;
  onTriggerChange: (row: HotkeyRowSpec, trigger: HotkeyTriggerMode) => void;
}) {
  const utils = trpc.useUtils();
  const modeGroupName = useId();
  const projects = trpc.projectRouter.queryProjects.useQuery().data ?? [];
  const setPolicy = trpc.ambientCaptureRouter.setMeetingPolicy.useMutation({
    onSuccess: () => utils.ambientCaptureRouter.getConfig.invalidate(),
  });
  const policies = cfg.meetingAppPolicies ?? {};
  const providers = buildMeetingProviderRows(policies);
  const inheritLabel = cfg.meetingDetectionMode === 'auto' ? uiText('handoff.meetings.policy.inheritAuto') : uiText('handoff.meetings.policy.inheritAsk');

  return (
    <Stack gap={16}>
      <Panel radius={12} elevated padding={16}>
        <Stack gap={12}>
          <Text as="h3" size={14} weight={600}>
            {uiText('handoff.meetings.title')}
          </Text>
          <HotkeyRecorderRow
            row={rows.meeting}
            isRecording={recorder.recordingId === rows.meeting.id}
            preview={recorder.preview}
            error={recorder.error}
            onStart={recorder.startRecording}
            onCancel={recorder.cancelRecording}
            onClear={(target) => onPatch(target.toPatch(null))}
            onTriggerChange={onTriggerChange}
          />
          <Toggle
            on={cfg.meetingDetectionEnabled}
            data-testid="meeting-detection-toggle"
            onChange={(checked) => onPatch({ meetingDetectionEnabled: checked })}
            label={uiText('handoff.meetings.detectionToggle')}
          />
          {cfg.meetingDetectionEnabled ? (
            <div className={styles.modeRow}>
              <Text size={12} tone="secondary">
                {uiText('handoff.meetings.modeLabel')}
              </Text>
              <fieldset className={styles.triggerGroup}>
                <legend className={styles.srOnly}>{uiText('handoff.meetings.modeAria')}</legend>
                {MEETING_MODE_OPTIONS.map((option) => {
                  const inputId = `${modeGroupName}-${option.mode}`;
                  const checked = cfg.meetingDetectionMode === option.mode;
                  return (
                    <label key={option.mode} htmlFor={inputId} className={styles.triggerOption} data-checked={String(checked)}>
                      <input
                        id={inputId}
                        type="radio"
                        name={modeGroupName}
                        value={option.mode}
                        checked={checked}
                        data-testid={`meeting-mode-${option.mode}`}
                        className={styles.srOnly}
                        onChange={() => onPatch({ meetingDetectionMode: option.mode })}
                      />
                      {uiText(option.labelKey as never)}
                    </label>
                  );
                })}
              </fieldset>
            </div>
          ) : null}
          <Text size={11} tone="secondary">
            {uiText('handoff.meetings.detectionHelp')}
          </Text>
          <FormSelect
            data-testid="meeting-default-project-select"
            label={uiText('handoff.meetings.projectLabel')}
            helperText={uiText('handoff.meetings.projectHelp')}
            value={cfg.defaultMeetingProjectId ?? ''}
            onChange={(e) => onPatch({ defaultMeetingProjectId: e.target.value || null })}
          >
            <option value="">{uiText('handoff.meetings.projectGlobal')}</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </FormSelect>
        </Stack>
      </Panel>

      <Panel radius={12} elevated padding={16}>
        <Stack gap={12}>
          <Stack gap={4}>
            <Text as="h3" size={14} weight={600}>
              {uiText('handoff.meetings.sourcesTitle')}
            </Text>
            <Text size={12} tone="secondary">
              {uiText('handoff.meetings.sourcesDescription')}
            </Text>
          </Stack>
          <Stack gap={6}>
            {providers.map((provider) => {
              const displayName = provider.providerKey === 'browser_call' ? uiText('handoff.meetings.otherBrowserCalls') : provider.label;
              const currentPolicy = policies[provider.providerKey] ?? '';
              return (
                <div key={provider.providerKey} className={styles.listRow} data-testid={`meeting-provider-row-${provider.providerKey}`}>
                  <div className={styles.providerMeta}>
                    <span className={styles.providerTitle}>{displayName}</span>
                    <span className={styles.providerSub}>{formatMeetingProviderChannel(provider)}</span>
                  </div>
                  <select
                    className={styles.policySelect}
                    data-testid={`meeting-policy-${provider.providerKey}`}
                    aria-label={uiText('handoff.meetings.policyAria', { name: displayName })}
                    value={currentPolicy}
                    onChange={(e) => {
                      const nextValue = e.target.value;
                      setPolicy.mutate({
                        providerKey: provider.providerKey,
                        policy: nextValue ? (nextValue as MeetingPolicy) : null,
                      });
                    }}
                  >
                    <option value="">{inheritLabel}</option>
                    <option value="auto">{uiText('handoff.meetings.policy.auto')}</option>
                    <option value="ask">{uiText('handoff.meetings.policy.ask')}</option>
                    <option value="never">{uiText('handoff.meetings.policy.never')}</option>
                  </select>
                </div>
              );
            })}
          </Stack>
        </Stack>
      </Panel>
    </Stack>
  );
}

const HANDOFF_TABS: readonly {
  readonly id: HandoffSettingsTab;
  readonly label: () => string;
}[] = [
  { id: 'handoff', label: () => uiText('handoff.tab.handoff') },
  { id: 'transcription', label: () => uiText('handoff.tab.transcription') },
  { id: 'annotate', label: () => uiText('handoff.tab.annotate') },
  { id: 'meetings', label: () => uiText('handoff.tab.meetings') },
];

function resolveTabNextIndex(key: string, index: number, length: number): number | null {
  if (key === 'ArrowRight') return (index + 1) % length;
  if (key === 'ArrowLeft') return (index - 1 + length) % length;
  if (key === 'Home') return 0;
  if (key === 'End') return length - 1;
  return null;
}

function HandoffTabPanelBody({
  activeTab,
  cfg,
  onPatch,
  rows,
  recorder,
  onTriggerChange,
}: {
  activeTab: HandoffSettingsTab;
  cfg: AmbientCaptureConfig;
  onPatch: PatchFn;
  rows: Record<HotkeyRowId, HotkeyRowSpec>;
  recorder: ReturnType<typeof useHotkeyRecorder>;
  onTriggerChange: (row: HotkeyRowSpec, trigger: HotkeyTriggerMode) => void;
}) {
  if (activeTab === 'handoff') {
    return (
      <Stack gap={16}>
        <HandoffSettingsPanel
          hotkeySlot={
            <Stack gap={8}>
              <Toggle on={cfg.enabled} onChange={(checked) => onPatch({ enabled: checked })} label="Ativar atalhos globais" />
              <HotkeyRecorderRow
                row={rows.handoff}
                isRecording={recorder.recordingId === rows.handoff.id}
                preview={recorder.preview}
                error={recorder.error}
                onStart={recorder.startRecording}
                onCancel={recorder.cancelRecording}
                onClear={(target) => onPatch(target.toPatch(null))}
                onTriggerChange={onTriggerChange}
              />
              <HotkeyRecorderRow
                row={rows.handoffVoice}
                isRecording={recorder.recordingId === rows.handoffVoice.id}
                preview={recorder.preview}
                error={recorder.error}
                onStart={recorder.startRecording}
                onCancel={recorder.cancelRecording}
                onClear={(target) => onPatch(target.toPatch(null))}
                onTriggerChange={onTriggerChange}
              />
            </Stack>
          }
        />
        <PermissionsPanel />
      </Stack>
    );
  }
  if (activeTab === 'transcription') {
    return (
      <Stack gap={16}>
        <TranscriptionSettingsBody />
        <DictationControlsPanel cfg={cfg} onPatch={onPatch} rows={rows} recorder={recorder} onTriggerChange={onTriggerChange} />
        <CleanupSettingsPanel cfg={cfg} onPatch={onPatch} />
      </Stack>
    );
  }
  if (activeTab === 'annotate') {
    return <AnnotateSettingsPanel cfg={cfg} onPatch={onPatch} rows={rows} recorder={recorder} onTriggerChange={onTriggerChange} />;
  }
  return <MeetingsSettingsPanel cfg={cfg} onPatch={onPatch} rows={rows} recorder={recorder} onTriggerChange={onTriggerChange} />;
}

export function AmbientCaptureSettingsSection({
  activeTab: controlledTab,
  onTabChange,
  initialTab = DEFAULT_HANDOFF_SETTINGS_TAB,
}: {
  activeTab?: HandoffSettingsTab;
  onTabChange?: (tab: HandoffSettingsTab) => void;
  initialTab?: HandoffSettingsTab;
} = {}) {
  const utils = trpc.useUtils();
  const baseId = useId();
  const [internalTab, setInternalTab] = useState<HandoffSettingsTab>(initialTab);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeTab = controlledTab ?? internalTab;

  const selectTab = (next: HandoffSettingsTab) => {
    onTabChange?.(next);
    if (!controlledTab) setInternalTab(next);
  };

  const configQuery = trpc.ambientCaptureRouter.getConfig.useQuery();
  const updateConfig = trpc.ambientCaptureRouter.updateConfig.useMutation({
    onSuccess: async () => {
      await Promise.all([utils.ambientCaptureRouter.getConfig.invalidate(), utils.handoffRouter.getConfig.invalidate()]);
      void getElectronAPI()?.ambient?.syncConfig?.();
    },
  });

  const cfg = configQuery.data;
  const onPatch: PatchFn = (patch) => updateConfig.mutate(patch);
  const rows = cfg ? buildHotkeyRowMap(cfg) : null;
  const onTriggerChange = (row: HotkeyRowSpec, trigger: HotkeyTriggerMode) => {
    if (!row.binding) return;
    onPatch(row.toPatch({ ...row.binding, trigger }));
  };
  const recorder = useHotkeyRecorder(rows, (id, binding) => {
    const match = rows?.[id];
    if (match) onPatch(match.toPatch(binding));
  });

  const handleTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const nextIndex = resolveTabNextIndex(event.key, index, HANDOFF_TABS.length);
    if (nextIndex === null) return;
    event.preventDefault();
    const target = HANDOFF_TABS[nextIndex];
    if (!target) return;
    selectTab(target.id);
    tabRefs.current[nextIndex]?.focus();
  };

  if (configQuery.isError) {
    const reason = configQuery.error instanceof Error ? configQuery.error.message : 'erro desconhecido';
    return <InlineStatus compact>Erro ao carregar configurações: {reason}</InlineStatus>;
  }

  if (configQuery.isLoading || !cfg || !rows) {
    return <InlineStatus compact>Carregando configurações do Handoff…</InlineStatus>;
  }

  return (
    <div className={styles.stack}>
      <div className={styles.tabList} role="tablist" aria-label={uiText('handoff.tabs.ariaLabel')}>
        {HANDOFF_TABS.map((item, index) => {
          const selected = activeTab === item.id;
          return (
            <button
              key={item.id}
              ref={(node) => {
                tabRefs.current[index] = node;
              }}
              id={`${baseId}-tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              data-testid={`handoff-settings-tab-${item.id}`}
              className={styles.tabButton}
              onClick={() => selectTab(item.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
            >
              {item.label()}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" aria-labelledby={`${baseId}-tab-${activeTab}`} className={styles.tabPanel}>
        <HandoffTabPanelBody activeTab={activeTab} cfg={cfg} onPatch={onPatch} rows={rows} recorder={recorder} onTriggerChange={onTriggerChange} />
      </div>
    </div>
  );
}
