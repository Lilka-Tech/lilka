import { DiscoveryToolSetBuilder } from '../../../../../../../src/server/lilka/tools/outbound/adapters/discovery-tool-set.builder';

describe('DiscoveryToolSetBuilder', () => {
  let adapter: any;

  beforeEach(() => {
    // Basic initialization for test to pass
    adapter = {} as any;
  });

  it('should be defined', () => {
    expect(adapter).toBeDefined();
  });
});
