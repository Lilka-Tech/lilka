// UI modules import `@a2ui/react`, which defines `class ReactWcHost extends HTMLElement`
// at module evaluation. Pure logic tests that only touch helpers exported from a UI
// module must still be importable before those tests install their own happy-dom window.
if (!('HTMLElement' in globalThis)) {
  const { Window } = await import('happy-dom');
  const browser = new Window();
  Object.defineProperties(globalThis, {
    HTMLElement: { value: browser.HTMLElement, configurable: true, writable: true },
    Node: { value: browser.Node, configurable: true, writable: true },
    customElements: { value: browser.customElements, configurable: true, writable: true },
    requestAnimationFrame: { value: browser.requestAnimationFrame.bind(browser), configurable: true, writable: true },
    cancelAnimationFrame: { value: browser.cancelAnimationFrame.bind(browser), configurable: true, writable: true },
  });
}
