import { expect, test } from 'bun:test';
import { parseQualitySmokeArguments } from '../runner/quality-smoke-cli.mjs';
import { LOCAL_CAMPAIGNS, runLocalCampaign } from './local-campaigns.mjs';

test('local fixture campaigns are explicit, dedicated and reject ambiguity before app launch', () => {
  for (const campaign of LOCAL_CAMPAIGNS) {
    const args = ['/fixture/Lilka.app', '/fixture/receipt.json', '--outer-seatbelt-only', `--local-campaign=${campaign}`];
    expect(parseQualitySmokeArguments(args).modes).toContain(`--local-campaign=${campaign}`);
    expect(() => parseQualitySmokeArguments([...args, '--router'])).toThrow('dedicated');
    expect(() => parseQualitySmokeArguments([...args, '--local-campaign=paired-cancel'])).toThrow();
  }
  for (const value of ['', 'missing', '../file', 'acp-policy '])
    expect(() => parseQualitySmokeArguments(['app', 'receipt', `--local-campaign=${value}`])).toThrow();
  expect(() => parseQualitySmokeArguments(['app', 'receipt', '--local-campaign=acp-policy'])).toThrow('outer-seatbelt-only');
});
test('registry dispatches only declared family and refuses partial/unavailable success', async () => {
  let family = '',
    received: any;
  const entry = async (_context: any, _register: any, options: any) => {
    received = options;
    return { status: 'passed', campaign: options.campaign };
  };
  const dependencies = {
    loadAcp: async () => {
      family = 'acp';
      return { verifyLocalAcpCampaign: entry };
    },
    loadFrontend: async () => {
      family = 'frontend';
      return { verifyLocalFrontendCampaign: entry };
    },
  };
  await runLocalCampaign({}, () => {}, { campaign: 'paired-cancel', spawnOwned: 'fixture-owner' }, dependencies);
  expect(family).toBe('frontend');
  expect(received.spawnOwned).toBe('fixture-owner');
  await runLocalCampaign({}, () => {}, { campaign: 'acp-policy' }, dependencies);
  expect(family).toBe('acp');
  for (const result of [
    { status: 'running' },
    { status: 'unavailable' },
    { status: 'passed', pendingVariants: ['missing'] },
    { status: 'passed', unavailableVariants: ['not-run'] },
    undefined,
  ]) {
    await expect(
      runLocalCampaign({}, () => {}, { campaign: 'acp-policy' }, { loadAcp: async () => ({ verifyLocalAcpCampaign: async () => result }) }),
    ).rejects.toThrow('LOCAL_CAMPAIGN_NOT_COMPLETE');
  }
  await expect(runLocalCampaign({}, () => {}, { campaign: 'outside' }, dependencies)).rejects.toThrow('UNKNOWN');
  await expect(runLocalCampaign({}, () => {}, { campaign: 'acp-policy' }, { loadAcp: async () => ({}) })).rejects.toThrow('ENTRY_REQUIRED');
});

test('startup-large is an explicit unambiguous startup profile before app launch', () => {
  expect(parseQualitySmokeArguments(['app', 'receipt', '--startup-large']).modes).toContain('--startup-large');
  for (const other of ['--startup-small', '--startup-representative'])
    expect(() => parseQualitySmokeArguments(['app', 'receipt', '--startup-large', other])).toThrow('ambiguous');
});
