import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { FormSelect } from '@/client/lilka/components/molecules/FormField/FormSelect';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Grid, Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';
import { projectsHubPath } from '@/client/lilka/features/settings/settings-navigation';
import { t as uiText } from '@/client/lilka/i18n';
import { getElectronAPI } from '@/client/lilka/lib/electron';
import { trpc } from '@/client/lilka/service';
import type { AmbientCaptureConfig, AmbientCaptureConfigPatch, CleanupMode, DictationMode, HotkeyBinding } from '@/shared/models/ambient-capture.schema';
import styles from './AmbientCaptureSettingsSection.module.css';
import { HandoffSettingsPanel } from './HandoffSettingsPanel';
import { captureHotkeyFromKeyboardEvent } from './macos-hotkey-capture';

type PatchFn = (patch: Partial<AmbientCaptureConfigPatch>) => void;

function PermissionCard({
  title,
  description,
  granted,
  grantedLabel,
  pendingLabel,
  pendingTone,
  onOpen,
}: {
  title: string;
  description: string;
  granted: boolean;
  grantedLabel: string;
  pendingLabel: string;
  pendingTone: 'run' | 'default';
  onOpen: () => void;
}) {
  return (
    <div className={styles.permCard}>
      <div className={styles.permHeader}>
        <Text size={12} weight={600}>
          {title}
        </Text>
        <Chip tone={granted ? 'ok' : pendingTone}>{granted ? grantedLabel : pendingLabel}</Chip>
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
            pendingTone="run"
            onOpen={() => openPane.mutate({ kind: 'accessibility' })}
          />
          <PermissionCard
            title="Gravação de Tela"
            description="Vídeo e prints na captura anotada."
            granted={Boolean(perms?.screenRecording)}
            grantedLabel="Concedida"
            pendingLabel="Pendente"
            pendingTone="run"
            onOpen={() => openPane.mutate({ kind: 'screen_recording' })}
          />
          <PermissionCard
            title="Áudio do Sistema"
            description="Captura de áudio de reuniões."
            granted={Boolean(perms?.systemAudioSupported)}
            grantedLabel="Suportado"
            pendingLabel="macOS 14.2+"
            pendingTone="default"
            onOpen={() => openPane.mutate({ kind: 'system_audio' })}
          />
        </div>
      </Stack>
    </Panel>
  );
}

type GlobalModelSlotsData = {
  transcription?: string | null;
  audioInput?: string | null;
  audioGeneration?: string | null;
  transcriptCleanup?: string | null;
  imageInput?: string | null;
  videoInput?: string | null;
  embeddings?: string | null;
  decisions?: string | null;
  live?: string | null;
};

function buildGlobalModelRows(slots: GlobalModelSlotsData | undefined): Array<[string, string | null | undefined]> {
  const entries: ReadonlyArray<readonly [keyof GlobalModelSlotsData, string]> = [
    ['transcription', 'Transcrição (STT)'],
    ['audioInput', 'Entrada de Áudio'],
    ['audioGeneration', uiText('handoff.globalSlot.audioGeneration')],
    ['transcriptCleanup', 'Limpeza de Transcrição'],
    ['imageInput', 'Entrada de Imagem (imageInput)'],
    ['videoInput', 'Entrada de Vídeo (videoInput)'],
    ['embeddings', 'Embeddings (busca semântica)'],
    ['decisions', uiText('handoff.globalSlot.decisions')],
    ['live', uiText('handoff.globalSlot.live')],
  ];
  return entries.map(([key, label]) => [label, slots?.[key]]);
}

