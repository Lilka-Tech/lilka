import { useEffect, useState } from 'react';
import { trpc } from '@/client/lilka/service';

export interface SearchResult {
  filePath: string;
  line: number;
  content: string;
}

export function useProjectSearch(projectRoot: string) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  // Debounce search query
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const { data: results = [], isLoading: isSearching } = trpc.filesystemRouter.searchFiles.useQuery(
    { path: projectRoot, query: debouncedQuery },
    { enabled: !!projectRoot && debouncedQuery.length >= 1 },
  );

  return { query, setQuery, results, isSearching };
}
