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
import type { AmbientCaptureConfig, AmbientCaptureConfigPatch, CleanupMode, DictationMode, HotkeyBinding } from '@/shared/models/ambient-capture.schema';
import styles from './AmbientCaptureSettingsSection.module.css';
import { HandoffSettingsPanel } from './HandoffSettingsPanel';
import { captureHotkeyFromKeyboardEvent } from './macos-hotkey-capture';

type PatchFn = (patch: Partial<AmbientCaptureConfigPatch>) => void;

type HotkeyRowId = 'dictation' | 'handoff' | 'annotate' | 'meeting' | 'pasteLast';

interface HotkeyRowSpec {
  readonly id: HotkeyRowId;
  readonly label: string;
  readonly binding: HotkeyBinding | null;
  readonly toPatch: (binding: HotkeyBinding | null) => Partial<AmbientCaptureConfigPatch>;
}

function buildHotkeyRowMap(cfg: AmbientCaptureConfig): Record<HotkeyRowId, HotkeyRowSpec> {
  return {
    dictation: {
      id: 'dictation',
      label: uiText('handoff.titlebar.transcribe'),
      binding: cfg.dictationHotkey ?? null,
      toPatch: (binding) => ({ dictationHotkey: binding }),
    },
    handoff: {
      id: 'handoff',
      label: uiText('handoff.hotkey.label'),
      binding: cfg.handoff?.hotkey ?? null,
      toPatch: (binding) => ({ handoff: { hotkey: binding } }),
    },
    annotate: {
      id: 'annotate',
      label: uiText('handoff.titlebar.annotate'),
      binding: cfg.annotateHotkey ?? null,
      toPatch: (binding) => ({ annotateHotkey: binding }),
    },
    meeting: {
      id: 'meeting',
      label: 'Reunião',
      binding: cfg.meetingToggleHotkey ?? null,
      toPatch: (binding) => ({ meetingToggleHotkey: binding }),
    },
    pasteLast: {
      id: 'pasteLast',
      label: 'Colar último ditado',
      binding: cfg.pasteLastHotkey ?? null,
      toPatch: (binding) => ({ pasteLastHotkey: binding }),
    },
  };
}

function useHotkeyRecorder(onCommit: (id: HotkeyRowId, binding: HotkeyBinding) => void) {
  const [recordingId, setRecordingId] = useState<HotkeyRowId | null>(null);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState<string | null>(null);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  useEffect(() => {
    if (!recordingId) return;

    const activeId = recordingId;
    void getElectronAPI()?.ambient?.triggerAction('hotkey_capture_start');

    const handleKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();

      const outcome = captureHotkeyFromKeyboardEvent(event);
      if (outcome.status === 'cancel') {
        setRecordingId(null);
        setPreview('');
        setError(null);
        return;
      }
      if (outcome.status === 'pending') {
        setPreview(outcome.preview);
        setError(null);
        return;
      }
      if (outcome.status === 'invalid') {
        setPreview('');
        setError(uiText('handoff.hotkey.requireModifier'));
        return;
      }

      setRecordingId(null);
      setPreview('');
      setError(null);
      onCommitRef.current(activeId, outcome.binding);
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      if (!event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey) {
        setPreview('');
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
      void getElectronAPI()?.ambient?.triggerAction('hotkey_capture_end');
    };
  }, [recordingId]);

  const startRecording = (id: HotkeyRowId) => {
    setRecordingId(id);
    setPreview('');
    setError(null);
  };

  const cancelRecording = () => {
    setRecordingId(null);
    setPreview('');
    setError(null);
  };

  return { recordingId, preview, error, startRecording, cancelRecording };
}

function HotkeyRecorderRow({
  row,
  isRecording,
  preview,
  error,
  onStart,
  onCancel,
  onClear,
}: {
  row: HotkeyRowSpec;
  isRecording: boolean;
  preview: string;
  error: string | null;
  onStart: (id: HotkeyRowId) => void;
  onCancel: () => void;
  onClear: (row: HotkeyRowSpec) => void;
}) {
  const badgeLabel = isRecording ? preview || uiText('handoff.hotkey.recording') : (row.binding?.displayLabel ?? uiText('handoff.hotkey.unset'));

  return (
    <div data-testid={`hotkey-row-${row.id}`} className={isRecording ? `${styles.hotkeyRow} ${styles.hotkeyRowRecording}` : styles.hotkeyRow}>
      <div>
        <span>{row.label}</span>
        {isRecording && error ? <div className={styles.hotkeyHint}>{error}</div> : null}
      </div>
      <div className={styles.hotkeyActions}>
        <span data-testid={`hotkey-badge-${row.id}`} className={isRecording ? `${styles.kbd} ${styles.kbdRecording}` : styles.kbd}>
          {badgeLabel}
        </span>
        {isRecording ? (
          <Button size="sm" variant="ghost" data-testid={`hotkey-cancel-${row.id}`} onClick={onCancel}>
            {uiText('handoff.hotkey.cancel')}
          </Button>
        ) : (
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
        )}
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
}: {
  cfg: AmbientCaptureConfig;
  onPatch: PatchFn;
  rows: Record<HotkeyRowId, HotkeyRowSpec>;
  recorder: ReturnType<typeof useHotkeyRecorder>;
}) {
  const audioInputs = trpc.ambientCaptureRouter.listAudioInputs.useQuery().data ?? [];
  const dictationRows = [rows.dictation, rows.pasteLast];

  return (
    <Panel radius={12} elevated padding={16}>
      <Stack gap={12}>
        <Text as="h3" size={14} weight={600}>
          Ditado e atalhos
        </Text>
        <Grid columns={2} gap={12}>
          <FormSelect label="Atalho do ditado" value={cfg.dictationMode} onChange={(e) => onPatch({ dictationMode: e.target.value as DictationMode })}>
            <option value="hold">Segurar (Push-to-talk)</option>
            <option value="toggle">Toque (iniciar / parar)</option>
          </FormSelect>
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
        </Grid>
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
            />
          ))}
        </Stack>
      </Stack>
    </Panel>
  );
}