function GlobalModelsPanel() {
  const navigate = useNavigate();
  const slots = trpc.ambientCaptureRouter.getGlobalModelSlots.useQuery().data;
  const rows = buildGlobalModelRows(slots);

  return (
    <Panel radius={12} elevated padding={16}>
      <Stack gap={12}>
        <Inline justify="between" align="center">
          <Text as="h3" size={14} weight={600}>
            Modelos globais
          </Text>
          <Button size="sm" variant="primary" onClick={() => navigate(projectsHubPath('console', 'models'))}>
            <Icon name="Settings" size="sm" /> Configurar modelos
          </Button>
        </Inline>
        <Grid columns={3} gap={8}>
          {rows.map(([label, modelId]) => (
            <div key={label} className={styles.listRow}>
              <span>{label}</span>
              <Chip tone={modelId ? 'ok' : 'default'}>{modelId ? 'Configurado' : 'Opcional'}</Chip>
            </div>
          ))}
        </Grid>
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
        <Inline justify="between" align="center">
          <Text as="h3" size={14} weight={600}>
            Limpeza de transcrições
          </Text>
          <Chip tone={caps?.appleIntelligence.available ? 'ok' : 'default'}>
            {caps?.appleIntelligence.available ? 'Apple Intelligence disponível' : `Apple Intelligence: ${caps?.appleIntelligence.code ?? 'indisponível'}`}
          </Chip>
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
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  onPatch({
                    vocabulary: cfg.vocabulary.filter((_, i) => i !== idx),
                  })
                }
              >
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
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  onPatch({
                    replacements: cfg.replacements.filter((_, i) => i !== idx),
                  })
                }
              >
                Remover
              </Button>
            </div>
          ))}
        </Stack>
      </Stack>
    </Panel>
  );
}

type HotkeyRowId = 'dictation' | 'handoff' | 'annotate' | 'meeting' | 'pasteLast';

interface HotkeyRowSpec {
  readonly id: HotkeyRowId;
  readonly label: string;
  readonly binding: HotkeyBinding | null;
  readonly toPatch: (binding: HotkeyBinding | null) => Partial<AmbientCaptureConfigPatch>;
}

