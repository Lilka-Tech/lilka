import { Window } from 'happy-dom';

// Renderer modules may define custom elements at module load, even under SSR.
const browser = new Window({ url: 'http://127.0.0.1/' });
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  HTMLElement: browser.HTMLElement,
  Element: browser.Element,
  Node: browser.Node,
  localStorage: browser.localStorage,
});
