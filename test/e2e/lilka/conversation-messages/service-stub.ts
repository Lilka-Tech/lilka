const empty = { data: [], isLoading: false, isPending: false, error: null };
const stub: unknown = new Proxy(() => empty, {
  get: (_target, property) =>
    property === 'then'
      ? undefined
      : property === 'useQuery'
        ? () => empty
        : property === 'useMutation'
          ? () => ({ ...empty, mutate: () => {}, mutateAsync: async () => ({}) })
          : stub,
  apply: () => empty,
});
export const trpc = stub;
export const trpcClient = stub;
