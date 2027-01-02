import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { getElectronAPI } from '@/client/lilka/lib/electron';
import { trpc } from '@/client/lilka/service';
import { DotScopeCanvas } from './DotScopeCanvas';
import styles from './FloatingBarApp.module.css';
import { type HandoffFloatingMode, HandoffFloatingPanel } from './HandoffFloatingPanel';

type FloatingMode =
  | 'idle'
  | 'dictating'
  | 'processing'
  | 'annotating'
  | 'meeting_offer'
  | 'meeting_recording'
  | 'save_destination'
  | 'result_toast'
  | 'error_toast'
  | HandoffFloatingMode;

interface FloatingState {
  mode: FloatingMode;
  detail?: Record<string, unknown>;
}

interface MeterState {
  micRms: number;
  sourceRms: number;
  elapsedMs: number;
}

function readStr(record: Record<string, unknown> | undefined, key: string, fallback = ''): string {
  const value = record?.[key];
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

function formatMs(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

function triggerAmbient(action: string, data?: Record<string, unknown>): void {
  void getElectronAPI()?.ambient?.triggerAction(action, data);
}

function DictatingPill({ meter }: { meter: MeterState }) {
  return (
    <div className={styles.root} role="status" aria-live="polite" aria-label="Ditado em andamento">
      <div className={`${styles.hexPill} ${styles.dictatingPill}`}>
        <span className={styles.liveDot} aria-hidden="true" />
        <DotScopeCanvas rms={meter.micRms} mode="live" width={74} height={18} />
        <span className={styles.timer}>{formatMs(meter.elapsedMs)}</span>
        <button
          type="button"
          aria-label="Finalizar ditado"
          className={`${styles.toolBtn} ${styles.stopIconBtn}`}
          onClick={() => triggerAmbient('dictation_stop')}
        >
          <span className={styles.stopGlyph} aria-hidden="true" />
        </button>
        <button type="button" aria-label="Cancelar ditado" className={styles.toolBtn} onClick={() => triggerAmbient('dictation_cancel')}>
          <Icon name="X" style={{ width: 14, height: 14 }} strokeWidth={1.85} />
        </button>
      </div>
    </div>
  );
}

const PROCESSING_LABELS = new Map<string, string>([
  ['dictation', 'Transcrevendo…'],
  ['annotate', 'Salvando captura…'],
  ['meeting', 'Finalizando reunião…'],
]);

function ProcessingPill({ detail }: { detail?: Record<string, unknown> }) {
  const kind = readStr(detail, 'kind');
  const statusLabel = PROCESSING_LABELS.get(kind) ?? 'Processando…';
  return (
    <div className={styles.root} role="status" aria-live="polite">
      <div className={`${styles.hexPill} ${styles.processingPill}`}>
        <DotScopeCanvas rms={0} mode="processing" width={62} height={18} />
        <span className={styles.label}>{statusLabel}</span>
        <button type="button" aria-label="Fechar indicador" className={styles.toolBtn} onClick={() => triggerAmbient('hide_floating_bar')}>
          <Icon name="X" style={{ width: 13, height: 13 }} strokeWidth={1.85} />
        </button>
      </div>
    </div>
  );
}

function AnnotatingPill({ detail, meter }: { detail?: Record<string, unknown>; meter: MeterState }) {
  const drawing = detail?.drawing === true;
  const flagCount = typeof detail?.flagCount === 'number' ? detail.flagCount : 0;
  const pencilClass = drawing ? `${styles.toolBtn} ${styles.toolBtnActive}` : styles.toolBtn;
  const captureClass = flagCount > 0 ? `${styles.toolBtn} ${styles.toolBtnCaptured}` : styles.toolBtn;

  return (
    <div className={styles.root} role="toolbar" aria-label="Captura anotada">
      <div className={`${styles.hexPill} ${styles.annotatePill}`}>
        <span className={styles.liveDot} aria-hidden="true" />
        <span className={`${styles.timer} ${styles.timerLeft}`}>{formatMs(meter.elapsedMs)}</span>
        <button
          type="button"
          aria-label={drawing ? 'Sair do lápis' : 'Desenhar na tela'}
          aria-pressed={drawing}
          className={pencilClass}
          onClick={() => triggerAmbient('annotate_toggle_pencil')}
        >
          <Icon name="Pencil" style={{ width: 14, height: 14 }} strokeWidth={1.75} />
        </button>
        <button type="button" aria-label="Capturar frame da tela" className={captureClass} onClick={() => triggerAmbient('annotate_capture_frame')}>
          <Icon name="Focus" style={{ width: 14, height: 14 }} strokeWidth={1.75} />
          {flagCount > 0 ? <span className={styles.countDot}>{flagCount}</span> : null}
        </button>
        <button
          type="button"
          aria-label="Finalizar e salvar captura"
          className={`${styles.toolBtn} ${styles.stopIconBtn}`}
          onClick={() => triggerAmbient('annotate_stop')}
        >
          <span className={styles.stopGlyph} aria-hidden="true" />
        </button>
        <button type="button" aria-label="Cancelar captura" className={styles.toolBtn} onClick={() => triggerAmbient('annotate_cancel')}>
          <Icon name="X" style={{ width: 14, height: 14 }} strokeWidth={1.85} />
        </button>
      </div>
    </div>
  );
}

function parseMeetingOfferMeta(detail?: Record<string, unknown>) {
  const sourceLabel = readStr(detail, 'sourceLabel', 'Reunião');
  const windowTitle = readStr(detail, 'windowTitle');
  const subtitle = windowTitle && windowTitle.toLowerCase() !== sourceLabel.toLowerCase() ? windowTitle : null;
  return {
    offerId: readStr(detail, 'offerId'),
    providerKey: readStr(detail, 'providerKey', 'manual'),
    sourceLabel,
    bundleId: readStr(detail, 'bundleId'),
    windowTitle,
    subtitle,
    pid: typeof detail?.pid === 'number' && detail.pid > 0 ? detail.pid : undefined,
    initialProjectId: readStr(detail, 'defaultProjectId'),
  };
}

function useMeetingOfferForm(detail?: Record<string, unknown>) {
  const meta = parseMeetingOfferMeta(detail);
  const [selectedProjectId, setSelectedProjectId] = useState(meta.initialProjectId);
  const [error, setError] = useState<string | null>(null);
  const projects = trpc.projectRouter.queryProjects.useQuery().data ?? [];
  const startMeeting = trpc.ambientCaptureRouter.startMeeting.useMutation();
  const dismissOffer = trpc.ambientCaptureRouter.dismissMeetingOffer.useMutation();
  const neverOffer = trpc.ambientCaptureRouter.neverOfferForProvider.useMutation();
  const isPending = startMeeting.isPending || dismissOffer.isPending || neverOffer.isPending;

  const handleStart = async () => {
    setError(null);
    try {
      await startMeeting.mutateAsync({
        projectId: selectedProjectId.trim() || null,
        offerId: meta.offerId || undefined,
        providerKey: meta.providerKey,
        automatic: false,
        scope: {
          mode: 'app',
          label: meta.sourceLabel,
          ...(meta.bundleId ? { bundleId: meta.bundleId } : {}),
          ...(meta.pid ? { pid: meta.pid } : {}),
          ...(meta.windowTitle ? { windowTitle: meta.windowTitle } : {}),
        },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao iniciar gravação.');
    }
  };

  const handleDismiss = async () => {
    if (meta.offerId) await dismissOffer.mutateAsync({ offerId: meta.offerId }).catch(() => undefined);
    else triggerAmbient('hide_floating_bar');
  };

  const handleNever = async () => {
    if (meta.offerId) await neverOffer.mutateAsync({ offerId: meta.offerId, providerKey: meta.providerKey }).catch(() => undefined);
    else triggerAmbient('hide_floating_bar');
  };

  return { ...meta, projects, selectedProjectId, setSelectedProjectId, error, isPending, handleStart, handleDismiss, handleNever };
}

function MeetingOfferCard({ detail }: { detail?: Record<string, unknown> }) {
  const form = useMeetingOfferForm(detail);

  return (
    <div className={styles.root} role="dialog" aria-label="Reunião detectada">
      <div className={styles.card}>
        <div className={styles.cardHeader}>
          <div className={styles.cardTitleGroup}>
            <Icon name="Video" color="#cbd500" style={{ width: 14, height: 14, flexShrink: 0 }} />
            <span className={styles.label}>Reunião detectada · {form.sourceLabel}</span>
          </div>
          <button type="button" aria-label="Fechar" className={styles.toolBtn} disabled={form.isPending} onClick={() => void form.handleDismiss()}>
            <Icon name="X" style={{ width: 13, height: 13 }} />
          </button>
        </div>
        {form.subtitle ? <div className={styles.sub}>{form.subtitle}</div> : null}
        <label className={styles.field}>
          <span className={styles.fieldLabel}>Vincular ao projeto</span>
          <select className={styles.select} value={form.selectedProjectId} onChange={(e) => form.setSelectedProjectId(e.target.value)}>
            <option value="">Global (~/.agents)</option>
            {form.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        {form.error ? <div className={styles.errorText}>{form.error}</div> : null}
        <div className={styles.cardActions}>
          <button type="button" className={styles.actionBtn} disabled={form.isPending} onClick={() => void form.handleNever()}>
            Nunca
          </button>
          <button type="button" className={styles.actionBtn} disabled={form.isPending} onClick={() => void form.handleDismiss()}>
            Agora não
          </button>
          <button type="button" className={`${styles.actionBtn} ${styles.actionBtnPrimary}`} disabled={form.isPending} onClick={() => void form.handleStart()}>
            Gravar
          </button>
        </div>
      </div>
    </div>
  );
}

function MeetingRecordingPill({
  detail,
  meter,
  callEndedCountdown,
  onKeepRecording,
}: {
  detail?: Record<string, unknown>;
  meter: MeterState;
  callEndedCountdown: number | null;
  onKeepRecording: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const stopMutation = trpc.ambientCaptureRouter.stopMeeting.useMutation();
  const keepMutation = trpc.ambientCaptureRouter.keepRecordingAfterCallEnd.useMutation();
  const combinedRms = Math.max(meter.micRms, meter.sourceRms);
  const badge = readStr(detail, 'projectName') || readStr(detail, 'scopeLabel');

  const handleKeep = () => {
    void keepMutation.mutateAsync().catch(() => undefined);
    onKeepRecording();
  };

  return (
    <div className={styles.root} role="status" aria-live="polite" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      <div className={styles.hexPill}>
        <span className={styles.liveDot} aria-hidden="true" />
        <DotScopeCanvas rms={combinedRms} mode="live" width={callEndedCountdown !== null ? 44 : 64} height={18} />
        {callEndedCountdown !== null ? (
          <>
            <span className={styles.label}>Fim ({callEndedCountdown}s)</span>
            <button type="button" className={styles.hoverStopBtn} onClick={handleKeep}>
              Continuar
            </button>
            <button type="button" className={styles.hoverStopBtn} disabled={stopMutation.isPending} onClick={() => void stopMutation.mutateAsync()}>
              Parar
            </button>
          </>
        ) : hovered ? (
          <button type="button" className={styles.hoverStopBtn} disabled={stopMutation.isPending} onClick={() => void stopMutation.mutateAsync()}>
            <Icon name="Square" style={{ width: 9, height: 9 }} fill="currentColor" /> Parar
          </button>
        ) : (
          <>
            {badge ? <span className={styles.meetingBadge}>{badge}</span> : null}
            <span className={styles.timer}>{formatMs(meter.elapsedMs)}</span>
          </>
        )}
      </div>
    </div>
  );
}

function parseDestinationMeta(detail?: Record<string, unknown>) {
  const kind: 'meeting' | 'capture' = readStr(detail, 'kind', 'capture') === 'meeting' ? 'meeting' : 'capture';
  const fallbackTitle = kind === 'meeting' ? 'Reunião' : 'Captura anotada';
  return {
    kind,
    itemId: readStr(detail, 'id'),
    title: readStr(detail, 'title', fallbackTitle),
    bundlePath: readStr(detail, 'bundlePath'),
    copied: detail?.copiedToClipboard === true,
    initialProjectId: readStr(detail, 'projectId'),
  };
}

function shortenHomePath(rawPath: string): string {
  return rawPath.replace(/^\/Users\/[^/]+/, '~');
}

function notifyKeepGlobalDestination(kind: 'meeting' | 'capture'): void {
  const folderHint = kind === 'meeting' ? '~/.agents/meetings' : '~/.agents/captures';
  triggerAmbient('keep_global_capture', { message: `Salvo em ${folderHint} · Prompt copiado` });
}

function useSaveDestinationForm(detail?: Record<string, unknown>) {
  const meta = parseDestinationMeta(detail);
  const [selectedProjectId, setSelectedProjectId] = useState(meta.initialProjectId);
  const [error, setError] = useState<string | null>(null);
  const projects = trpc.projectRouter.queryProjects.useQuery().data ?? [];
  const assignCapture = trpc.ambientCaptureRouter.assignCaptureProject.useMutation();
  const assignMeeting = trpc.ambientCaptureRouter.assignMeetingProject.useMutation();
  const isPending = assignCapture.isPending || assignMeeting.isPending;

  const runAssign = async (projectId: string) => {
    const res =
      meta.kind === 'meeting'
        ? await assignMeeting.mutateAsync({ meetingId: meta.itemId, projectId })
        : await assignCapture.mutateAsync({ captureId: meta.itemId, projectId });
    if (res?.clipboardPrompt) triggerAmbient('copy_text', { text: res.clipboardPrompt });
  };

  const confirm = async () => {
    setError(null);
    const projectId = selectedProjectId.trim();
    if (meta.kind === 'meeting' && meta.initialProjectId && projectId === meta.initialProjectId) {
      triggerAmbient('hide_floating_bar');
      return;
    }
    if (!projectId) {
      notifyKeepGlobalDestination(meta.kind);
      return;
    }
    try {
      await runAssign(projectId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar no projeto.');
    }
  };

  return { ...meta, projects, selectedProjectId, setSelectedProjectId, error, isPending, confirm };
}

function SaveDestinationHeader({ kind, copied }: { kind: 'meeting' | 'capture'; copied: boolean }) {
  const heading = kind === 'meeting' ? 'Reunião pronta' : 'Captura pronta';
  const badge = copied ? ' · Prompt copiado' : '';
  return (
    <div className={styles.cardHeader}>
      <div className={styles.cardTitleGroup}>
        <Icon name="Check" color="#5fb372" style={{ width: 14, height: 14, flexShrink: 0 }} />
        <span className={styles.label}>
          {heading}
          {badge}
        </span>
      </div>
      <button type="button" aria-label="Fechar" className={styles.toolBtn} onClick={() => triggerAmbient('hide_floating_bar')}>
        <Icon name="X" style={{ width: 13, height: 13 }} />
      </button>
    </div>
  );
}

function SaveDestinationSelect({
  projects,
  value,
  onFocus,
  onChange,
}: {
  projects: ReadonlyArray<{ id: string; name: string }>;
  value: string;
  onFocus: () => void;
  onChange: (value: string) => void;
}) {
  return (
    <label className={styles.field}>
      <span className={styles.fieldLabel}>Salvar em</span>
      <select className={styles.select} value={value} onFocus={onFocus} onChange={(e) => onChange(e.target.value)}>
        <option value="">Global (~/.agents)</option>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} (.agents do projeto)
          </option>
        ))}
      </select>
    </label>
  );
}

function useDestinationAutoDismiss(paused: boolean, pending: boolean) {
  useEffect(() => {
    if (paused || pending) return;
    const timer = setTimeout(() => triggerAmbient('hide_floating_bar'), 15_000);
    return () => clearTimeout(timer);
  }, [paused, pending]);
}

function SavedPathBadge({ bundlePath }: { bundlePath: string }) {
  if (!bundlePath) return null;
  return <div className={styles.pathBadge}>Salvo em {shortenHomePath(bundlePath)}</div>;
}

function OpenFolderButton({ bundlePath }: { bundlePath: string }) {
  const openPath = getElectronAPI()?.openPath;
  if (!openPath || !bundlePath) return null;
  return (
    <button type="button" className={styles.actionBtn} onClick={() => void openPath(bundlePath)}>
      <Icon name="FolderOpen" style={{ width: 12, height: 12 }} /> Abrir pasta
    </button>
  );
}

function SaveDestinationCard({ detail }: { detail?: Record<string, unknown> }) {
  const form = useSaveDestinationForm(detail);
  const [paused, setPaused] = useState(false);
  useDestinationAutoDismiss(paused, form.isPending);

  const isAlreadyAssignedMeeting = form.kind === 'meeting' && Boolean(form.initialProjectId) && form.selectedProjectId === form.initialProjectId;
  const confirmLabel = form.isPending
    ? 'Salvando…'
    : isAlreadyAssignedMeeting
      ? 'Concluir'
      : form.selectedProjectId
        ? 'Mover para o projeto'
        : 'Manter em ~/.agents';

  return (
    <div className={styles.root} role="dialog" aria-label="Destino do salvamento" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div className={styles.card}>
        <SaveDestinationHeader kind={form.kind} copied={form.copied} />
        <div className={styles.sub}>{form.title}</div>
        <SavedPathBadge bundlePath={form.bundlePath} />
        <SaveDestinationSelect projects={form.projects} value={form.selectedProjectId} onFocus={() => setPaused(true)} onChange={form.setSelectedProjectId} />
        {form.error && <div className={styles.errorText}>{form.error}</div>}
        <div className={styles.cardActions}>
          <OpenFolderButton bundlePath={form.bundlePath} />
          <button type="button" className={`${styles.actionBtn} ${styles.actionBtnPrimary}`} disabled={form.isPending} onClick={() => void form.confirm()}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function ResultToastPill({ detail }: { detail?: Record<string, unknown> }) {
  const customMessage = readStr(detail, 'message');
  const projectName = readStr(detail, 'projectName');
  const heading = customMessage || (projectName ? `Salvo em ${projectName} · Prompt copiado` : 'Prompt copiado (Cmd+V)');
  return (
    <div className={styles.root} role="status" aria-live="polite">
      <div className={`${styles.hexPill} ${styles.pillSuccess}`}>
        <Icon name="Check" color="#5fb372" style={{ width: 13, height: 13, flexShrink: 0 }} />
        <span className={styles.label}>{heading}</span>
        <button type="button" aria-label="Abrir capturas" className={styles.toolBtn} onClick={() => triggerAmbient('open_captures_library')}>
          <Icon name="FolderOpen" style={{ width: 13, height: 13 }} />
        </button>
      </div>
    </div>
  );
}

function ErrorToastPill({ detail }: { detail?: Record<string, unknown> }) {
  const message = readStr(detail, 'message', 'Erro na captura.');
  return (
    <div className={styles.root} role="alert" aria-live="assertive">
      <div className={`${styles.hexPill} ${styles.pillError}`}>
        <Icon name="AlertCircle" color="#e05252" style={{ width: 14, height: 14, flexShrink: 0 }} />
        <span className={styles.label}>{message}</span>
        <button type="button" aria-label="Fechar" className={styles.toolBtn} onClick={() => triggerAmbient('hide_floating_bar')}>
          <Icon name="X" style={{ width: 13, height: 13 }} />
        </button>
      </div>
    </div>
  );
}

function stopAudioElement(ref: React.MutableRefObject<HTMLAudioElement | null>): void {
  const current = ref.current;
  if (!current) return;
  ref.current = null;
  current.onended = null;
  current.onerror = null;
  current.pause();
  current.src = '';
}

function playHandoffTtsPayload(ref: React.MutableRefObject<HTMLAudioElement | null>, payload: { [key: string]: unknown }, onDone: () => void): void {
  stopAudioElement(ref);
  const audioBase64 = typeof payload.audioBase64 === 'string' ? payload.audioBase64 : '';
  const mimeType = typeof payload.mimeType === 'string' ? payload.mimeType : 'audio/mpeg';
  if (!audioBase64) {
    onDone();
    return;
  }
  const audio = new Audio(`data:${mimeType};base64,${audioBase64}`);
  ref.current = audio;
  const finish = () => {
    if (ref.current === audio) ref.current = null;
    onDone();
  };
  audio.onended = finish;
  audio.onerror = finish;
  void audio.play().catch(finish);
}

function useFloatingBarSubscription() {
  const api = getElectronAPI()?.ambient;
  const handoffApi = getElectronAPI()?.handoff;
  const [state, setState] = useState<FloatingState>({ mode: 'idle' });
  const [meter, setMeter] = useState<MeterState>({ micRms: 0, sourceRms: 0, elapsedMs: 0 });
  const [callEndedCountdown, setCallEndedCountdown] = useState<number | null>(null);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    void api?.getState().then((initial) => {
      if (initial?.mode) setState(initial as FloatingState);
    });
    const offState = api?.onFloatingState((next) => {
      setState(next as FloatingState);
      if (next.mode === 'idle') {
        setMeter({ micRms: 0, sourceRms: 0, elapsedMs: 0 });
        stopAudioElement(ttsAudioRef);
      }
      if (next.mode !== 'meeting_recording') setCallEndedCountdown(null);
    });
    const offMeter = api?.onFloatingMeter((next) => {
      setMeter((prev) => ({ micRms: next.micRms, sourceRms: next.sourceRms ?? prev.sourceRms, elapsedMs: next.elapsedMs ?? prev.elapsedMs }));
    });
    const offCmd = api?.onFloatingCommand((payload) => {
      if (payload.command === 'meeting-call-ended') setCallEndedCountdown(10);
      else if (payload.command === 'handoff-tts-play') {
        playHandoffTtsPayload(ttsAudioRef, payload, () => void handoffApi?.notifyTtsEnded());
      } else if (payload.command === 'handoff-tts-stop') {
        stopAudioElement(ttsAudioRef);
      }
    });
    return () => {
      stopAudioElement(ttsAudioRef);
      offState?.();
      offMeter?.();
      offCmd?.();
    };
  }, [api, handoffApi]);

  return { state, meter, callEndedCountdown, setCallEndedCountdown };
}

function useCallEndAutoStop(countdown: number | null, step: () => void, onExpire: () => void) {
  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      step();
      onExpire();
      return;
    }
    const timer = setTimeout(() => step(), 1000);
    return () => clearTimeout(timer);
  }, [countdown, step, onExpire]);
}

