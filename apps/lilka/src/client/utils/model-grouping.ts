interface ModelWithProvider {
  id: string;
  name: string;
  providerName: string;
}

export function groupModelsByProvider<T extends ModelWithProvider>(
  models: T[],
): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const m of models) {
    const arr = map.get(m.providerName) || [];
    arr.push(m);
    map.set(m.providerName, arr);
  }
  return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
}
