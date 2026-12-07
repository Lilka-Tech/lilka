import { t as uiText } from '@/client/lilka/i18n';
import { Text } from '@/client/lilka/components/ui/text';
export function HistoryCaptureDeliveryStatus({ failed }: { failed: boolean }) {
  return failed ? (
    <Text as="p" role="status" size={12}>
      {uiText('memories.could.not.record.or.deliver.capture.status.saved.diagnostics.a5e8f7')}
    </Text>
  ) : null;
}
