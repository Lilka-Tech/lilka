import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

it('bounds rendered output while searching, copying and downloading the complete protected content', async () => {
  const window = new Window();
  Object.assign(globalThis, { window, document: window.document, navigator: window.navigator, IS_REACT_ACT_ENVIRONMENT: true });
  let copied = '';
  let downloaded: Blob | undefined;
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: async (value: string) => {
        copied = value;
      },
    },
  });
  const createUrl = URL.createObjectURL;
  const revokeUrl = URL.revokeObjectURL;
  URL.createObjectURL = (blob) => {
    downloaded = blob as Blob;
    return 'blob:owned-test';
  };
  URL.revokeObjectURL = () => {};
  window.HTMLAnchorElement.prototype.click = () => {};
  const { createRoot } = await import('react-dom/client');
  const { ToolPayloadInspector } = await import('@/client/lilka/components/molecules/AgentMsg/ToolPayloadInspector');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const value = JSON.stringify({ apiKey: 'sk-QA_SYNTHETIC_SECRET_1234567890', text: 'İ'.repeat(5000) + 'long output '.repeat(60000) + 'INSPECTOR_END_MARKER' });
  const button = (text: string) => [...container.querySelectorAll('button')].find((element) => element.textContent === text)!;
  try {
    await act(async () => root.render(<ToolPayloadInspector label="Output" value={value} />));
    expect(container.querySelector('pre')!.textContent!.length).toBeLessThanOrEqual(4000);
    expect(container.textContent).not.toContain('INSPECTOR_END_MARKER');
    expect(container.textContent).not.toContain('sk-QA_SYNTHETIC_SECRET_1234567890');
    const input = container.querySelector('input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(input, 'INSPECTOR_END_MARKER');
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    expect(container.querySelector('pre')!.textContent).toContain('INSPECTOR_END_MARKER');
    expect(container.querySelector('pre')!.textContent!.length).toBeLessThanOrEqual(4000);
    await act(async () => button('Copy output').click());
    expect(copied).toContain('INSPECTOR_END_MARKER');
    expect(copied).not.toContain('sk-QA_SYNTHETIC_SECRET_1234567890');
    expect(copied.length).toBeGreaterThan(700000);
    await act(async () => button('Download output available').click());
    expect(await downloaded!.text()).toBe(copied);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
    URL.createObjectURL = createUrl;
    URL.revokeObjectURL = revokeUrl;
  }
});
