import { t } from '@/client/lilka/i18n';

export type MemoryTreeRecord = { path: string; title: string };
type Branch = { files: MemoryTreeRecord[]; folders: Map<string, Branch> };
function branch(): Branch {
  return { files: [], folders: new Map() };
}
export function buildMemoryTree(records: MemoryTreeRecord[]): Branch {
  const root = branch();
  for (const record of records.filter((item) => item.path !== 'memory.md').sort((a, b) => a.path.localeCompare(b.path))) {
    const parts = record.path.split('/');
    let node = root;
    for (const part of parts.slice(0, -1)) {
      const child = node.folders.get(part) ?? branch();
      node.folders.set(part, child);
      node = child;
    }
    node.files.push(record);
  }
  return root;
}
export function MemoryTree({ records, selectedPath, onSelect }: { records: MemoryTreeRecord[]; selectedPath: string; onSelect: (path: string) => void }) {
  const render = (node: Branch) => (
    <>
      {[...node.folders].map(([name, child]) => (
        <details key={name} open>
          <summary>{name}</summary>
          <div style={{ paddingLeft: 12 }}>{render(child)}</div>
        </details>
      ))}
      {node.files.map((item) => (
        <button
          type="button"
          className="lk-control-compact"
          key={item.path}
          aria-pressed={selectedPath === item.path}
          onClick={() => onSelect(item.path)}
          style={{ display: 'block', width: '100%', textAlign: 'left', margin: '4px 0' }}
        >
          {item.title || item.path.split('/').at(-1)}
        </button>
      ))}
    </>
  );
  return (
    <nav aria-label={t('memory.native.navigation')}>
      <button
        type="button"
        className="lk-control-compact"
        aria-pressed={selectedPath === 'memory.md'}
        onClick={() => onSelect('memory.md')}
        style={{ width: '100%', textAlign: 'left', marginBottom: 12 }}
      >
        {t('memory.native.principal')}
      </button>
      {render(buildMemoryTree(records))}
    </nav>
  );
}
