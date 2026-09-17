import { useCallback, useEffect, useRef, useState } from 'react';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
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
  const [enabled, setEnabled] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const serverHook = (query.data ?? []).find((hook) => hook.event === 'SessionStart') ?? null;

  useEffect(() => {
    setEnabled(serverHook?.enabled ?? false);
  }, [serverHook]);

  const flushSave = useCallback(
    async (nextEnabled: boolean) => {
      if (!serverHook || serverHook.enabled === nextEnabled) return;
      setSaveError(null);
      try {
        await updateHook.mutateAsync({
          id: serverHook.id,
          projectId,
          behaviorKey: 'session-context',
          enabled: nextEnabled,
          matcher: null,
          handlers: [],
          cronExpression: serverHook.cronExpression ?? null,
          timezone: serverHook.timezone ?? null,
        });
        await utils.systemBehaviorRouter.queryBehaviorHooks.invalidate({ projectId, behaviorKey: 'session-context' });
      } catch (error) {
        setSaveError(error instanceof Error ? error.message : uiText('projects.failed.to.save.reload.before.trying.again.346870'));
      }
    },
    [projectId, serverHook, updateHook, utils],
  );

  const scheduleSave = useCallback(
    (nextEnabled: boolean) => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null;
        void flushSave(nextEnabled);
      }, AUTO_SAVE_DELAY_MS);
    },
    [flushSave],
  );

  if (query.isLoading) return <InlineStatus compact>{uiText('projects.loading.behavior.de2822')}</InlineStatus>;
  if (query.isError)
    return (
      <InlineStatus tone="error" compact>
        {uiText('projects.failed.to.load.behavior.743617')}
      </InlineStatus>
    );
  if (!serverHook) return <InlineStatus compact>{uiText('projects.hook.event.missing.a1c014')}</InlineStatus>;

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <Toggle
        on={enabled}
        label={uiText('projects.session.context.a1c030')}
        helpText={uiText('projects.session.context.help.a1c039')}
        onChange={(next) => {
          setEnabled(next);
          scheduleSave(next);
        }}
        disabled={updateHook.isPending}
      />
      {saveError ? (
        <InlineStatus tone="error" compact role="alert">
          {saveError}
        </InlineStatus>
      ) : null}
    </div>
  );
}
