import { ipcRenderer } from 'electron';

// No page API or payload channel: trusted user edits can only raise a latch.
let dirty = false;
function onEdit(event: Event): void {
  if (!event.isTrusted || dirty) return;
  const target = event.target;
  if (!(target instanceof Element) || !target.closest('input,textarea,select,[contenteditable]')) return;
  dirty = true;
  ipcRenderer.send('work-browser-guest-dirty');
}
window.addEventListener('input', onEdit, true);
window.addEventListener('change', onEdit, true);
window.addEventListener(
  'DOMContentLoaded',
  () => {
    // Cross-origin frame state is opaque: do not assume its forms are clean.
    const protectEmbedded = () => {
      if (dirty || !document.querySelector('iframe')) return;
      dirty = true;
      ipcRenderer.send('work-browser-guest-dirty');
    };
    protectEmbedded();
    const observer = new MutationObserver(protectEmbedded);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    window.addEventListener('pagehide', () => observer.disconnect(), { once: true });
    ipcRenderer.send('work-browser-guest-ready');
  },
  { once: true },
);
