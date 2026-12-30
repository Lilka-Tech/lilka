import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { resolveLocalApiUrl } from '@/client/lilka/config';
import { personalSettingsPath } from '@/client/lilka/features/settings/settings-navigation';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { getElectronAPI } from '@/client/lilka/lib/electron';
import { trpc } from '@/client/lilka/service';
import type { HandoffTopologySummary } from '@/shared/models/handoff.schema';
import styles from './GlobalCapturesView.module.css';
import { HandoffSessionsTab } from './HandoffSessionsTab';

interface CaptureItem {
  id: string;
  title: string;
  bundlePath: string;
  appName?: string | null;
  durationMs: number;
  transcriptText: string;
  imageAnalysis?: string | null;
  videoAnalysis?: string | null;
  keyframeCount: number;
  markCount: number;
  clipboardPrompt: string;
  createdAt: Date | string;
}

interface DictationItem {
  id: string;
  rawText: string;
  processedText: string;
  cleanupProfile?: string | null;
  cleanupLatencyMs?: number | null;
  cleanupFallbackReason?: string | null;
  appName?: string | null;
  durationMs: number;
  createdAt: Date | string;
}

interface LiveAmbientState {
  mode: string;
  detail?: Record<string, unknown>;
}

interface RecentSavedNotice {
  kind: 'capture' | 'dictation';
  title: string;
  path?: string;
}

const HANDOFF_PHASE_LABELS = new Map<string, string>([
  ['handoff_ready', 'Pronto para comandos'],
  ['handoff_listening', 'Ouvindo voz…'],
  ['handoff_thinking', 'Planejando ação…'],
  ['handoff_acting', 'Executando no computador…'],
  ['handoff_confirm', 'Aguardando confirmação'],
  ['handoff_paused', 'Pausado'],
]);

function shortenHomePath(rawPath: string): string {
  return rawPath.replace(/^\/Users\/[^/]+/, '~');
}

function readDetailStr(detail: Record<string, unknown> | undefined, key: string): string {
  const val = detail?.[key];
  return typeof val === 'string' ? val : '';
}

function readDetailNum(detail: Record<string, unknown> | undefined, key: string): number {
  const val = detail?.[key];
  return typeof val === 'number' ? val : 0;
}

function matchesSearch(fields: ReadonlyArray<string | null | undefined>, needle: string): boolean {
  if (!needle) return true;
  return fields.filter(Boolean).join(' ').toLowerCase().includes(needle);
}

function triggerAmbientAction(action: string): void {
  void getElectronAPI()?.ambient?.triggerAction(action);
}

function useLiveAmbientSync(onRefreshCaptures: () => void, onRefreshDictations: () => void, onRefreshHandoff: () => void) {
  const [liveState, setLiveState] = useState<LiveAmbientState>({
    mode: 'idle',
  });
  const [recentNotice, setRecentNotice] = useState<RecentSavedNotice | null>(null);

  useEffect(() => {
    const ambientApi = getElectronAPI()?.ambient;
    void ambientApi?.getState().then((initial) => {
      if (initial?.mode) setLiveState(initial as LiveAmbientState);
    });
    const offState = ambientApi?.onFloatingState((next) => {
      setLiveState((prev) => {
        if (prev.mode.startsWith('handoff_') && next.mode === 'idle') onRefreshHandoff();
        return next as LiveAmbientState;
      });
    });

    if (typeof EventSource === 'undefined') {
      return () => offState?.();
    }

    const source = new EventSource(resolveLocalApiUrl('/api/ambient/events'));
    source.addEventListener('capture.completed', (evt) => {
      onRefreshCaptures();
      try {
        const data = JSON.parse((evt as MessageEvent).data) as {
          title?: string;
          bundlePath?: string;
        };
        setRecentNotice({
          kind: 'capture',
          title: data.title || 'Captura salva',
          path: data.bundlePath,
        });
      } catch {
        setRecentNotice({
          kind: 'capture',
          title: 'Captura salva com sucesso',
        });
      }
    });
    source.addEventListener('capture.updated', () => onRefreshCaptures());
    source.addEventListener('dictation.completed', (evt) => {
      onRefreshDictations();
      try {
        const data = JSON.parse((evt as MessageEvent).data) as {
          text?: string;
        };
        const preview = data.text ? data.text.slice(0, 72) : 'Ditado concluído';
        setRecentNotice({ kind: 'dictation', title: preview });
      } catch {
        setRecentNotice({
          kind: 'dictation',
          title: 'Ditado salvo com sucesso',
        });
      }
    });

    return () => {
      offState?.();
      source.close();
    };
  }, [onRefreshCaptures, onRefreshDictations, onRefreshHandoff]);

  return { liveState, recentNotice, clearNotice: () => setRecentNotice(null) };
}

