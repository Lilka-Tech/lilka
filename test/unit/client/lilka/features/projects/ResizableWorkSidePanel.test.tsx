import { afterEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ResizableWorkSidePanel } from '@/client/lilka/features/projects/views/ResizableWorkSidePanel';

let root: Root | undefined;
afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  root = undefined;
});

describe('side panel resize scheduling', () => {
  it('coalesces drag events into one frame and persists the final width on release', async () => {
    const browser = new Window({ width: 1440, height: 900 });
    const frames = new Map<number, FrameRequestCallback>();
    let frameId = 0;
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: browser.localStorage });
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      HTMLElement: browser.HTMLElement,
      IS_REACT_ACT_ENVIRONMENT: true,
      requestAnimationFrame: (callback: FrameRequestCallback) => {
        frames.set(++frameId, callback);
        return frameId;
      },
      cancelAnimationFrame: (id: number) => frames.delete(id),
    });
    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () =>
      root?.render(
        <ResizableWorkSidePanel resizeAriaLabel="Resize review" storageKey="test-review-width">
          <div>Review</div>
        </ResizableWorkSidePanel>,
      ),
    );
    const panel = container.querySelector('.lk-work-side-panel') as HTMLElement;
    const separator = container.querySelector('[role="separator"]') as HTMLElement;
    await act(async () => separator.dispatchEvent(new browser.PointerEvent('pointerdown', { bubbles: true, clientX: 1000 }) as unknown as Event));
    await act(async () => {
      for (let x = 999; x >= 900; x--) document.dispatchEvent(new browser.PointerEvent('pointermove', { bubbles: true, clientX: x }) as unknown as Event);
    });
    expect(frames.size).toBe(1);
    expect(separator.getAttribute('aria-valuenow')).toBe('340');
    expect(localStorage.getItem('test-review-width')).toBe('340');
    await act(async () => {
      for (const [id, callback] of frames) {
        frames.delete(id);
        callback(16);
      }
    });
    expect(panel.style.width).toBe('440px');
    expect(document.body.style.getPropertyValue('--lk-right-sidebar-w')).toBe('440px');
    await act(async () => document.dispatchEvent(new browser.PointerEvent('pointerup', { bubbles: true, clientX: 900 }) as unknown as Event));
    expect(separator.getAttribute('aria-valuenow')).toBe('440');
    expect(localStorage.getItem('test-review-width')).toBe('440');

    // Double-clicking the separator resets back to default width (340px).
    await act(async () => separator.dispatchEvent(new browser.MouseEvent('dblclick', { bubbles: true }) as unknown as Event));
    expect(separator.getAttribute('aria-valuenow')).toBe('340');
    expect(panel.style.width).toBe('340px');
    expect(localStorage.getItem('test-review-width')).toBe('340');
  });
});
