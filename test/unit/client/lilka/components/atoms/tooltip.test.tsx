import { expect, it } from 'bun:test';

// Tooltip must never override an existing accessible name, and must provide one
// for icon-only controls.

it('labels icon-only children with the tooltip text', async () => {
  const { Tooltip } = await import('@/client/lilka/components/atoms/Tooltip');
  const rendered = Tooltip({
    label: 'Close panel',
    children: (
      <button type="button">
        <svg aria-hidden="true" />
      </button>
    ),
  }) as { props: Record<string, string> };
  expect(rendered.props['data-tip']).toBe('Close panel');
  expect(rendered.props['aria-label']).toBe('Close panel');
});

it('keeps visible text and explicit labels untouched', async () => {
  const { Tooltip } = await import('@/client/lilka/components/atoms/Tooltip');
  const withText = Tooltip({
    label: 'Hint',
    children: <button type="button">Save</button>,
  }) as { props: Record<string, string> };
  expect(withText.props['aria-label']).toBeUndefined();

  const withLabel = Tooltip({
    label: 'Hint',
    children: (
      <button type="button" aria-label="Custom">
        <svg aria-hidden="true" />
      </button>
    ),
  }) as { props: Record<string, string> };
  expect(withLabel.props['aria-label']).toBe('Custom');
});
