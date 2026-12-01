import { afterAll, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

const browser = new Window();
const keys = ['window', 'document', 'navigator', 'IS_REACT_ACT_ENVIRONMENT'] as const;
const originals = new Map(keys.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
Object.assign(globalThis, { window: browser, document: browser.document, navigator: browser.navigator, IS_REACT_ACT_ENVIRONMENT: true });
const { createRoot } = await import('react-dom/client');
const { ProjectForm } = await import('@/client/lilka/components/molecules/ProjectForm/ProjectForm');
afterAll(() => {
  for (const key of keys) {
    const descriptor = originals.get(key);
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  browser.happyDOM.abort();
});
it('keeps asynchronous folder rejection visible and associated, then clears it on successful retry', async () => {
  const container = browser.document.createElement('div');
  browser.document.body.appendChild(container);
  const root = createRoot(container);
  let fail = true;
  let submissions = 0;
  try {
    await act(async () =>
      root.render(
        <ProjectForm
          initialValues={{ name: 'QA', localFolderPath: '/tmp/qa' }}
          onCancel={() => {}}
          onSubmit={async () => {
            submissions++;
            if (fail) throw new Error('Choose the repository root.');
          }}
        />,
      ),
    );
    const form = container.querySelector('form')!;
    await act(async () => {
      form.dispatchEvent(new browser.Event('submit', { bubbles: true, cancelable: true }));
    });
    const alert = container.querySelector('[role="alert"]')!;
    expect(alert.textContent).toBe('Choose the repository root.');
    const folder = container.querySelector('input[aria-invalid="true"]')!;
    expect(folder.getAttribute('aria-describedby')).toBe(alert.id);
    fail = false;
    await act(async () => {
      form.dispatchEvent(new browser.Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(submissions).toBe(2);
    expect(container.querySelector('[role="alert"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
