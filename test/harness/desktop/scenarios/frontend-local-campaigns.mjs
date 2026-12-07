import { verifyHistoryCampaign } from './history-ui.mjs';
import { verifyReplayIntralot } from './replay-intralot.mjs';
import { verifyTeamPairedCancel } from './team-paired-cancel.mjs';
/** Registry grows only when a complete public product driver is landed. An
 * unimplemented name fails; it cannot turn pending acceptance into success. */
export async function verifyLocalFrontendCampaign(context, registerFixture, { campaign, ...options }) {
  if (campaign === 'optimistic-acp-feedback') {
    const { verifyOptimisticAcpFeedback } = await import('./optimistic-acp-feedback.mjs');
    return verifyOptimisticAcpFeedback(context, registerFixture);
  }
  if (campaign === 'markdown-fragmented') {
    const { verifyFragmentedMarkdown } = await import('./markdown-fragmented.mjs');
    return verifyFragmentedMarkdown(context, registerFixture);
  }
  if (campaign === 'catalog-scope') {
    const { verifyCatalogScope } = await import('./catalog-scope.mjs');
    return verifyCatalogScope(context, registerFixture, options);
  }
  if (campaign === 'native-session-download') {
    const { verifyNativeSessionDownload } = await import('./native-session-download.mjs');
    return verifyNativeSessionDownload(context, registerFixture, options);
  }
  if (campaign === 'inline-child-restart') {
    const { verifyInlineChildRestart } = await import('./inline-child-restart.mjs');
    return verifyInlineChildRestart(context, registerFixture);
  }
  if (campaign === 'storage-physical-full') {
    const { verifyStoragePhysicalFull } = await import('./storage-physical-full.mjs');
    return verifyStoragePhysicalFull(context, registerFixture, options);
  }
  if (campaign === 'storage-pressure') {
    const { verifyStoragePressure } = await import('./storage-pressure.mjs');
    return verifyStoragePressure(context, registerFixture, options);
  }
  if (campaign === 'delegation-grants') {
    const { verifyDelegationGrants } = await import('./delegation-grants.mjs');
    return verifyDelegationGrants(context, registerFixture, options);
  }
  if (campaign === 'dual-task-observers') {
    const { verifyDualTaskObservers } = await import('./dual-task-observers.mjs');
    return verifyDualTaskObservers(context, registerFixture, options);
  }
  if (campaign === 'workflow-branch') {
    const { verifyWorkflowBranches } = await import('./workflow-branches.mjs');
    return verifyWorkflowBranches(context, registerFixture);
  }
  if (campaign === 'watcher-ui') {
    const { verifyWatcherUi } = await import('./watcher-ui.mjs');
    return verifyWatcherUi(context, options);
  }
  if (campaign === 'long-mixed-details') {
    const { verifyLongMixedDetails } = await import('./long-mixed-details.mjs');
    return verifyLongMixedDetails(context, registerFixture);
  }
  if (/^history(100|1000|10000)$/.test(campaign)) return verifyHistoryCampaign(context, registerFixture, Number(campaign.slice(7)));
  if (campaign === 'paired-cancel') return verifyTeamPairedCancel(context, registerFixture, options);
  if (campaign === 'replay-intralot') return verifyReplayIntralot(context, registerFixture);
  throw Error(`LOCAL_FRONTEND_CAMPAIGN_NOT_IMPLEMENTED:${campaign}`);
}
