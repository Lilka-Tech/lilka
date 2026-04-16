import { describe, expect, it } from 'bun:test';

describe('QuickViewModal', () => {
  it('module exports QuickViewModal', async () => {
    const mod = await import('@/client/lilka/features/cowork/components/organisms/QuickView/QuickViewModal/QuickViewModal.js');
    expect(mod.QuickViewModal || mod.default).toBeDefined();
  });
});
