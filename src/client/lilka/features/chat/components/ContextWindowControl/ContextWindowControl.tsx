import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { HookExecutionInspection } from '@/client/lilka/features/hooks/inspection/HookExecutionInspection';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import './context-window-control.css';
import styles from './ContextWindowControl.module.css';

type Usage = {
  inputTokens?: number;
  totalTokens?: number;
  contextWindow?: number;
  effectiveContextWindow?: number;
  estimated?: boolean;
} | null;

function compactNumber(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value >= 10_000_000 ? 0 : 1).replace('.0', '')}m`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return value.toLocaleString(UI_LOCALE);
}

export function ContextWindowControl({
  conversationId,
  projectId,
  usage,
  fallbackContextWindow,
  disabled,
}: {
  conversationId?: string | null;
  projectId?: string | null;
  usage?: Usage;
  fallbackContextWindow?: number | null;
  disabled?: boolean;
}) {
  const utils = trpc.useUtils();
  const settings = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const updateSettings = trpc.userSettingsRouter.updateUserSettings.useMutation({
    onSuccess: () => void utils.userSettingsRouter.queryUserSettings.invalidate(),
  });
  const compactNow = trpc.messageRouter.compactConversationContextNow.useMutation({
    onSuccess: () => {
      if (conversationId) void utils.conversationRouter.queryConversationById.invalidate({ id: conversationId });
    },
  });
  const [open, setOpen] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const [focusText, setFocusText] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const declaredWindow = usage?.contextWindow ?? fallbackContextWindow ?? null;
  const configuredCap = settings.data?.contextWindowCapTokens ?? null;
  const effectiveWindow = declaredWindow ? Math.min(declaredWindow, configuredCap ?? declaredWindow) : (configuredCap ?? usage?.effectiveContextWindow ?? null);
  const totalWindow = declaredWindow;
  const usedTokens = Math.max(0, usage?.inputTokens ?? usage?.totalTokens ?? 0);
  const showDraftZero = !conversationId && !usage;
  const compactAt = effectiveWindow ? Math.floor(effectiveWindow * 0.7) : null;
  const percentage = totalWindow ? Math.min(100, Math.round((usedTokens / totalWindow) * 100)) : 0;
  const sliderValue = compactAt ?? 0;
  const [draftThreshold, setDraftThreshold] = useState<number | null>(null);
  // With an unknown provider capacity, this is only a configurable slider scale,
  // never a claim about the actual model window.
  const sliderWindow = declaredWindow ?? Math.max(configuredCap ?? 0, 262_144);
  const sliderBounds = { min: 1, max: Math.max(1, Math.floor(sliderWindow * 0.7)) };
  const saveThreshold = (threshold: number) => {
    const cap = Math.min(sliderWindow, Math.max(1, Math.round(threshold / 0.7)));
    if (settings.data && cap !== configuredCap) {
      void updateSettings.mutateAsync({ id: settings.data.id, contextWindowCapTokens: cap }).catch(() => {});
    }
  };

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  useEffect(() => setDraftThreshold(compactAt), [compactAt]);

  return (
    <div ref={rootRef} className={styles.root}>
      <button
        type="button"
        aria-label={totalWindow ? uiText('chat.context.window.used.4ae6b4', { value0: percentage }) : uiText('components.context.window.ec209a')}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={
          totalWindow
            ? uiText('chat.context.4d89fa', { value0: compactNumber(usedTokens), value1: compactNumber(totalWindow) })
            : uiText('chat.context.window.unknown')
        }
        onClick={() => setOpen((value) => !value)}
        className={styles.trigger}
      >
        <span
          aria-hidden="true"
          className={styles.ring}
          style={{
            background: `conic-gradient(var(--lk-accent) ${percentage * 3.6}deg, var(--lk-bg-3) 0deg)`,
          }}
        >
          <span className={styles.ringDot} />
        </span>
      </button>
      {open && (
        <div role="dialog" aria-label={uiText('components.context.window.ec209a')} className={styles.dialog}>
          <div className={styles.dialogSection}>
            <Inline gap={12} justify="between" align="stretch" className={styles.dialogMeta}>
              <span>
                {usage?.estimated || showDraftZero ? '≈ ' : ''}
                {usage || showDraftZero ? compactNumber(usedTokens) : '—'} / {totalWindow ? compactNumber(totalWindow) : '—'}
              </span>
              <span>
                {uiText('components.compact.at.7f0d6e')} {draftThreshold ? compactNumber(draftThreshold) : '—'}
              </span>
            </Inline>
            <input
              aria-label={uiText('chat.automatic.compaction.threshold.6fc2a7')}
              aria-valuetext={draftThreshold ? `${draftThreshold.toLocaleString(UI_LOCALE)} tokens` : undefined}
              type="range"
              min={sliderBounds.min}
              max={sliderBounds.max}
              step={1}
              value={Math.min(sliderBounds.max, Math.max(sliderBounds.min, draftThreshold ?? sliderValue))}
              disabled={disabled || updateSettings.isPending}
              onChange={(event) => setDraftThreshold(Number(event.target.value))}
              onPointerUp={(event) => saveThreshold(Number(event.currentTarget.value))}
              onKeyUp={(event) => {
                if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) {
                  saveThreshold(Number(event.currentTarget.value));
                }
              }}
              className={styles.range}
            />
            {updateSettings.error && <div role="alert">{updateSettings.error.message}</div>}
          </div>
          <div className={styles.dialogFooter}>
            <div className="context-compression-actions">
              <button
                className="context-compress-now"
                type="button"
                disabled={!conversationId || disabled || compactNow.isPending}
                onClick={() => {
                  if (!conversationId) return;
                  const focusInstruction = focusText.trim();
                  void compactNow.mutateAsync({ conversationId, ...(focusInstruction ? { focusInstruction } : {}) }).catch(() => {});
                }}
              >
                {compactNow.isPending ? uiText('components.compressing.f9453e') : uiText('components.compress.now.f09886')}
              </button>
              <button
                className="context-compression-focus"
                type="button"
                aria-label={uiText('components.compaction.focus.toggle')}
                title={uiText('components.compaction.focus.toggle')}
                aria-expanded={focusOpen}
                onClick={() => setFocusOpen((value) => !value)}
              >
                <Icon name="Pencil" size="sm" aria-hidden />
              </button>
            </div>
            {focusOpen && (
              <textarea
                aria-label={uiText('components.compaction.focus.label')}
                placeholder={uiText('components.compaction.focus.placeholder')}
                value={focusText}
                maxLength={500}
                onChange={(event) => setFocusText(event.target.value)}
                rows={3}
                className={styles.focusInput}
              />
            )}
            {compactNow.isSuccess && compactNow.data && (
              <Text role="status" as="div" size={11} className={styles.statusText}>
                {compactNow.data.status === 'no_op'
                  ? uiText('harness.compaction.noop')
                  : uiText('harness.compaction.completed', {
                      strategy: uiText(`harness.compaction.strategy.${compactNow.data.strategy ?? 'fallback'}`),
                      before: compactNow.data.checkpoint?.tokensBefore ?? '?',
                      after: compactNow.data.checkpoint?.tokensAfter ?? '?',
                    })}
              </Text>
            )}
            {projectId && conversationId && (
              <details>
                <summary>{uiText('hooks.inspection.title')}</summary>
                <HookExecutionInspection projectId={projectId} conversationId={conversationId} />
              </details>
            )}
            {compactNow.error && (
              <Text role="alert" as="div" size={11} tone="err" className={styles.statusText}>
                {compactNow.error.message}
              </Text>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
