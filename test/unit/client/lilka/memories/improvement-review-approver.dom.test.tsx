import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';

it('lets a non-approver inspect a learned package while hiding validate, apply and reject controls', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  let mutations = 0;
  const { ImprovementProposalReviewDialog } = await import('@/client/lilka/features/improvements/components/ImprovementProposalReviewDialog');
  const proposal = {
    id: 'review',
    targetType: ImprovementTargetType.SKILL,
    targetName: 'CDS',
    title: 'Inspect learned package',
    rationale: 'Captured feedback',
    proposedChange: { learningPackage: true, files: [{ path: 'SKILL.md', content: 'Owned content' }] },
    validationPlan: null,
    riskAssessment: null,
    status: ImprovementProposalStatus.PENDING,
    metadata: null,
  };
  const render = (isApprover: boolean) =>
    root.render(
      <ImprovementProposalReviewDialog
        proposal={proposal}
        isOpen
        isApprover={isApprover}
        onApply={() => mutations++}
        onReject={() => mutations++}
        onValidate={() => mutations++}
        onClose={() => undefined}
      />,
    );
  try {
    await act(async () => render(false));
    expect(container.textContent).toContain('Inspect learned package');
    const controls = () =>
      [...container.querySelectorAll('button')].filter((button) => /^(Apply|Reject|Validate skill package)$/.test(button.textContent ?? ''));
    expect(controls()).toHaveLength(0);
    expect(mutations).toBe(0);
    await act(async () => render(true));
    expect(controls()).toHaveLength(3);
    const applied = { ...proposal, status: ImprovementProposalStatus.APPLIED, source: 'learning-engine' };
    const renderApplied = (isApprover: boolean) =>
      root.render(
        <ImprovementProposalReviewDialog
          proposal={applied}
          isOpen
          isApprover={isApprover}
          onCompensate={() => mutations++}
          onApply={() => mutations++}
          onReject={() => mutations++}
          onClose={() => undefined}
        />,
      );
    await act(async () => renderApplied(false));
    expect([...container.querySelectorAll('button')].some((button) => button.textContent === 'Propose restoring previous state')).toBe(false);
    await act(async () => renderApplied(true));
    const restore = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Propose restoring previous state');
    expect(restore).toBeDefined();
    await act(async () => restore!.click());
    expect(mutations).toBe(1);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.happyDOM.abort();
  }
});
