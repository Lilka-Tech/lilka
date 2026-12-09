import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { buildOnboardingPayload, OnboardingInterviewForm } from '@/client/lilka/features/projects/harness/OnboardingInterviewWizard';

function button(host: Element, label: string): HTMLButtonElement | undefined {
  return [...host.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === label);
}

it('normalizes drafts and drops incomplete bounded contexts', () => {
  expect(
    buildOnboardingPayload([
      { context: ' Billing ', summary: ' Invoices ', globs: 'src/billing/**, *.invoice.ts', decisions: [' Stripe ', ''] },
      { context: '', summary: 'ignored', globs: '', decisions: [] },
    ]),
  ).toEqual([{ context: 'Billing', summary: 'Invoices', globs: ['src/billing/**', '*.invoice.ts'], decisions: ['Stripe'] }]);
});

it('adds and removes bounded context sections', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const host = browser.document.createElement('div');
  browser.document.body.append(host);
  const root = createRoot(host as unknown as HTMLElement);

  await act(async () => root.render(<OnboardingInterviewForm onSubmit={() => {}} />));
  expect(host.querySelectorAll('[data-field="context"]')).toHaveLength(1);

  await act(async () => button(host, 'Add bounded context')?.click());
  expect(host.querySelectorAll('[data-field="context"]')).toHaveLength(2);

  await act(async () => button(host, 'Remove')?.click());
  expect(host.querySelectorAll('[data-field="context"]')).toHaveLength(1);

  await act(async () => root.unmount());
  await browser.happyDOM.close();
});
