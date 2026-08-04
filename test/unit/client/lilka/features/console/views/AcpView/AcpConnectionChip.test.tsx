import { describe, expect, it } from 'bun:test';
import { providerConnectStatus } from '@/client/lilka/features/console/views/AcpView/AcpConnectionChip';

describe('providerConnectStatus', () => {
  it('maps provider lastTestStatus to connection status', () => {
    expect(providerConnectStatus(null)).toBe('idle');
    expect(providerConnectStatus({ lastTestStatus: null })).toBe('idle');
    expect(providerConnectStatus({ lastTestStatus: 'ok' })).toBe('connected');
    expect(providerConnectStatus({ lastTestStatus: 'error' })).toBe('error');
  });
});
