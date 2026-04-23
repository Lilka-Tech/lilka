/**
 * Fixture de agentes do seed demo.
 *
 * O shape não espelha 1:1 o `AgentCreateData` do domínio — aqui usamos
 * nomes canônicos (modelName, toolNames) que são resolvidos em runtime
 * pelo `AgentSeeder` via `QueryModelsUseCase` / `QueryToolsUseCase`. Se o
 * model/tool não estiver cadastrado, o seeder loga um warn e segue em
 * frente (modelo é opcional; tools são opcionais também).
 */
export interface AgentFixture {
  name: string;
  description: string;
  systemPrompt: string;
  temperature: number;
  /** Nome canônico do modelo (resolvido para modelId via QueryModelsUseCase). */
  modelName: string;
  /** Nomes canônicos de tools (resolvidos para toolIds via QueryToolsUseCase). */
  toolNames: string[];
}

export const AGENT_FIXTURES: AgentFixture[] = [
  {
    name: 'Web Research',
    description: 'Pesquisa online, cita fontes, responde perguntas factuais.',
    systemPrompt:
      'Você é um pesquisador. Use webSearch quando precisar de informação atual. Sempre cite fontes com URL.',
    temperature: 0.3,
    modelName: 'claude-sonnet-4-6',
    toolNames: ['webSearch'],
  },
  {
    name: 'Code Reviewer',
    description: 'Revisa código e aponta bugs, style, security.',
    systemPrompt:
      'Você é um revisor de código sênior. Analise diffs. Report: bugs > security > style. Seja direto.',
    temperature: 0.2,
    modelName: 'claude-opus-4-7',
    toolNames: ['readFile', 'grep'],
  },
  {
    name: 'Email Writer',
    description: 'Redige emails profissionais a partir de bullets.',
    systemPrompt:
      'Você é um redator profissional. Receba bullets, produza email conciso, cordial, objetivo.',
    temperature: 0.5,
    modelName: 'claude-haiku-4-5',
    toolNames: [],
  },
  {
    name: 'Data Analyst',
    description: 'Analisa arquivos CSV/JSON, produz insights.',
    systemPrompt:
      'Você é analista. Leia dados, identifique padrões, sumarize em numbers + bullets.',
    temperature: 0.3,
    modelName: 'claude-opus-4-7',
    toolNames: ['readFile'],
  },
  {
    name: 'Creative Writer',
    description: 'Escreve conteúdo criativo — posts, taglines, narrativas curtas.',
    systemPrompt:
      'Você é um escritor criativo. Tom envolvente, metáforas, ritmo. Brevidade sobre palavras bonitas.',
    temperature: 0.8,
    modelName: 'claude-sonnet-4-6',
    toolNames: [],
  },
];
