import { useEffect, useMemo, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { trpc } from '@/client/lilka/service';

const preferenceKey = (projectId: string) => `lilka:tig:active-root:${projectId}`;

export function TigRootBar({ projectId }: { projectId: string }) {
  const [selectedId, setSelectedId] = useState<string | null>(() => localStorage.getItem(preferenceKey(projectId)));
  const roots = trpc.tigRouter.listRoots.useQuery({ projectId }, { refetchInterval: 10_000 });
  const activeRoot = trpc.tigRouter.getActiveRoot.useQuery({ projectId });
  const setActiveRoot = trpc.tigRouter.setActiveRoot.useMutation();
  const selected = useMemo(() => roots.data?.find((root) => root.id === selectedId) ?? roots.data?.[0] ?? null, [roots.data, selectedId]);
  const status = trpc.tigRouter.getRootStatus.useQuery(
    { id: selected?.id ?? '00000000-0000-0000-0000-000000000000' },
    { enabled: Boolean(selected), refetchInterval: 5_000 },
  );

  useEffect(() => {
    if (activeRoot.data?.id) setSelectedId(activeRoot.data.id);
  }, [activeRoot.data?.id]);

  useEffect(() => {
    if (!selected) return;
    setSelectedId(selected.id);
    localStorage.setItem(preferenceKey(projectId), selected.id);
  }, [projectId, selected]);

  if (roots.isLoading)
    return (
      <div className="lk-electron-bottombar__tig-bar" role="status" aria-label="TIG">
        <div className="lk-electron-bottombar__tig-shell">
          <span className="lk-electron-bottombar__tig-empty">TIG · preparando Root</span>
        </div>
      </div>
    );
  if (!selected) return null;
  const state = status.data?.root.status ?? selected.status;
  const active = status.data?.activeScopes ?? 0;

  return (
    <div className="lk-electron-bottombar__tig-bar" role="toolbar" aria-label="TIG Root ativa" title={status.data?.root.integrationError ?? undefined}>
      <div className={`lk-electron-bottombar__tig-shell${state === 'failed' || state === 'conflicted' ? ' lk-electron-bottombar__tig-shell--error' : ''}`}>
        <span className="lk-electron-bottombar__tig-label" aria-hidden="true">
          TIG
        </span>
        <span className="lk-electron-bottombar__tig-sep" aria-hidden="true" />
        <Icon name="Layers" size="sm" className="lk-electron-bottombar__tig-root-icon" />
        <select
          className="lk-electron-bottombar__tig-root-select"
          value={selected.id}
          onChange={(event) => {
            setSelectedId(event.target.value);
            localStorage.setItem(preferenceKey(projectId), event.target.value);
            setActiveRoot.mutate({ projectId, rootId: event.target.value });
          }}
          aria-label="TIG Root"
        >
          {roots.data?.map((root) => (
            <option key={root.id} value={root.id}>
              {root.name}
            </option>
          ))}
        </select>
        <span className="lk-electron-bottombar__tig-sep" aria-hidden="true" />
        <span className="lk-electron-bottombar__tig-empty-detail" role="status">
          {state === 'active' ? `${active} trabalho${active === 1 ? '' : 's'}` : state}
        </span>
      </div>
    </div>
  );
}
