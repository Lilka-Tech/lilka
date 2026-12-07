import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { historyPersonalCacheHash } from '../historyPersonalCache';
import { HistoryCaptureControls } from './HistoryCaptureControls';
import { HistoryOperations } from './HistoryOperations';
import { Grid, Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import styles from './HistoryPanel.module.css';

function FeatureSwitch({ checked, disabled, label, onChange }: { checked: boolean; disabled: boolean; label: string; onChange: (checked: boolean) => void }) {
  const [focused, setFocused] = useState(false);
  return (
    <label
      title={label}
      className={styles.switch}
      style={{
        outline: focused ? '2px solid var(--lk-accent)' : undefined,
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.55 : 1,
      }}
    >
      <input
        type="checkbox"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        role="switch"
        aria-checked={checked}
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className={styles.switchInput}
      />
      <span
        aria-hidden="true"
        className={styles.switchTrack}
        style={{
          background: checked ? 'var(--lk-accent)' : 'color-mix(in srgb, var(--lk-fg-3) 28%, var(--lk-bg-3))',
          boxShadow: checked ? '0 0 0 3px color-mix(in srgb, var(--lk-accent) 16%, transparent)' : 'inset 0 0 0 1px var(--lk-border)',
        }}
      />
      <span
        aria-hidden="true"
        className={styles.switchThumb}
        style={{
          left: checked ? 24 : 4,
        }}
      />
    </label>
  );
}

export function HistoryPanel({ projectId, editable }: { projectId?: string; editable: boolean }) {
  const { user } = useAuth();
  return (
    <ScopedHistoryPanel
      key={`${(user && 'sub' in user ? user.sub : undefined) ?? user?.email ?? 'offline'}:${projectId ?? 'personal'}`}
      projectId={projectId}
      editable={editable}
    />
  );
}

function ScopedHistoryPanel({ projectId, editable }: { projectId?: string; editable: boolean }) {
  const { user, isLoading: authLoading } = useAuth();
  const [consent, setConsent] = useState(false);
  const [offset, setOffset] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: changing scope must return the timeline to its first page.
  useEffect(() => setOffset(0), [projectId]);

  const query = trpc.historyRouter.overview.useQuery(
    { projectId, offset },
    {
      enabled: !authLoading,
      queryKeyHashFn: historyPersonalCacheHash(user),
      gcTime: 0,
      staleTime: 0,
      refetchInterval: offset === 0 ? 15_000 : false,
    },
  );
  const configure = trpc.historyRouter.configure.useMutation({
    onSuccess: () => void query.refetch(),
  });
  const setting = query.data?.setting;
  const chronicles = query.data?.chronicles ?? [];

  return (
    <section className={styles.panel} aria-label={uiText('components.chronicles.and.computer.history.ef1eeb')}>
      <header className={styles.header}>
        <Text
          as="span"
          size={10}
          weight={700}
          tone="accent"
          className={styles.badge}
        >
          {uiText(projectId ? 'history.controls.projectTimeline' : 'memories.history.timeline.label')}
        </Text>
        <strong className={styles.title}>{uiText('components.chronicles.and.computer.history.ef1eeb')}</strong>
        <p
          className={styles.description}
        >
          {uiText('memories.history.simple.description')}
        </p>
      </header>

      {query.isLoading ? <InlineStatus>{uiText('memories.loading.settings.3be2d1')}</InlineStatus> : null}

      {query.error || configure.error ? (
        <div role="alert">
          {(query.error ?? configure.error)?.message}
          <Button onClick={() => void query.refetch()}>{uiText('history.controls.retry')}</Button>
        </div>
      ) : null}
      {setting ? (
        <>
          <label>
            <input type="checkbox" checked={consent} disabled={!editable} onChange={(event) => setConsent(event.target.checked)} />{' '}
            {uiText('history.controls.disclosure')}
          </label>
          {!projectId ? <HistoryCaptureControls editable={editable} /> : null}
          <div
            className={styles.featureGrid}
          >
            {!projectId ? (
              <article className={styles.featureCard}>
                <div className={styles.featureBody}>
                  <span
                    className={styles.featureGlyph}
                    aria-hidden="true"
                  >
                    ◉
                  </span>
                  <Text as="strong" size={14}>{uiText('components.computer.history.on.this.device.594c8f')}</Text>
                  <p
                    className={styles.featureCopy}
                  >
                    {uiText('memories.history.computer.help')}
                  </p>
                </div>
                <FeatureSwitch
                  checked={setting.policy.enabled}
                  disabled={!editable || configure.isPending || (!setting.policy.enabled && !consent)}
                  label={uiText('components.computer.history.on.this.device.594c8f')}
                  onChange={(enabled) =>
                    configure.mutate({
                      policy: { ...setting.policy, enabled },
                      processingDisclosureAccepted: enabled ? consent : false,
                    })
                  }
                />
              </article>
            ) : null}

            <article className={styles.featureCard}>
              <div className={styles.featureBody}>
                <span
                  className={styles.featureGlyph}
                  aria-hidden="true"
                >
                  ✦
                </span>
                <Text as="strong" size={14}>{uiText('projects.harness.chronicles.a1b2dd')}</Text>
                <p
                  className={styles.featureCopy}
                >
                  {projectId ? uiText('memories.history.chronicles.project.help') : uiText('memories.history.chronicles.personal.help')}
                </p>
              </div>
              <FeatureSwitch
                checked={setting.chroniclesEnabled}
                disabled={!editable || configure.isPending || (!setting.chroniclesEnabled && !consent)}
                label={uiText('projects.harness.chronicles.a1b2dd')}
                onChange={(chroniclesEnabled) =>
                  configure.mutate({
                    projectId,
                    chroniclesEnabled,
                    processingDisclosureAccepted: chroniclesEnabled ? consent : false,
                  })
                }
              />
            </article>
          </div>

          <HistoryOperations
            key={setting.version}
            projectId={projectId}
            editable={editable}
            processingAccepted={consent}
            overview={query.data!}
            refresh={() => void query.refetch()}
          />

          <section aria-labelledby="personal-chronicles-title" className={styles.chroniclesSection}>
            <Inline
              gap={16} align="end" justify="between"
            >
              <Grid gap={4}>
                <Text as="strong" id="personal-chronicles-title" size={15}>
                  {uiText('memories.history.recent.title')}
                </Text>
                <p className={styles.recentHelp}>{uiText('memories.history.recent.help')}</p>
              </Grid>
              {chronicles.length ? (
                <span className={styles.shownCount}>
                  {uiText('memories.history.shown', {
                    value0: chronicles.length,
                  })}
                </span>
              ) : null}
            </Inline>

            {chronicles.length ? (
              <div className={styles.chronicleList}>
                {chronicles.map((item) => (
                  <article
                    key={item.id}
                    className={styles.chronicleCard}
                  >
                    <time
                      className={styles.chronicleDate}
                    >
                      {item.localDate}
                    </time>
                    <Grid gap={6}>
                      <p
                        className={styles.chronicleSummary}
                      >
                        {item.summary}
                      </p>
                      <small className={styles.chronicleSources}>
                        {item.sources.length} {uiText('components.sources.task.638b79')} {item.taskId}
                      </small>
                    </Grid>
                  </article>
                ))}
              </div>
            ) : (
              <Grid
                padding={24}
                className={styles.emptyGrid}
              >
                <div
                  className={styles.emptyContent}
                >
                  <span className={styles.emptyGlyph} aria-hidden="true">
                    ✦
                  </span>
                  <span className={styles.emptyText}>{uiText('memories.history.empty')}</span>
                </div>
              </Grid>
            )}

            {offset > 0 || query.data?.nextOffset != null ? (
              <Inline
                as="nav" gap={10} align="center" justify="center"
                aria-label={uiText('memories.history.recent.title')}
              >
                <Button size="sm" variant="ghost" disabled={offset === 0 || query.isFetching} onClick={() => setOffset(Math.max(0, offset - 50))}>
                  {uiText('memories.previous.page.070728')}
                </Button>
                <Text as="span" size={11} tone="muted">
                  {uiText('memories.page.b3a7f9')} {Math.floor(offset / 50) + 1}
                </Text>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={query.data?.nextOffset == null || query.isFetching}
                  onClick={() => query.data?.nextOffset != null && setOffset(query.data.nextOffset)}
                >
                  {uiText('components.oldest.records.f77de1')}
                </Button>
              </Inline>
            ) : null}
          </section>
        </>
      ) : null}
    </section>
  );
}
