import { expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { AgencyPublicWorkflow } from '@/client/lilka/features/console/views/MarketView/AgencyPublicPreviewPanel';
import { agencyPublicPreview } from '@/server/lilka/marketplace-catalog/domain/agency-public-preview';

it('renders distinct declared workflows and keeps prompts and secrets out of the preview contract', () => {
  const first = agencyPublicPreview({
    type: 'agency',
    agency: {
      description: 'Publish a brief',
      outputFormat: 'md',
      steps: [
        { name: 'Research', agentRef: 'Researcher', nextStepRefs: ['Deliver'] },
        { name: 'Deliver', order: 1 },
      ],
      publicPreview: { input: 'Topic', output: 'Brief', example: { input: 'Gardening', output: 'A gardening brief' } },
    },
    agents: [{ name: 'Researcher', systemPrompt: 'PRIVATE_PROMPT_7391', apiKey: 'PRIVATE_KEY_7391', toolRefs: ['web-search'] }],
  });
  const second = agencyPublicPreview({
    type: 'agency',
    agency: { steps: [{ name: 'Plan' }, { name: 'Implement', order: 1 }, { name: 'Review', order: 2, returnToStepRef: 'Plan' }] },
  });
  const html = renderToStaticMarkup(<AgencyPublicWorkflow preview={first} />);
  const other = renderToStaticMarkup(<AgencyPublicWorkflow preview={second} />);
  expect(html).toContain('Research');
  expect(html).toContain('Deliver');
  expect(html).toContain('Gardening');
  expect(html).toContain('web-search');
  expect(other).toContain('Retorno configurado');
  expect(other).toContain('Plan');
  expect(other).not.toContain('Research');
  expect(JSON.stringify(first)).not.toContain('PRIVATE_');
  expect(html).not.toContain('PRIVATE_');
  expect(other).toContain('Não informado pelo autor');
  expect(other).toContain('não forneceu um exemplo público');
});

it('does not invent a flow for missing metadata and limits deeply nested packages', () => {
  const empty = agencyPublicPreview({ type: 'agency' });
  expect(empty.steps).toEqual([]);
  expect(empty.example).toBeNull();
  expect(renderToStaticMarkup(<AgencyPublicWorkflow preview={empty} />)).toContain('Nenhum fluxo ilustrativo foi criado');
  const large = agencyPublicPreview({ type: 'agency', agency: { steps: Array.from({ length: 101 }, (_, n) => ({ name: `Step ${n}` })) } });
  expect(large.steps).toHaveLength(100);
  expect(large.truncated).toBe(true);
  expect(() => agencyPublicPreview({ type: 'agent' })).toThrow('não é uma agência');
});
