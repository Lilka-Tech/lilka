import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { KnowledgeLabCreateDialog } from '@/client/lilka/features/console/views/KnowledgeLabsView/KnowledgeLabCreateDialog';

let root: Root;
let container: HTMLDivElement;

describe('KnowledgeLabCreateDialog', () => {
  beforeEach(() => {
    const browser = new Window();
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      HTMLElement: browser.HTMLElement,
      HTMLInputElement: browser.HTMLInputElement,
      HTMLTextAreaElement: browser.HTMLTextAreaElement,
      Node: browser.Node,
      Event: browser.Event,
      MouseEvent: browser.MouseEvent,
      navigator: browser.navigator,
      requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
      cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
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

  it('shows a recoverable API error and blocks duplicate submit while pending', async () => {
    await act(async () => root.render(<KnowledgeLabCreateDialog onClose={() => undefined} onCreate={() => undefined} isPending error="Nome já existe" />));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Nome já existe');
    expect([...container.querySelectorAll('button')].every((button) => button.disabled)).toBe(true);
    expect(container.textContent).toContain('Creating…');
    expect(container.querySelector('input')?.getAttribute('aria-required')).toBe('true');
    expect(container.querySelector('#knowledge-lab-create-name-help')?.textContent).toContain('cannot contain only spaces');
  });
});
