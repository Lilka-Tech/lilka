import { useState } from 'react';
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
        description="Segure ⌥ Space em qualquer aplicativo do macOS para ditar diretamente no cursor."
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
    <Inline gap={8}>
      {ambient ? (
        <>
          <Button size="sm" variant="default" onClick={() => void ambient.triggerAction('dictation_start')}>
            <Icon name="Mic" size="sm" /> Ditado
          </Button>
          <Button size="sm" variant="primary" onClick={() => void ambient.triggerAction('annotate_start')}>
            <Icon name="PlayO" size="sm" /> Captura Anotada
          </Button>
          <Button size="sm" variant="default" onClick={() => void ambient.triggerAction('meeting_prompt')}>
            Reunião
          </Button>
          <Button size="sm" variant="primary" onClick={() => void ambient.triggerAction('handoff_toggle')}>
            <Icon name="Zap" size="sm" /> {uiText('handoff.action.launch')}
          </Button>
        </>
      ) : null}
      <Button size="sm" variant="ghost" onClick={onOpenSettings}>
        <Icon name="Settings" size="sm" /> Configurações
      </Button>
    </Inline>
  );
}

function matchesSearch(fields: ReadonlyArray<string | null | undefined>, needle: string): boolean {
  if (!needle) return true;
  return fields.filter(Boolean).join(' ').toLowerCase().includes(needle);
}

export function GlobalCapturesView() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<'captures' | 'dictations' | 'handoff'>('captures');
  const [query, setQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const capturesQuery = trpc.ambientCaptureRouter.listCaptures.useQuery({ limit: 80 });
  const dictationsQuery = trpc.ambientCaptureRouter.listDictations.useQuery({ limit: 80 });
  const handoffSessionsQuery = trpc.handoffRouter.listSessions.useQuery({ limit: 80 });

  const copyPromptMutation = trpc.ambientCaptureRouter.copyCapturePrompt.useMutation({
    onSuccess: (res, vars) => {
      if (!res.copied && res.prompt) void navigator.clipboard?.writeText(res.prompt).catch(() => undefined);
      const targetId = String(vars.id);
      setCopiedId(targetId);
      setTimeout(() => setCopiedId((cur) => (cur === targetId ? null : cur)), 2500);
    },
  });
  const deleteCaptureMutation = trpc.ambientCaptureRouter.deleteCapture.useMutation({ onSuccess: () => void capturesQuery.refetch() });
  const deleteDictationMutation = trpc.ambientCaptureRouter.deleteDictation.useMutation({ onSuccess: () => void dictationsQuery.refetch() });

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
      icon="Mic"
      headerActions={<HeaderQuickActions onOpenSettings={() => navigate(personalSettingsPath('capture'))} />}
    >
      <div className={styles.tabs}>
        <Button size="sm" variant={tab === 'captures' ? 'primary' : 'default'} aria-pressed={tab === 'captures'} onClick={() => setTab('captures')}>
          Capturas Anotadas ({captures.length})
        </Button>
        <Button size="sm" variant={tab === 'dictations' ? 'primary' : 'default'} aria-pressed={tab === 'dictations'} onClick={() => setTab('dictations')}>
          Histórico de Ditados ({dictations.length})
        </Button>
        <Button size="sm" variant={tab === 'handoff' ? 'primary' : 'default'} aria-pressed={tab === 'handoff'} onClick={() => setTab('handoff')}>
          {uiText('handoff.tab.label', { count: handoffSessions.length })}
        </Button>
        <input className={styles.searchInput} placeholder="Buscar por transcrição, app ou análise…" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>

      {tab === 'captures' ? (
        <CapturesTabBody
          loading={capturesQuery.isLoading}
          captures={captures}
          copiedId={copiedId}
          expandedId={expandedId}
          onCopy={(id) => copyPromptMutation.mutate({ id })}
          onToggleExpand={(id) => setExpandedId(expandedId === id ? null : id)}
          onDelete={(id) => deleteCaptureMutation.mutate({ id })}
        />
      ) : null}
      {tab === 'dictations' ? (
        <DictationsTabBody loading={dictationsQuery.isLoading} dictations={dictations} onDelete={(id) => deleteDictationMutation.mutate({ id })} />
      ) : null}
      {tab === 'handoff' ? <HandoffSessionsTab query={query} /> : null}
    </ContentShell>
  );
}
