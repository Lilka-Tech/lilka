import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { BehaviorHookEventPanel, type BehaviorHookView } from '@/client/lilka/features/projects/harness/sections/BehaviorHookEventPanel';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { type LifecycleHookEvent, NATIVE_HOOK_CATALOG } from '@/server/shared/types/lifecycle-hook';
import styles from './HarnessBehaviors.module.css';

const AUTO_SAVE_DELAY_MS = 800;

const HOOK_EVENTS = NATIVE_HOOK_CATALOG.filter((entry) => !entry.uiOnly);

type BehaviorHooksSectionProps = {
  projectId: string;
  behaviorKey: 'memory-extraction' | 'self-improvement' | 'chronicle' | 'turn-enrichment';
  layout?: 'default' | 'split';
};

export function BehaviorHooksSection({ projectId, behaviorKey, layout = 'default' }: BehaviorHooksSectionProps) {
  const utils = trpc.useUtils();
  const query = trpc.systemBehaviorRouter.queryBehaviorHooks.useQuery({ projectId, behaviorKey }, { enabled: Boolean(projectId) });
  const updateHook = trpc.systemBehaviorRouter.updateBehaviorHook.useMutation();
  const restoreHook = trpc.systemBehaviorRouter.restoreBehaviorHook.useMutation();
  const [drafts, setDrafts] = useState<BehaviorHookView[]>([]);
  const hookEvents = useMemo(
    () => (behaviorKey === 'turn-enrichment' ? HOOK_EVENTS.filter((entry) => entry.event === 'UserPromptSubmit') : HOOK_EVENTS),
    [behaviorKey],
  );
  const [selectedEvent, setSelectedEvent] = useState<LifecycleHookEvent>(hookEvents[0]?.event ?? 'SessionStart');
  const [saveError, setSaveError] = useState<string | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setDrafts((query.data ?? []) as BehaviorHookView[]);
  }, [query.data]);

  useEffect(() => {
    if (!hookEvents.some((entry) => entry.event === selectedEvent)) {
      setSelectedEvent(hookEvents[0]?.event ?? 'SessionStart');
    }
  }, [hookEvents, selectedEvent]);

  const hooksByEvent = useMemo(() => {
    const map = new Map<string, BehaviorHookView>();
    for (const hook of drafts) {
      if (hook.nativeKey === 'lilka.computer-history-batch') continue;
      map.set(hook.event, hook);
    }
    return map;
  }, [drafts]);

  const selectedHook = hooksByEvent.get(selectedEvent) ?? null;
  const selectedCatalog = hookEvents.find((entry) => entry.event === selectedEvent) ?? hookEvents[0];

  const dirtyIds = useMemo(() => {
    const server = (query.data ?? []) as BehaviorHookView[];
    return new Set(
      drafts
        .filter((draft) => {
          const original = server.find((item) => item.id === draft.id);
          return original && JSON.stringify(original) !== JSON.stringify(draft);
        })
        .map((draft) => draft.id),
    );
  }, [drafts, query.data]);

  const flushSave = useCallback(
    async (hook: BehaviorHookView) => {
      if (!dirtyIds.has(hook.id)) return;
      setSaveError(null);
      try {
        await updateHook.mutateAsync({
          id: hook.id,
          projectId,
          behaviorKey,
          enabled: hook.enabled,
          matcher: hook.matcher ?? null,
          handlers: hook.handlers,
          description: hook.description,
          cronExpression: hook.cronExpression ?? null,
          timezone: hook.timezone ?? null,
        });
        await utils.systemBehaviorRouter.queryBehaviorHooks.invalidate({ projectId, behaviorKey });
      } catch (error) {
        setSaveError(error instanceof Error ? error.message : uiText('projects.failed.to.save.reload.before.trying.again.346870'));
      }
    },
    [behaviorKey, dirtyIds, projectId, updateHook, utils],
  );

  const scheduleSave = useCallback(
    (hook: BehaviorHookView) => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null;
        void flushSave(hook);
      }, AUTO_SAVE_DELAY_MS);
    },
    [flushSave],
  );

  const updateDraft = (next: BehaviorHookView) => {
    setDrafts((current) => current.map((item) => (item.id === next.id ? next : item)));
    scheduleSave(next);
  };

  if (query.isLoading) return <InlineStatus compact>{uiText('projects.loading.behavior.de2822')}</InlineStatus>;
  if (query.isError)
    return (
      <InlineStatus tone="error" compact>
        {uiText('projects.failed.to.load.behavior.743617')}
      </InlineStatus>
    );

  const eventPanel = selectedHook ? (
    <BehaviorHookEventPanel
      hook={selectedHook}
      mode="agency"
      behaviorLabel={behaviorKey.replace(/-/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase())}
      eventDescription={selectedCatalog?.description}
      disabled={updateHook.isPending || restoreHook.isPending}
      onChange={updateDraft}
      onRestoreDefault={
        selectedHook.kind === 'native'
          ? () => {
              void restoreHook
                .mutateAsync({ id: selectedHook.id, projectId, behaviorKey })
                .then((restored) => {
                  setDrafts((current) => current.map((item) => (item.id === restored.id ? (restored as BehaviorHookView) : item)));
                  return utils.systemBehaviorRouter.queryBehaviorHooks.invalidate({ projectId, behaviorKey });
                })
                .catch((error) => {
                  setSaveError(error instanceof Error ? error.message : uiText('projects.failed.to.save.reload.before.trying.again.346870'));
                });
            }
          : undefined
      }
    />
  ) : (
    <InlineStatus compact>{uiText('projects.hook.event.missing.a1c014')}</InlineStatus>
  );

  const saveBanner = saveError ? (
    <InlineStatus tone="error" compact role="alert">
      {saveError}
    </InlineStatus>
  ) : null;

  if (layout === 'split' && hookEvents.length > 1) {
    return (
      <div className={styles.hookShell}>
        <div className={styles.hookShellHeader}>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)' }}>{uiText('projects.behavior.hooks.a1b2f3')}</div>
          <p style={{ margin: '6px 0 0', fontSize: 11.5, lineHeight: 1.45, color: 'var(--lk-fg-3)' }}>{uiText('projects.behavior.hooks.help.a1b2f4')}</p>
        </div>
        <div className={styles.hookShellBody} style={{ gridTemplateColumns: 'minmax(200px, 260px) minmax(0, 1fr)' }}>
          <div className={styles.hookEventList} role="listbox" aria-label={uiText('projects.hook.event.a1c013')}>
            {hookEvents.map((entry) => (
              <button
                key={entry.nativeKey}
                type="button"
                role="option"
                aria-selected={selectedEvent === entry.event}
                className={`${styles.hookEventButton} ${selectedEvent === entry.event ? styles.hookEventButtonActive : ''}`}
                onClick={() => setSelectedEvent(entry.event)}
              >
                <span className={styles.hookEventTitle}>{entry.name}</span>
                <span className={styles.hookEventDesc}>{entry.description}</span>
              </button>
            ))}
          </div>
          <div style={{ display: 'grid', gap: 12, minWidth: 0 }}>
            {eventPanel}
            {saveBanner}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={layout === 'split' ? styles.hookShell : undefined} style={layout === 'split' ? undefined : { display: 'grid', gap: 12 }}>
      {layout === 'split' ? (
        <div className={styles.hookShellHeader}>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)' }}>{uiText('projects.behavior.hooks.a1b2f3')}</div>
          <p style={{ margin: '6px 0 0', fontSize: 11.5, lineHeight: 1.45, color: 'var(--lk-fg-3)' }}>{uiText('projects.behavior.hooks.help.a1b2f4')}</p>
        </div>
      ) : (
        <div>
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--lk-fg-2)' }}>{uiText('projects.behavior.hooks.a1b2f3')}</div>
          <p style={{ margin: '4px 0 0', fontSize: 11.5, lineHeight: 1.45, color: 'var(--lk-fg-3)' }}>{uiText('projects.behavior.hooks.help.a1b2f4')}</p>
        </div>
      )}

      {hookEvents.length > 1 ? (
        <label style={{ display: 'grid', gap: 6 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--lk-fg-2)' }}>{uiText('projects.hook.event.a1c013')}</span>
          <select
            className="lk-select lk-control-compact"
            style={{ maxWidth: 420 }}
            value={selectedEvent}
            onChange={(event) => setSelectedEvent(event.target.value as LifecycleHookEvent)}
          >
            {hookEvents.map((entry) => (
              <option key={entry.nativeKey} value={entry.event}>
                {entry.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <div className={layout === 'split' ? styles.hookShellBody : undefined} style={layout === 'split' ? { paddingTop: 0 } : undefined}>
        {eventPanel}
        {saveBanner}
      </div>
    </div>
  );
}