function AnnotateAndMeetingPanels({
  cfg,
  onPatch,
  rows,
  recorder,
}: {
  cfg: AmbientCaptureConfig;
  onPatch: PatchFn;
  rows: Record<HotkeyRowId, HotkeyRowSpec>;
  recorder: ReturnType<typeof useHotkeyRecorder>;
}) {
  const utils = trpc.useUtils();
  const setPolicy = trpc.ambientCaptureRouter.setMeetingPolicy.useMutation({
    onSuccess: () => utils.ambientCaptureRouter.getConfig.invalidate(),
  });
  const [templateDraft, setTemplateDraft] = useState<string | null>(null);
  const policies = Object.entries(cfg.meetingAppPolicies ?? {});

  return (
    <Stack gap={16}>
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
          />
          <Toggle
            on={cfg.autoRunImageInput}
            onChange={(checked) => onPatch({ autoRunImageInput: checked })}
            label="Análise automática de imagem (imageInput)"
          />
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

      <Panel radius={12} elevated padding={16}>
        <Stack gap={12}>
          <Text as="h3" size={14} weight={600}>
            Reuniões
          </Text>
          <HotkeyRecorderRow
            row={rows.meeting}
            isRecording={recorder.recordingId === rows.meeting.id}
            preview={recorder.preview}
            error={recorder.error}
            onStart={recorder.startRecording}
            onCancel={recorder.cancelRecording}
            onClear={(target) => onPatch(target.toPatch(null))}
          />
          <Toggle
            on={cfg.meetingDetectionEnabled}
            onChange={(checked) => onPatch({ meetingDetectionEnabled: checked })}
            label="Detectar e gravar reuniões automaticamente"
          />
          {policies.length > 0 ? (
            <Stack gap={6}>
              <Text size={12} weight={600}>
                Exceções por app
              </Text>
              {policies.map(([providerKey, policy]) => (
                <div key={providerKey} className={styles.listRow}>
                  <span>{providerKey}</span>
                  <Inline gap={6}>
                    <span className={styles.permStatus} data-granted={String(policy === 'ask')}>
                      {policy === 'ask' ? 'Perguntar' : 'Nunca'}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setPolicy.mutate({
                          providerKey,
                          policy: policy === 'ask' ? 'never' : 'ask',
                        })
                      }
                    >
                      Alternar
                    </Button>
                  </Inline>
                </div>
              ))}
            </Stack>
          ) : null}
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
];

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
  const recorder = useHotkeyRecorder((id, binding) => {
    const match = rows?.[id];
    if (match) onPatch(match.toPatch(binding));
  });

  const handleTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % HANDOFF_TABS.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + HANDOFF_TABS.length) % HANDOFF_TABS.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = HANDOFF_TABS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const target = HANDOFF_TABS[nextIndex];
    if (!target) return;
    selectTab(target.id);
    tabRefs.current[nextIndex]?.focus();
  };

  if (configQuery.isError) {
    return (
      <InlineStatus compact>
        Erro ao carregar configurações: {configQuery.error instanceof Error ? configQuery.error.message : 'erro desconhecido'}
      </InlineStatus>
    );
  }

  if (configQuery.isLoading || !cfg || !rows) {
    return <InlineStatus compact>Carregando configurações do Handoff…</InlineStatus>;
  }

  const activeTabId = `${baseId}-tab-${activeTab}`;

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

      <div role="tabpanel" aria-labelledby={activeTabId} className={styles.tabPanel}>
        {activeTab === 'handoff' ? (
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
                  />
                </Stack>
              }
            />
            <PermissionsPanel />
          </Stack>
        ) : activeTab === 'transcription' ? (
          <Stack gap={16}>
            <TranscriptionSettingsBody />
            <DictationControlsPanel cfg={cfg} onPatch={onPatch} rows={rows} recorder={recorder} />
            <CleanupSettingsPanel cfg={cfg} onPatch={onPatch} />
          </Stack>
        ) : (
          <AnnotateAndMeetingPanels cfg={cfg} onPatch={onPatch} rows={rows} recorder={recorder} />
        )}
      </div>
    </div>
  );
}
