import { useMemo, useState } from 'react';

interface UseFilteredListOptions<T> {
  items: T[] | undefined;
  searchFields: (keyof T)[];
  sortField?: keyof T;
}

export function useFilteredList<T>(options: UseFilteredListOptions<T>) {
  const { items, searchFields, sortField } = options;
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    if (!items) return [];
    const field = sortField ?? searchFields[0];
    const sorted = [...items].sort((a, b) =>
      String(a[field]).localeCompare(String(b[field])),
    );
    if (!search.trim()) return sorted;
    const q = search.toLowerCase();
    return sorted.filter((item) =>
      searchFields.some((f) => String(item[f]).toLowerCase().includes(q)),
    );
  }, [items, search, searchFields, sortField]);

  return { filtered, search, setSearch };
}
