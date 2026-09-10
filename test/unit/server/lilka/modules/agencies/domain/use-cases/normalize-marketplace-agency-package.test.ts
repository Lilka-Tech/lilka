import { describe, expect, it } from 'bun:test';
import { normalizeMarketplaceAgencyPackage } from '@/server/lilka/agencies/domain/use-cases/normalize-marketplace-agency-package';

const fixture = () => ({
  manifestVersion: '1.0',
  type: 'agency',
  agency: {
    name: 'Content Pipeline',
    steps: [
      { name: 'Deliver', order: 1, agentRef: 'Assistant' },
      { name: 'Research', order: 0, agentRef: 'Assistant' },
    ],
  },
  agents: [{ name: 'Assistant', systemPrompt: 'Original prompt' }],
});
describe('published linear agency migration', () => {
  it('creates explicit edges without changing input, agents or prompts', () => {
    const input = fixture(),
      before = structuredClone(input);
    const result = normalizeMarketplaceAgencyPackage(input);
    expect(result.migration).toContain('converted');
    expect(result.packageJson.agency).toEqual({
      name: 'Content Pipeline',
      entryStepRef: 'Research',
      steps: [
        { name: 'Research', agentRef: 'Assistant', nextStepRefs: ['Deliver'] },
        { name: 'Deliver', agentRef: 'Assistant', nextStepRefs: [] },
      ],
    });
    expect(result.packageJson.agents).toEqual(input.agents);
    expect(input).toEqual(before);
    expect(normalizeMarketplaceAgencyPackage(result.packageJson)).toEqual({ packageJson: result.packageJson });
  });
  it.each([
    { order: 0 },
    { order: -1 },
    { order: 0.5 },
    { order: '1' },
    { nextStepRefs: [] },
    { parentRef: 'Research' },
    { returnToStepRef: 'Research' },
    { parallelChildren: [{ name: 'Child' }] },
    { stepKind: 'final' },
    { name: 'Research' },
  ])('rejects ambiguous legacy step %j', (patch) => {
    const input = fixture();
    Object.assign(input.agency.steps[0], patch);
    expect(() => normalizeMarketplaceAgencyPackage(input)).toThrow('Ambiguous legacy package');
  });
  it('does not infer migration for an unknown manifest', () => {
    const input = { ...fixture(), manifestVersion: '2.0' };
    expect(normalizeMarketplaceAgencyPackage(input)).toEqual({ packageJson: input });
  });
});
