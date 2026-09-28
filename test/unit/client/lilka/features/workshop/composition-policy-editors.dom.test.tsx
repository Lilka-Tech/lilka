import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { type ConversationProcessingPolicy, conversationProcessingSeedPolicy } from '@/server/shared/types/conversation-processing';

async function renderEditor(
  view: () => Promise<ReactNode>,
  check: (ctx: { container: HTMLDivElement; change: (label: string, value: string) => Promise<void>; click: (text: string) => Promise<void> }) => Promise<void>,
) {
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
  try {
    await act(async () => root.render(await view()));
    await check({
      container,
      change: async (label, value) => {
        await act(async () => {
          const control = container.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`[aria-label="${label}"]`);
          if (!control) throw new Error(`Missing field: ${label}`);
          if (control.tagName === 'SELECT') {
            control.value = value;
            control.dispatchEvent(new browser.Event('change', { bubbles: true }));
          } else {
            const setter = Object.getOwnPropertyDescriptor(
              control.tagName === 'TEXTAREA' ? browser.HTMLTextAreaElement.prototype : browser.HTMLInputElement.prototype,
              'value',
            )?.set;
            setter?.call(control, value);
            control.dispatchEvent(new browser.Event('input', { bubbles: true }));
          }
        });
      },
      click: async (text) => {
        await act(async () => {
          const control = [...container.querySelectorAll('button')].find((button) => button.textContent === text || button.getAttribute('aria-label') === text);
          if (!control) throw new Error(`Missing button: ${text}`);
          control.click();
        });
      },
    });
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.happyDOM.abort();
  }
}

it('keeps independent seed destinations reviewable and lets one policy change without changing the others (ACP-05/09/UI)', async () => {
  const initial = conversationProcessingSeedPolicy();
  const saved: ConversationProcessingPolicy[] = [];
  await renderEditor(
    async () => {
      const { ConversationProcessingPolicyEditor } = await import('@/client/lilka/features/workshop/editors/agencies/ConversationProcessingPolicyEditor');
      return <ConversationProcessingPolicyEditor policy={initial} agents={[]} labs={[]} onSave={(value) => saved.push(value)} />;
    },
    async ({ container, change, click }) => {
      expect(saved).toEqual([]);
      expect(container.textContent).toContain('No drafting agent configured');
      await change('memory: Application policy', 'automatic');
      await change('memory: Expected result and writing instructions', 'Produce only the approved project decision with source references.');
      await click('Save process');
      expect(saved[0].enabled).toBe(false);
      expect(saved[0].routes.find((route) => route.id === 'memory')?.policy).toBe('automatic');
      expect(saved[0].routes.find((route) => route.id === 'memory')?.expectedResult).toBe('Produce only the approved project decision with source references.');
      expect(saved[0].routes.find((route) => route.id === 'instruction')?.policy).toBe('review');
      expect(saved[0].routes.find((route) => route.id === 'knowledge')?.policy).toBe('review');
      expect(saved[0].evaluations).toEqual(initial.evaluations);
      expect(saved[0].subjects).toEqual([]);
    },
  );
});

it('adds an independent disabled destination while retaining all configured consequences (ACP-05/09/UI)', async () => {
  const initial = conversationProcessingSeedPolicy();
  const saved: ConversationProcessingPolicy[] = [];
  await renderEditor(
    async () => {
      const { ConversationProcessingPolicyEditor } = await import('@/client/lilka/features/workshop/editors/agencies/ConversationProcessingPolicyEditor');
      return <ConversationProcessingPolicyEditor policy={initial} agents={[]} labs={[]} onSave={(value) => saved.push(value)} />;
    },
    async ({ click }) => {
      await click('Add destination');
      await click('Save process');
      expect(saved[0].routes.slice(0, 4)).toEqual(initial.routes);
      expect(saved[0].routes[4]).toMatchObject({ enabled: false, destination: 'catalog', policy: 'review', targetId: null, requireAll: [], requireAny: [] });
    },
  );
});

it('blocks applying an obsolete interpretation while retaining explicit rejection in the review dialog (COMP-14/15/UI)', async () => {
  let applied = false;
  let rejected = false;
  await renderEditor(
    async () => {
      const { ImprovementProposalReviewDialog } = await import('@/client/lilka/features/improvements/components/ImprovementProposalReviewDialog');
      return (
        <ImprovementProposalReviewDialog
          isOpen
          proposal={{
            id: 'proposal',
            targetType: ImprovementTargetType.MEMORY,
            targetName: 'Project memory',
            title: 'Prior interpretation',
            rationale: 'Prior evidence',
            proposedChange: { body: 'Prior content', expectedVersion: 'version' },
            validationPlan: null,
            riskAssessment: null,
            status: ImprovementProposalStatus.PENDING,
            metadata: { reconciliationRequired: { reason: 'Source changed' } },
          }}
          onApply={() => {
            applied = true;
          }}
          onReject={() => {
            rejected = true;
          }}
          onClose={() => undefined}
        />
      );
    },
    async ({ container, click }) => {
      expect(container.textContent).toContain('blocked for reconciliation');
      const apply = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Apply');
      expect(apply?.disabled).toBe(true);
      await click('Apply');
      expect(applied).toBe(false);
      await click('Reject');
      expect(rejected).toBe(true);
    },
  );
});
