import { Chip } from '@/client/lilka/components/atoms/Chip';
import { t as uiText } from '@/client/lilka/i18n';

export type AcpConnectStatus = 'idle' | 'testing' | 'connected' | 'error';

export function providerConnectStatus(
  provider?: {
    lastTestStatus?: 'ok' | 'error' | null;
  } | null,
): AcpConnectStatus {
  if (!provider?.lastTestStatus) return 'idle';
  return provider.lastTestStatus === 'ok' ? 'connected' : 'error';
}

export function AcpConnectionChip({ status }: { status: AcpConnectStatus }) {
  const tone = status === 'connected' ? 'ok' : status === 'error' ? 'err' : status === 'testing' ? 'run' : 'default';
  const label =
    status === 'idle'
      ? uiText('console.not.tested.2fc65b')
      : status === 'testing'
        ? uiText('components.testing.bdfa0a')
        : status === 'connected'
          ? uiText('components.test.validated.e15b8f')
          : uiText('console.test.error.7bcafd');
  return <Chip tone={tone}>{label}</Chip>;
}
