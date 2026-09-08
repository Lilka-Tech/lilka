import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { IconThemeRenameForm } from '@/client/lilka/features/console/views/AppearanceView/AppearanceView';

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    HTMLInputElement: browser.HTMLInputElement,
    Node: browser.Node,
    Event: browser.Event,
    MouseEvent: browser.MouseEvent,
    navigator: browser.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('Custom icon package rename form', () => {
  it('submits a trimmed name and offers a separately labeled cancel action', async () => {
    const saved: string[] = [];
    let cancelled = 0;
    await act(async () =>
      root.render(
        <IconThemeRenameForm
          initialName="  Custom icons  "
          busy={false}
          errorMessage={null}
          onSave={(name) => saved.push(name)}
          onCancel={() => {
            cancelled++;
          }}
        />,
      ),
    );
    expect(container.querySelector('label')?.textContent).toContain('Novo nome do pacote de ícones');
    expect(container.querySelector('input')?.maxLength).toBe(120);
    await act(async () => container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
    expect(saved).toEqual(['Custom icons']);
    await act(async () => container.querySelector<HTMLButtonElement>('button[type="button"]')!.click());
    expect(cancelled).toBe(1);
    expect(saved).toHaveLength(1);
  });

  it('prevents whitespace-only submission', async () => {
    let writes = 0;
    await act(async () =>
      root.render(
        <IconThemeRenameForm
          initialName="   "
          busy={false}
          errorMessage={null}
          onSave={() => {
            writes++;
          }}
          onCancel={() => undefined}
        />,
      ),
    );
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
    await act(async () => container.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(writes).toBe(0);
  });

  it('preserves the draft and reports failure while pending state prevents another action', async () => {
    let writes = 0;
    let cancelled = 0;
    await act(async () =>
      root.render(
        <IconThemeRenameForm
          initialName="Retry icons"
          busy={true}
          errorMessage="Nome já utilizado"
          onSave={() => {
            writes++;
          }}
          onCancel={() => {
            cancelled++;
          }}
        />,
      ),
    );
    expect(container.querySelector<HTMLInputElement>('input')?.value).toBe('Retry icons');
    expect(container.querySelector<HTMLInputElement>('input')?.disabled).toBe(true);
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('Nome já utilizado');
    for (const button of container.querySelectorAll<HTMLButtonElement>('button')) expect(button.disabled).toBe(true);
    await act(async () => container.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(writes).toBe(0);
    expect(cancelled).toBe(0);
  });
});
