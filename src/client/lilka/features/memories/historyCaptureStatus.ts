import { t as uiText } from '@/client/lilka/i18n';

const labels: Record<string, string> = {
  disabled: uiText('components.off.164bf4'),
  capturing: uiText('components.capturing.9543fe'),
  paused: uiText('components.paused.144ffd'),
  waiting: uiText('memories.waiting.for.the.next.check.7e5f7c'),
  'permission-required': uiText('memories.waiting.for.system.permission.aed003'),
  unavailable: uiText('memories.currently.unavailable.608ede'),
  error: uiText('memories.capture.or.delivery.error.3c568d'),
};

export function historyCaptureStatusLabel(state: string | null | undefined): string {
  if (!state) return uiText('memories.waiting.for.device.information.155688');
  return Object.hasOwn(labels, state) ? labels[state]! : uiText('memories.unrecognized.capture.state.8ff247');
}
