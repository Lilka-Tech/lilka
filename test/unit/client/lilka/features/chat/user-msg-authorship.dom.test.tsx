import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { UserMsg } from '@/client/lilka/components/molecules/UserMsg/UserMsg';

describe('UserMsg authorship', () => {
  it('no longer renders the hardcoded "YN" avatar', () => {
    const html = renderToStaticMarkup(<UserMsg text="Tudo ok?" />);
    expect(html).not.toContain('>YN<');
    expect(html).toContain('Tudo ok?');
  });

  it('exposes the author name via the accessible label and hover title', () => {
    const html = renderToStaticMarkup(<UserMsg text="hi" authorName="Ada Lovelace" />);
    expect(html).toContain('Message from Ada Lovelace');
    expect(html).toContain('title="Ada Lovelace"');
  });

  it('falls back to the generic label when no author is provided', () => {
    const html = renderToStaticMarkup(<UserMsg text="hi" />);
    expect(html).not.toContain('Message from');
  });

  it('trims and ignores a blank author name', () => {
    const html = renderToStaticMarkup(<UserMsg text="hi" authorName="   " />);
    expect(html).not.toContain('Message from');
  });
});
