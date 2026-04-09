import { useCallback } from 'react';
import { useDebouncedCallback } from '@/client/lilka/hooks';
import { useEditor } from '../../../../contexts/EditorContext';
import { useProject } from '../../../../contexts/ProjectContext';
import { useProjectSearch } from '../../../../hooks/useProjectSearch';
import './SearchPanel.css';

export function SearchPanel() {
  const { projectRoot } = useProject();
  const { openFile } = useEditor();
  const { query, setQuery, results, isSearching, search } = useProjectSearch(projectRoot);

  const debouncedSearch = useDebouncedCallback((q: string) => search(q), 300);

  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const value = e.target.value;
      setQuery(value);
      debouncedSearch(value);
    },
    [setQuery, debouncedSearch],
  );

  return (
    <div className="search-panel">
      <div className="search-panel__header">Search</div>
      <div className="search-panel__input-wrapper">
        <input
          className="search-panel__input"
          placeholder="Search in files..."
          value={query}
          onChange={handleInputChange}
        />
      </div>
      <div className="search-panel__results">
        {isSearching && <div className="search-panel__loading">Searching...</div>}
        {results.map((result, i) => (
          <button
            key={`${result.filePath}:${result.line}:${i}`}
            type="button"
            className="search-panel__result"
            onClick={() => openFile(result.filePath)}
          >
            <span className="search-panel__result-file">{result.filePath.split('/').pop()}</span>
            <span className="search-panel__result-line">:{result.line}</span>
            <span className="search-panel__result-content">{result.content.trim()}</span>
          </button>
        ))}
        {!isSearching && query && results.length === 0 && (
          <div className="search-panel__empty">No results found</div>
        )}
      </div>
    </div>
  );
}
