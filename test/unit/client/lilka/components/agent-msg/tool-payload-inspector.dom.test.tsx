import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

it('bounds rendered output and redacts protected content', async () => {
  const window = new Window();
  Object.assign(globalThis, { window, document: window.document, navigator: window.navigator, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const { ToolPayloadInspector } = await import('@/client/lilka/components/molecules/AgentMsg/ToolPayloadInspector');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const value = JSON.stringify({ apiKey: 'sk-QA_SYNTHETIC_SECRET_1234567890', text: 'İ'.repeat(5000) + 'long output '.repeat(60000) + 'INSPECTOR_END_MARKER' });
  try {
    await act(async () => root.render(<ToolPayloadInspector label="Output" value={value} />));
    expect(container.querySelector('pre')!.textContent!.length).toBeLessThanOrEqual(8002);
    expect(container.textContent).not.toContain('INSPECTOR_END_MARKER');
    expect(container.textContent).not.toContain('sk-QA_SYNTHETIC_SECRET_1234567890');
    expect(container.querySelector('input')).toBeNull();
    expect(container.querySelector('button')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});
