// Minimal trpc stub for the ACP UI Playwright harness. Returns fixed data so we can validate
// exactly what the real components render (chat inline options).
const noop = async () => ({});

export const trpc = {
  useUtils: () => ({ invalidate: noop, agentRouter: { queryAgentById: { invalidate: noop } } }),
  agentRouter: { queryAgentById: { useQuery: () => ({ data: { acpOptions: {} } }) } },
};

export const trpcClient = {
  agentRouter: { updateAgent: { mutate: noop } },
};
