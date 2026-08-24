import { describe, expect, it } from 'bun:test';
import { isScopeIntegrated } from '@/client/lilka/features/code/utils/scopeIntegration';

describe('scopeIntegration', () => {
  it('mirrors server integration semantics on the client', () => {
    expect(isScopeIntegrated({ status: 'integrated' })).toBe(true);
    expect(isScopeIntegrated({ status: 'quiescent', integratedAt: '2026-08-24T12:00:00.000Z' })).toBe(true);
    expect(isScopeIntegrated({ status: 'active', readOnly: true })).toBe(true);
    expect(isScopeIntegrated({ status: 'active' })).toBe(false);
  });
});
