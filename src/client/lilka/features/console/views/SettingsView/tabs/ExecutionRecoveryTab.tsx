import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { RateLimitSwitchPolicy } from '@/server/shared/enums/ai/rate-limit-switch-policy.enum';
import styles from './ExecutionRecoveryTab.module.css';

export function ExecutionRecoveryTab({ includeUserContextLimit = false }: { includeUserContextLimit?: boolean } = {}) {
  const utils = trpc.useUtils();
  const settings = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const update = trpc.userSettingsRouter.updateUserSettings.useMutation({
    onSuccess: () => void utils.userSettingsRouter.queryUserSettings.invalidate(),
  });
  const [capText, setCapText] = useState('150000');

  useEffect(() => {
    if (settings.data?.contextWindowCapTokens) setCapText(String(settings.data.contextWindowCapTokens));
  }, [settings.data?.contextWindowCapTokens]);

  if (!settings.data)
    return (
      <InlineStatus compact>
        {settings.isError ? uiText('console.failed.to.load.preferences.28b52e') : uiText('console.loading.preferences.1c0f4e')}
      </InlineStatus>
    );

  return (
    <section className={styles.root}>
      <Panel as="div" radius={10} padding={16}>
        <Inline className="lk-checkbox-label" as="label" align="start" gap={10}>
          <input
            className="lk-checkbox"
            type="checkbox"
            checked={settings.data.resumeInterruptedTasks}
            disabled={update.isPending}
            onChange={(event) => update.mutate({ id: settings.data.id, resumeInterruptedTasks: event.target.checked })}
          />
          <span>
            <strong className={styles.blockLabel}>{uiText('console.automatically.resume.tasks.after.restart.e4de0a')}</strong>
            <Text as="span" size={12} tone="muted" leading={1.5} className={styles.help}>
              {uiText('console.resuming.may.invoke.models.and.tools.again.when.disabled.f85582')}
            </Text>
          </span>
        </Inline>
      </Panel>
      <Panel as="div" radius={10} padding={16} className={styles.limitPanel}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <strong className={styles.blockLabel}>{uiText('settings.rateLimitPolicy.title')}</strong>
          <Text as="span" size={12} tone="muted" leading={1.5} className={styles.help}>
            {uiText('settings.rateLimitPolicy.description')}
          </Text>
          <select
            aria-label={uiText('settings.rateLimitPolicy.title')}
            className="lk-select"
            value={settings.data.rateLimitSwitchPolicy ?? 'manual'}
            disabled={update.isPending}
            onChange={(event) =>
              update.mutate({
                id: settings.data.id,
                rateLimitSwitchPolicy: event.target.value as RateLimitSwitchPolicy,
              })
            }
            style={{ maxWidth: 360 }}
          >
            <option value="manual">{uiText('settings.rateLimitPolicy.manual')}</option>
            <option value="prompt_continue">{uiText('settings.rateLimitPolicy.promptContinue')}</option>
            <option value="auto_fallback">{uiText('settings.rateLimitPolicy.autoFallback')}</option>
          </select>
        </label>
      </Panel>
      {includeUserContextLimit ? (
        <Panel as="div" radius={10} padding={16} className={styles.limitPanel}>
          <Inline className="lk-checkbox-label" as="label" align="start" gap={10}>
            <input
              className="lk-checkbox"
              type="checkbox"
              checked={settings.data.contextWindowCapTokens !== null}
              disabled={update.isPending}
              onChange={(event) =>
                update.mutate({
                  id: settings.data.id,
                  contextWindowCapTokens: event.target.checked ? Math.max(1, Number.parseInt(capText, 10) || 150_000) : null,
                })
              }
            />
            <span>
              <strong className={styles.blockLabel}>{uiText('components.limit.context.window.globally.8c9467')}</strong>
              <Text as="span" size={12} tone="muted" leading={1.5} className={styles.help}>
                {uiText('console.uses.the.lower.of.this.limit.and.the.context.bf12a1')}
              </Text>
            </span>
          </Inline>
          <Inline align="center" gap={8} wrap>
            <input
              aria-label={uiText('components.global.context.cap.in.tokens.b75e18')}
              type="number"
              min={1}
              step={1000}
              value={capText}
              disabled={settings.data.contextWindowCapTokens === null || update.isPending}
              onChange={(event) => setCapText(event.target.value)}
              onBlur={() => {
                const value = Number.parseInt(capText, 10);
                if (settings.data.contextWindowCapTokens !== null && Number.isInteger(value) && value > 0 && value !== settings.data.contextWindowCapTokens) {
                  update.mutate({ id: settings.data.id, contextWindowCapTokens: value });
                }
              }}
              className={styles.tokenInput}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={settings.data.contextWindowCapTokens === null || update.isPending}
              onClick={() => {
                setCapText('150000');
                update.mutate({ id: settings.data.id, contextWindowCapTokens: 150_000 });
              }}
            >
              {uiText('components.use.150.000.ffdd21')}
            </Button>
            <Text as="span" size={12} tone="muted">
              tokens
            </Text>
          </Inline>
        </Panel>
      ) : null}
      <InlineStatus compact>{uiText('console.the.change.applies.to.new.generations.and.does.not.6080aa')}</InlineStatus>
      {update.isError ? <InlineStatus tone="error">{update.error.message}</InlineStatus> : null}
    </section>
  );
}
