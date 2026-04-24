export type ListingCategory = 'research' | 'dev-tools' | 'communication' | 'creative' | 'data';

export interface ListingFixture {
  title: string;
  description: string;
  tags: string[];
  /** Price in cents. 0 = free. */
  priceCents: number;
  /** Matches an AgentFixture.name or AgencyFixture.name. */
  entityType: 'agent' | 'agency';
  entityName: string;
}

export const LISTING_FIXTURES: ListingFixture[] = [
  {
    title: 'Assistente de Pesquisa Web',
    description: 'Agente para pesquisas com citação de fontes. Ideal para analistas.',
    tags: ['research', 'web'],
    priceCents: 0,
    entityType: 'agent',
    entityName: 'Web Research',
  },
  {
    title: 'Revisor de Código Sênior',
    description: 'Review automático focado em bugs > security > style.',
    tags: ['dev-tools', 'code-review'],
    priceCents: 499,
    entityType: 'agent',
    entityName: 'Code Reviewer',
  },
  {
    title: 'Redator de Emails Profissionais',
    description: 'Transforma bullets em emails cordiais e objetivos.',
    tags: ['communication', 'email'],
    priceCents: 0,
    entityType: 'agent',
    entityName: 'Email Writer',
  },
  {
    title: 'Analista de Dados (CSV/JSON)',
    description: 'Leitura de datasets e extração de padrões.',
    tags: ['data', 'analytics'],
    priceCents: 299,
    entityType: 'agent',
    entityName: 'Data Analyst',
  },
  {
    title: 'Pipeline de Research de Produto',
    description: 'Fluxo completo: pesquisa online → análise quantitativa.',
    tags: ['research', 'pipeline'],
    priceCents: 999,
    entityType: 'agency',
    entityName: 'Product Research Pipeline',
  },
  {
    title: 'Workflow de Conteúdo Editorial',
    description: 'Criação criativa + redação final em email. Ideal para marketing.',
    tags: ['creative', 'content'],
    priceCents: 799,
    entityType: 'agency',
    entityName: 'Content Workflow',
  },
];
