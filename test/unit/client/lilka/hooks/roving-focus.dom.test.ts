import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';

// Contract for the roving focus helper used by menus and tab strips.

function installEnv() {
  const window = new Window();
  Object.assign(globalThis, { window, document: window.document, navigator: window.navigator });
  return window;
}

function buildMenu(disabledSecond = false) {
  const menu = document.createElement('div');
  menu.setAttribute('role', 'menu');
  for (const [index, label] of ['one', 'two', 'three'].entries()) {
    const item = document.createElement('button');
    item.type = 'button';
    item.setAttribute('role', 'menuitem');
    item.textContent = label;
    if (disabledSecond && index === 1) item.setAttribute('disabled', '');
    // happy-dom returns no client rects by default; the helper filters by them.
    item.getClientRects = () => ({ length: 1 }) as unknown as DOMRectList;
    menu.append(item);
  }
  document.body.append(menu);
  return menu;
}

const press = async (menu: HTMLElement, key: string, horizontal = false) => {
  const { rovingFocusOnKeyDown } = await import('@/client/lilka/hooks/useRovingFocus');
  const event = { key, currentTarget: menu, preventDefault: () => {} } as unknown as Parameters<typeof rovingFocusOnKeyDown>[0];
  rovingFocusOnKeyDown(event, { horizontal });
};

it('moves with arrows, wraps around and jumps with Home/End', async () => {
  installEnv();
  const menu = buildMenu();
  const items = [...menu.querySelectorAll('button')];

  items[0].focus();
  await press(menu, 'ArrowDown');
  expect(document.activeElement).toBe(items[1]);
  await press(menu, 'ArrowDown');
  expect(document.activeElement).toBe(items[2]);
  await press(menu, 'ArrowDown');
  expect(document.activeElement).toBe(items[0]);
  await press(menu, 'ArrowUp');
  expect(document.activeElement).toBe(items[2]);
  await press(menu, 'Home');
  expect(document.activeElement).toBe(items[0]);
  await press(menu, 'End');
  expect(document.activeElement).toBe(items[2]);
});

it('skips disabled items', async () => {
  installEnv();
  const menu = buildMenu(true);
  const items = [...menu.querySelectorAll('button')];
  items[0].focus();
  await press(menu, 'ArrowDown');
  expect(document.activeElement).toBe(items[2]);
});

it('supports horizontal navigation for tab strips', async () => {
  installEnv();
  const menu = buildMenu();
  const items = [...menu.querySelectorAll('button')];
  items[0].focus();
  await press(menu, 'ArrowRight', true);
  expect(document.activeElement).toBe(items[1]);
  await press(menu, 'ArrowDown', true);
  expect(document.activeElement).toBe(items[1]);
});
