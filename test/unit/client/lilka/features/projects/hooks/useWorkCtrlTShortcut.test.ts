import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { resolveWorkSurfaceFromFocus } from '@/client/lilka/features/projects/hooks/useWorkCtrlTShortcut';

describe('resolveWorkSurfaceFromFocus', () => {
  let browser: Window;

  beforeEach(() => {
    browser = new Window();
    globalThis.document = browser.document as unknown as Document;
    globalThis.HTMLElement = browser.HTMLElement as unknown as typeof HTMLElement;
    globalThis.Element = browser.Element as unknown as typeof Element;
  });

  afterEach(() => {
    browser.close();
  });

  it('returns the nearest work surface ancestor of the active element', () => {
    const root = document.createElement('div');
    const files = document.createElement('div');
    files.setAttribute('data-work-surface', 'files');
    const input = document.createElement('input');
    files.appendChild(input);
    root.appendChild(files);
    document.body.appendChild(root);

    input.focus();
    expect(resolveWorkSurfaceFromFocus()).toBe('files');
  });
});
