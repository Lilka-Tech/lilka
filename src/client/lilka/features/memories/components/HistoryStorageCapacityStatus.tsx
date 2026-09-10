import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
export function HistoryStorageCapacityStatus({ bytes, maxBytes }: { bytes?: number; maxBytes: number }) {
  if (bytes === undefined || bytes <= maxBytes) return null;
  return (
    <p role="status" style={{ fontSize: 12 }}>
      {uiText('components.observed.usage.exceeds.the.limit.by.d1f933')} {(bytes - maxBytes).toLocaleString(UI_LOCALE)}{' '}
      {uiText('memories.bytes.new.server.writes.attempt.to.free.old.sources.713f3d')}
    </p>
  );
}
