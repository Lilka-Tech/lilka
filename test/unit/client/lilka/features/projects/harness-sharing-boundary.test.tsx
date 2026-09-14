import { expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { HarnessSharingContent } from '@/client/lilka/features/projects/harness/sections/HarnessSharingContent';

it('distinguishes portable provider metadata from local authentication values', () => {
  const html = renderToStaticMarkup(<HarnessSharingContent />);
  expect(html).toContain('Provider and model metadata: name, endpoint and authentication requirements');
  expect(html).toContain('Provider API keys and authentication values');
  expect(html).not.toContain('Providers e API keys');
  expect(html).not.toContain('Metadados de gravações e memórias');
  expect(html.indexOf('User and project memories')).toBeGreaterThan(html.indexOf('Remains private on this computer'));
});