function resolveRunningSummary(liveState: LiveAmbientState, topology?: HandoffTopologySummary) {
  const phaseLabel = HANDOFF_PHASE_LABELS.get(liveState.mode) ?? 'Em andamento';
  const topoLabel = readDetailStr(liveState.detail, 'topologyLabel') || topology?.label || 'Handoff';
  const preview = readDetailStr(liveState.detail, 'replyText') || readDetailStr(liveState.detail, 'transcript');
  const turns = readDetailNum(liveState.detail, 'turnCount');
  const actions = readDetailNum(liveState.detail, 'actionCount');
  return {
    phaseLabel,
    topoLabel,
    subtitle: preview || 'Fale ou digite no painel flutuante.',
    turns,
    actions,
    pauseLabel: liveState.mode === 'handoff_paused' ? 'Retomar' : 'Pausar',
  };
}

function RunningMetricsChip({ turns, actions }: { turns: number; actions: number }) {
  if (turns === 0 && actions === 0) return null;
  return (
    <Chip tone="default">
      {turns} turnos · {actions} ações
    </Chip>
  );
}

function HandoffRunningHero({ liveState, topology }: { liveState: LiveAmbientState; topology?: HandoffTopologySummary }) {
  const summary = resolveRunningSummary(liveState, topology);

  return (
    <section className={`${styles.heroBar} ${styles.heroBarActive}`} aria-live="polite" aria-label="Status do Handoff ao vivo">
      <div className={styles.heroLeft}>
        <div className={`${styles.heroIndicator} ${styles.heroIndicatorActive}`}>
          <span className={styles.livePulseDot} aria-hidden="true" />
        </div>
        <div className={styles.heroMeta}>
          <div className={styles.heroTitleRow}>
            <Text size={14} weight={600}>
              Handoff em andamento
            </Text>
            <Chip tone="ok">{summary.phaseLabel}</Chip>
            <Chip tone="accent">{summary.topoLabel}</Chip>
            <RunningMetricsChip turns={summary.turns} actions={summary.actions} />
          </div>
          <Text size={12} tone="secondary">
            {summary.subtitle}
          </Text>
        </div>
      </div>

      <div className={styles.heroActions}>
        <Button size="sm" variant="default" onClick={() => void getElectronAPI()?.handoff?.togglePause()}>
          {summary.pauseLabel}
        </Button>
        <Button size="sm" variant="primary" className={styles.stopHeroBtn} onClick={() => triggerAmbientAction('handoff_stop')}>
          <Icon name="Square" size="sm" /> Finalizar Handoff
        </Button>
      </div>
    </section>
  );
}

function HandoffIdleHero({ topology, hasDesktopBridge }: { topology?: HandoffTopologySummary; hasDesktopBridge: boolean }) {
  return (
    <section className={styles.heroBar} aria-label="Iniciar Handoff">
      <div className={styles.heroLeft}>
        <div className={styles.heroIndicator}>
          <Icon name="Zap" size="sm" />
        </div>
        <div className={styles.heroMeta}>
          <div className={styles.heroTitleRow}>
            <Text size={14} weight={600}>
              Handoff
            </Text>
            {topology ? <Chip tone={topology.ready ? 'ok' : 'run'}>{topology.label}</Chip> : null}
            <span className={styles.kbd}>⌃ Space</span>
          </div>
          <Text size={12} tone="secondary">
            Inicie para controlar o computador por voz ou texto.
          </Text>
        </div>
      </div>

      <div className={styles.heroActions}>
        <Button size="md" variant="primary" disabled={!hasDesktopBridge} onClick={() => triggerAmbientAction('handoff_start')}>
          <Icon name="Play" size="sm" /> Iniciar Handoff
        </Button>
      </div>
    </section>
  );
}

