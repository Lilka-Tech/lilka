import { useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

type HookFile = { name: string; path: string; yaml: string };

/**
 * `.agents/hooks` is the portable source of a project's hooks: the same YAML can
 * be committed, reviewed and installed from a marketplace package.
 */
const idleMutation = { mutateAsync: async () => undefined, isPending: false };

export function DotAgentsHookPanel({ projectId, onChanged }: { projectId: string; onChanged?: () => void }) {
  const useListFiles =
    trpc.hookConfigurationRouter?.listDotAgentsHookFiles?.useQuery ?? (() => ({ data: undefined, isLoading: false, refetch: async () => undefined }));
  const files = useListFiles({ projectId });
  const importAll = trpc.hookConfigurationRouter?.importDotAgentsHooks?.useMutation?.() ?? idleMutation;
  const exportAll = trpc.hookConfigurationRouter?.exportDotAgentsProject?.useMutation?.() ?? idleMutation;
  const write = trpc.hookConfigurationRouter?.writeDotAgentsHook?.useMutation?.() ?? idleMutation;
  const [selected, setSelected] = useState<HookFile | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    await files.refetch();
    onChanged?.();
  };

  const run = async (action: () => Promise<string>) => {
    setError(null);
    setMessage(null);
    try {
      setMessage(await action());
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const rows = files.data?.files ?? [];

  return (
    <section className="lk-dotagents-hooks" aria-label={uiText('hooks.dotagents.aria')}>
      <header className="lk-dotagents-hooks__header">
        <div>
          <h3>{uiText('hooks.dotagents.title')}</h3>
          <p>{uiText('hooks.dotagents.help')}</p>
        </div>
        <div className="lk-dotagents-hooks__actions">
          <button
            type="button"
            className="lk-scoped-hooks__secondary-btn"
            disabled={exportAll.isPending}
            onClick={() =>
              void run(async () => {
                const result = await exportAll.mutateAsync({ projectId });
                return uiText('hooks.dotagents.exported', { count: result.exported });
              })
            }
          >
            {uiText('hooks.dotagents.export')}
          </button>
          <button
            type="button"
            className="lk-scoped-hooks__secondary-btn"
            disabled={importAll.isPending}
            onClick={() =>
              void run(async () => {
                const result = await importAll.mutateAsync({ projectId });
                const failed = result.diagnostics.length ? ` (${result.diagnostics.length} failed)` : '';
                return uiText('hooks.dotagents.imported', { count: result.imported }) + failed;
              })
            }
          >
            {uiText('hooks.dotagents.import')}
          </button>
        </div>
      </header>

      {error ? (
        <p role="alert" className="lk-scoped-hooks__callout lk-scoped-hooks__callout--error">
          {error}
        </p>
      ) : null}
      {message ? (
        <p role="status" className="lk-scoped-hooks__callout">
          {message}
        </p>
      ) : null}

      {files.isLoading ? <p role="status">{uiText('hooks.dotagents.loading')}</p> : null}
      {!files.isLoading && rows.length === 0 ? <p className="lk-dotagents-hooks__empty">{uiText('hooks.dotagents.empty')}</p> : null}

      <ul className="lk-dotagents-hooks__files">
        {rows.map((file) => (
          <li key={file.name}>
            <button type="button" className="lk-dotagents-hooks__file" onClick={() => setSelected(selected?.name === file.name ? null : file)}>
              <span>{file.name}</span>
              <small>{file.path}</small>
            </button>
            {selected?.name === file.name ? (
              <div className="lk-dotagents-hooks__editor">
                <textarea
                  aria-label={uiText('hooks.dotagents.editor', { name: file.name })}
                  value={selected.yaml}
                  spellCheck={false}
                  onChange={(event) => setSelected({ ...selected, yaml: event.target.value })}
                />
                <button
                  type="button"
                  className="lk-scoped-hooks__save-btn"
                  disabled={write.isPending}
                  onClick={() =>
                    void run(async () => {
                      await write.mutateAsync({ projectId, name: file.name, yaml: selected.yaml, expectedYaml: file.yaml });
                      return uiText('hooks.dotagents.saved', { name: file.name });
                    })
                  }
                >
                  {uiText('hooks.dotagents.save')}
                </button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
