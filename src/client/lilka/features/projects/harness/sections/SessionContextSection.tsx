import { useCallback, useEffect, useRef, useState } from 'react';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { BehaviorHookEventPanel, type BehaviorHookView } from '@/client/lilka/features/projects/harness/sections/BehaviorHookEventPanel';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

const AUTO_SAVE_DELAY_MS = 800;

type SessionContextSectionProps = {
  projectId: string;
};

export function SessionContextSection({ projectId }: SessionContextSectionProps) {
  const utils = trpc.useUtils();
  const query = trpc.systemBehaviorRouter.queryBehaviorHooks.useQuery({ projectId, behaviorKey: 'session-context' }, { enabled: Boolean(projectId) });
  const updateHook = trpc.systemBehaviorRouter.updateBehaviorHook.useMutation();
  const restoreHook = trpc.systemBehaviorRouter.restoreBehaviorHook.useMutation();
  const [draft, setDraft] = useState<BehaviorHookView | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const serverHook = (query.data ?? []).find((hook) => hook.event === 'SessionStart') ?? null;

  useEffect(() => {
    setDraft(serverHook as BehaviorHookView | null);
  }, [serverHook]);

  const flushSave = useCallback(
    async (hook: BehaviorHookView) => {
      if (!serverHook || JSON.stringify(serverHook) === JSON.stringify(hook)) return;
      setSaveError(null);
      try {
        await updateHook.mutateAsync({
          id: hook.id,
          projectId,
          behaviorKey: 'session-context',
          enabled: hook.enabled,
          matcher: null,
          handlers: hook.handlers,
          cronExpression: hook.cronExpression ?? null,
          timezone: hook.timezone ?? null,
        });
        await utils.systemBehaviorRouter.queryBehaviorHooks.invalidate({ projectId, behaviorKey: 'session-context' });
      } catch (error) {
        setSaveError(error instanceof Error ? error.message : uiText('projects.failed.to.save.reload.before.trying.again.346870'));
      }
    },
    [projectId, serverHook, updateHook, utils],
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
    setDraft(next);
    scheduleSave(next);
  };

  const restoreDefault = async () => {
    if (!draft) return;
    setSaveError(null);
    try {
      const restored = await restoreHook.mutateAsync({ id: draft.id, projectId, behaviorKey: 'session-context' });
      setDraft(restored as BehaviorHookView);
      await utils.systemBehaviorRouter.queryBehaviorHooks.invalidate({ projectId, behaviorKey: 'session-context' });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : uiText('projects.failed.to.save.reload.before.trying.again.346870'));
    }
  };

  if (query.isLoading) return <InlineStatus compact>{uiText('projects.loading.behavior.de2822')}</InlineStatus>;
  if (query.isError) return <InlineStatus tone="error" compact>{uiText('projects.failed.to.load.behavior.743617')}</InlineStatus>;
  if (!draft) return <InlineStatus compact>{uiText('projects.hook.event.missing.a1c014')}</InlineStatus>;

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div>
        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--lk-fg-2)' }}>{uiText('projects.session.context.a1c030')}</div>
        <p style={{ margin: '4px 0 0', fontSize: 11.5, lineHeight: 1.45, color: 'var(--lk-fg-3)' }}>{uiText('projects.session.context.help.a1c031')}</p>
      </div>
      <BehaviorHookEventPanel
        hook={draft}
        mode="session-context"
        eventDescription={draft.description}
        disabled={updateHook.isPending || restoreHook.isPending}
        onChange={updateDraft}
        onRestoreDefault={() => void restoreDefault()}
      />
      {saveError ? (
        <InlineStatus tone="error" compact role="alert">
          {saveError}
        </InlineStatus>
      ) : null}
    </div>
  );
}