function buildHotkeyRows(cfg: AmbientCaptureConfig): readonly HotkeyRowSpec[] {
  return [
    {
      id: 'dictation',
      label: uiText('handoff.titlebar.transcribe'),
      binding: cfg.dictationHotkey ?? null,
      toPatch: (binding) => ({ dictationHotkey: binding }),
    },
    {
      id: 'handoff',
      label: uiText('handoff.hotkey.label'),
      binding: cfg.handoff?.hotkey ?? null,
      toPatch: (binding) => ({ handoff: { hotkey: binding } }),
    },
    {
      id: 'annotate',
      label: uiText('handoff.titlebar.annotate'),
      binding: cfg.annotateHotkey ?? null,
      toPatch: (binding) => ({ annotateHotkey: binding }),
    },
    {
      id: 'meeting',
      label: 'Reunião',
      binding: cfg.meetingToggleHotkey ?? null,
      toPatch: (binding) => ({ meetingToggleHotkey: binding }),
    },
    {
      id: 'pasteLast',
      label: 'Colar último ditado',
      binding: cfg.pasteLastHotkey ?? null,
      toPatch: (binding) => ({ pasteLastHotkey: binding }),
    },
  ];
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

function HotkeysAndDictationPanel({ cfg, onPatch }: { cfg: AmbientCaptureConfig; onPatch: PatchFn }) {
  const audioInputs = trpc.ambientCaptureRouter.listAudioInputs.useQuery().data ?? [];
  const rows = buildHotkeyRows(cfg);
  const recorder = useHotkeyRecorder((id, binding) => {
    const match = rows.find((item) => item.id === id);
    if (match) onPatch(match.toPatch(binding));
  });

  return (
    <Panel radius={12} elevated padding={16}>
      <Stack gap={12}>
        <Text as="h3" size={14} weight={600}>
          Ditado e atalhos
        </Text>
        <Toggle on={cfg.enabled} onChange={(checked) => onPatch({ enabled: checked })} label="Ativar atalhos globais" />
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
          {rows.map((row) => (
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

function AnnotateAndMeetingPanels({ cfg, onPatch }: { cfg: AmbientCaptureConfig; onPatch: PatchFn }) {
  const utils = trpc.useUtils();
  const setPolicy = trpc.ambientCaptureRouter.setMeetingPolicy.useMutation({
    onSuccess: () => utils.ambientCaptureRouter.getConfig.invalidate(),
  });
  const [templateDraft, setTemplateDraft] = useState<string | null>(null);
  const policies = Object.entries(cfg.meetingAppPolicies ?? {});

  return (
    <>
      <Panel radius={12} elevated padding={16}>
        <Stack gap={12}>
          <Text as="h3" size={14} weight={600}>
            Captura anotada
          </Text>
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
                    <Chip tone={policy === 'ask' ? 'ok' : 'default'}>{policy === 'ask' ? 'Perguntar' : 'Nunca'}</Chip>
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
    </>
  );
}

type SettingsGroupTab = 'handoff' | 'voice' | 'captures' | 'system';

const SETTINGS_GROUP_TABS: readonly {
  readonly id: SettingsGroupTab;
  readonly label: string;
}[] = [
  { id: 'handoff', label: 'Handoff' },
  { id: 'voice', label: 'Atalhos & Voz' },
  { id: 'captures', label: 'Capturas & Reuniões' },
  { id: 'system', label: 'Sistema' },
];

function SettingsGroupBody({ activeTab, cfg, onPatch }: { activeTab: SettingsGroupTab; cfg: AmbientCaptureConfig; onPatch: PatchFn }) {
  if (activeTab === 'handoff') return <HandoffSettingsPanel />;
  if (activeTab === 'voice') {
    return (
      <Stack gap={16}>
        <HotkeysAndDictationPanel cfg={cfg} onPatch={onPatch} />
        <CleanupSettingsPanel cfg={cfg} onPatch={onPatch} />
      </Stack>
    );
  }
  if (activeTab === 'captures') return <AnnotateAndMeetingPanels cfg={cfg} onPatch={onPatch} />;
  return (
    <Stack gap={16}>
      <PermissionsPanel />
      <GlobalModelsPanel />
    </Stack>
  );
}

export function AmbientCaptureSettingsSection() {
  const utils = trpc.useUtils();
  const [activeTab, setActiveTab] = useState<SettingsGroupTab>('handoff');
  const configQuery = trpc.ambientCaptureRouter.getConfig.useQuery();
  const updateConfig = trpc.ambientCaptureRouter.updateConfig.useMutation({
    onSuccess: async () => {
      await Promise.all([utils.ambientCaptureRouter.getConfig.invalidate(), utils.handoffRouter.getConfig.invalidate()]);
      void getElectronAPI()?.ambient?.syncConfig?.();
    },
  });

  if (configQuery.isError) {
    return (
      <InlineStatus compact>
        Erro ao carregar configurações: {configQuery.error instanceof Error ? configQuery.error.message : 'erro desconhecido'}
      </InlineStatus>
    );
  }

  if (configQuery.isLoading || !configQuery.data) {
    return <InlineStatus compact>Carregando configurações do Handoff…</InlineStatus>;
  }

  const onPatch: PatchFn = (patch) => updateConfig.mutate(patch);

  return (
    <div className={styles.stack}>
      <nav className={styles.sectionNav} aria-label="Categorias de configuração do Handoff">
        {SETTINGS_GROUP_TABS.map((item) => (
          <Button
            key={item.id}
            size="sm"
            variant={activeTab === item.id ? 'primary' : 'ghost'}
            aria-pressed={activeTab === item.id}
            onClick={() => setActiveTab(item.id)}
          >
            {item.label}
          </Button>
        ))}
      </nav>
      <SettingsGroupBody activeTab={activeTab} cfg={configQuery.data} onPatch={onPatch} />
    </div>
  );
}
