import type { WebContents } from 'electron';
import { isValidSnapshotRef } from './work-browser-snapshot';

export async function actOnWorkBrowserRef(wc: WebContents, ref: string, text?: string, submit = false): Promise<void> {
  if (!isValidSnapshotRef(ref)) throw new Error('stale_ref: Take a new snapshot before interacting');
  const failure = await wc.executeJavaScript(
    `(() => {
    const el = window.__lilkaSnapshotRefs?.get(${JSON.stringify(ref)});
    if (window.__lilkaSnapshotUrl !== location.href || !el || !el.isConnected || el.ownerDocument !== document) return 'stale_ref';
    const typing = ${text !== undefined};
    if (typing) {
      const input = el instanceof HTMLInputElement;
      const textual = input && ['text','search','email','url','tel','password','number'].includes(el.type);
      const field = textual || el instanceof HTMLTextAreaElement;
      if ((field && (el.disabled || el.matches(':disabled') || el.readOnly)) || (!field && !el.isContentEditable))
        return 'target_not_editable';
      el.scrollIntoView({block:'center',inline:'center'});
      el.focus();
      if (field) {
        const proto = input ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(text ?? '')});
      } else el.textContent = ${JSON.stringify(text ?? '')};
      el.dispatchEvent(new Event('input', {bubbles:true}));
      el.dispatchEvent(new Event('change', {bubbles:true}));
      if (${submit} && el.form) el.form.requestSubmit();
    } else {
      if (el.disabled || el.matches(':disabled')) return 'target_disabled';
      el.scrollIntoView({block:'center',inline:'center'});
      el.click();
    }
  })()`,
    true,
  );
  // Electron masks errors thrown inside executeJavaScript. Return known failures
  // as data, then raise them here so the bridge retains a recoverable code.
  if (failure === 'stale_ref') throw new Error('stale_ref: Take a new snapshot before interacting');
  if (failure === 'target_not_editable') throw new Error('target_not_editable: Choose an enabled text field from a new snapshot');
  if (failure === 'target_disabled') throw new Error('target_disabled: Choose an enabled target from a new snapshot');
}
