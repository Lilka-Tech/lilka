import { type CSSProperties, useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { historyPersonalCacheHash } from '../historyPersonalCache';
import { HistoryCaptureControls } from './HistoryCaptureControls';
import { HistoryOperations } from './HistoryOperations';

const panelStyle: CSSProperties = {
  display: 'grid',
  gap: 28,
  marginTop: 12,
  padding: 24,
  border: '1px solid color-mix(in srgb, var(--lk-border) 72%, transparent)',
  borderRadius: 18,
  background: 'linear-gradient(145deg, color-mix(in srgb, var(--lk-bg-2) 92%, #18283a 8%), var(--lk-bg-1))',
  boxShadow: '0 18px 50px rgb(0 0 0 / 12%)',
};
const featureCardStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) auto',
  alignItems: 'center',
  gap: 20,
  minHeight: 118,
  padding: 20,
  border: '1px solid color-mix(in srgb, var(--lk-border) 72%, transparent)',
  borderRadius: 16,
  background: 'color-mix(in srgb, var(--lk-bg-2) 88%, transparent)',
  boxShadow: 'inset 0 1px 0 rgb(255 255 255 / 3%)',
};

function FeatureSwitch({ checked, disabled, label, onChange }: { checked: boolean; disabled: boolean; label: string; onChange: (checked: boolean) => void }) {
  const [focused, setFocused] = useState(false);
  return (
    <label
      title={label}
      style={{
        outline: focused ? '2px solid var(--lk-accent)' : undefined,
        outlineOffset: 3,
        borderRadius: 999,
        position: 'relative',
        display: 'inline-flex',
        width: 48,
        height: 28,
        flex: '0 0 auto',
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
        style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
      />
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          borderRadius: 999,
          background: checked ? 'var(--lk-accent)' : 'color-mix(in srgb, var(--lk-fg-3) 28%, var(--lk-bg-3))',
          boxShadow: checked ? '0 0 0 3px color-mix(in srgb, var(--lk-accent) 16%, transparent)' : 'inset 0 0 0 1px var(--lk-border)',
          transition: 'background 160ms ease, box-shadow 160ms ease',
        }}
      />
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: 4,
          left: checked ? 24 : 4,
          width: 20,
          height: 20,
          borderRadius: '50%',
          background: '#fff',
          boxShadow: '0 2px 7px rgb(0 0 0 / 30%)',
          transition: 'left 160ms ease',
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
    <section style={panelStyle} aria-label={uiText('components.chronicles.and.computer.history.ef1eeb')}>
      <header style={{ display: 'grid', gap: 7 }}>
        <span
          style={{
            width: 'fit-content',
            padding: '4px 9px',
            borderRadius: 999,
            color: 'var(--lk-accent)',
            background: 'color-mix(in srgb, var(--lk-accent) 10%, transparent)',
            fontSize: 10,
            fontWeight: 700,
            letterSpacing: '.08em',
            textTransform: 'uppercase',
          }}
        >
          {uiText(projectId ? 'history.controls.projectTimeline' : 'memories.history.timeline.label')}
        </span>
        <strong style={{ fontSize: 20, letterSpacing: '-0.02em' }}>{uiText('components.chronicles.and.computer.history.ef1eeb')}</strong>
        <p
          style={{
            margin: 0,
            maxWidth: 680,
            color: 'var(--lk-fg-3)',
            fontSize: 12.5,
            lineHeight: 1.6,
          }}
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
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              gap: 12,
            }}
          >
            {!projectId ? (
              <article style={featureCardStyle}>
                <div style={{ display: 'grid', gap: 7 }}>
                  <span
                    style={{
                      color: 'var(--lk-accent)',
                      fontSize: 19,
                      lineHeight: 1,
                    }}
                    aria-hidden="true"
                  >
                    ◉
                  </span>
                  <strong style={{ fontSize: 14 }}>{uiText('components.computer.history.on.this.device.594c8f')}</strong>
                  <p
                    style={{
                      margin: 0,
                      maxWidth: 330,
                      color: 'var(--lk-fg-3)',
                      fontSize: 11.5,
                      lineHeight: 1.5,
                    }}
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

            <article style={featureCardStyle}>
              <div style={{ display: 'grid', gap: 7 }}>
                <span
                  style={{
                    color: 'var(--lk-accent)',
                    fontSize: 19,
                    lineHeight: 1,
                  }}
                  aria-hidden="true"
                >
                  ✦
                </span>
                <strong style={{ fontSize: 14 }}>{uiText('projects.harness.chronicles.a1b2dd')}</strong>
                <p
                  style={{
                    margin: 0,
                    maxWidth: 330,
                    color: 'var(--lk-fg-3)',
                    fontSize: 11.5,
                    lineHeight: 1.5,
                  }}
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

          <section aria-labelledby="personal-chronicles-title" style={{ display: 'grid', gap: 14 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'end',
                justifyContent: 'space-between',
                gap: 16,
              }}
            >
              <div style={{ display: 'grid', gap: 4 }}>
                <strong id="personal-chronicles-title" style={{ fontSize: 15 }}>
                  {uiText('memories.history.recent.title')}
                </strong>
                <p style={{ margin: 0, color: 'var(--lk-fg-3)', fontSize: 11.5 }}>{uiText('memories.history.recent.help')}</p>
              </div>
              {chronicles.length ? (
                <span style={{ color: 'var(--lk-fg-3)', fontSize: 10.5 }}>
                  {uiText('memories.history.shown', {
                    value0: chronicles.length,
                  })}
                </span>
              ) : null}
            </div>

            {chronicles.length ? (
              <div style={{ display: 'grid', gap: 9 }}>
                {chronicles.map((item) => (
                  <article
                    key={item.id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '88px minmax(0, 1fr)',
                      gap: 16,
                      padding: '16px 18px',
                      border: '1px solid color-mix(in srgb, var(--lk-border) 72%, transparent)',
                      borderRadius: 14,
                      background: 'color-mix(in srgb, var(--lk-bg-2) 80%, transparent)',
                    }}
                  >
                    <time
                      style={{
                        color: 'var(--lk-accent)',
                        fontSize: 11,
                        fontWeight: 650,
                      }}
                    >
                      {item.localDate}
                    </time>
                    <div style={{ display: 'grid', gap: 6 }}>
                      <p
                        style={{
                          margin: 0,
                          whiteSpace: 'pre-wrap',
                          color: 'var(--lk-fg-1)',
                          fontSize: 12.5,
                          lineHeight: 1.55,
                        }}
                      >
                        {item.summary}
                      </p>
                      <small style={{ color: 'var(--lk-fg-3)', fontSize: 10.5 }}>
                        {item.sources.length} {uiText('components.sources.task.638b79')} {item.taskId}
                      </small>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div
                style={{
                  display: 'grid',
                  placeItems: 'center',
                  minHeight: 150,
                  padding: 24,
                  border: '1px dashed color-mix(in srgb, var(--lk-border) 82%, transparent)',
                  borderRadius: 16,
                  color: 'var(--lk-fg-3)',
                  background: 'color-mix(in srgb, var(--lk-bg-2) 45%, transparent)',
                  textAlign: 'center',
                }}
              >
                <div
                  style={{
                    display: 'grid',
                    justifyItems: 'center',
                    gap: 9,
                    maxWidth: 390,
                  }}
                >
                  <span style={{ color: 'var(--lk-accent)', fontSize: 24 }} aria-hidden="true">
                    ✦
                  </span>
                  <span style={{ fontSize: 12, lineHeight: 1.55 }}>{uiText('memories.history.empty')}</span>
                </div>
              </div>
            )}

            {offset > 0 || query.data?.nextOffset != null ? (
              <nav
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 10,
                }}
                aria-label={uiText('memories.history.recent.title')}
              >
                <Button size="sm" variant="ghost" disabled={offset === 0 || query.isFetching} onClick={() => setOffset(Math.max(0, offset - 50))}>
                  {uiText('memories.previous.page.070728')}
                </Button>
                <span style={{ color: 'var(--lk-fg-3)', fontSize: 11 }}>
                  {uiText('memories.page.b3a7f9')} {Math.floor(offset / 50) + 1}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={query.data?.nextOffset == null || query.isFetching}
                  onClick={() => query.data?.nextOffset != null && setOffset(query.data.nextOffset)}
                >
                  {uiText('components.oldest.records.f77de1')}
                </Button>
              </nav>
            ) : null}
          </section>
        </>
      ) : null}
    </section>
  );
}
