import { Chip } from '@/client/lilka/components/atoms/Chip';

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
  const label = status === 'idle' ? 'não testado' : status === 'testing' ? 'testando' : status === 'connected' ? 'teste validado' : 'erro no teste';
  return <Chip tone={tone}>{label}</Chip>;
}
