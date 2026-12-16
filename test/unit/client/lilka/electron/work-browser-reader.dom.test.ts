import { describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { queryWorkBrowserElements, readWorkBrowserPageContent } from '@/client/lilka/electron/work-browser-reader';

function fixture(html: string) {
  const window = new Window({ url: 'https://docs.example.com/guide' });
  window.document.head.innerHTML = '<title>Guide Page</title><meta name="description" content="Helpful docs">';
  window.document.body.innerHTML = html;
  window.HTMLElement.prototype.getBoundingClientRect = () =>
    ({ x: 5, y: 10, left: 5, top: 10, right: 105, bottom: 50, width: 100, height: 40, toJSON: () => ({}) }) as DOMRect;
  const wc = {
    executeJavaScript: async (script: string) => window.eval(script),
  } as never;
  return { wc };
}

describe('work-browser HTML & DOM reader', () => {
  it('reads outer_html stripping scripts/styles and supports chunked pagination', async () => {
    const { wc } = fixture(`
      <main id="content">
        <h1>Welcome</h1>
        <p>Body copy for agent inspection.</p>
        <script>window.secret = 1;</script>
        <style>.hidden { display: none; }</style>
      </main>
    `);

    const htmlRes = await readWorkBrowserPageContent(wc, { selector: '#content', format: 'outer_html' });
    expect(String(htmlRes.content)).toContain('<h1>Welcome</h1>');
    expect(String(htmlRes.content)).not.toContain('<script>');
    expect(String(htmlRes.content)).not.toContain('<style>');

    const rawRes = await readWorkBrowserPageContent(wc, { selector: '#content', format: 'outer_html', stripScriptsAndStyles: false });
    expect(String(rawRes.content)).toContain('<script>');

    const chunk1 = await readWorkBrowserPageContent(wc, { format: 'outer_html', maxChars: 500, offset: 0 });
    expect(chunk1.format).toBe('outer_html');
    expect(typeof chunk1.totalChars).toBe('number');
  });

  it('extracts clean markdown and structured metadata with password redaction', async () => {
    const { wc } = fixture(`
      <article>
        <h1>Billing Overview</h1>
        <p>See <a href="https://docs.example.com/faq">FAQ</a> for details.</p>
        <form id="login" action="/auth" method="post">
          <input name="email" value="user@example.com" required />
          <input name="secret" type="password" value="super-secret-password" />
          <button type="submit">Sign In</button>
        </form>
        <table>
          <thead><tr><th>Plan</th><th>Price</th></tr></thead>
          <tbody><tr><td>Pro</td><td>$20</td></tr></tbody>
        </table>
      </article>
    `);

    const md = await readWorkBrowserPageContent(wc, { format: 'markdown' });
    expect(String(md.content)).toContain('# Billing Overview');
    expect(String(md.content)).toContain('[FAQ](https://docs.example.com/faq)');

    const meta = (await readWorkBrowserPageContent(wc, { format: 'metadata' })) as {
      title: string;
      meta: Record<string, string>;
      headings: Array<{ level: number; text: string }>;
      links: Array<{ text: string; href: string }>;
      forms: Array<{ fields: Array<{ name?: string; value?: string }> }>;
      tables: Array<{ headers: string[] }>;
    };
    expect(meta.title).toBe('Guide Page');
    expect(meta.meta.description).toBe('Helpful docs');
    expect(meta.headings[0]).toEqual({ level: 1, text: 'Billing Overview' });
    expect(meta.links[0]?.text).toBe('FAQ');
    expect(meta.tables[0]?.headers).toEqual(['Plan', 'Price']);
    const pwField = meta.forms[0]?.fields.find((f) => f.name === 'secret');
    expect(pwField?.value).toBe('[REDACTED]');
  });

  it('queries matching elements with attributes, bounding boxes, and password redaction', async () => {
    const { wc } = fixture(`
      <button id="go" data-testid="go-btn">Launch</button>
      <input id="pw" type="password" value="hunter2" />
    `);

    const buttons = (await queryWorkBrowserElements(wc, { role: 'button', includeHtml: true })) as {
      totalMatched: number;
      elements: Array<{ tag: string; text: string; outerHTML?: string; boundingBox: { width: number } }>;
    };
    expect(buttons.totalMatched).toBe(1);
    expect(buttons.elements[0]?.text).toBe('Launch');
    expect(buttons.elements[0]?.outerHTML).toContain('data-testid="go-btn"');
    expect(buttons.elements[0]?.boundingBox.width).toBe(100);

    const pw = (await queryWorkBrowserElements(wc, { selector: '#pw' })) as { elements: Array<{ value?: string }> };
    expect(pw.elements[0]?.value).toBe('[REDACTED]');
  });
});