function isHandoffFloatingMode(mode: FloatingMode): mode is HandoffFloatingMode {
  return mode.startsWith('handoff_');
}

function renderActiveFloatingView(state: FloatingState, meter: MeterState, callEndedCountdown: number | null, onKeepRecording: () => void) {
  if (isHandoffFloatingMode(state.mode)) {
    return <HandoffFloatingPanel mode={state.mode} detail={state.detail} micRms={meter.micRms} />;
  }
  const views = new Map<FloatingMode, () => React.ReactNode>([
    ['idle', () => null],
    ['dictating', () => <DictatingPill meter={meter} />],
    ['processing', () => <ProcessingPill detail={state.detail} />],
    ['annotating', () => <AnnotatingPill detail={state.detail} meter={meter} />],
    ['meeting_offer', () => <MeetingOfferCard detail={state.detail} />],
    [
      'meeting_recording',
      () => <MeetingRecordingPill detail={state.detail} meter={meter} callEndedCountdown={callEndedCountdown} onKeepRecording={onKeepRecording} />,
    ],
    ['save_destination', () => <SaveDestinationCard detail={state.detail} />],
    ['result_toast', () => <ResultToastPill detail={state.detail} />],
    ['error_toast', () => <ErrorToastPill detail={state.detail} />],
  ]);
  return views.get(state.mode)?.() ?? null;
}

export function FloatingBarApp() {
  const stopMeetingMutation = trpc.ambientCaptureRouter.stopMeeting.useMutation();
  const { state, meter, callEndedCountdown, setCallEndedCountdown } = useFloatingBarSubscription();

  const stepCountdown = useCallback(() => {
    setCallEndedCountdown((c) => (c !== null && c > 0 ? c - 1 : null));
  }, [setCallEndedCountdown]);
  const expireCountdown = useCallback(() => {
    void stopMeetingMutation.mutateAsync();
  }, [stopMeetingMutation]);
  const keepRecording = useCallback(() => {
    setCallEndedCountdown(null);
  }, [setCallEndedCountdown]);

  useCallEndAutoStop(callEndedCountdown, stepCountdown, expireCountdown);

  return renderActiveFloatingView(state, meter, callEndedCountdown, keepRecording);
}
