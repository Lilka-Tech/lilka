import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act, createElement, lazy, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { RetainedLazySurface } from '@/client/lilka/components/molecules/RetainedLazySurface';

const browser = new Window();
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
});
test('first visible use loads once and hiding retains dirty editor state and owner', async () => {
  let loads = 0;
  let mounts = 0;
  let unmounts = 0;
  const Editor = lazy(async () => {
    loads++;
    return {
      default: function Editor() {
        const [value, setValue] = useState('original');
        useEffect(() => {
          mounts++;
          return () => {
            unmounts++;
          };
        }, []);
        return createElement(
          'div',
          null,
          createElement('textarea', { value, readOnly: true }),
          createElement('button', { type: 'button', onClick: () => setValue('unsaved') }, 'edit'),
        );
      },
    };
  });
  const host = document.createElement('div');
  const root = createRoot(host);
  const view = (active: boolean) => createElement(RetainedLazySurface, { active }, createElement(Suspense, { fallback: null }, createElement(Editor)));
  try {
    await act(() => root.render(view(false)));
    expect(loads).toBe(0);
    expect(mounts).toBe(0);
    await act(async () => {
      root.render(view(true));
      await Promise.resolve();
    });
    expect(loads).toBe(1);
    const input = host.querySelector('textarea')!;
    await act(() => host.querySelector('button')!.click());
    await act(() => root.render(view(false)));
    expect(unmounts).toBe(0);
    await act(() => root.render(view(true)));
    expect(host.querySelector('textarea')).toBe(input);
    expect(mounts).toBe(1);
    expect(loads).toBe(1);
    expect(input.value).toBe('unsaved');
  } finally {
    await act(() => root.unmount());
  }
  expect(unmounts).toBe(1);
});
