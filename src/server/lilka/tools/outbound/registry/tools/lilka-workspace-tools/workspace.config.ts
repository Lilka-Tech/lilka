import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.type.js';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool-groups.const';

export const WorkspaceToolSchemas: Record<string, Omit<ToolDefinition, 'execute'>> = {
  list_agencies: {
    name: 'list_agencies',
    group: WORKSPACE_TOOL_GROUP,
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
    group: WORKSPACE_TOOL_GROUP,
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
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Listar todos os steps (etapas) de uma agência específica. Retorna id, nome, descrição, ' +
      'order (posição na sequência), agentId (agente atribuído), parentId (se é step paralelo), ' +
      'e subAgencyId (sub-agência anexada). Use para ver a estrutura atual de uma agência antes de modificá-la.',
    parametersSchema: {
      type: 'object',
      properties: {
        agencyId: { type: 'string', description: 'string da agência cujos steps serão listados' },
      },
      required: ['agencyId'],
    },
  },

  create_agency: {
    name: 'create_agency',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Criar uma nova agência (workflow). Uma agência é um pipeline de steps sequenciais onde cada step ' +
      'é executado por um agente especializado. O output de um step alimenta o próximo. ' +
      'IMPORTANTE: Após criar a agência, você DEVE criar os agentes (create_agent) e os steps (create_step) ' +
      'para que a agência funcione. Uma agência sem steps é inútil.',
    parametersSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Nome da agência (ex: "Transformando Ideias em Roteiro")',
        },
        description: {
          type: 'string',
          description: 'Descrição detalhada do propósito e funcionamento da agência',
        },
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
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Criar um novo agente (persona de IA). Cada agente tem um papel especializado definido pelo systemPrompt. ' +
      'Agentes são usados dentro de steps de agências para executar tarefas específicas. ' +
      'Ao criar, defina um systemPrompt detalhado explicando o papel, estilo de resposta e formato de output esperado. ' +
      'Após criar, guarde o ID retornado para usar em create_step.',
    parametersSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Nome descritivo do agente (ex: "Pesquisador de Tendências", "Roteirista")',
        },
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
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Criar um novo step (etapa) dentro de uma agência. Steps são executados sequencialmente pela ordem (order). ' +
      'Cada step recebe o output do step anterior como input e deve ter um agente atribuído (agentId). ' +
      'FLUXO CORRETO: 1) Criar agentes com create_agent, 2) Criar agência com create_agency, ' +
      '3) Criar steps com create_step usando os IDs dos agentes e da agência. ' +
      'O step order=0 é o primeiro a executar (recebe o input inicial do usuário).',
    parametersSchema: {
      type: 'object',
      properties: {
        agencyId: { type: 'string', description: 'string da agência onde o step será adicionado' },
        name: {
          type: 'string',
          description: 'Nome descritivo do step (ex: "Pesquisa de Mercado", "Redação do Roteiro")',
        },
        order: {
          type: 'number',
          description:
            'Posição do step na sequência de execução (começa em 0). ' +
            'Order 0 = primeiro step, 1 = segundo, etc. Steps sem order são adicionados ao final.',
        },
        agentId: {
          type: 'string',
          description:
            'string do agente que executará este step. Obtenha o ID ao criar o agente com create_agent ' +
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
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Adicionar um step paralelo como filho de um step existente. Steps paralelos executam simultaneamente ' +
      'no mesmo ponto do workflow. Útil quando múltiplas tarefas independentes precisam rodar ao mesmo tempo ' +
      '(ex: pesquisa web + análise de tendências ao mesmo tempo).',
    parametersSchema: {
      type: 'object',
      properties: {
        agencyId: { type: 'string', description: 'string da agência' },
        parentStepId: {
          type: 'string',
          description: 'string do step pai ao qual este step paralelo será adicionado',
        },
        name: { type: 'string', description: 'Nome do step paralelo' },
      },
      required: ['agencyId', 'parentStepId', 'name'],
    },
  },

  set_step_sub_agency: {
    name: 'set_step_sub_agency',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Anexar uma sub-agência a um step. A sub-agência é um workflow completo que será executado como parte ' +
      'do step. Útil para compor workflows complexos onde um step precisa executar outro pipeline inteiro.',
    parametersSchema: {
      type: 'object',
      properties: {
        stepId: { type: 'string', description: 'string do step que receberá a sub-agência' },
        subAgencyId: {
          type: 'string',
          description: 'string da agência que será usada como sub-agência',
        },
      },
      required: ['stepId', 'subAgencyId'],
    },
  },

  create_command: {
    name: 'create_command',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Criar um comando (atalho) para um agente. Comandos permitem executar um agente com um template ' +
      'de input pré-configurado. O template pode conter {{input}} como placeholder para o input do usuário. ' +
      'Ex: template "Resuma o seguinte texto: {{input}}" permite ao usuário colar um texto e o agente resumirá.',
    parametersSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Nome do comando (ex: "Resumir Texto", "Gerar Ideias")',
        },
        description: { type: 'string', description: 'Descrição do que o comando faz' },
        agentId: { type: 'string', description: 'string do agente que executará o comando' },
        inputTemplate: {
          type: 'string',
          description:
            'Template do input com {{input}} como placeholder. Ex: "Traduza para inglês: {{input}}"',
        },
      },
      required: ['name', 'description', 'agentId'],
    },
  },

  update_agency: {
    name: 'update_agency',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Atualizar uma agência existente. Permite alterar nome e descrição. ' +
      'Use list_agencies para encontrar o ID da agência.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'string da agência a atualizar' },
        name: { type: 'string', description: 'Novo nome' },
        description: { type: 'string', description: 'Nova descrição' },
      },
      required: ['id'],
    },
  },

  update_agent: {
    name: 'update_agent',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Atualizar um agente existente. Permite alterar nome, descrição e system prompt. ' +
      'Use list_agents para encontrar o ID do agente.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'string do agente a atualizar' },
        name: { type: 'string', description: 'Novo nome' },
        description: { type: 'string', description: 'Nova descrição' },
        systemPrompt: { type: 'string', description: 'Novo system prompt' },
      },
      required: ['id'],
    },
  },

  update_step: {
    name: 'update_step',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Atualizar um step existente. Permite alterar nome, descrição, agente atribuído, sub-agência ' +
      'e número de reexecuções. Use list_steps para encontrar o ID do step.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'string do step a atualizar' },
        name: { type: 'string', description: 'Novo nome' },
        description: { type: 'string', description: 'Nova descrição' },
        agentId: { type: 'string', description: 'string do novo agente a atribuir' },
        subAgencyId: { type: 'string', description: 'string da sub-agência a anexar' },
        numberOfReexecutions: {
          type: 'number',
          description: 'Número de vezes que o step deve ser reexecutado',
        },
      },
      required: ['id'],
    },
  },

  delete_agency: {
    name: 'delete_agency',
    group: WORKSPACE_TOOL_GROUP,
    description: 'Deletar uma agência e todos os seus steps. Esta ação é irreversível.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'string da agência a deletar' },
      },
      required: ['id'],
    },
  },

  delete_agent: {
    name: 'delete_agent',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Deletar um agente. CUIDADO: se o agente estiver atribuído a steps, esses steps ficarão sem agente.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'string do agente a deletar' },
      },
      required: ['id'],
    },
  },

  delete_step: {
    name: 'delete_step',
    group: WORKSPACE_TOOL_GROUP,
    description: 'Deletar um step de uma agência.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'string do step a deletar' },
      },
      required: ['id'],
    },
  },

  list_skills: {
    name: 'list_skills',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Listar todas as skills do workspace. Retorna id, nome, descrição e grupo de cada skill. ' +
      'Skills são templates reutilizáveis de prompts que podem ser atribuídas a agentes.',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
  },

  list_skill_groups: {
    name: 'list_skill_groups',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Listar todos os grupos de skills. Retorna id, nome, descrição e ícone de cada grupo. ' +
      'Use para organizar skills em categorias.',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
  },

  create_skill: {
    name: 'create_skill',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Criar uma nova skill. Skills são templates de prompts reutilizáveis que podem ser atribuídas a agentes. ' +
      'Opcionalmente associe a um grupo existente usando groupId (obtenha via list_skill_groups).',
    parametersSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Nome da skill (ex: "Resumir Texto", "Análise de Código")',
        },
        description: { type: 'string', description: 'Descrição do que a skill faz' },
        groupId: {
          type: 'string',
          description: 'string do grupo de skills (opcional, use list_skill_groups para ver grupos)',
        },
      },
      required: ['name', 'description'],
    },
  },

  update_skill: {
    name: 'update_skill',
    group: WORKSPACE_TOOL_GROUP,
    description: 'Atualizar uma skill existente. Use list_skills para encontrar o ID.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'string da skill a atualizar' },
        name: { type: 'string', description: 'Novo nome' },
        description: { type: 'string', description: 'Nova descrição' },
        groupId: {
          type: 'string',
          description: 'string do novo grupo (ou null para remover do grupo)',
        },
      },
      required: ['id'],
    },
  },

  delete_skill: {
    name: 'delete_skill',
    group: WORKSPACE_TOOL_GROUP,
    description: 'Deletar uma skill e seus arquivos associados. Esta ação é irreversível.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'string da skill a deletar' },
      },
      required: ['id'],
    },
  },

  list_mcps: {
    name: 'list_mcps',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Listar todos os servidores MCP (Model Context Protocol) configurados. ' +
      'Retorna id, nome, tipo de transporte (stdio/sse) e conexão de cada MCP. ' +
      'MCPs fornecem ferramentas externas que podem ser usadas por agentes.',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
  },

  create_mcp: {
    name: 'create_mcp',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Criar e conectar um novo servidor MCP. Dois tipos de transporte: ' +
      '"stdio" (executa um comando local, ex: bunx @modelcontextprotocol/server-filesystem) ou ' +
      '"sse" (conecta a uma URL HTTP). Para stdio, forneça command e args. Para sse, forneça url.',
    parametersSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Nome identificador do MCP (ex: "filesystem", "github")',
        },
        transport: {
          type: 'string',
          enum: ['stdio', 'sse'],
          description: 'Tipo de transporte: "stdio" (comando local) ou "sse" (HTTP)',
        },
        command: {
          type: 'string',
          description: 'Comando a executar (para stdio). Ex: "bunx", "node"',
        },
        args: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Argumentos do comando (para stdio). Ex: ["@modelcontextprotocol/server-filesystem", "/tmp"]',
        },
        url: {
          type: 'string',
          description: 'URL do servidor SSE (para sse). Ex: "http://localhost:3001/sse"',
        },
        envData: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description:
            'Variáveis de ambiente para o processo (para stdio). Ex: { "API_KEY": "..." }',
        },
      },
      required: ['name', 'transport'],
    },
  },

  update_mcp: {
    name: 'update_mcp',
    group: WORKSPACE_TOOL_GROUP,
    description: 'Atualizar um servidor MCP existente. Use list_mcps para encontrar o ID.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'string do MCP a atualizar' },
        name: { type: 'string', description: 'Novo nome' },
        transport: {
          type: 'string',
          enum: ['stdio', 'sse'],
          description: 'Novo tipo de transporte',
        },
        command: { type: 'string', description: 'Novo comando (para stdio)' },
        args: {
          type: 'array',
          items: { type: 'string' },
          description: 'Novos argumentos (para stdio)',
        },
        url: { type: 'string', description: 'Nova URL (para sse)' },
        envData: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description: 'Novas variáveis de ambiente',
        },
      },
      required: ['id'],
    },
  },

  delete_mcp: {
    name: 'delete_mcp',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Desconectar e deletar um servidor MCP. Remove todas as ferramentas registradas pelo MCP. ' +
      'Esta ação é irreversível.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'string do MCP a deletar' },
      },
      required: ['id'],
    },
  },

  list_triggers: {
    name: 'list_triggers',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Listar todos os triggers de filesystem. Triggers monitoram pastas e iniciam ' +
      'automaticamente a execução de uma agência quando arquivos são adicionados ou modificados.',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
  },

  create_trigger: {
    name: 'create_trigger',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Criar um trigger de filesystem. Monitora uma pasta e executa uma agência automaticamente ' +
      'quando arquivos são adicionados ou modificados. Use list_agencies para obter o agencyId.',
    parametersSchema: {
      type: 'object',
      properties: {
        folderPath: {
          type: 'string',
          description: 'Caminho da pasta a monitorar (ex: "~/Downloads", "./input")',
        },
        agencyId: {
          type: 'string',
          description: 'string da agência a executar quando um arquivo é detectado',
        },
        isActive: { type: 'boolean', description: 'Se o trigger está ativo (padrão: true)' },
        watchForAdditions: {
          type: 'boolean',
          description: 'Monitorar adição de arquivos (padrão: true)',
        },
        watchForModifications: {
          type: 'boolean',
          description: 'Monitorar modificação de arquivos (padrão: false)',
        },
        filePattern: {
          type: 'string',
          description: 'Glob pattern para filtrar arquivos (ex: "*.pdf", "*.{jpg,png}"). Opcional.',
        },
      },
      required: ['folderPath', 'agencyId'],
    },
  },

  update_trigger: {
    name: 'update_trigger',
    group: WORKSPACE_TOOL_GROUP,
    description: 'Atualizar um trigger existente. Use list_triggers para encontrar o ID.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'string do trigger a atualizar' },
        folderPath: { type: 'string', description: 'Novo caminho da pasta' },
        agencyId: { type: 'string', description: 'string da nova agência' },
        isActive: { type: 'boolean', description: 'Ativar ou desativar' },
        watchForAdditions: { type: 'boolean', description: 'Monitorar adições' },
        watchForModifications: { type: 'boolean', description: 'Monitorar modificações' },
        filePattern: { type: 'string', description: 'Novo glob pattern' },
      },
      required: ['id'],
    },
  },

  delete_trigger: {
    name: 'delete_trigger',
    group: WORKSPACE_TOOL_GROUP,
    description: 'Deletar um trigger. O monitoramento da pasta será interrompido.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'string do trigger a deletar' },
      },
      required: ['id'],
    },
  },

  list_tasks: {
    name: 'list_tasks',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Listar todas as tasks do workspace. Retorna id, tipo, status, agência associada e timestamps. ' +
      'Tasks representam execuções de agências.',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
  },

  get_task: {
    name: 'get_task',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Buscar uma task específica por ID. Retorna todos os detalhes incluindo input, output e status. ' +
      'Use para verificar o resultado de uma execução após usar execute_task.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'string da task' },
      },
      required: ['id'],
    },
  },

  create_task: {
    name: 'create_task',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Criar uma nova task para execução. A task é criada com status "pending". ' +
      'Use execute_task para iniciar a execução. Para executar uma agência, ' +
      'defina type="agency" e forneça o agencyId.',
    parametersSchema: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          enum: ['raw', 'agency', 'command'],
          description:
            'Tipo da task: "agency" para executar uma agência, "command" para executar um comando, "raw" para chat direto',
        },
        agencyId: {
          type: 'string',
          description: 'string da agência (obrigatório para type="agency")',
        },
        commandId: {
          type: 'string',
          description: 'string do comando (obrigatório para type="command")',
        },
        input: { type: 'string', description: 'Input/prompt inicial para a execução' },
      },
      required: ['type'],
    },
  },

  execute_task: {
    name: 'execute_task',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Iniciar a execução de uma task pendente (fire-and-forget). Retorna imediatamente com o status "running". ' +
      'Use get_task para verificar o resultado posteriormente. A task deve estar com status "pending".',
    parametersSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'string da task a executar' },
      },
      required: ['taskId'],
    },
  },

  list_tasks_by_agency: {
    name: 'list_tasks_by_agency',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Listar todas as tasks de uma agência específica. Útil para ver o histórico de execuções de uma agência.',
    parametersSchema: {
      type: 'object',
      properties: {
        agencyId: { type: 'string', description: 'string da agência' },
      },
      required: ['agencyId'],
    },
  },

  list_tasks_by_status: {
    name: 'list_tasks_by_status',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Listar tasks filtradas por status. Use para encontrar tasks pendentes, em execução, completadas ou com erro.',
    parametersSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['pending', 'running', 'completed', 'failed'],
          description: 'Status para filtrar',
        },
      },
      required: ['status'],
    },
  },
};
