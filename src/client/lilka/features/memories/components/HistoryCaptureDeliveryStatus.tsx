import { t as uiText } from '@/client/lilka/i18n';
export function HistoryCaptureDeliveryStatus({ failed }: { failed: boolean }) {
  return failed ? (
    <p role="status" style={{ fontSize: 12 }}>
      {uiText('memories.could.not.record.or.deliver.capture.status.saved.diagnostics.a5e8f7')}
    </p>
  ) : null;
}
