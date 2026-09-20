import { expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { HistoryCaptureDeliveryStatus } from '@/client/lilka/features/memories/components/HistoryCaptureDeliveryStatus';

it('reports diagnostic failure without claiming capture stopped or evidence was delivered', () => {
  expect(renderToStaticMarkup(<HistoryCaptureDeliveryStatus failed={false} />)).toBe('');
  const result = renderToStaticMarkup(<HistoryCaptureDeliveryStatus failed />);
  expect(result).toContain('role="status"');
  expect(result).toContain('Saved diagnostics will be resent when possible');
  expect(result).toContain('does not confirm capture interruption or evidence delivery');
});
