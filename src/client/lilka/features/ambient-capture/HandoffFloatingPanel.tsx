import { CornerDownLeft, MessageSquareText, Mic, Pause, Pencil, Play, ShieldAlert, Square, Volume2, VolumeX } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { getElectronAPI } from '@/client/lilka/lib/electron';
import type { HandoffAction, HandoffOutputMode, HandoffSafetyAssessment } from '@/shared/models/handoff.schema';
import { DotScopeCanvas } from './DotScopeCanvas';
import styles from './HandoffFloatingPanel.module.css';

export type HandoffFloatingMode = 'handoff_ready' | 'handoff_listening' | 'handoff_thinking' | 'handoff_acting' | 'handoff_confirm' | 'handoff_paused';

interface PendingConfirmationDetail {
  confirmationId: string;
  action?: HandoffAction;
  assessment?: HandoffSafetyAssessment;
}

interface ParsedHandoffDetail {
  outputMode: HandoffOutputMode;
  voiceInputMode: 'ptt' | 'toggle' | 'vad';
  topologyLabel: string;
  replyText: string;
  transcript: string;
  errorMessage: string;
  degradedNotice: string;
  inkMode: boolean;
  inkMarkCount: number;
  pttActive: boolean;
  vadRunning: boolean;
  pendingConfirmation: PendingConfirmationDetail | null;
}

export interface HandoffFloatingPanelProps {
  mode: HandoffFloatingMode;
  detail?: Record<string, unknown>;
  micRms: number;
}

const DEFAULT_MODE_META = {
  label: 'Handoff',
  shortLabel: 'Pronto',
  dotClass: styles.dotReady,
};

const MODE_META = new Map<HandoffFloatingMode, { label: string; shortLabel: string; dotClass: string }>([
  ['handoff_ready', { label: 'Handoff', shortLabel: 'Pronto', dotClass: styles.dotReady }],
  ['handoff_listening', { label: 'Ouvindo…', shortLabel: 'Ouvindo', dotClass: styles.dotListening }],
  [
    'handoff_thinking',
    {
      label: 'Pensando…',
      shortLabel: 'Pensando',
      dotClass: styles.dotThinking,
    },
  ],
  ['handoff_acting', { label: 'Agindo…', shortLabel: 'Agindo', dotClass: styles.dotActing }],
  [
    'handoff_confirm',
    {
      label: 'Confirmar ação',
      shortLabel: 'Confirmar',
      dotClass: styles.dotActing,
    },
  ],
  ['handoff_paused', { label: 'Pausado', shortLabel: 'Pausado', dotClass: styles.dotPaused }],
]);

const VALID_OUTPUT_MODES = new Set<string>(['silent', 'text', 'voice']);
const VALID_VOICE_MODES = new Set<string>(['ptt', 'toggle', 'vad']);

