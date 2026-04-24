/**
 * Fixture de agências do seed demo.
 *
 * Observação de domínio: hoje o `CreateAgencyUseCase` cria apenas o shell
 * da agência + 2 steps placeholders (Entrypoint/Output) com `agentId=null`.
 * Ou seja, esse fixture NÃO faz wiring de agentes em steps. `agentNames`
 * é metadata usada pelo `AgencySeeder` para validar que os agentes
 * referenciados existem antes de criar a agência — se não existirem, o
 * seeder joga um erro ("Run AgentSeeder first"). O wiring real (atribuir
 * `agentId` aos steps) fica para uma task posterior que use
 * `UpdateStepUseCase`.
 */
export interface AgencyFixture {
  name: string;
  description: string;
  /** Nomes de agentes (AgentFixture.name) que devem existir antes do seed. */
  agentNames: string[];
}

export const AGENCY_FIXTURES: AgencyFixture[] = [
  {
    name: 'Product Research Pipeline',
    description: 'Pesquisa de produto: coleta online → análise quantitativa.',
    agentNames: ['Web Research', 'Data Analyst'],
  },
  {
    name: 'Content Workflow',
    description: 'Conteúdo editorial: escrita criativa → versão email final.',
    agentNames: ['Creative Writer', 'Email Writer'],
  },
];