function ActiveNonHandoffBanner({ mode }: { mode: string }) {
  if (mode === 'dictating') {
    return (
      <div className={styles.activityBanner} role="status" aria-live="polite">
        <Inline gap={8} align="center">
          <Chip tone="run">Ditado em andamento</Chip>
          <Text size={12} tone="secondary">
            Fale agora e clique em Finalizar para transcrever e colar no cursor.
          </Text>
        </Inline>
        <Inline gap={8}>
          <Button size="sm" variant="primary" onClick={() => triggerAmbientAction('dictation_stop')}>
            Finalizar ditado
          </Button>
          <Button size="sm" variant="ghost" onClick={() => triggerAmbientAction('dictation_cancel')}>
            Cancelar
          </Button>
        </Inline>
      </div>
    );
  }
  if (mode === 'annotating') {
    return (
      <div className={styles.activityBanner} role="status" aria-live="polite">
        <Inline gap={8} align="center">
          <Chip tone="run">Captura anotada gravando</Chip>
          <Text size={12} tone="secondary">
            Use o lápis ou fale na tela e clique em Finalizar quando terminar.
          </Text>
        </Inline>
        <Inline gap={8}>
          <Button size="sm" variant="primary" onClick={() => triggerAmbientAction('annotate_stop')}>
            Finalizar e salvar
          </Button>
          <Button size="sm" variant="ghost" onClick={() => triggerAmbientAction('annotate_cancel')}>
            Cancelar
          </Button>
        </Inline>
      </div>
    );
  }
  if (mode === 'meeting_recording') {
    return (
      <div className={styles.activityBanner} role="status" aria-live="polite">
        <Inline gap={8} align="center">
          <Chip tone="run">Reunião gravando</Chip>
          <Text size={12} tone="secondary">
            Gravando microfone e áudio da chamada. Clique em Finalizar quando terminar.
          </Text>
        </Inline>
        <Button size="sm" variant="primary" onClick={() => triggerAmbientAction('meeting_stop')}>
          Finalizar reunião
        </Button>
      </div>
    );
  }
  if (mode === 'processing') {
    return (
      <div className={styles.activityBanner} role="status" aria-live="polite">
        <Inline gap={8} align="center">
          <Chip tone="info">Processando…</Chip>
          <Text size={12} tone="secondary">
            Salvando transcrição e arquivos da captura.
          </Text>
        </Inline>
        <Button size="sm" variant="ghost" onClick={() => triggerAmbientAction('hide_floating_bar')}>
          Fechar indicador
        </Button>
      </div>
    );
  }
  return null;
}

