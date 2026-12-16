import { describe, expect, it } from 'bun:test';
import { renderWithProviders, useClientDom } from '../../../../../harnesses/client-dom.harness';

describe('Work surface Lines & Tasks visibility', () => {
  useClientDom();

  it('always renders the Lines/Tasks tab in ReviewPanelViewToggle when showTasksOption is enabled', async () => {
    const { ReviewPanelViewToggle } = await import('@/client/lilka/features/projects/views/ReviewPanelViewToggle');
    let selected: string | null = null;
    const view = await renderWithProviders(
      <ReviewPanelViewToggle
        view="conversations"
        showConversationsOption
        showTasksOption
        showChangesOption
        onViewChange={(next) => {
          selected = next;
        }}
      />,
    );

    const tasksSegment = view.container.querySelector('[data-view="tasks"] button') as HTMLButtonElement | null;
    expect(tasksSegment).not.toBeNull();
    await view.click(tasksSegment!);
    expect(selected).toBe('tasks');
  });

  it('renders task final output in LineExecutionView when a portable completed/failed task has output without granular stepExecutions', async () => {
    const { LineExecutionView } = await import('@/client/lilka/features/task-workflow/components/LineExecution/LineExecutionView');
    const view = await renderWithProviders(
      <LineExecutionView
        task={{
          id: 'task-1',
          status: 'completed',
          input: 'Implement Home onboarding persistence',
          output: 'All steps passed, including Security & QA Sub-Line sign-off.',
        }}
        records={[]}
        messages={[]}
      />,
    );

    const outputCard = view.container.querySelector('[data-testid="line-task-output"]');
    expect(outputCard).not.toBeNull();
    expect(outputCard?.textContent).toContain('All steps passed, including Security & QA Sub-Line sign-off.');
    expect(view.container.textContent).not.toContain('Aguardando a primeira station ser registrada.');
  });
});
