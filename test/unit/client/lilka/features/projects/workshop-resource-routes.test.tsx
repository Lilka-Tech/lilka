import { expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom';

function SelectedResource() {
  const params = useParams();
  return (
    <span>
      {params.resourceId}|{params.section}
    </span>
  );
}
for (const ref of ['catalog-e2e/http-check', 'pack:catalog-e2e/tool-pack']) {
  it(`round trips workshop resource ${ref} as one route segment`, () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={[`/projects/p/harness/workshop/tools/${encodeURIComponent(ref)}/overview`]}>
        <Routes>
          <Route path="/projects/:projectId/harness/workshop/:resourceType/:resourceId/:section" element={<SelectedResource />} />
          <Route path="*" element={<span>sharing fallback</span>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(html).toContain(`${ref}|overview`);
    expect(html).not.toContain('sharing fallback');
  });
}
it('encodes resource selections, editor-created resources, section changes and fallback navigation', () => {
  const source = readFileSync('src/client/lilka/features/projects/harness/HarnessLayout.tsx', 'utf8');
  expect(source.match(/\$\{encodeURIComponent\(id\)\}\/\$\{targetSection\}/g)).toHaveLength(2);
  expect(source).toContain('${encodeURIComponent(resourceId)}/${newSection}');
  expect(source).toContain('encodeURIComponent(resourceId ??');
});