function RecentSavedBanner({ notice, onDismiss }: { notice: RecentSavedNotice | null; onDismiss: () => void }) {
  if (!notice) return null;
  const openPath = getElectronAPI()?.openPath;
  const savedPath = notice.path;
  const heading = notice.kind === 'capture' ? 'Captura salva com sucesso' : 'Ditado salvo com sucesso';
  return (
    <div className={styles.noticeBanner} role="status" aria-live="polite">
      <Stack gap={2}>
        <Inline gap={8} align="center">
          <Chip tone="ok">{heading}</Chip>
          <Text size={12} weight={500}>
            {notice.title}
          </Text>
        </Inline>
        {savedPath ? (
          <Text size={11} tone="secondary">
            Salvo em {shortenHomePath(savedPath)} · Prompt copiado para a área de transferência
          </Text>
        ) : null}
      </Stack>
      <Inline gap={6}>
        {savedPath && openPath ? (
          <Button size="sm" variant="default" onClick={() => void openPath(savedPath)}>
            <Icon name="FolderOpen" size="sm" /> Abrir pasta
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onClick={onDismiss}>
          Dispensar
        </Button>
      </Inline>
    </div>
  );
}

function AnalysisSection({ title, text }: { title: string; text?: string | null }) {
  if (!text) return null;
  return (
    <div>
      <Text size={11} weight={600} tone="secondary">
        {title}
      </Text>
      <div className={styles.analysisBox}>{text}</div>
    </div>
  );
}

function CaptureBadges({ cap }: { cap: CaptureItem }) {
  return (
    <Inline gap={4}>
      {cap.imageAnalysis ? <Chip tone="ok">imageInput ✓</Chip> : null}
      {cap.videoAnalysis ? <Chip tone="ok">videoInput ✓</Chip> : null}
    </Inline>
  );
}

function CapturePreview({ id, title, keyframeCount }: { id: string; title: string; keyframeCount: number }) {
  if (keyframeCount <= 0) return null;
  const src = resolveLocalApiUrl(`/api/ambient/captures/${id}/asset/contact-sheet.png`);
  return (
    <img
      src={src}
      alt={title}
      className={styles.thumb}
      onError={(e) => {
        (e.currentTarget as HTMLImageElement).style.display = 'none';
      }}
    />
  );
}

function CaptureCard({
  cap,
  copied,
  expanded,
  onCopy,
  onToggleExpand,
  onDelete,
}: {
  cap: CaptureItem;
  copied: boolean;
  expanded: boolean;
  onCopy: () => void;
  onToggleExpand: () => void;
  onDelete: () => void;
}) {
  const openPath = getElectronAPI()?.openPath;

  return (
    <article className={styles.card}>
      <Inline justify="between" align="start" gap={8}>
        <div>
          <Text as="h3" size={13} weight={600}>
            {cap.title}
          </Text>
          <div className={styles.meta}>
            <span>{Math.max(1, Math.round(cap.durationMs / 1000))}s</span>
            <span>{cap.keyframeCount} prints</span>
            <span>{cap.markCount} marcas</span>
            <span>{new Date(cap.createdAt).toLocaleString(UI_LOCALE)}</span>
          </div>
        </div>
        <CaptureBadges cap={cap} />
      </Inline>

      <div className={styles.pathLine} title={cap.bundlePath}>
        {shortenHomePath(cap.bundlePath)}
      </div>

      <CapturePreview id={cap.id} title={cap.title} keyframeCount={cap.keyframeCount} />
      {cap.transcriptText ? <div className={styles.excerpt}>{cap.transcriptText}</div> : null}

      {expanded ? (
        <Stack gap={8}>
          <AnalysisSection title="Análise visual automática (imageInput)" text={cap.imageAnalysis} />
          <AnalysisSection title="Análise de vídeo automática (videoInput)" text={cap.videoAnalysis} />
          <AnalysisSection title="Prompt pronto para agente" text={cap.clipboardPrompt} />
        </Stack>
      ) : null}

      <Inline gap={6} wrap>
        <Button size="sm" variant="primary" onClick={onCopy}>
          {copied ? 'Prompt copiado ✓' : 'Copiar Prompt'}
        </Button>
        <Button size="sm" variant="ghost" onClick={onToggleExpand}>
          {expanded ? 'Ocultar detalhes' : 'Ver análises'}
        </Button>
        {openPath ? (
          <Button size="sm" variant="ghost" onClick={() => void openPath(cap.bundlePath)}>
            <Icon name="FolderOpen" size="sm" /> Pasta
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onClick={onDelete}>
          <Icon name="Trash" size="sm" />
        </Button>
      </Inline>
    </article>
  );
}

function DictationRow({ entry, onDelete }: { entry: DictationItem; onDelete: () => void }) {
  const changed = entry.rawText.trim() !== entry.processedText.trim();
  const latencySuffix = entry.cleanupLatencyMs != null ? ` · ${entry.cleanupLatencyMs}ms` : '';
  return (
    <div className={styles.card}>
      <Inline justify="between" align="center" gap={8}>
        <div className={styles.meta}>
          <span>{new Date(entry.createdAt).toLocaleString(UI_LOCALE)}</span>
          {entry.appName ? <span>App: {entry.appName}</span> : null}
          <span>{Math.max(1, Math.round(entry.durationMs / 1000))}s</span>
          {entry.cleanupProfile ? (
            <Chip tone={entry.cleanupFallbackReason ? 'run' : 'ok'}>
              {entry.cleanupProfile}
              {latencySuffix}
            </Chip>
          ) : null}
        </div>
        <Inline gap={6}>
          <Button size="sm" variant="ghost" onClick={() => void navigator.clipboard?.writeText(entry.processedText).catch(() => undefined)}>
            Copiar
          </Button>
          <Button size="sm" variant="ghost" onClick={onDelete}>
            <Icon name="Trash" size="sm" />
          </Button>
        </Inline>
      </Inline>
      <div className={styles.excerpt}>{entry.processedText}</div>
      {changed ? (
        <Text size={11} tone="secondary">
          Original (STT): {entry.rawText}
        </Text>
      ) : null}
    </div>
  );
}

function CapturesTabBody({
  loading,
  captures,
  copiedId,
  expandedId,
  onCopy,
  onToggleExpand,
  onDelete,
}: {
  loading: boolean;
  captures: CaptureItem[];
  copiedId: string | null;
  expandedId: string | null;
  onCopy: (id: string) => void;
  onToggleExpand: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  if (loading) return <InlineStatus compact>Carregando capturas…</InlineStatus>;
  if (captures.length === 0) {
    return (
      <EmptyState
        icon="PlayO"
        title="Nenhuma captura anotada ainda"
        description="Pressione ⌥⇧ A em qualquer lugar do macOS para gravar a tela, desenhar marcações com voz e receber o prompt pronto na área de transferência."
        density="panel"
      />
    );
  }
  return (
    <div className={styles.grid}>
      {captures.map((cap) => (
        <CaptureCard
          key={cap.id}
          cap={cap}
          copied={copiedId === cap.id}
          expanded={expandedId === cap.id}
          onCopy={() => onCopy(cap.id)}
          onToggleExpand={() => onToggleExpand(cap.id)}
          onDelete={() => onDelete(cap.id)}
        />
      ))}
    </div>
  );
}

function DictationsTabBody({ loading, dictations, onDelete }: { loading: boolean; dictations: DictationItem[]; onDelete: (id: string) => void }) {
  if (loading) return <InlineStatus compact>Carregando ditados…</InlineStatus>;
  if (dictations.length === 0) {
    return (
      <EmptyState
        icon="Mic"
        title="Nenhum ditado registrado"
        description="Clique em Ditado ou segure ⌥ Space em qualquer aplicativo do macOS para ditar diretamente no cursor."
        density="panel"
      />
    );
  }
  return (
    <Stack gap={10}>
      {dictations.map((entry) => (
        <DictationRow key={entry.id} entry={entry} onDelete={() => onDelete(entry.id)} />
      ))}
    </Stack>
  );
}

function HeaderQuickActions({ onOpenSettings }: { onOpenSettings: () => void }) {
  const ambient = getElectronAPI()?.ambient;
  return (
    <Inline gap={8} wrap>
      {ambient ? (
        <>
          <Button size="sm" variant="default" onClick={() => triggerAmbientAction('dictation_start')}>
            <Icon name="Mic" size="sm" /> Ditado
          </Button>
          <Button size="sm" variant="default" onClick={() => triggerAmbientAction('annotate_start')}>
            <Icon name="PlayO" size="sm" /> Captura Anotada
          </Button>
          <Button size="sm" variant="default" onClick={() => triggerAmbientAction('meeting_prompt')}>
            Reunião
          </Button>
        </>
      ) : null}
      <Button size="sm" variant="ghost" onClick={onOpenSettings}>
        <Icon name="Settings" size="sm" /> Configurações
      </Button>
    </Inline>
  );
}

type HandoffHubTab = 'handoff' | 'captures' | 'dictations';

function HandoffHeroSection({ liveState, topology }: { liveState: LiveAmbientState; topology?: HandoffTopologySummary }) {
  if (liveState.mode.startsWith('handoff_')) {
    return <HandoffRunningHero liveState={liveState} topology={topology} />;
  }
  return <HandoffIdleHero topology={topology} hasDesktopBridge={Boolean(getElectronAPI()?.ambient)} />;
}

function HubTabBar({
  tab,
  onSelectTab,
  counts,
  query,
  onQueryChange,
}: {
  tab: HandoffHubTab;
  onSelectTab: (tab: HandoffHubTab) => void;
  counts: { handoff: number; captures: number; dictations: number };
  query: string;
  onQueryChange: (value: string) => void;
}) {
  return (
    <div className={styles.toolbar}>
      <div className={styles.tabGroup} role="tablist" aria-label="Seções do Handoff">
        <Button size="sm" variant={tab === 'handoff' ? 'primary' : 'ghost'} aria-pressed={tab === 'handoff'} onClick={() => onSelectTab('handoff')}>
          {uiText('handoff.tab.label', { count: counts.handoff })}
        </Button>
        <Button size="sm" variant={tab === 'captures' ? 'primary' : 'ghost'} aria-pressed={tab === 'captures'} onClick={() => onSelectTab('captures')}>
          Capturas Anotadas ({counts.captures})
        </Button>
        <Button size="sm" variant={tab === 'dictations' ? 'primary' : 'ghost'} aria-pressed={tab === 'dictations'} onClick={() => onSelectTab('dictations')}>
          Ditados ({counts.dictations})
        </Button>
      </div>

      <search className={styles.searchWrap}>
        <input
          type="search"
          className={styles.searchInput}
          placeholder="Buscar por transcrição, app ou análise…"
          aria-label="Buscar histórico do Handoff"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
        />
      </search>
    </div>
  );
}

function ActiveHubTabBody(props: {
  tab: HandoffHubTab;
  query: string;
  capturesLoading: boolean;
  dictationsLoading: boolean;
  captures: CaptureItem[];
  dictations: DictationItem[];
  copiedId: string | null;
  expandedId: string | null;
  onCopy: (id: string) => void;
  onToggleExpand: (id: string) => void;
  onDeleteCapture: (id: string) => void;
  onDeleteDictation: (id: string) => void;
}) {
  if (props.tab === 'handoff') return <HandoffSessionsTab query={props.query} />;
  if (props.tab === 'captures') {
    return (
      <CapturesTabBody
        loading={props.capturesLoading}
        captures={props.captures}
        copiedId={props.copiedId}
        expandedId={props.expandedId}
        onCopy={props.onCopy}
        onToggleExpand={props.onToggleExpand}
        onDelete={props.onDeleteCapture}
      />
    );
  }
  return <DictationsTabBody loading={props.dictationsLoading} dictations={props.dictations} onDelete={props.onDeleteDictation} />;
}

export function GlobalCapturesView() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<HandoffHubTab>('handoff');
  const [query, setQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const topologyQuery = trpc.handoffRouter.previewTopology.useQuery();
  const capturesQuery = trpc.ambientCaptureRouter.listCaptures.useQuery({
    limit: 80,
  });
  const dictationsQuery = trpc.ambientCaptureRouter.listDictations.useQuery({
    limit: 80,
  });
  const handoffSessionsQuery = trpc.handoffRouter.listSessions.useQuery({
    limit: 80,
  });

  const { liveState, recentNotice, clearNotice } = useLiveAmbientSync(
    () => void capturesQuery.refetch(),
    () => void dictationsQuery.refetch(),
    () => void handoffSessionsQuery.refetch(),
  );

  const copyPromptMutation = trpc.ambientCaptureRouter.copyCapturePrompt.useMutation({
    onSuccess: (res, vars) => {
      if (!res.copied && res.prompt) void navigator.clipboard?.writeText(res.prompt).catch(() => undefined);
      const targetId = String(vars.id);
      setCopiedId(targetId);
      setTimeout(() => setCopiedId((cur) => (cur === targetId ? null : cur)), 2500);
    },
  });
  const deleteCaptureMutation = trpc.ambientCaptureRouter.deleteCapture.useMutation({
    onSuccess: () => void capturesQuery.refetch(),
  });
  const deleteDictationMutation = trpc.ambientCaptureRouter.deleteDictation.useMutation({
    onSuccess: () => void dictationsQuery.refetch(),
  });

  const needle = query.trim().toLowerCase();
  const captures = (capturesQuery.data ?? []).filter((c) => matchesSearch([c.title, c.appName, c.transcriptText, c.imageAnalysis, c.videoAnalysis], needle));
  const dictations = (dictationsQuery.data ?? []).filter((d) => matchesSearch([d.processedText, d.rawText, d.appName], needle));
  const handoffSessions = (handoffSessionsQuery.data ?? []).filter((s) =>
    matchesSearch([s.title, s.topologyId, s.outputMode, s.status, s.transcriptSummary, ...s.activePieces], needle),
  );

  return (
    <ContentShell
      breadcrumbs={[uiText('ambient.nav.captures')]}
      title={uiText('ambient.captures.title')}
      description={uiText('ambient.captures.description')}
      icon="Zap"
      headerActions={<HeaderQuickActions onOpenSettings={() => navigate(personalSettingsPath('handoff'))} />}
    >
      <HandoffHeroSection liveState={liveState} topology={topologyQuery.data} />
      <ActiveNonHandoffBanner mode={liveState.mode} />
      <RecentSavedBanner notice={recentNotice} onDismiss={clearNotice} />
      <HubTabBar
        tab={tab}
        onSelectTab={setTab}
        counts={{
          handoff: handoffSessions.length,
          captures: captures.length,
          dictations: dictations.length,
        }}
        query={query}
        onQueryChange={setQuery}
      />
      <ActiveHubTabBody
        tab={tab}
        query={query}
        capturesLoading={capturesQuery.isLoading}
        dictationsLoading={dictationsQuery.isLoading}
        captures={captures}
        dictations={dictations}
        copiedId={copiedId}
        expandedId={expandedId}
        onCopy={(id) => copyPromptMutation.mutate({ id })}
        onToggleExpand={(id) => setExpandedId(expandedId === id ? null : id)}
        onDeleteCapture={(id) => deleteCaptureMutation.mutate({ id })}
        onDeleteDictation={(id) => deleteDictationMutation.mutate({ id })}
      />
    </ContentShell>
  );
}
