import type { ToolDefinition } from './types/tool.type.js';

export const WorkspaceToolSchemas: Record<string, Omit<ToolDefinition, 'execute'>> = {
  // ── READ ──────────────────────────────────────────────────────────────
  list_agencies: {
    name: 'list_agencies',
    group: 'workspace',
    description:
      'Listar todas as agências do workspace. Retorna id, nome e descrição de cada agência. ' +
      'Use para descobrir agências existentes antes de criar ou modificar. ' +
      'Cada agência é um workflow com steps sequenciais executados por agentes.',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
  },

  list_agents: {
    name: 'list_agents',
    group: 'workspace',
    description:
      'Listar todos os agentes do workspace. Retorna id, nome e descrição de cada agente. ' +
      'Agentes são personas de IA com system prompt e modelo próprios. ' +
      'Use para encontrar agentes existentes que podem ser reutilizados em steps de agências.',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
  },

  list_steps: {
    name: 'list_steps',
    group: 'workspace',
    description:
      'Listar todos os steps (etapas) de uma agência específica. Retorna id, nome, descrição, ' +
      'order (posição na sequência), agentId (agente atribuído), parentId (se é step paralelo), ' +
      'e subAgencyId (sub-agência anexada). Use para ver a estrutura atual de uma agência antes de modificá-la.',
    parametersSchema: {
      type: 'object',
      properties: {
        agencyId: { type: 'string', description: 'UUID da agência cujos steps serão listados' },
      },
      required: ['agencyId'],
    },
  },

  // ── CREATE ────────────────────────────────────────────────────────────
  create_agency: {
    name: 'create_agency',
    group: 'workspace',
    description:
      'Criar uma nova agência (workflow). Uma agência é um pipeline de steps sequenciais onde cada step ' +
      'é executado por um agente especializado. O output de um step alimenta o próximo. ' +
      'IMPORTANTE: Após criar a agência, você DEVE criar os agentes (create_agent) e os steps (create_step) ' +
      'para que a agência funcione. Uma agência sem steps é inútil.',
    parametersSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Nome da agência (ex: "Transformando Ideias em Roteiro")' },
        description: { type: 'string', description: 'Descrição detalhada do propósito e funcionamento da agência' },
        outputPath: {
          type: 'string',
          description:
            'Caminho do diretório onde os RESULTADOS da execução serão salvos (não onde a agência é armazenada). ' +
            'Ex: "~/Downloads", "./output". Padrão: ./output',
        },
      },
      required: ['name', 'description'],
    },
  },

  create_agent: {
    name: 'create_agent',
    group: 'workspace',
    description:
      'Criar um novo agente (persona de IA). Cada agente tem um papel especializado definido pelo systemPrompt. ' +
      'Agentes são usados dentro de steps de agências para executar tarefas específicas. ' +
      'Ao criar, defina um systemPrompt detalhado explicando o papel, estilo de resposta e formato de output esperado. ' +
      'Após criar, guarde o ID retornado para usar em create_step.',
    parametersSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Nome descritivo do agente (ex: "Pesquisador de Tendências", "Roteirista")' },
        description: { type: 'string', description: 'Descrição curta do papel do agente' },
        systemPrompt: {
          type: 'string',
          description:
            'Instruções detalhadas para o agente. Defina: papel, especialidade, formato de output esperado, ' +
            'tom de voz, e como deve processar o input recebido. Quanto mais detalhado, melhor o resultado.',
        },
      },
      required: ['name', 'description', 'systemPrompt'],
    },
  },

  create_step: {
    name: 'create_step',
    group: 'workspace',
    description:
      'Criar um novo step (etapa) dentro de uma agência. Steps são executados sequencialmente pela ordem (order). ' +
      'Cada step recebe o output do step anterior como input e deve ter um agente atribuído (agentId). ' +
      'FLUXO CORRETO: 1) Criar agentes com create_agent, 2) Criar agência com create_agency, ' +
      '3) Criar steps com create_step usando os IDs dos agentes e da agência. ' +
      'O step order=0 é o primeiro a executar (recebe o input inicial do usuário).',
    parametersSchema: {
      type: 'object',
      properties: {
        agencyId: { type: 'string', description: 'UUID da agência onde o step será adicionado' },
        name: { type: 'string', description: 'Nome descritivo do step (ex: "Pesquisa de Mercado", "Redação do Roteiro")' },
        order: {
          type: 'number',
          description:
            'Posição do step na sequência de execução (começa em 0). ' +
            'Order 0 = primeiro step, 1 = segundo, etc. Steps sem order são adicionados ao final.',
        },
        agentId: {
          type: 'string',
          description:
            'UUID do agente que executará este step. Obtenha o ID ao criar o agente com create_agent ' +
            'ou ao listar agentes com list_agents. Sem agente, o step não pode executar.',
        },
        description: {
          type: 'string',
          description: 'Descrição do que este step faz e qual output produz para o próximo step',
        },
      },
      required: ['agencyId', 'name'],
    },
  },

  add_parallel_step: {
    name: 'add_parallel_step',
    group: 'workspace',
    description:
      'Adicionar um step paralelo como filho de um step existente. Steps paralelos executam simultaneamente ' +
      'no mesmo ponto do workflow. Útil quando múltiplas tarefas independentes precisam rodar ao mesmo tempo ' +
      '(ex: pesquisa web + análise de tendências ao mesmo tempo).',
    parametersSchema: {
      type: 'object',
      properties: {
        agencyId: { type: 'string', description: 'UUID da agência' },
        parentStepId: { type: 'string', description: 'UUID do step pai ao qual este step paralelo será adicionado' },
        name: { type: 'string', description: 'Nome do step paralelo' },
      },
      required: ['agencyId', 'parentStepId', 'name'],
    },
  },

  set_step_sub_agency: {
    name: 'set_step_sub_agency',
    group: 'workspace',
    description:
      'Anexar uma sub-agência a um step. A sub-agência é um workflow completo que será executado como parte ' +
      'do step. Útil para compor workflows complexos onde um step precisa executar outro pipeline inteiro.',
    parametersSchema: {
      type: 'object',
      properties: {
        stepId: { type: 'string', description: 'UUID do step que receberá a sub-agência' },
        subAgencyId: { type: 'string', description: 'UUID da agência que será usada como sub-agência' },
      },
      required: ['stepId', 'subAgencyId'],
    },
  },

  create_command: {
    name: 'create_command',
    group: 'workspace',
    description:
      'Criar um comando (atalho) para um agente. Comandos permitem executar um agente com um template ' +
      'de input pré-configurado. O template pode conter {{input}} como placeholder para o input do usuário. ' +
      'Ex: template "Resuma o seguinte texto: {{input}}" permite ao usuário colar um texto e o agente resumirá.',
    parametersSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Nome do comando (ex: "Resumir Texto", "Gerar Ideias")' },
        description: { type: 'string', description: 'Descrição do que o comando faz' },
        agentId: { type: 'string', description: 'UUID do agente que executará o comando' },
        inputTemplate: {
          type: 'string',
          description: 'Template do input com {{input}} como placeholder. Ex: "Traduza para inglês: {{input}}"',
        },
      },
      required: ['name', 'description', 'agentId'],
    },
  },

  // ── UPDATE ────────────────────────────────────────────────────────────
  update_agency: {
    name: 'update_agency',
    group: 'workspace',
    description:
      'Atualizar uma agência existente. Permite alterar nome e descrição. ' +
      'Use list_agencies para encontrar o ID da agência.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'UUID da agência a atualizar' },
        name: { type: 'string', description: 'Novo nome' },
        description: { type: 'string', description: 'Nova descrição' },
      },
      required: ['id'],
    },
  },

  update_agent: {
    name: 'update_agent',
    group: 'workspace',
    description:
      'Atualizar um agente existente. Permite alterar nome, descrição e system prompt. ' +
      'Use list_agents para encontrar o ID do agente.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'UUID do agente a atualizar' },
        name: { type: 'string', description: 'Novo nome' },
        description: { type: 'string', description: 'Nova descrição' },
        systemPrompt: { type: 'string', description: 'Novo system prompt' },
      },
      required: ['id'],
    },
  },

  update_step: {
    name: 'update_step',
    group: 'workspace',
    description:
      'Atualizar um step existente. Permite alterar nome, descrição, agente atribuído, sub-agência ' +
      'e número de reexecuções. Use list_steps para encontrar o ID do step.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'UUID do step a atualizar' },
        name: { type: 'string', description: 'Novo nome' },
        description: { type: 'string', description: 'Nova descrição' },
        agentId: { type: 'string', description: 'UUID do novo agente a atribuir' },
        subAgencyId: { type: 'string', description: 'UUID da sub-agência a anexar' },
        numberOfReexecutions: { type: 'number', description: 'Número de vezes que o step deve ser reexecutado' },
      },
      required: ['id'],
    },
  },

  // ── DELETE ────────────────────────────────────────────────────────────
  delete_agency: {
    name: 'delete_agency',
    group: 'workspace',
    description: 'Deletar uma agência e todos os seus steps. Esta ação é irreversível.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'UUID da agência a deletar' },
      },
      required: ['id'],
    },
  },

  delete_agent: {
    name: 'delete_agent',
    group: 'workspace',
    description:
      'Deletar um agente. CUIDADO: se o agente estiver atribuído a steps, esses steps ficarão sem agente.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'UUID do agente a deletar' },
      },
      required: ['id'],
    },
  },

  delete_step: {
    name: 'delete_step',
    group: 'workspace',
    description: 'Deletar um step de uma agência.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'UUID do step a deletar' },
      },
      required: ['id'],
    },
  },
};
