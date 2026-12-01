const owners = new Map<string, number>();
/** Disabled mounted React Query observers otherwise retain their previous page. */
export function retainPresentationQuery(key: string, clear: () => void): () => void {
  owners.set(key, (owners.get(key) ?? 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const remaining = (owners.get(key) ?? 1) - 1;
    if (remaining) owners.set(key, remaining);
    else {
      owners.delete(key);
      queueMicrotask(() => {
        if (!owners.has(key)) clear();
      });
    }
  };
}
