import { useState } from 'react';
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
import type { AmbientCaptureConfig, AmbientCaptureConfigPatch, CleanupMode, DictationMode } from '@/shared/models/ambient-capture.schema';
import styles from './AmbientCaptureSettingsSection.module.css';
import { HandoffSettingsPanel } from './HandoffSettingsPanel';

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
          <div>
            <Text as="h3" size={14} weight={600}>
              Permissões nativas do macOS
            </Text>
            <Text size={12} tone="secondary">
              Necessárias para atalhos globais fora do app, colar no cursor, captura anotada e áudio isolado de reuniões.
            </Text>
          </div>
          <Button size="sm" variant="ghost" onClick={() => void permissionsQuery.refetch()}>
            Revalidar
          </Button>
        </Inline>
        <div className={styles.cardGrid}>
          <PermissionCard
            title="Acessibilidade"
            description="Atalhos globais (CGEventTap) e colagem automática no cursor (Cmd+V)."
            granted={Boolean(perms?.accessibility)}
            grantedLabel="Concedida"
            pendingLabel="Pendente"
            pendingTone="run"
            onOpen={() => openPane.mutate({ kind: 'accessibility' })}
          />
          <PermissionCard
            title="Gravação de Tela"
            description="Captura de vídeo e prints instantâneos durante anotações na tela."
            granted={Boolean(perms?.screenRecording)}
            grantedLabel="Concedida"
            pendingLabel="Pendente"
            pendingTone="run"
            onOpen={() => openPane.mutate({ kind: 'screen_recording' })}
          />
          <PermissionCard
            title="Áudio do Sistema (Process Tap)"
            description="Isola o áudio apenas do app/janela de reunião sem drivers virtuais."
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
          <div>
            <Text as="h3" size={14} weight={600}>
              Modelos globais por capacidade
            </Text>
            <Text size={12} tone="secondary">
              A captura ambiente usa diretamente os modelos definidos em Console › Models › Padrões.
            </Text>
          </div>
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
    onPatch({ vocabulary: [...cfg.vocabulary, { term, ...(aliases.length > 0 ? { soundsLike: aliases } : {}) }] });
    setVocabTerm('');
    setVocabAlias('');
  };

  const addReplacement = () => {
    const from = repFrom.trim();
    if (!from) return;
    onPatch({ replacements: [...cfg.replacements, { from, to: repTo, caseSensitive: false }] });
    setRepFrom('');
    setRepTo('');
  };

  return (
    <Panel radius={12} elevated padding={16}>
      <Stack gap={12}>
        <Inline justify="between" align="center">
          <div>
            <Text as="h3" size={14} weight={600}>
              Limpeza inteligente de transcrições
            </Text>
            <Text size={12} tone="secondary">
              Corrige pausas quebradas, termos técnicos e autocorreções faladas com guarda determinística fail-open (PT-BR e EN).
            </Text>
          </div>
          <Chip tone={caps?.appleIntelligence.available ? 'ok' : 'default'}>
            {caps?.appleIntelligence.available ? 'Apple Intelligence disponível' : `Apple Intelligence: ${caps?.appleIntelligence.code ?? 'indisponível'}`}
          </Chip>
        </Inline>
        <Grid columns={2} gap={12}>
          <FormSelect
            label="Motor de limpeza pós-transcrição"
            value={cfg.cleanupMode}
            onChange={(e) => onPatch({ cleanupMode: e.target.value as CleanupMode })}
          >
            <option value="auto">Automático (Catálogo configurado → Apple Intelligence → Determinístico)</option>
            <option value="apple_intelligence">Apple Intelligence (local on-device, macOS 26+)</option>
            <option value="catalog_model">Modelo rápido do catálogo (slot Limpeza de Transcrição)</option>
            <option value="off">Somente determinístico (sem LLM)</option>
          </FormSelect>
          <FormField
            label="Pular limpeza LLM abaixo de N palavras"
            type="number"
            min={0}
            max={50}
            value={cfg.cleanupSkipUnderWords}
            onChange={(e) => onPatch({ cleanupSkipUnderWords: Math.max(0, Math.min(50, Number(e.target.value) || 0)) })}
          />
        </Grid>
        <Toggle
          on={cfg.removeFillerWords}
          onChange={(checked) => onPatch({ removeFillerWords: checked })}
          label="Remover hesitações seguras (ãh, ééé, humm) preservando palavras válidas em português"
        />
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

function hotkeyLabel(binding: { displayLabel?: string } | null | undefined, fallback: string): string {
  return binding?.displayLabel ?? fallback;
}

function formatHotkeyRows(cfg: AmbientCaptureConfig): Array<[string, string]> {
  return [
    ['Ditado por voz (fora do app)', hotkeyLabel(cfg.dictationHotkey, '⌥ Space')],
    ['Captura de tela anotada + voz', hotkeyLabel(cfg.annotateHotkey, '⌥⇧ A')],
    ['Iniciar / parar gravação de reunião', hotkeyLabel(cfg.meetingToggleHotkey, '⌥⇧ M')],
    ['Colar último ditado', hotkeyLabel(cfg.pasteLastHotkey, '⌥⇧ V')],
    [uiText('handoff.hotkey.label'), hotkeyLabel(cfg.handoff?.hotkey, '⌃ Space')],
  ];
}

function HotkeysAndDictationPanel({ cfg, onPatch }: { cfg: AmbientCaptureConfig; onPatch: PatchFn }) {
  const audioInputs = trpc.ambientCaptureRouter.listAudioInputs.useQuery().data ?? [];
  const hotkeys = formatHotkeyRows(cfg);
  return (
    <Panel radius={12} elevated padding={16}>
      <Stack gap={12}>
        <Text as="h3" size={14} weight={600}>
          Ditado global e atalhos
        </Text>
        <Toggle on={cfg.enabled} onChange={(checked) => onPatch({ enabled: checked })} label="Ativar captura global por atalhos e Floating Bar sob demanda" />
        <Grid columns={2} gap={12}>
          <FormSelect label="Modo do atalho de ditado" value={cfg.dictationMode} onChange={(e) => onPatch({ dictationMode: e.target.value as DictationMode })}>
            <option value="hold">Segurar para falar (Push-to-talk)</option>
            <option value="toggle">Toque único para iniciar / parar</option>
          </FormSelect>
          <FormSelect
            label="Microfone preferido"
            value={cfg.preferredMicDevice ?? ''}
            onChange={(e) => onPatch({ preferredMicDevice: e.target.value || null })}
          >
            <option value="">Padrão do sistema (macOS)</option>
            {audioInputs.map((dev) => (
              <option key={dev.id} value={dev.name}>
                {dev.isDefault ? `${dev.name} (padrão)` : dev.name}
              </option>
            ))}
          </FormSelect>
        </Grid>
        <Toggle
          on={cfg.preserveClipboard}
          onChange={(checked) => onPatch({ preserveClipboard: checked })}
          label="Preservar área de transferência original após colar ditado"
        />
        <Stack gap={6}>
          {hotkeys.map(([label, shortcut]) => (
            <div key={label} className={styles.hotkeyRow}>
              <span>{label}</span>
              <span className={styles.kbd}>{shortcut}</span>
            </div>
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
            Captura de tela anotada & handoff por área de transferência
          </Text>
          <Toggle
            on={cfg.autoRunImageInput}
            onChange={(checked) => onPatch({ autoRunImageInput: checked })}
            label="Executar modelo global de imageInput automaticamente sobre os prints marcados"
          />
          <Toggle
            on={cfg.autoRunVideoInput}
            onChange={(checked) => onPatch({ autoRunVideoInput: checked })}
            label="Executar modelo global de videoInput automaticamente sobre o vídeo gravado"
          />
          <Toggle
            on={cfg.copyPromptAfterAnnotate}
            onChange={(checked) => onPatch({ copyPromptAfterAnnotate: checked })}
            label="Copiar automaticamente prompt estruturado com os caminhos salvos ao encerrar"
          />
          <Stack gap={6}>
            <Text size={12} weight={600}>
              Template opcional do prompt copiado (vazio = padrão Lilka)
            </Text>
            <Text size={11} tone="secondary">
              Placeholders: {'{{summaryPath}}'}, {'{{transcriptPath}}'}, {'{{contactSheetPath}}'}, {'{{framesDir}}'}, {'{{videoPath}}'},{' '}
              {'{{imageAnalysisPath}}'}, {'{{videoAnalysisPath}}'}, {'{{transcript}}'}
            </Text>
            <textarea
              className={styles.textarea}
              value={templateDraft ?? cfg.clipboardPromptTemplate ?? ''}
              onChange={(e) => setTemplateDraft(e.target.value)}
              placeholder="Deixe em branco para usar o prompt estruturado padrão."
            />
          </Stack>
          {templateDraft !== null ? (
            <Inline gap={8}>
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  onPatch({ clipboardPromptTemplate: templateDraft.trim() || null });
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
            Detecção passiva de reuniões
          </Text>
          <Toggle
            on={cfg.meetingDetectionEnabled}
            onChange={(checked) => onPatch({ meetingDetectionEnabled: checked })}
            label="Detectar reuniões ativas por microfone, app ou aba do navegador e iniciar a gravação automaticamente"
          />
          {policies.length > 0 ? (
            <Stack gap={6}>
              <Text size={12} weight={600}>
                Políticas por aplicativo / serviço
              </Text>
              {policies.map(([providerKey, policy]) => (
                <div key={providerKey} className={styles.listRow}>
                  <span>{providerKey}</span>
                  <Inline gap={6}>
                    <Chip tone={policy === 'ask' ? 'ok' : 'default'}>{policy === 'ask' ? 'Perguntar' : 'Nunca'}</Chip>
                    <Button size="sm" variant="ghost" onClick={() => setPolicy.mutate({ providerKey, policy: policy === 'ask' ? 'never' : 'ask' })}>
                      Alternar
                    </Button>
                  </Inline>
                </div>
              ))}
            </Stack>
          ) : (
            <Text size={12} tone="secondary">
              Nenhuma exceção registrada. Reuniões detectadas iniciam automaticamente e perguntam ao finalizar se deseja salvar em ~/.agents ou em um projeto.
            </Text>
          )}
        </Stack>
      </Panel>
    </>
  );
}

type SettingsGroupTab = 'handoff' | 'voice' | 'captures' | 'system';

const SETTINGS_GROUP_TABS: readonly { readonly id: SettingsGroupTab; readonly label: string }[] = [
  { id: 'handoff', label: 'Handoff (Motor & MCP)' },
  { id: 'voice', label: 'Ditado & Transcrição' },
  { id: 'captures', label: 'Capturas & Reuniões' },
  { id: 'system', label: 'Permissões, Modelos & Atalhos' },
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
      <HotkeysAndDictationPanel cfg={cfg} onPatch={onPatch} />
    </Stack>
  );
}

export function AmbientCaptureSettingsSection() {
  const utils = trpc.useUtils();
  const [activeTab, setActiveTab] = useState<SettingsGroupTab>('handoff');
  const configQuery = trpc.ambientCaptureRouter.getConfig.useQuery();
  const updateConfig = trpc.ambientCaptureRouter.updateConfig.useMutation({
    onSuccess: async () => {
      await utils.ambientCaptureRouter.getConfig.invalidate();
      void getElectronAPI()?.ambient?.syncConfig?.();
    },
  });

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
