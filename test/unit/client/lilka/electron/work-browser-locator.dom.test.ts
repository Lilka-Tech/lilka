import { describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { parsePlaywrightSelectorChain, resolveWorkBrowserTarget } from '@/client/lilka/electron/work-browser-locator';
import { buildWorkBrowserSnapshot } from '@/client/lilka/electron/work-browser-snapshot';
import { recordTabSnapshot } from '@/client/lilka/electron/work-browser-tab-state';

function makeDomFixture(html: string) {
  const window = new Window({ url: 'https://fixture.test/app' });
  window.document.body.innerHTML = html;
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.HTMLElement.prototype.getBoundingClientRect = () =>
    ({
      x: 10,
      y: 20,
      left: 10,
      top: 20,
      right: 110,
      bottom: 60,
      width: 100,
      height: 40,
      toJSON: () => ({}),
    }) as DOMRect;
  const wc = {
    isDestroyed: () => false,
    executeJavaScript: async (script: string) => window.eval(script),
  } as never;
  return { window, wc };
}

describe('work-browser Playwright locator engine', () => {
  it('parses chained frame and nth selectors', () => {
    expect(parsePlaywrightSelectorChain('iframe#pay >> role=button[name="Confirm"] >> nth=1')).toEqual({
      frames: ['iframe#pay'],
      leaf: 'role=button[name="Confirm"]',
      nth: 1,
    });
    expect(parsePlaywrightSelectorChain('button.primary')).toEqual({
      frames: [],
      leaf: 'button.primary',
    });
  });

  it('resolves role, label, placeholder, testid, text, and short snapshot refs', async () => {
    const { wc } = makeDomFixture(`
      <main>
        <label for="email">Work Email</label>
        <input id="email" type="email" placeholder="you@acme.com" />
        <button data-testid="save-btn">Save changes</button>
        <button>Cancel</button>
      </main>
    `);

    const byRole = await resolveWorkBrowserTarget(wc, { role: 'button', name: 'Save changes' }, { projectId: 'p1', timeoutMs: 500 });
    expect(byRole.tag).toBe('button');
    expect(byRole.text).toBe('Save changes');

    const byLabel = await resolveWorkBrowserTarget(wc, { label: 'Work Email' }, { projectId: 'p1', timeoutMs: 500 });
    expect(byLabel.tag).toBe('input');
    expect(byLabel.editable).toBe(true);

    const byPlaceholder = await resolveWorkBrowserTarget(wc, { placeholder: 'you@acme.com' }, { projectId: 'p1', timeoutMs: 500 });
    expect(byPlaceholder.tag).toBe('input');

    const byTestId = await resolveWorkBrowserTarget(wc, { testId: 'save-btn' }, { projectId: 'p1', timeoutMs: 500 });
    expect(byTestId.text).toBe('Save changes');

    const byPlaywrightSelector = await resolveWorkBrowserTarget(wc, { selector: 'role=button[name="Cancel"]' }, { projectId: 'p1', timeoutMs: 500 });
    expect(byPlaywrightSelector.text).toBe('Cancel');

    // Short ref e1 resolves through tab snapshot state
    const snap = await buildWorkBrowserSnapshot(wc, { interactive: true });
    recordTabSnapshot('p1', 't1', { generation: snap.generation, tree: snap.tree, url: snap.url, refsMeta: snap.refsMeta });
    const byShortRef = await resolveWorkBrowserTarget(wc, { ref: 'e1' }, { projectId: 'p1', tabId: 't1', timeoutMs: 500 });
    expect(byShortRef.tag).toBe('input');
  });

  it('pierces open Shadow DOM and enforces strict mode', async () => {
    const { window, wc } = makeDomFixture('<div id="host"></div><button class="dup">One</button><button class="dup">Two</button>');
    const host = window.document.getElementById('host')!;
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<button data-testid="shadow-action">Inside Shadow</button>';

    const inShadow = await resolveWorkBrowserTarget(wc, { testId: 'shadow-action' }, { projectId: 'p1', timeoutMs: 500 });
    expect(inShadow.text).toBe('Inside Shadow');

    await expect(resolveWorkBrowserTarget(wc, { selector: 'button.dup', strict: true }, { projectId: 'p1', timeoutMs: 300 })).rejects.toMatchObject({
      code: 'strict_mode_violation',
    });

    const second = await resolveWorkBrowserTarget(wc, { selector: 'button.dup >> nth=1', strict: true }, { projectId: 'p1', timeoutMs: 500 });
    expect(second.text).toBe('Two');
  });
});