function readStr(record: Record<string, unknown> | undefined, key: string, fallback = ''): string {
  const value = record?.[key];
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

function readOutputMode(record: Record<string, unknown> | undefined): HandoffOutputMode {
  const value = record?.outputMode;
  return typeof value === 'string' && VALID_OUTPUT_MODES.has(value) ? (value as HandoffOutputMode) : 'text';
}

function readVoiceMode(record: Record<string, unknown> | undefined): 'ptt' | 'toggle' | 'vad' {
  const value = record?.voiceInputMode;
  return typeof value === 'string' && VALID_VOICE_MODES.has(value) ? (value as 'ptt' | 'toggle' | 'vad') : 'vad';
}

function readBool(record: Record<string, unknown> | undefined, key: string): boolean {
  return record?.[key] === true;
}

function readNum(record: Record<string, unknown> | undefined, key: string): number {
  const value = record?.[key];
  return typeof value === 'number' ? value : 0;
}

function readPendingConfirmation(record: Record<string, unknown> | undefined): PendingConfirmationDetail | null {
  const raw = record?.pendingConfirmation as Partial<PendingConfirmationDetail> | undefined;
  const confirmationId = raw?.confirmationId;
  if (typeof confirmationId !== 'string' || confirmationId.length === 0) return null;
  return { confirmationId, action: raw?.action, assessment: raw?.assessment };
}

function parseHandoffDetail(detail?: Record<string, unknown>): ParsedHandoffDetail {
  return {
    outputMode: readOutputMode(detail),
    voiceInputMode: readVoiceMode(detail),
    topologyLabel: readStr(detail, 'topologyLabel', 'Handoff'),
    replyText: readStr(detail, 'replyText'),
    transcript: readStr(detail, 'transcript'),
    errorMessage: readStr(detail, 'errorMessage'),
    degradedNotice: readStr(detail, 'degradedNotice'),
    inkMode: readBool(detail, 'inkMode'),
    inkMarkCount: readNum(detail, 'inkMarkCount'),
    pttActive: readBool(detail, 'pttActive'),
    vadRunning: readBool(detail, 'vadRunning'),
    pendingConfirmation: readPendingConfirmation(detail),
  };
}

function summarizeConfirmAction(action?: HandoffAction): string {
  if (!action) return 'Ação sensível solicitada';
  const candidates = [action.label, action.queryText, action.text, action.key, action.app, action.elementId, action.kind];
  return candidates.find((entry) => Boolean(entry)) ?? action.kind;
}

function OutputModeSwitcher({ outputMode }: { outputMode: HandoffOutputMode }) {
  const handoff = getElectronAPI()?.handoff;
  const setMode = (next: HandoffOutputMode) => void handoff?.setOutputMode(next);
  const segClass = (target: HandoffOutputMode) => `${styles.segBtn} ${outputMode === target ? styles.segBtnActive : ''}`;

  return (
    <fieldset className={styles.segmented} aria-label="Modo de saída">
      <button
        type="button"
        title="Silencioso"
        aria-label="Modo silencioso"
        aria-pressed={outputMode === 'silent'}
        className={segClass('silent')}
        onClick={() => setMode('silent')}
      >
        <VolumeX size={11} />
      </button>
      <button
        type="button"
        title="Texto"
        aria-label="Modo texto"
        aria-pressed={outputMode === 'text'}
        className={segClass('text')}
        onClick={() => setMode('text')}
      >
        <MessageSquareText size={11} />
      </button>
      <button
        type="button"
        title="Voz"
        aria-label="Modo voz"
        aria-pressed={outputMode === 'voice'}
        className={segClass('voice')}
        onClick={() => setMode('voice')}
      >
        <Volume2 size={11} />
      </button>
    </fieldset>
  );
}

const PAUSE_BUTTON_META = {
  paused: { title: 'Retomar', ariaLabel: 'Retomar Handoff' },
  active: { title: 'Pausar', ariaLabel: 'Pausar Handoff' },
} as const;

function PauseToggleButton({ isPaused }: { isPaused: boolean }) {
  const handoff = getElectronAPI()?.handoff;
  const copy = isPaused ? PAUSE_BUTTON_META.paused : PAUSE_BUTTON_META.active;
  return (
    <button type="button" title={copy.title} aria-label={copy.ariaLabel} className={styles.iconBtn} onClick={() => void handoff?.togglePause()}>
      {isPaused ? <Play size={11} /> : <Pause size={11} />}
    </button>
  );
}

function StopHandoffButton({ title = 'Finalizar Handoff (Esc ×2)' }: { title?: string }) {
  const handoff = getElectronAPI()?.handoff;
  return (
    <button type="button" title={title} aria-label="Parar Handoff" className={styles.finishBtn} onClick={() => void handoff?.stop()}>
      <Square size={9} fill="currentColor" />
      <span>Finalizar</span>
    </button>
  );
}

function SilentHandoffPill({ mode }: { mode: HandoffFloatingMode }) {
  const handoff = getElectronAPI()?.handoff;
  const meta = MODE_META.get(mode) ?? DEFAULT_MODE_META;

  return (
    <div className={styles.root} role="status" aria-live="polite" aria-label="Handoff modo silencioso">
      <div className={styles.silentPill}>
        <span className={`${styles.statusDot} ${meta.dotClass}`} />
        <span className={styles.statusText}>{meta.shortLabel}</span>
        <div className={styles.controls}>
          <button
            type="button"
            title="Expandir para texto"
            aria-label="Expandir para modo texto"
            className={styles.iconBtn}
            onClick={() => void handoff?.setOutputMode('text')}
          >
            <MessageSquareText size={12} />
          </button>
          <PauseToggleButton isPaused={mode === 'handoff_paused'} />
          <StopHandoffButton />
        </div>
      </div>
    </div>
  );
}

function useConfirmKeyboardShortcuts(confirmationId: string) {
  const handoff = getElectronAPI()?.handoff;
  useEffect(() => {
    if (!confirmationId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        void handoff?.approveAction(confirmationId);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        void handoff?.rejectAction(confirmationId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmationId, handoff]);
}

function resolveConfirmViewData(confirmation: PendingConfirmationDetail | null) {
  return {
    confirmationId: confirmation ? confirmation.confirmationId : '',
    actionKind: confirmation?.action?.kind ?? 'action',
    actionSummary: summarizeConfirmAction(confirmation?.action),
    reason: confirmation?.assessment?.reason || 'Confirme para executar esta ação no computador.',
  };
}

function dispatchConfirmAction(confirmationId: string, approve: boolean): void {
  if (!confirmationId) return;
  const handoff = getElectronAPI()?.handoff;
  if (approve) void handoff?.approveAction(confirmationId);
  else void handoff?.rejectAction(confirmationId);
}

function HandoffConfirmCard({ parsed }: { parsed: ParsedHandoffDetail }) {
  const view = resolveConfirmViewData(parsed.pendingConfirmation);
  useConfirmKeyboardShortcuts(view.confirmationId);

  return (
    <div className={styles.root} role="alertdialog" aria-label="Confirmar ação do Handoff">
      <div className={`${styles.panel} ${styles.confirmPanel}`}>
        <div className={styles.header}>
          <div className={styles.statusGroup}>
            <ShieldAlert size={14} color="#ff9f0a" style={{ flexShrink: 0 }} />
            <span className={styles.statusText}>Confirmar ação</span>
            <span className={styles.topologyBadge} title={parsed.topologyLabel}>
              {parsed.topologyLabel}
            </span>
          </div>
          <div className={styles.controls}>
            <StopHandoffButton title="Encerrar Handoff" />
          </div>
        </div>
        <div className={styles.confirmBody}>
          <div className={styles.confirmActionLine}>
            <span className={styles.actionKindChip}>{view.actionKind}</span>
            <span className={styles.confirmTarget} title={view.actionSummary}>
              {view.actionSummary}
            </span>
          </div>
          <div className={styles.confirmReason} title={view.reason}>
            {view.reason}
          </div>
        </div>
        <div className={styles.confirmActions}>
          <button type="button" className={styles.actionBtn} onClick={() => dispatchConfirmAction(view.confirmationId, false)}>
            Recusar (Esc)
          </button>
          <button type="button" className={`${styles.actionBtn} ${styles.actionBtnPrimary}`} onClick={() => dispatchConfirmAction(view.confirmationId, true)}>
            Aprovar (Enter)
          </button>
        </div>
      </div>
    </div>
  );
}

function firstNonEmpty(values: readonly string[]): string {
  return values.find((item) => item.length > 0) ?? '';
}

function resolveFeedDisplay(parsed: ParsedHandoffDetail): {
  text: string;
  toneClass: string;
} {
  if (parsed.errorMessage) return { text: parsed.errorMessage, toneClass: styles.feedError };
  const primary = firstNonEmpty([parsed.replyText, parsed.degradedNotice, parsed.transcript]);
  if (primary) return { text: primary, toneClass: '' };
  if (parsed.vadRunning)
    return {
      text: 'Microfone ativo · fale ou digite',
      toneClass: styles.feedMuted,
    };
  return { text: 'Pronto · fale ou digite', toneClass: styles.feedMuted };
}

function HandoffFeedLine({ mode, parsed, micRms }: { mode: HandoffFloatingMode; parsed: ParsedHandoffDetail; micRms: number }) {
  if (mode === 'handoff_listening') {
    const label = parsed.transcript || 'Ouvindo… fale o que fazer';
    return (
      <div className={styles.feedRow}>
        <DotScopeCanvas rms={micRms} mode="live" width={62} height={16} />
        <span className={styles.feedText} title={label}>
          {label}
        </span>
      </div>
    );
  }
  const feed = resolveFeedDisplay(parsed);
  return (
    <div className={styles.feedRow}>
      {parsed.vadRunning && mode === 'handoff_ready' ? <DotScopeCanvas rms={micRms} mode="live" width={46} height={14} /> : null}
      <span className={`${styles.feedText} ${feed.toneClass}`} title={feed.text}>
        {feed.text}
      </span>
    </div>
  );
}

const MIC_BUTTON_COPY = {
  hold: { title: 'Segure para falar (PTT)', ariaLabel: 'Segure para falar' },
  toggle: { title: 'Microfone', ariaLabel: 'Alternar microfone' },
} as const;

function buildMicEventHandlers(isHoldPtt: boolean) {
  const handoff = getElectronAPI()?.handoff;
  if (!isHoldPtt) return { onClick: () => void handoff?.togglePtt() };
  const stop = () => void handoff?.stopPtt();
  return {
    onPointerDown: () => void handoff?.startPtt(),
    onPointerUp: stop,
    onPointerCancel: stop,
  };
}

function MicActionButton({ micActive, isHoldPtt }: { micActive: boolean; isHoldPtt: boolean }) {
  const copy = isHoldPtt ? MIC_BUTTON_COPY.hold : MIC_BUTTON_COPY.toggle;
  const className = micActive ? `${styles.iconBtn} ${styles.iconBtnMicLive}` : styles.iconBtn;
  return (
    <button type="button" title={copy.title} aria-label={copy.ariaLabel} aria-pressed={micActive} className={className} {...buildMicEventHandlers(isHoldPtt)}>
      <Mic size={13} />
    </button>
  );
}

function InkCountBadge({ count }: { count: number }) {
  return count > 0 ? <span className={styles.inkBadge}>{count}</span> : null;
}

function InkActionButton({ inkMode, inkMarkCount }: { inkMode: boolean; inkMarkCount: number }) {
  const handoff = getElectronAPI()?.handoff;
  const title = inkMode ? 'Sair do lápis (Esc)' : 'Apontar / circular na tela';
  const className = inkMode ? `${styles.iconBtn} ${styles.iconBtnActive}` : styles.iconBtn;
  return (
    <button
      type="button"
      title={title}
      aria-label="Apontar na tela com lápis"
      aria-pressed={inkMode}
      className={className}
      onClick={() => void handoff?.toggleInk()}
    >
      <Pencil size={12} />
      <InkCountBadge count={inkMarkCount} />
    </button>
  );
}

function HandoffQuickInputBar({ mode, parsed }: { mode: HandoffFloatingMode; parsed: ParsedHandoffDetail }) {
  const handoff = getElectronAPI()?.handoff;
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    inputRef.current?.blur();
    void handoff?.setFocusableTemporarily(false);
    void handoff?.sendPrompt(text);
  };

  return (
    <div className={styles.inputRow}>
      <MicActionButton micActive={parsed.pttActive || parsed.vadRunning || mode === 'handoff_listening'} isHoldPtt={parsed.voiceInputMode === 'ptt'} />
      <InkActionButton inkMode={parsed.inkMode} inkMarkCount={parsed.inkMarkCount} />
      <form className={styles.promptForm} onSubmit={handleSubmit}>
        <input
          ref={inputRef}
          type="text"
          className={styles.promptInput}
          placeholder="Peça algo ao Handoff…"
          aria-label="Comando para o Handoff"
          value={draft}
          onMouseDown={() => void handoff?.setFocusableTemporarily(true)}
          onFocus={() => void handoff?.setFocusableTemporarily(true)}
          onBlur={() => void handoff?.setFocusableTemporarily(false)}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" title="Enviar comando" aria-label="Enviar comando" className={styles.submitBtn} disabled={!draft.trim()}>
          <CornerDownLeft size={11} />
        </button>
      </form>
    </div>
  );
}

export function HandoffFloatingPanel({ mode, detail, micRms }: HandoffFloatingPanelProps) {
  const parsed = parseHandoffDetail(detail);
  if (mode === 'handoff_confirm') return <HandoffConfirmCard parsed={parsed} />;
  if (parsed.outputMode === 'silent') return <SilentHandoffPill mode={mode} />;

  const meta = MODE_META.get(mode) ?? DEFAULT_MODE_META;

  return (
    <section className={styles.root} aria-label="Controle Handoff">
      <div className={styles.panel}>
        <div className={styles.header}>
          <div className={styles.statusGroup}>
            <span className={`${styles.statusDot} ${meta.dotClass}`} />
            <span className={styles.statusText}>{meta.label}</span>
            <span className={styles.topologyBadge} title={parsed.topologyLabel}>
              {parsed.topologyLabel}
            </span>
          </div>
          <div className={styles.controls}>
            <OutputModeSwitcher outputMode={parsed.outputMode} />
            <PauseToggleButton isPaused={mode === 'handoff_paused'} />
            <StopHandoffButton />
          </div>
        </div>
        <HandoffFeedLine mode={mode} parsed={parsed} micRms={micRms} />
        <HandoffQuickInputBar mode={mode} parsed={parsed} />
      </div>
    </section>
  );
}
