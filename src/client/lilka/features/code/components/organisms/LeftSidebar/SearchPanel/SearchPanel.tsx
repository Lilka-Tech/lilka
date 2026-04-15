import { useEditor } from '../../../../contexts/EditorContext';
import { useProject } from '../../../../contexts/ProjectContext';
import { useProjectSearch } from '../../../../hooks/useProjectSearch';

export function SearchPanel() {
  const { projectRoot } = useProject();
  const { openFile } = useEditor();
  const { query, setQuery, results, isSearching } = useProjectSearch(projectRoot);

  const headerClass =
    'border-b border-[color:var(--outline-variant)] px-4 py-3 text-[11px] uppercase tracking-[1px] text-[color:var(--on-surface-variant)]';
  const emptyClass = 'p-4 text-center text-xs text-[color:var(--on-surface-variant)]';

  if (!projectRoot) {
    return (
      <div className="flex h-full flex-col">
        <div className={headerClass}>Search</div>
        <div className={emptyClass}>Abra um projeto para pesquisar</div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className={headerClass}>Search</div>
      <div className="px-3 py-2">
        <input
          className="w-full rounded-md border border-[color:var(--outline)] bg-[color:var(--surface-container-highest)] px-3 py-2 font-[var(--font-family-base)] text-xs text-[color:var(--on-surface)] outline-none focus:border-[color:var(--on-surface-variant)]"
          placeholder="Search in files..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="flex-1 overflow-y-auto">
        {isSearching && <div className={emptyClass}>Searching...</div>}
        {results.map((result, i) => (
          <button
            key={`${result.filePath}:${result.line}:${i}`}
            type="button"
            className="flex w-full cursor-pointer gap-1 border-none bg-transparent px-4 py-1 text-left font-[var(--font-family-base)] text-xs text-[color:var(--on-surface)] hover:bg-[color:var(--surface-container-high)]"
            onClick={() => openFile(result.filePath)}
          >
            <span className="text-[color:var(--on-surface)]">
              {result.filePath.split('/').pop()}
            </span>
            <span className="text-[color:var(--on-surface-variant)]">:{result.line}</span>
            <span className="overflow-hidden text-ellipsis whitespace-nowrap text-[color:var(--on-surface-variant)]">
              {result.content.trim()}
            </span>
          </button>
        ))}
        {!isSearching && query && results.length === 0 && (
          <div className={emptyClass}>No results found</div>
        )}
      </div>
    </div>
  );
}
