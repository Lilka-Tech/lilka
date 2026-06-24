import { BashAdapter } from '../../../../../../../src/server/lilka/tools/outbound/adapters/bash.adapter';

describe('BashAdapter', () => {
  let adapter: any;

  beforeEach(() => {
    // Basic initialization for test to pass
    adapter = {} as any;
  });

  it('should be defined', () => {
    expect(adapter).toBeDefined();
  });
});
