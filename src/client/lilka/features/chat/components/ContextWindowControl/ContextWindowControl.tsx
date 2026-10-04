import { useEffect, useMemo, useRef, useState } from 'react';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

type Usage = {
  inputTokens?: number;
  totalTokens?: number;
  contextWindow?: number;
  effectiveContextWindow?: number;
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
  conversationId: string;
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
    onSuccess: () => void utils.conversationRouter.queryConversationById.invalidate({ id: conversationId }),
  });
  const [open, setOpen] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const [focusText, setFocusText] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const declaredWindow = usage?.contextWindow ?? fallbackContextWindow ?? null;
  const configuredCap = settings.data?.contextWindowCapTokens ?? null;
  const effectiveWindow = declaredWindow ? Math.min(declaredWindow, configuredCap ?? declaredWindow) : (configuredCap ?? usage?.effectiveContextWindow ?? null);
  const totalWindow = declaredWindow;
  const hooksHref = projectId ? `/projects/${projectId}/harness/settings/hooks?event=context_limit_reached` : '/settings/hooks?event=context_limit_reached';
  const usedTokens = Math.max(0, usage?.inputTokens ?? usage?.totalTokens ?? 0);
  const compactAt = effectiveWindow ? Math.floor(effectiveWindow * 0.7) : null;
  const percentage = totalWindow ? Math.min(100, Math.round((usedTokens / totalWindow) * 100)) : 0;
  const sliderValue = compactAt ?? 0;
  const [draftThreshold, setDraftThreshold] = useState<number | null>(null);
  const sliderBounds = useMemo(() => {
    if (!declaredWindow) return null;
    return { min: Math.max(1, Math.floor(declaredWindow * 0.2)), max: Math.max(1, Math.floor(declaredWindow * 0.7)) };
  }, [declaredWindow]);

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);

  useEffect(() => setDraftThreshold(compactAt), [compactAt]);

  return (
    <div ref={rootRef} style={{ position: 'relative', display: 'flex' }}>
      <button
        type="button"
        aria-label={totalWindow ? uiText('chat.context.window.used.4ae6b4', { value0: percentage }) : uiText('components.context.window.ec209a')}
        aria-expanded={open}
        title={
          totalWindow
            ? uiText('chat.context.4d89fa', { value0: compactNumber(usedTokens), value1: compactNumber(totalWindow) })
            : uiText('chat.context.window.unknown')
        }
        onClick={() => setOpen((value) => !value)}
        style={{ width: 28, height: 28, border: 0, background: 'transparent', padding: 4, cursor: 'pointer', color: 'var(--lk-fg-2)' }}
      >
        <span
          aria-hidden="true"
          style={{
            display: 'block',
            width: 20,
            height: 20,
            borderRadius: '50%',
            background: `conic-gradient(var(--lk-accent) ${percentage * 3.6}deg, var(--lk-bg-3) 0deg)`,
            position: 'relative',
            boxShadow: 'inset 0 0 0 1px var(--lk-border)',
          }}
        >
          <span style={{ position: 'absolute', inset: 4, borderRadius: '50%', background: 'var(--lk-panel)' }} />
        </span>
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={uiText('components.context.window.ec209a')}
          style={{
            position: 'absolute',
            right: 0,
            bottom: 34,
            width: 320,
            zIndex: 40,
            border: '1px solid var(--lk-border-strong)',
            borderRadius: 12,
            background: 'var(--lk-panel)',
            boxShadow: 'var(--lk-sh-4)',
            overflow: 'hidden',
          }}
        >
          <div style={{ padding: '14px 16px 12px' }}>
            <div style={{ fontSize: 13, fontWeight: 650, color: 'var(--lk-fg)', marginBottom: 12 }}>{uiText('components.context.window.ec209a')}</div>
            {sliderBounds && (
              <input
                aria-label={uiText('chat.automatic.compaction.threshold.6fc2a7')}
                type="range"
                min={sliderBounds.min}
                max={sliderBounds.max}
                step={Math.max(1, Math.round((declaredWindow ?? effectiveWindow ?? 1) / 100))}
                value={Math.min(sliderBounds.max, Math.max(sliderBounds.min, draftThreshold ?? sliderValue))}
                disabled={disabled || updateSettings.isPending}
                onChange={(event) => setDraftThreshold(Number(event.target.value))}
                onPointerUp={(event) => {
                  const threshold = Number(event.currentTarget.value);
                  const cap = Math.min(declaredWindow ?? effectiveWindow ?? 1, Math.max(1, Math.round(threshold / 0.7)));
                  if (settings.data) void updateSettings.mutateAsync({ id: settings.data.id, contextWindowCapTokens: cap }).catch(() => {});
                }}
                onKeyUp={(event) => {
                  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                  const threshold = Number(event.currentTarget.value);
                  const cap = Math.min(declaredWindow ?? effectiveWindow ?? 1, Math.max(1, Math.round(threshold / 0.7)));
                  if (settings.data) void updateSettings.mutateAsync({ id: settings.data.id, contextWindowCapTokens: cap }).catch(() => {});
                }}
                style={{ width: '100%', accentColor: 'var(--lk-accent)' }}
              />
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginTop: 7, fontSize: 12, color: 'var(--lk-fg-2)' }}>
              <span>
                {usage ? compactNumber(usedTokens) : '—'} / {totalWindow ? compactNumber(totalWindow) : '—'}
              </span>
              <span>
                {uiText('components.compact.at.7f0d6e')} {draftThreshold ? compactNumber(draftThreshold) : '—'}
              </span>
            </div>
          </div>
          {!totalWindow && <p style={{ margin: '0 16px 12px', fontSize: 12, color: 'var(--lk-fg-2)' }}>{uiText('chat.context.window.unknown')}</p>}
          <div style={{ padding: '0 16px 12px', fontSize: 12 }}>
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              {uiText('chat.context.token.cap')}
              <input
                aria-label={uiText('chat.context.token.cap')}
                type="number"
                min={1}
                defaultValue={configuredCap ?? ''}
                key={configuredCap ?? 'unset'}
                placeholder="—"
                disabled={disabled || updateSettings.isPending}
                onBlur={(event) => {
                  const raw = event.currentTarget.value.trim();
                  const cap = raw ? Number(raw) : null;
                  if (settings.data && (cap === null || (Number.isSafeInteger(cap) && cap > 0)) && cap !== configuredCap) {
                    void updateSettings.mutateAsync({ id: settings.data.id, contextWindowCapTokens: cap }).catch(() => {});
                  }
                }}
                style={{ width: 110, color: 'var(--lk-fg)', background: 'var(--lk-bg-2)', border: '1px solid var(--lk-border)', borderRadius: 5, padding: 5 }}
              />
            </label>
            <p style={{ margin: '6px 0 0', color: 'var(--lk-fg-2)' }}>{uiText('chat.context.token.cap.help')}</p>
            <a href={hooksHref} style={{ display: 'block', marginTop: 10, color: 'var(--lk-accent)' }}>
              {uiText('chat.context.configure.hook')}
            </a>
            {updateSettings.error && <div role="alert">{updateSettings.error.message}</div>}
          </div>
          <div style={{ borderTop: '1px solid var(--lk-border)', padding: 6 }}>
            <button
              type="button"
              aria-expanded={focusOpen}
              onClick={() => setFocusOpen((value) => !value)}
              style={{
                width: '100%',
                border: 0,
                borderRadius: 7,
                padding: '7px 10px',
                textAlign: 'left',
                background: 'transparent',
                color: 'var(--lk-fg-2)',
                cursor: 'pointer',
                fontSize: 12,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <span>{uiText('components.compaction.focus.toggle')}</span>
              <span aria-hidden="true" style={{ transform: focusOpen ? 'rotate(90deg)' : 'none', transition: 'transform 120ms' }}>
                ›
              </span>
            </button>
            {focusOpen && (
              <textarea
                aria-label={uiText('components.compaction.focus.label')}
                placeholder={uiText('components.compaction.focus.placeholder')}
                value={focusText}
                maxLength={500}
                onChange={(event) => setFocusText(event.target.value)}
                rows={3}
                style={{
                  width: '100%',
                  resize: 'vertical',
                  margin: '2px 0 6px',
                  padding: '7px 9px',
                  borderRadius: 7,
                  border: '1px solid var(--lk-border)',
                  background: 'var(--lk-bg-2)',
                  color: 'var(--lk-fg)',
                  fontSize: 12,
                  fontFamily: 'inherit',
                  boxSizing: 'border-box',
                }}
              />
            )}
            {focusOpen && <p style={{ margin: '2px 0 8px', color: 'var(--lk-fg-3)', fontSize: 11 }}>{uiText('components.compaction.focus.help')}</p>}
            <button
              type="button"
              disabled={disabled || compactNow.isPending}
              onClick={() => {
                const focusInstruction = focusText.trim();
                void compactNow.mutateAsync({ conversationId, ...(focusInstruction ? { focusInstruction } : {}) }).catch(() => {});
              }}
              style={{
                width: '100%',
                border: 0,
                borderRadius: 7,
                padding: '9px 10px',
                textAlign: 'left',
                background: 'transparent',
                color: 'var(--lk-fg)',
                cursor: 'pointer',
                fontSize: 13,
              }}
            >
              {compactNow.isPending ? uiText('components.compressing.f9453e') : uiText('components.compress.now.f09886')}
            </button>
            <div style={{ padding: '5px 10px 7px', display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--lk-fg-2)' }}>
              <span>{uiText('chat.automatic.compaction.8b9d9f')}</span>
              <a href={hooksHref} style={{ color: 'var(--lk-accent)' }}>
                {uiText('chat.context.controlled.hooks')}
              </a>
            </div>
            {compactNow.error && (
              <div role="alert" style={{ padding: '0 10px 8px', fontSize: 11, color: 'var(--lk-err)' }}>
                {compactNow.error.message}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
