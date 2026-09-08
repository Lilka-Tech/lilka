import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

const calls: Array<{ kind: string; input: unknown; enabled: unknown }> = [];
const query =
  (kind: string, global = false) =>
  (input: any, options: any = {}) => {
    calls.push({ kind, input, enabled: options.enabled });
    return { data: [{ id: global ? 'foreign' : input?.projectId, name: global ? 'Foreign resource' : `${kind} ${input?.projectId}` }], isLoading: false };
  };
const reset = () => {};
mock.module('@/client/lilka/service', () => ({
  trpc: {
    recordingRouter: { listByProject: { useQuery: () => ({ data: [] }) } },
    agentRouter: { queryAgents: { useQuery: query('agent', true) }, queryAgentsByProject: { useQuery: query('agent') } },
    agencyRouter: { queryAgencies: { useQuery: query('agency', true) }, queryAgenciesByProject: { useQuery: query('agency') } },
    skillRouter: { querySkills: { useQuery: () => ({ data: [] }) } },
    improvementRouter: { createProposal: { useMutation: () => ({ reset, mutate: () => {}, isPending: false }) } },
  },
}));
it('keeps chat attachments and improvement targets scoped when switching projects', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = require('react-dom/client');
  const { AttachmentPicker } = require('@/client/lilka/components/molecules/AttachmentPicker');
  const { CreateProposalDialog } = require('@/client/lilka/features/improvements/components/CreateProposalDialog');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    for (const projectId of ['project-a', 'project-b']) {
      await act(async () => root.render(<AttachmentPicker key={projectId} projectId={projectId} onAttachmentsSelected={() => {}} />));
      await act(async () => container.querySelector<HTMLButtonElement>('button')!.click());
      expect(container.textContent).toContain(`agent ${projectId}`);
      expect(container.textContent).toContain(`agency ${projectId}`);
      expect(container.textContent).not.toContain('Foreign resource');
      await act(async () => root.render(<CreateProposalDialog isOpen projectId={projectId} onClose={() => {}} onSuccess={() => {}} />));
      expect(container.textContent).toContain(`agent ${projectId}`);
      expect(container.textContent).not.toContain('Foreign resource');
    }
    expect(calls.filter((call) => call.input === undefined && call.enabled === true)).toHaveLength(0);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.happyDOM.abort();
  }
});
