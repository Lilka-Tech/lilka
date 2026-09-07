import { expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { HarnessSharingContent } from '@/client/lilka/features/projects/harness/sections/HarnessSharingContent';

it('distinguishes portable provider metadata from local authentication values', () => {
  const html = renderToStaticMarkup(<HarnessSharingContent />);
  expect(html).toContain('Metadados de providers e modelos: nome, endpoint e requisitos de autenticação');
  expect(html).toContain('API keys e valores de autenticação dos providers');
  expect(html).not.toContain('Providers e API keys');
  expect(html).not.toContain('Metadados de gravações e memórias');
  expect(html.indexOf('Memórias do usuário e dos projetos')).toBeGreaterThan(html.indexOf('Permanece privado neste computador'));
});
