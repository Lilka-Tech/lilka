import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ConvItem } from '@/client/lilka/components/molecules/ConvItem';

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    SVGElement: browser.SVGElement,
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

describe('ConvItem worktree indicator', () => {
  it('renders a worktree icon and tooltip when a managed branch is present', async () => {
    await act(async () => root.render(<ConvItem id="c1" title="Corrigir bug" kind="agent" worktreeBranch="minha-feature" />));

    const button = container.querySelector('button');
    expect(button?.getAttribute('title')).toContain('minha-feature');
    expect(button?.getAttribute('aria-label')).toContain('worktree: minha-feature');
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('does not render a worktree icon for a normal conversation', async () => {
    await act(async () => root.render(<ConvItem id="c2" title="Conversa normal" kind="agent" />));

    const button = container.querySelector('button');
    expect(button?.getAttribute('title')).toBe('Conversa normal');
    expect(button?.getAttribute('aria-label')).not.toContain('worktree');
    expect(container.querySelector('svg')).toBeNull();
  });
});
