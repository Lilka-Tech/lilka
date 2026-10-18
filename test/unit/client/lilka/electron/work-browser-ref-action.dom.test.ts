import { describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { buildWorkBrowserSnapshot } from '@/client/lilka/electron/work-browser-snapshot';
import { actOnWorkBrowserRef } from '@/client/lilka/electron/work-browser-ref-action';

function fixture(html = '<input id="name"><textarea></textarea><div id="body">unchanged</div>') {
  const window = new Window({ url: 'https://fixture.test/' });
  window.document.body.innerHTML = html;
  window.HTMLElement.prototype.scrollIntoView = () => {};
  const wc = { executeJavaScript: async (script: string) => window.eval(script) } as never;
  return { window, wc };
}
describe('snapshot refs retain identity and editable targets', () => {
  it('rejects refs from older snapshots without mutating containers', async () => {
    const { wc, window } = fixture();
    const interactive = await buildWorkBrowserSnapshot(wc, { interactive: true });
    await buildWorkBrowserSnapshot(wc);
    const original = window.document.body.innerHTML;
    await expect(actOnWorkBrowserRef(wc, interactive.refs[0]!, 'destructive')).rejects.toThrow('stale_ref');
    expect(window.document.body.innerHTML).toBe(original);
    const full = await buildWorkBrowserSnapshot(wc);
    await expect(actOnWorkBrowserRef(wc, full.refs[0]!, 'destructive')).rejects.toThrow('target_not_editable');
    expect(window.document.querySelector('#body')!.textContent).toBe('unchanged');
  });
  it('updates textual fields, dispatches input, and rejects malicious, foreign and navigated refs', async () => {
    const { wc, window } = fixture();
    const snapshot = await buildWorkBrowserSnapshot(wc, { interactive: true });
    let events = 0;
    window.document.querySelector('input')!.addEventListener('input', () => events++);
    await actOnWorkBrowserRef(wc, snapshot.refs[0]!, 'Olá " QA');
    expect(window.document.querySelector('input')!.value).toBe('Olá " QA');
    expect(events).toBe(1);
    await expect(actOnWorkBrowserRef(wc, 'e1"];//', 'bad')).rejects.toThrow('stale_ref');
    await expect(actOnWorkBrowserRef(fixture().wc, snapshot.refs[0]!, 'bad')).rejects.toThrow('stale_ref');
    window.history.pushState({}, '', '/other');
    await expect(actOnWorkBrowserRef(wc, snapshot.refs[0]!, 'bad')).rejects.toThrow('stale_ref');
  });
  it('rejects disabled, readonly and non-text controls before mutation', async () => {
    const { wc, window } = fixture('<input disabled value="original"><input readonly value="original"><input type="checkbox">');
    const snapshot = await buildWorkBrowserSnapshot(wc, { interactive: true });
    for (const ref of snapshot.refs) await expect(actOnWorkBrowserRef(wc, ref, 'bad')).rejects.toThrow('target_not_editable');
    expect(window.document.querySelector('input')!.value).toBe('original');
  });
});
