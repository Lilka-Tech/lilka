import { useCallback, useState } from 'react';

export interface SearchResult {
  filePath: string;
  line: number;
  content: string;
}

export function useProjectSearch(projectRoot: string) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  const search = useCallback(
    async (searchQuery: string) => {
      if (!searchQuery.trim() || !projectRoot) return;
      setIsSearching(true);
      try {
        const response = await fetch(
          `/trpc/filesystemRouter.searchFiles?input=${encodeURIComponent(JSON.stringify({ path: projectRoot, query: searchQuery }))}`,
        );
        const data = await response.json();
        setResults(data?.result?.data ?? []);
      } catch {
        setResults([]);
      } finally {
        setIsSearching(false);
      }
    },
    [projectRoot],
  );

  return { query, setQuery, results, isSearching, search };
}
