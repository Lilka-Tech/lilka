import { ipcRenderer } from 'electron';
import { type AutofillApplyPayload, applyAutofillToElement, buildAutofillFocusPayload, classifyAutofillField } from './work-browser-autofill-dom';

const SELECTION_CHANNEL = 'work-browser-guest-selection';
const AUTOFILL_FOCUS_CHANNEL = 'work-browser-autofill-focus';
const AUTOFILL_DISMISS_CHANNEL = 'work-browser-autofill-dismiss';
const MAX_SELECTION_CHARS = 8_000;
const EDITABLE_SELECTOR = 'input,textarea,select,[contenteditable]';

// No page API or payload channel: trusted user edits can only raise a latch.
let dirty = false;
let activeAutofillToken: string | null = null;
let activeAutofillElement: HTMLInputElement | null = null;
let autofillSequence = 0;

function dismissAutofill(): void {
  if (!activeAutofillToken) return;
  activeAutofillToken = null;
  activeAutofillElement = null;
  ipcRenderer.sendToHost(AUTOFILL_DISMISS_CHANNEL);
}

function markGuestDirty(): void {
  if (dirty) return;
  dirty = true;
  ipcRenderer.send('work-browser-guest-dirty');
}

function emitAutofillFocusPayload(target: HTMLInputElement): void {
  autofillSequence += 1;
  const token = `af-${Date.now()}-${autofillSequence}`;
  const payload = buildAutofillFocusPayload(target, token);
  if (!payload) return;
  activeAutofillToken = token;
  activeAutofillElement = target;
  ipcRenderer.sendToHost(AUTOFILL_FOCUS_CHANNEL, payload);
}

function tryEmitAutofillFocus(target: EventTarget | null): void {
  if (!(target instanceof HTMLInputElement)) return;
  if (!classifyAutofillField(target)) return;
  emitAutofillFocusPayload(target);
}

function consumeAutofillTarget(fieldToken: string): HTMLInputElement | null {
  if (fieldToken !== activeAutofillToken) return null;
  const target = activeAutofillElement;
  activeAutofillToken = null;
  activeAutofillElement = null;
  return target;
}

function publishAutofillFocus(event: Event): void {
  // Strictly require real user interaction in the top-level document.
  if (!event.isTrusted || window !== window.top) return;
  tryEmitAutofillFocus(event.target);
}

function markIfFilled(result: { filledUsername: boolean; filledPassword: boolean }): void {
  if (result.filledUsername || result.filledPassword) markGuestDirty();
}

function handleAutofillApply(_event: unknown, payload: AutofillApplyPayload): void {
  const target = consumeAutofillTarget(payload.fieldToken);
  if (!target?.isConnected) return;
  markIfFilled(applyAutofillToElement(target, payload));
}

ipcRenderer.on('work-browser-autofill-apply', handleAutofillApply);
function onEdit(event: Event): void {
  if (!event.isTrusted || dirty) return;
  const target = event.target;
  if (!(target instanceof Element) || !target.closest(EDITABLE_SELECTOR)) return;
  dirty = true;
  ipcRenderer.send('work-browser-guest-dirty');
}
window.addEventListener('input', onEdit, true);
window.addEventListener('change', onEdit, true);

function clearGuestSelection(): void {
  ipcRenderer.sendToHost(SELECTION_CHANNEL, { text: '' });
}

function publishGuestSelection(event: Event): void {
  if (!event.isTrusted) return;
  const target = event.target;
  if (target instanceof Element && target.closest(EDITABLE_SELECTOR)) {
    clearGuestSelection();
    return;
  }
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    clearGuestSelection();
    return;
  }
  const text = selection.toString().trim();
  if (!text) {
    clearGuestSelection();
    return;
  }
  const range = selection.getRangeAt(0);
  const rects = [...range.getClientRects()].filter((item) => item.width > 0 || item.height > 0);
  const rect = rects.at(-1) ?? range.getBoundingClientRect();
  if (!rect || (rect.width === 0 && rect.height === 0 && rect.left === 0 && rect.top === 0)) {
    clearGuestSelection();
    return;
  }
  ipcRenderer.sendToHost(SELECTION_CHANNEL, {
    text: text.slice(0, MAX_SELECTION_CHARS),
    rect: {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    },
    url: window.location.href,
    title: document.title,
  });
}

window.addEventListener('mouseup', publishGuestSelection, true);
window.addEventListener('focusin', publishAutofillFocus, true);
window.addEventListener('click', publishAutofillFocus, true);
window.addEventListener(
  'keydown',
  (event) => {
    if (event.isTrusted && event.key === 'Escape') dismissAutofill();
  },
  true,
);
window.addEventListener(
  'keyup',
  (event) => {
    if (!event.isTrusted) return;
    if (!event.shiftKey && event.key !== 'Shift' && !event.key.startsWith('Arrow')) return;
    publishGuestSelection(event);
  },
  true,
);
window.addEventListener(
  'pointerdown',
  (event) => {
    if (event.isTrusted) clearGuestSelection();
  },
  true,
);
window.addEventListener(
  'scroll',
  () => {
    clearGuestSelection();
    dismissAutofill();
  },
  { capture: true, passive: true },
);
window.addEventListener('pagehide', () => {
  clearGuestSelection();
  dismissAutofill();
});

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
