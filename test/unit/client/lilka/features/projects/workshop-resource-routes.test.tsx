import { expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom';

function SelectedResource() {
  const params = useParams();
  return (
    <span>
      {params.sectionId}|{params.resourceId}|{params.editorSection}
    </span>
  );
}

for (const ref of ['catalog-e2e/http-check', 'pack:catalog-e2e/tool-pack', 'project:default-safety']) {
  it(`round trips unified harness resource ${ref} as one route segment`, () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={[`/projects/p/harness/resources/tools/${encodeURIComponent(ref)}/overview`]}>
        <Routes>
          <Route path="/projects/:projectId/harness/resources/:sectionId/:resourceId/:editorSection" element={<SelectedResource />} />
          <Route path="*" element={<span>sharing fallback</span>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(html).toContain(`tools|${ref}|overview`);
    expect(html).not.toContain('sharing fallback');
  });
}

it('encodes resource selections, section changes, and legacy workshop redirects inside HarnessLayout', () => {
  const source = readFileSync('src/client/lilka/features/projects/harness/HarnessLayout.tsx', 'utf8');
  expect(source).toContain('path="resources/:sectionId/:resourceId/:editorSection"');
  expect(source).toContain('path="workshop/:resourceType/:resourceId/:editorSection"');
  expect(source).toContain('/resources/${sectionId}/${encodeURIComponent(id)}/${targetSection}');
  expect(source).toContain('/resources/${sectionId}/${encodeURIComponent(resourceId)}/${nextSection}');
});
