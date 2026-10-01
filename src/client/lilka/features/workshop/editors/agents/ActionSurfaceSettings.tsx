import { useEffect, useMemo, useState } from 'react';
import { trpc } from '@/client/lilka/service';
import { type ActionSurfaceConfig, ActionSurfaceConfigSchema } from '@/server/shared/types/action-surface';

/** Providers enable discovery; existing capability permissions still govern execution. */
export function ActionSurfaceSettings({
  value,
  systemOne,
  busy,
  externalAcp = false,
  delegatedGeneration = false,
  onSave,
}: {
  value?: ActionSurfaceConfig | null;
  systemOne: boolean;
  busy: boolean;
  externalAcp?: boolean;
  delegatedGeneration?: boolean;
  onSave: (value: ActionSurfaceConfig) => Promise<void>;
}) {
  const [draft, setDraft] = useState(() => ActionSurfaceConfigSchema.parse(value ?? {}));
  const [error, setError] = useState<string | null>(null);
  const pluginsQuery = trpc.messageRouter.queryActionSurfacePlugins.useQuery(undefined, { staleTime: 60_000 });
  useEffect(() => {
    setDraft(ActionSurfaceConfigSchema.parse(value ?? {}));
  }, [value]);
  const pluginById = useMemo(() => new Map((pluginsQuery.data ?? []).map((plugin) => [plugin.id, plugin])), [pluginsQuery.data]);
  const providers = useMemo(() => {
    const fromCatalog = (pluginsQuery.data ?? []).map((plugin) => plugin.id);
    return [...new Set([...fromCatalog, ...draft.enabledProviders])];
  }, [pluginsQuery.data, draft.enabledProviders]);
  return (
    <section className="lk-agent-runtime__notice" aria-label="Action Surface">
      <h3>Action Surface</h3>
      <p>
        Discovery is required. The runtime observes the environment and exposes a bounded set of executable actions. The engine selects one action using choice.
      </p>
      <p>
        {systemOne
          ? delegatedGeneration
            ? 'System 1 selects actions with choice. Declared generate fields are delegated to the configured System 2 model before execution.'
            : 'System 1 executes fully materialized choice actions. Actions requiring generated fields are unavailable.'
          : 'System 2 selects actions using choice, then generates only the required content fields before execution.'}
      </p>
      {externalAcp ? (
        <p>
          Lilka capabilities delivered to ACP use the same choice Action Surface and generated fields. Native filesystem, terminal and raw MCP delivery are
          disabled. The external ACP provider controls any capabilities it owns outside Lilka.
        </p>
      ) : null}
      <p>
        <strong>Visible execution:</strong> Observation → Discovery → bounded Action Surface → Choice → Generated fields, when required → Execution → Result.
        Inspect these events in the message Action Surface disclosure.
      </p>
      <p>
        <strong>Action classes:</strong> choice actions have fixed discovered arguments; choice + generate actions have declared content fields. Existing
        capability permissions remain authoritative.
      </p>
      <fieldset disabled={busy} style={{ display: 'grid', gap: 8 }}>
        <legend>Providers available for discovery</legend>
        <p>Capability permissions in the Capabilities tab apply to every provider. Enabling a provider does not grant access.</p>
        {providers.map((provider) => {
          const catalog = pluginById.get(provider);
          const label = catalog ? `${catalog.displayName} — ${catalog.description}` : provider;
          return (
            <label key={provider}>
              <input
                type="checkbox"
                checked={draft.enabledProviders.includes(provider)}
                onChange={(event) => {
                  setDraft({
                    ...draft,
                    enabledProviders: event.target.checked ? [...draft.enabledProviders, provider] : draft.enabledProviders.filter((item) => item !== provider),
                  });
                }}
              />{' '}
              {label}
            </label>
          );
        })}
        {(
          [
            ['maxActions', 'Maximum actions per surface', 4, 128],
            ['maxSteps', 'Maximum action steps', 1, 100],
            ['providerTimeoutMs', 'Provider timeout (ms)', 100, 60000],
          ] as const
        ).map(([key, label, min, max]) => (
          <label
            key={key}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            {label}
            <input
              aria-label={label}
              type="number"
              min={min}
              max={max}
              value={draft[key]}
              onChange={(event) => setDraft({ ...draft, [key]: Number(event.target.value) })}
            />
          </label>
        ))}
        <button
          type="button"
          onClick={async () => {
            const parsed = ActionSurfaceConfigSchema.safeParse(draft);
            if (!parsed.success) {
              setError(parsed.error.issues.map((issue) => issue.message).join('; '));
              return;
            }
            try {
              await onSave(parsed.data);
              setError(null);
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : String(cause));
            }
          }}
        >
          Save Action Surface
        </button>
      </fieldset>
      {error ? <p role="alert">{error}</p> : null}
    </section>
  );
}
