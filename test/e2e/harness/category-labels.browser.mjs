import assert from 'node:assert/strict';

/** Check rendered label bounds; page-wide scrollWidth cannot detect this overlap. */
export async function measureHarnessCategoryLabels(page) {
  return page.locator('[data-harness-category-nav] [data-label]').evaluateAll((nodes) =>
    nodes.map((label) => {
      const button = label.parentElement.getBoundingClientRect();
      const rect = label.getBoundingClientRect();
      return {
        text: label.textContent,
        lines: rect.height / Number.parseFloat(getComputedStyle(label).lineHeight),
        label: { left: rect.left, right: rect.right, width: rect.width },
        button: { left: button.left, right: button.right, width: button.width },
        contained: rect.left >= button.left && rect.right <= button.right,
      };
    }),
  );
}

export function assertHarnessCategoryLabelsContained(labels, viewportWidth) {
  assert.equal(labels.length, 3, 'All Harness categories must remain available');
  for (const label of labels) {
    assert.ok(label.contained, `Category ${label.text} escapes its button`);
    const maxLines = viewportWidth > 1200 || label.text !== 'Configuração' ? 1 : 2;
    assert.ok(label.lines <= maxLines + 0.05, `Category ${label.text} wraps unnecessarily`);
  }
}
