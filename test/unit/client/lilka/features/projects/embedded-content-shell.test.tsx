import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';

test('an embedded resource keeps its content without duplicating the parent header or breadcrumb', () => {
  const html = renderToStaticMarkup(
    <ContentShell hideHeader breadcrumbs={['Console', 'Knowledge']} title="Knowledge">
      <button type="button">Novo Lab</button>
    </ContentShell>,
  );
  expect(html).not.toContain('<h1');
  expect(html).not.toContain('Breadcrumb');
  expect(html).toContain('Novo Lab');
  const standalone = renderToStaticMarkup(
    <ContentShell breadcrumbs={['Console', 'Knowledge']} title="Knowledge">
      <div>Catálogo</div>
    </ContentShell>,
  );
  expect(standalone).toContain('<h1');
  expect(standalone).toContain('Breadcrumb');
});
