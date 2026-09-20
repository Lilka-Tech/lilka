import { expect, it } from 'bun:test';
import { historyCaptureStatusLabel } from '@/client/lilka/features/memories/historyCaptureStatus';

it('distinguishes inactive, missing, unknown and failed capture status', () => {
  expect(historyCaptureStatusLabel('capturing')).toBe('Capturing');
  expect(historyCaptureStatusLabel('disabled')).toBe('Off');
  expect(historyCaptureStatusLabel('permission-required')).toBe('Waiting for system permission');
  expect(historyCaptureStatusLabel(null)).toBe('Waiting for device information');
  expect(historyCaptureStatusLabel('error')).toBe('Capture or delivery error');
  expect(historyCaptureStatusLabel('unknown-native-state')).toBe('Unrecognized capture state');
  expect(historyCaptureStatusLabel('constructor')).toBe('Unrecognized capture state');
});
