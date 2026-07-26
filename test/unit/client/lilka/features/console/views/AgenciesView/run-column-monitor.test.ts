import { describe, expect, it } from 'bun:test';

/**
 * RunColumn monitor mode hides operational controls and content previews.
 * These flags mirror the ExecutionCard logic in RunColumn.tsx.
 */
function monitorCardCapabilities(variant: 'full' | 'monitor', status: 'running' | 'done' | 'error' | 'skipped') {
  const isMonitor = variant === 'monitor';
  return {
    showRetry: !isMonitor && (status === 'error' || status === 'skipped'),
    showCancel: !isMonitor && status === 'running',
    showPreview: !isMonitor,
    showValidation: !isMonitor,
  };
}

describe('RunColumn monitor variant', () => {
  it('hides retry, cancel, preview, and validation in monitor mode', () => {
    expect(monitorCardCapabilities('monitor', 'running')).toEqual({
      showRetry: false,
      showCancel: false,
      showPreview: false,
      showValidation: false,
    });
    expect(monitorCardCapabilities('monitor', 'error')).toEqual({
      showRetry: false,
      showCancel: false,
      showPreview: false,
      showValidation: false,
    });
  });

  it('keeps full controls in default mode', () => {
    expect(monitorCardCapabilities('full', 'running')).toEqual({
      showRetry: false,
      showCancel: true,
      showPreview: true,
      showValidation: true,
    });
    expect(monitorCardCapabilities('full', 'error')).toEqual({
      showRetry: true,
      showCancel: false,
      showPreview: true,
      showValidation: true,
    });
  });
});
