/** Explicit local-fixture campaigns; each keeps its own evidence and scope. */
export const LOCAL_ACP_CAMPAIGNS = Object.freeze(['acp-lifecycle', 'acp-policy', 'acp-native-pressure']);
export const LOCAL_FRONTEND_CAMPAIGNS = Object.freeze([
  'optimistic-acp-feedback',
  'native-session-download',
  'storage-pressure',
  'storage-physical-full',
  'paired-cancel',
  'inline-child-restart',
  'replay-intralot',
  'history100',
  'history1000',
  'history10000',
  'long-mixed-details',
  'dual-task-observers',
  'workflow-branch',
  'delegation-grants',
  'watcher-ui',
  'markdown-fragmented',
  'catalog-scope',
]);
export const LOCAL_CAMPAIGNS = Object.freeze([
  ...LOCAL_ACP_CAMPAIGNS,
  ...LOCAL_FRONTEND_CAMPAIGNS,
  'team-boundaries',
  'memory-lifecycle',
  'replay-ui-boundaries',
]);
export async function runLocalCampaign(
  context,
  registerFixture,
  options,
  {
    loadAcp = () => import('./acp-local-campaigns.mjs'),
    loadFrontend = () => import('./frontend-local-campaigns.mjs'),
    loadTeams = () => import('./team-boundaries.mjs'),
    loadMemory = () => import('./memory-lifecycle.mjs'),
    loadUiReplay = () => import('./replay-ui-boundaries.mjs'),
  } = {},
) {
  if (!LOCAL_CAMPAIGNS.includes(options.campaign)) throw new Error('LOCAL_CAMPAIGN_UNKNOWN');
  const acp = LOCAL_ACP_CAMPAIGNS.includes(options.campaign);
  const teams = options.campaign === 'team-boundaries';
  const memory = options.campaign === 'memory-lifecycle';
  const uiReplay = options.campaign === 'replay-ui-boundaries';
  const module = await (memory ? loadMemory() : uiReplay ? loadUiReplay() : teams ? loadTeams() : acp ? loadAcp() : loadFrontend());
  const run = memory
    ? module.verifyMemoryLifecycle
    : uiReplay
      ? module.verifyReplayUiBoundaries
      : teams
        ? module.verifyTeamBoundaries
        : acp
          ? module.verifyLocalAcpCampaign
          : module.verifyLocalFrontendCampaign;
  if (typeof run !== 'function') throw new Error('LOCAL_CAMPAIGN_ENTRY_REQUIRED');
  const result = await run(context, registerFixture, options);
  if (result?.status !== 'passed' || result.pendingVariants?.length || result.unavailableVariants?.length)
    throw new Error(`LOCAL_CAMPAIGN_NOT_COMPLETE:${options.campaign}:${result?.status ?? 'missing'}`);
  return result;
}
