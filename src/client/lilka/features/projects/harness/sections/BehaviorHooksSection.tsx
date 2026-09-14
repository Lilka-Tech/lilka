import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { BehaviorHookCard, type BehaviorHookView } from '@/client/lilka/features/projects/harness/sections/BehaviorHookCard';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

const AUTO_SAVE_DELAY_MS = 800;

const EVENT_SUPPORTS_MATCHER: Record<string, boolean> = {
  SessionStart: true,
  SessionEnd: true,
  PreToolUse: true,
  PostToolUse: true,
  PermissionRequest: true,
  PreCompact: true,
  PostCompact: true,
  SubagentStart: true,
  SubagentStop: true,
};

type BehaviorHooksSectionProps = {
  projectId: string;
  behaviorKey: 'memory-extraction' | 'self-improvement';
  steps: Array<{ id: string; name: string }>;
};

export function BehaviorHooksSection({ projectId, behaviorKey, steps }: BehaviorHooksSectionProps) {
  const utils = trpc.useUtils();
  const query = trpc.systemBehaviorRouter.queryBehaviorHooks.useQuery({ projectId, behaviorKey }, { enabled: Boolean(projectId) });
  const updateHook = trpc.systemBehaviorRouter.updateBehaviorHook.useMutation();
  const createHook = trpc.systemBehaviorRouter.createBehaviorHook.useMutation();
  const deleteHook = trpc.systemBehaviorRouter.deleteBehaviorHook.useMutation();
  const [drafts, setDrafts] = useState<BehaviorHookView[]>([]);
  const [saveError, setSaveError] = useState<string | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setDrafts((query.data ?? []) as BehaviorHookView[]);
  }, [query.data]);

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

  const addCustomHook = async () => {
    setSaveError(null);
    try {
      await createHook.mutateAsync({
        projectId,
        behaviorKey,
        event: 'Cron',
        name: uiText('projects.hook.custom.new.a1b2f2'),
        handlers: [{ type: 'agency', workflowMode: 'complex', prompt: '' }],
      });
      await utils.systemBehaviorRouter.queryBehaviorHooks.invalidate({ projectId, behaviorKey });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : uiText('projects.failed.to.save.reload.before.trying.again.346870'));
    }
  };

  if (query.isLoading) return <InlineStatus compact>{uiText('projects.loading.behavior.de2822')}</InlineStatus>;
  if (query.isError) return <InlineStatus tone="error" compact>{uiText('projects.failed.to.load.behavior.743617')}</InlineStatus>;

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div>
        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--lk-fg-2)' }}>{uiText('projects.behavior.hooks.a1b2f3')}</div>
        <p style={{ margin: '4px 0 0', fontSize: 11.5, lineHeight: 1.45, color: 'var(--lk-fg-3)' }}>{uiText('projects.behavior.hooks.help.a1b2f4')}</p>
      </div>
      {drafts.map((hook) => (
        <BehaviorHookCard
          key={hook.id}
          hook={hook}
          steps={steps}
          supportsMatcher={EVENT_SUPPORTS_MATCHER[hook.event] ?? false}
          readOnly={hook.nativeKey === 'lilka.computer-history-batch'}
          disabled={updateHook.isPending || deleteHook.isPending}
          onChange={updateDraft}
          onDelete={
            hook.kind === 'custom'
              ? () => {
                  void deleteHook.mutateAsync({ id: hook.id, projectId, behaviorKey }).then(() =>
                    utils.systemBehaviorRouter.queryBehaviorHooks.invalidate({ projectId, behaviorKey }),
                  );
                }
              : undefined
          }
        />
      ))}
      <Button size="sm" variant="ghost" onClick={() => void addCustomHook()} disabled={createHook.isPending}>
        {uiText('projects.hook.add.custom.a1b2f5')}
      </Button>
      {saveError ? (
        <InlineStatus tone="error" compact role="alert">
          {saveError}
        </InlineStatus>
      ) : null}
    </div>
  );
}
