// Minimal trpc stub for the ACP UI Playwright harness. Returns fixed data so we can validate
// exactly what the real components render (chat inline options + registry-only accounts list).
const noop = async () => ({});

const registryBindings = [
  { registryId: 'opencode', providerId: 'prov-opencode', name: 'OpenCode' },
  { registryId: 'cursor', providerId: 'prov-cursor', name: 'Cursor' },
];
const acpProviders = [
  { id: 'prov-opencode', name: 'OpenCode', registryId: 'opencode' },
  { id: 'prov-cursor', name: 'Cursor', registryId: 'cursor' },
];
const registryCatalog = {
  agents: [
    { id: 'opencode', name: 'OpenCode' },
    { id: 'cursor', name: 'Cursor' },
  ],
};

export const trpc = {
  useUtils: () => ({ invalidate: noop, agentRouter: { queryAgentById: { invalidate: noop } } }),
  agentRouter: { queryAgentById: { useQuery: () => ({ data: { acpOptions: {} } }) } },
  acpRouter: {
    queryRegistryBindings: { useQuery: () => ({ data: registryBindings }) },
    queryAcpProviders: { useQuery: () => ({ data: acpProviders }) },
    queryAcpRegistry: { useQuery: () => ({ data: registryCatalog }) },
    setRegistryBinding: { useMutation: () => ({ mutate: () => {}, isPending: false }) },
  },
};

export const trpcClient = {
  agentRouter: { updateAgent: { mutate: noop } },
};
