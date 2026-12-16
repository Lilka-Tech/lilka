export const landingCopy = {
  nav: {
    company: 'Lilka Tech',
    pillars: 'Pilares',
    context: 'Contexto',
    agencies: 'Agências',
    tools: 'Tools',
    dotagents: 'dotagents',
    security: 'Segurança',
  },
  // Seção 1 — Hero: Posicionamento Direto + Alfinetada Inicial
  hero: {
    id: 'top',
    eyebrow: 'Runtime agêntico local-first · padrão dotagents',
    title: 'Runtime agêntico sem caixa-preta. Clareza, controle e simplicidade.',
    subtitle:
      'Troque de contexto sem perder o fio, rode agências com processos definidos e veja exatamente o que cada agente faz, qual tool chama e por que chama.',
    jab: 'Menos "GrokBot solto falando sozinho num grupo de WhatsApp de agentes", mais sistema que você entende e controla.',
    ctaSecondary: 'Ver como funciona',
    screenshot: {
      src: '/assets/tours/transparency.jpg',
      alt: 'Interface real do Lilka mostrando o projeto Northwind Billing, o agente Collector via ACP, o raciocínio e a trilha completa de chamadas de tools.',
      caption: 'App desktop real: contexto ativo (Northwind Billing), agente Collector · ACP e trilha completa de tool calls — sem render conceitual.',
    },
  },
  // Seção 2 — Clareza, Controle e Simplicidade (A Proposta Central)
  pillars: {
    id: 'pilares',
    label: 'Proposta central',
    title: 'Clareza, controle e simplicidade para uso real.',
    lead: 'Agente confiável não nasce de mistério. Nasce de regras legíveis, limites explícitos e menos ruído entre você e o trabalho.',
    items: [
      {
        name: 'Clareza',
        body: 'Nada de prompts ocultos, comportamentos secretos ou abstrações que parecem mágica até quebrarem. Você vê e lê como tudo funciona.',
      },
      {
        name: 'Controle',
        body: 'Permissões explícitas por agente, limites claros e processos com regras definidas — não um agente improvisando além da conta.',
      },
      {
        name: 'Simplicidade',
        body: 'Sem over-engineering, sem telas labirínticas e sem complicar o que pode ser direto e legível.',
      },
    ],
    contrast: {
      competitorLabel: 'GrokBot & modinhas',
      competitorBody: 'Enchem o contexto de tralha, torcem para dar certo e chamam alucinação de "autonomia 10x".',
      lilkaLabel: 'Lilka',
      lilkaBody: 'Mecanismo visível, escopo definido e simplicidade que sustenta o uso diário.',
    },
    tour: {
      caption: 'Permissões explícitas no Commit Agent: git_diff e git_log habilitados; git_push, git_reset e remoção destrutiva desligados.',
      alt: 'Painel real de permissões do Commit Agent no Lilka exibindo switches individuais por tool de git.',
    },
  },
  // Seção 3 — Context Switch e Personalização Explícita dos Agentes
  context: {
    id: 'contexto',
    label: 'Context switch e agentes',
    title: 'Troque de contexto sem recomeçar do zero. Personalize agentes às claras.',
    lead: 'O comportamento de cada agente sai do que você configurou — não de estado escondido em algum canto do histórico.',
    highlights: [
      {
        name: 'Context switch sem atrito',
        body: 'Alterne entre projetos, tarefas, agentes ou agências mantendo o foco no que importa, sem reexplicar o projeto inteiro a cada troca.',
      },
      {
        name: 'Personalização explícita',
        body: 'Modelo, diretrizes, permissões, skills, tools e MCPs configurados às claras — o comportamento vem do que foi definido, não de mágica implícita.',
      },
    ],
    tour: {
      caption: 'Troca de contexto no projeto Northwind Billing com veredito e evidências por arquivo e linha direto na conversa.',
      alt: 'Tela real do Lilka mostrando troca de contexto no projeto Northwind Billing com lista de conversas, agências e evidências por arquivo e linha.',
    },
    agentShot: {
      src: '/images/lilka-agents-current.png',
      alt: 'Tela real de configuração do agente Reviewer no Lilka com seções explícitas de Prompt, Identity, Runtime context tools e Capabilities.',
      caption: 'Configuração explícita por agente: prompt, identidade, capacidades e grupos de tools editáveis no mesmo lugar.',
    },
  },
  // Seção 4 — Agências: Processos Definidos e Autônomos
  agencies: {
    id: 'agencias',
    label: 'Agências',
    title: 'Processos definidos e autônomos.',
    jab: 'Agência não é uma mesa-redonda onde cinco LLMs filosofam entre si e ninguém assume a responsabilidade.',
    points: [
      'Agências organizam etapas, papéis e regras explícitas de avanço e revisão — incluindo loops de revisão quando algo precisa voltar para correção.',
      'Autonomia dentro de trilhos claros: o processo executa com independência sem virar bagunça nem exigir microgerenciamento constante.',
    ],
    flow: {
      label: 'Fluxo da Dev Task Agency',
      steps: [
        { step: '01', name: 'Coleta', role: 'Collector', note: 'Lê código, testes e histórico git' },
        { step: '02', name: 'Plano', role: 'Planner', note: 'Define etapas e critérios objetivos' },
        { step: '03', name: 'Execução', role: 'Executor', note: 'Implementa e valida passo a passo' },
        { step: '04', name: 'Revisão', role: 'Reviewer', note: 'Gate: aprova ou devolve (até 3x)', isGate: true },
        { step: '05', name: 'Entrega', role: 'Commit Agent', note: 'Commit escopado sem push acidental' },
      ],
      loopNote: 'Loop explícito: se a revisão reprovar, a tarefa volta para Execução com os achados objetivos.',
    },
    tour: {
      caption: 'Dev Task Agency no app: etapas ligadas em sequência e o gate Review configurado com agente Reviewer e até 3 retornos para Execute.',
      alt: 'Canvas real da Dev Task Agency no Lilka exibindo etapas conectadas e o modal de revisão com retries configurados.',
    },
  },
  // Seção 5 — Clareza nas Tools, Mecanismos e Integrações (Discovery em Escala Mínima)
  tools: {
    id: 'tools',
    label: 'Tools e mecanismos',
    title: 'Clareza nas tools, nos mecanismos e nas integrações.',
    items: [
      {
        name: 'Tools e mecanismos explícitos',
        body: 'Visibilidade clara do que existe no catálogo, do que cada agente pode acionar e da sequência exata executada em cada rodada.',
      },
      {
        name: 'Integração limpa',
        body: 'Suporte a MCPs, scripts adaptados e configurações do projeto sem gambiarras escondidas nem wrappers opacos.',
      },
    ],
    discoveryNote: 'Nota sobre discovery: é apenas uma pequena engrenagem de apoio quando faz sentido localizar algo — nunca o centro do produto.',
    tour: {
      caption: 'Trilha real de execução: cada chamada de tool (file_list, file_search, git_log, file_read_range) com duração e status visíveis.',
      alt: 'Execução real no Lilka exibindo a trilha detalhada de tool calls com tempos de resposta e status concluído.',
    },
  },
  // Seção 6 — Padrão dotagents (.agents/ e ~/.agents/)
  dotagents: {
    id: 'dotagents',
    label: 'Padrão dotagents',
    title: 'Organização em .agents/ e ~/.agents/: portável, versionável e sem mistura.',
    paragraphs: [
      'A configuração do projeto vive em .agents/, legível e versionável no Git para compartilhar agentes, agências, skills, tools, MCPs e comandos com o time inteiro.',
      'O que é pessoal fica em ~/.agents/ na sua máquina — separação direta entre o processo compartilhado do repositório e suas preferências, credenciais e memória local.',
    ],
    trees: {
      shared: {
        root: '.agents/',
        badge: 'Compartilhado · Git',
        note: 'Versionado no repositório e reutilizado pelo time.',
        entries: [
          { path: 'agents/', desc: 'papéis, modelos e limites por agente' },
          { path: 'agencies/', desc: 'etapas, gates e regras de revisão' },
          { path: 'skills/', desc: 'instruções reutilizáveis do projeto' },
          { path: 'tools/', desc: 'scripts adaptados e catálogos locais' },
          { path: 'mcps/', desc: 'integrações MCP do repositório' },
          { path: 'commands/', desc: 'atalhos versionados do time' },
        ],
      },
      local: {
        root: '~/.agents/',
        badge: 'Local · sua máquina',
        note: 'Fica fora do repositório compartilhado.',
        entries: [
          { path: 'agents/', desc: 'seus agentes e ajustes pessoais' },
          { path: 'skills/', desc: 'preferências que te acompanham entre projetos' },
          { path: 'memory/private/', desc: 'memória pessoal, nunca commitada' },
          { path: 'credentials/', desc: 'chaves e tokens locais da máquina' },
        ],
      },
      caption: 'Padrão dotagents: um único formato aberto para separar o que é do time (.agents/) do que é só seu (~/.agents/).',
    },
  },
  // Seção 7 — "GrokBot & Concorrentes": Comparativo Rápido e Sem Levar a Sério Demais
  compare: {
    id: 'comparativo',
    label: 'Comparativo honesto',
    title: 'GrokBot & concorrentes — sem levar a sério demais.',
    lead: 'Um resumo curto antes de adotar mais uma caixa-preta cheia de promessa e zero rastreabilidade.',
    rows: [
      {
        name: 'GrokBot / "Agentes Mágicos"',
        verdict: 'Muita pose, pouca previsibilidade; quando quebra, ninguém sabe o que aconteceu por baixo dos panos.',
        tags: ['Caixa-preta', 'Improviso', 'Queima de tokens'],
        highlight: false,
      },
      {
        name: 'Wrappers de chat',
        verdict: 'Bonitos na superfície, amnésicos no processo; cada nova rodada parece começar do zero.',
        tags: ['Amnésia', 'Sem processo', 'Retrabalho'],
        highlight: false,
      },
      {
        name: 'Lilka',
        verdict: 'Processo definido, context switch limpo, tools claras e controle explícito sobre cada agente.',
        tags: ['Clareza', 'Controle', 'Simplicidade'],
        highlight: true,
      },
    ],
  },
  // Seção 8 — Rodapé: Local-First, Transparência e Chamada Final
  download: {
    id: 'download',
    label: 'Local-first e transparente',
    title: 'Roda local. Funciona às claras.',
    body: 'Sem nuvem obrigatória, sem comportamento escondido e sem exagero. Baixe o Lilka e opere agentes com clareza, controle e simplicidade.',
    button: 'Baixar Lilka',
    securityLink: 'Ler arquitetura, segurança e privacidade',
  },
  footer: {
    product: 'Lilka',
    documentation: 'Documentação',
    github: 'GitHub',
    security: 'Segurança',
    privacy: 'Privacidade',
    retention: 'Retenção de dados',
    terms: 'Termos de uso',
    contribute: 'Contribuir',
    contributors: 'Contribuidores',
    copyright: '© 2026 Lilka Tech',
  },
  tourNote: 'Gravado direto do app desktop Lilka',
  tourControls: { play: 'Reproduzir', pause: 'Pausar' },
} as const;

export const landingSectionOrder = [
  landingCopy.hero.id,
  landingCopy.pillars.id,
  landingCopy.context.id,
  landingCopy.agencies.id,
  landingCopy.tools.id,
  landingCopy.dotagents.id,
  landingCopy.compare.id,
  landingCopy.download.id,
] as const;
