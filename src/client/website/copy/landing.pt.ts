export const landingCopy = {
  brand: {
    name: 'Lilka',
    ariaLabel: 'Lilka, início',
  },
  nav: {
    product: 'Produto',
    features: 'Features',
    lines: 'Lines',
    tools: 'Tools & Hooks',
    dotagents: 'Git',
    papers: 'Papers',
    download: 'Baixar Lilka',
  },
  hero: {
    id: 'produto',
    eyebrow: 'Runtime agêntico local-first · Controle e transparência total',
    title: 'Um sistema vivo para trabalho real.',
    subtitle:
      'Sem mágica escondida, sem chat em grupo de bots e sem processos kafkianos. O Lilka oferece um gerenciador visual flat onde você inspeciona, edita e versiona todo o harness do projeto em cima do Git.',
    primaryCta: 'Explorar o Lilka',
    secondaryCta: 'Ver como funciona',
    pillars: [
      {
        title: '100% Transparente',
        detail: 'Zero caixa-preta. Todo o harness visível e auditável.',
      },
      {
        title: 'Tools e Hooks Claros',
        detail: 'Descoberta via search_tools, chamada via call_tool e permissões reais.',
      },
      {
        title: 'Versionado no Git',
        detail: 'Processos compartilháveis em .agents/ e ~/.agents/ por PR.',
      },
    ],
    visualAlt: 'Tela real do Lilka mostrando Workspace › Lines no projeto harness-engineer com stations isoladas e histórico de runs.',
  },
  features: {
    id: 'features',
    tag: '5 FEATURES NÚCLEO',
    title: 'O essencial fica explícito. Nada escondido atrás de abstrações.',
    subtitle: 'Cinco pilares desenhados para controle real de engenharia, leitura imediata e troca rápida de contexto.',
    items: [
      {
        index: '01',
        title: 'Lines e Stations',
        code: 'send_task',
        description:
          'Passagem formal de tarefa entre stations isoladas com escopo e critérios próprios. Se a revisão reprovar, o pacote retorna com evidências objetivas.',
      },
      {
        index: '02',
        title: 'Context-switch facilitado',
        code: 'Projects › Work',
        description: 'Retome exatamente a aba, thread, Line ou diff onde parou em cada repositório, sem reexplicar regras ou misturar estados locais.',
      },
      {
        index: '03',
        title: 'Tools dinâmicas e claras',
        code: 'search_tools · call_tool',
        description: 'As ferramentas entram sob demanda com descrição objetiva, ACL explícita por station e aprovação humana para comandos sensíveis.',
      },
      {
        index: '04',
        title: 'Compartilhamento de harness via Git',
        code: '.agents/ · ~/.agents/',
        description:
          'Agentes, Lines, skills e hooks vivem junto ao código no Git para revisão em PR, enquanto preferências e credenciais ficam isoladas na sua máquina.',
      },
      {
        index: '05',
        title: 'Hooks dinâmicos e claros',
        code: 'Subproject > Project > User',
        description: 'Hook packs em TypeScript com precedência determinística, inspetor de código e trilha de execução visível em cada evento.',
      },
    ],
  },
  transparency: {
    id: 'transparencia',
    tag: 'TRANSPARÊNCIA TOTAL',
    title: 'Você vê tudo o que o agente vê.',
    paragraphs: [
      'Sem prompts ocultos atrás de frameworks nem mágica opaca rodando em segundo plano. O Lilka reúne um gerenciador dedicado onde cada camada do harness do projeto fica visível, editável e auditável.',
      'Em vez de torcer para um prompt funcionar, você acompanha qual contexto entrou, quais regras estão ativas, quais transições de send_task são permitidas e exatamente onde o fluxo pode retornar.',
    ],
    details: [
      {
        title: 'Gerenciador completo de harness',
        description: 'Inspecione agentes, stations, skills, memória e limites em um único editor plano, com leitura direta.',
      },
      {
        title: 'Cadeia formal de send_task',
        description: 'Visualize entradas, gates de qualidade, limites de retry e rotas de retorno antes de executar uma Line.',
      },
    ],
    visualAlt: 'Tela real do Lilka mostrando Project Harness › Lines › Workflow no projeto harness-engineer com cadeia send_task e inspetor de station.',
  },
  tools: {
    id: 'tools',
    tag: 'TOOLS & HOOKS EXPLÍCITOS',
    title: 'Você edita as tools. Você define os hooks e limites.',
    paragraphs: [
      'Com descoberta sob demanda via search_tools e invocação auditável via call_tool, cada station recebe apenas as ferramentas exatas para seu papel. Nada de inflar o contexto com centenas de schemas desnecessários.',
      'No mesmo fluxo, hooks em TypeScript interceptam eventos críticos com precedência clara (Subproject > Project > User), bloqueando ações destrutivas ou anexando contexto sem magia invisível.',
    ],
    highlights: [
      {
        id: 'file-edit',
        label: 'search_tools + call_tool',
        detail: 'Ferramentas legíveis em arquivo, descobertas sob demanda e rastreadas a cada chamada.',
      },
      {
        id: 'station-perms',
        label: 'ACLs explícitas por station',
        detail: 'Libere ou bloqueie comandos, arquivos, Git e MCPs individualmente em cada etapa.',
      },
      {
        id: 'critical-approval',
        label: 'Hook packs em TypeScript',
        detail: 'Precedência Subproject > Project > User com código inspecionável lado a lado.',
      },
    ],
    visualAlt: 'Tela real do Lilka mostrando Console › Hooks com tabela alinhada, precedência de escopo e inspetor lateral.',
  },
  lines: {
    id: 'lines',
    tag: 'LINHAS DE PRODUÇÃO',
    title: 'Não é chat de grupo. É linha de produção.',
    subtitle:
      'Chats onde bots conversam entre si desperdiçam contexto e diluem responsabilidade. No Lilka, o trabalho percorre stations isoladas com passagem formal via send_task e retorno estruturado para ajuste.',
    returnLoopLabel: 'Retorno para ajuste',
    stations: [
      { index: '01', name: 'Investigação' },
      { index: '02', name: 'Planejamento' },
      { index: '03', name: 'Execução' },
      { index: '04', name: 'Revisão' },
    ],
    concepts: [
      {
        title: 'Line',
        description: 'O processo completo de ponta a ponta. Define a sequência de stations, os gates e o padrão de entrega.',
        mono: false,
      },
      {
        title: 'Station',
        description: 'Responsável isolado com instruções, escopo e conjunto próprio de tools. Quem revisa não carrega o viés de quem implementou.',
        mono: false,
      },
      {
        title: 'send_task',
        description: 'Passagem formal de tarefa e evidências entre stations. Se a revisão reprovar, devolve o pacote com achados objetivos para ajuste.',
        mono: true,
      },
    ],
  },
  useCases: {
    id: 'casos-de-uso',
    tag: 'CASOS DE USO & CONTRASTE',
    title: 'Feito para entregas reais, não caixas-pretas.',
    lead: 'Cada fluxo combina etapas determinísticas, revisão independente e aprovação humana nos pontos que carregam risco real.',
    items: [
      {
        id: 'pr-review',
        title: 'Revisão & Correção de PRs',
        description: 'Validação por uma station independente cruzando diffs, regras do projeto e testes automáticos.',
      },
      {
        id: 'feature-delivery',
        title: 'Entrega de Features',
        description: 'Da investigação ao código testado, com contexto limpo entre stations para evitar desvios de escopo.',
      },
      {
        id: 'security-audit',
        title: 'Auditoria & Segurança',
        description: 'Análise com escopo restrito de escrita, guardrails em hooks e aprovação humana explícita em ações sensíveis.',
      },
      {
        id: 'data-pipelines',
        title: 'Processos de Dados',
        description: 'Extração, normalização e checagem de integridade antes de publicar qualquer entrega.',
      },
    ],
    noMagic: {
      tag: 'SEM MÁGICA · O QUE FICA EXPLÍCITO',
      title: 'Execução transparente vs. caixas-pretas',
      blackBoxHeader: 'Abordagem caixa-preta / chat de bots',
      explicitHeader: 'Lilka explícito',
      rows: [
        {
          axis: 'Contexto',
          blackBox: 'Prompts ocultos e histórico misturado entre tarefas.',
          explicit: 'Contexto isolado por station e visível no gerenciador de harness.',
        },
        {
          axis: 'Passagem de tarefa',
          blackBox: 'Bots conversando em grupo sem contrato nem critério de retorno.',
          explicit: 'send_task formal com destinos permitidos e limite de retries.',
        },
        {
          axis: 'Tools & ACL',
          blackBox: 'Schemas gigantes injetados sempre, com permissões genéricas.',
          explicit: 'search_tools + call_tool sob demanda e ACL explícita por station.',
        },
        {
          axis: 'Hooks',
          blackBox: 'Automações invisíveis em scripts soltos difíceis de rastrear.',
          explicit: 'Hook packs TypeScript com precedência Subproject > Project > User.',
        },
        {
          axis: 'Versionamento',
          blackBox: 'Configuração presa no computador ou painel fechado de SaaS.',
          explicit: 'Tudo versionado no Git junto ao repositório e revisável em PR.',
        },
      ],
    },
  },
  workflowExamples: {
    id: 'fluxos-lines',
    tag: 'LINES NA PRÁTICA',
    title: 'Do ciclo manual de chat a uma única Line autônoma.',
    paragraphs: [
      'Sem orquestração formal, você vira o mensageiro entre agentes: leva resultado para validar, cola erros no revisor e replaneja na mão a cada rodada.',
      'Com Lines, cada Station executa seu papel isolado, aciona send_task automaticamente e percorre ciclos de correção até a aprovação final.',
    ],
    comparison: {
      manualLabel: 'Ciclo manual sem Line',
      manualBody: 'Você copia contexto entre conversas, reexplica regras e gerencia na mão cada ida e volta quando algo falha.',
      lineLabel: 'Fluxo contínuo em uma única Line',
      lineBody: 'Cada Station entrega evidências estruturadas, aciona send_task e percorre os ajustes até aprovação.',
    },
    filters: {
      engineering: 'Engenharia de Software',
      video: 'Edição de Vídeo Agêntica',
    },
    labels: {
      scope: 'Escopo e tools',
      handoff: 'Passagem via send_task',
      manualShort: 'Sem Line',
      autoShort: 'Na Line',
      returnBadge: 'Loop automático',
      outcomeLabel: 'Resultado da Line',
    },
    examples: [
      {
        id: 'engineering' as const,
        badge: 'LINE 01 · ENGENHARIA DE SOFTWARE',
        title: 'Implementação, validação, revisão e replanejamento em ciclo fechado',
        summary:
          'Quando um recurso precisa sair pronto, uma única Line conecta planejamento, código, testes e revisão independente. Se a revisão reprovar com base na validação, a tarefa volta ao planejamento para redesenhar o fix.',
        manualContrast: 'Você pede o código, roda outro agente para testar, cola os achados no revisor e volta manualmente para replanejar o fix.',
        lineContrast: 'Implementação envia para Validação, que manda achados para Revisão, que devolve dados para Planejamento refazer o plano até aprovar.',
        returnLoop: {
          fromIndex: '04',
          fromName: 'Revisão',
          toIndex: '01',
          toName: 'Planejamento',
          label: 'Devolve dados para replanejar fix',
          summary:
            'Se a Revisão reprovar com base nos achados da Validação, envia via send_task para 01 Planejamento refazer o plano do fix e reexecuta 02, 03 e 04 até aprovar.',
        },
        outcome: 'Entrega validada ponta a ponta, com plano de correção documentado e zero costura manual entre chats.',
        stations: [
          {
            index: '01',
            name: 'Planejamento',
            role: 'Station · Planner',
            description:
              'Transforma a demanda em plano técnico claro com arquivos impactados e critérios objetivos. Ao receber retorno, redesenha o plano do fix.',
            scope: 'Leitura do repositório, busca estrutural e histórico Git, sem escrita em código.',
            handoff: 'Envia o plano inicial ou de correção para 02 Implementação.',
            isGate: false,
          },
          {
            index: '02',
            name: 'Implementação',
            role: 'Station · Builder',
            description: 'Executa o plano recebido, altera o código dentro do escopo combinado e prepara as mudanças para validação.',
            scope: 'Edição de arquivos do projeto e execução de build local.',
            handoff: 'Envia diff e contexto limpo para 03 Validação.',
            isGate: false,
          },
          {
            index: '03',
            name: 'Validação',
            role: 'Station · QA & Checks',
            description: 'Executa testes, typecheck, lint e checks de regressão em ambiente isolado, reunindo evidências objetivas.',
            scope: 'Execução de testes e leitura de logs, sem alterar código de produção.',
            handoff: 'Reúne falhas e métricas e envia para 04 Revisão.',
            isGate: false,
          },
          {
            index: '04',
            name: 'Revisão',
            role: 'Station · Reviewer (Gate)',
            description: 'Avalia o diff junto aos dados da Validação com olhar independente. Reprova devolvendo evidências ou aprova a entrega.',
            scope: 'Auditoria de diff, regras do projeto e decisão formal.',
            handoff: 'Aprova ou devolve dados para 01 Planejamento iniciar novo ciclo de fix.',
            isGate: true,
          },
        ],
      },
      {
        id: 'video' as const,
        badge: 'LINE 02 · EDIÇÃO DE VÍDEO AGÊNTICA',
        title: 'Do roteiro e cortes à revisão pontual e pacote completo de SEO',
        summary:
          'Lines servem também para produção audiovisual: roteiro e decupagem, edição prática, revisão com retorno pontual e empacotamento final de SEO e hashtags.',
        manualContrast: 'Roteiro em um chat, edição manual sem padrão, notas soltas de revisão e títulos improvisados no final.',
        lineContrast: 'Uma Station cria roteiro e cortes, outra edita, outra revisa devolvendo ajustes pontuais e a última gera SEO após aprovação.',
        returnLoop: {
          fromIndex: '03',
          fromName: 'Revisão',
          toIndex: '02',
          toName: 'Edição',
          label: 'Volta para edição com ajustes pontuais',
          summary: 'Se a Revisão apontar ritmo lento ou legenda imprecisa, devolve via send_task para 02 Edição aplicar somente ajustes pontuais e reenviar.',
        },
        outcome: 'Vídeo editado, revisado com critérios claros e acompanhado do kit completo de publicação.',
        stations: [
          {
            index: '01',
            name: 'Roteiro & Cortes',
            role: 'Station · Creative Director',
            description: 'Define narrativa, gancho, ritmo de cenas, cortes, entradas de B-roll e textos de tela com base no briefing.',
            scope: 'Briefing, transcrição do bruto e guia editorial do canal.',
            handoff: 'Entrega roteiro decupado para 02 Edição.',
            isGate: false,
          },
          {
            index: '02',
            name: 'Edição',
            role: 'Station · Video Editor',
            description: 'Executa cortes, sincroniza áudio, legendas e grafismos. Em retorno da revisão, aplica apenas ajustes pontuais.',
            scope: 'Pipeline de edição, FFmpeg e biblioteca de assets.',
            handoff: 'Envia o corte renderizado para 03 Revisão.',
            isGate: false,
          },
          {
            index: '03',
            name: 'Revisão',
            role: 'Station · Quality Gate',
            description: 'Inspeciona continuidade, áudio, enquadramento e legendas. Devolve ajustes com timestamps exatos ou aprova.',
            scope: 'Checklist editorial e inspeção técnica de áudio e vídeo.',
            handoff: 'Devolve ajustes pontuais para 02 Edição ou aprova para 04 SEO & Distribuição.',
            isGate: true,
          },
          {
            index: '04',
            name: 'SEO & Distribuição',
            role: 'Station · Growth & Packaging',
            description: 'Cria títulos, descrição, capítulos por tempo, hashtags e ganchos de thumbnail alinhados ao corte aprovado.',
            scope: 'Transcrição final aprovada e requisitos de cada plataforma.',
            handoff: 'Entrega o pacote completo de publicação sincronizado ao corte aprovado.',
            isGate: false,
          },
        ],
      },
    ],
  },
  dotagents: {
    id: 'dotagents',
    tag: 'COMPARTILHAMENTO VIA GIT',
    title: 'Não fica preso no seu PC. Vive no seu Git.',
    paragraphs: [
      'Agentes, Lines, skills, MCPs e hooks não ficam trancados na máquina de um desenvolvedor nem escondidos atrás de um harness proprietário. No padrão agnóstico .agents/, todo o processo do projeto é versionado junto ao repositório.',
      'Qualquer pessoa do time clona o repositório e opera exatamente a mesma linha de produção, revisando mudanças de prompt, permissão e fluxo em Pull Request no Git. Preferências pessoais e credenciais ficam separadas em ~/.agents/, sem misturar escopo individual com o do time.',
    ],
    pills: ['.agents/ no repositório', '~/.agents/ local', 'Revisão via PR', 'Agnóstico de harness'],
    visualAlt: 'Tela real do Lilka mostrando Workspace › Git Diff no projeto harness-engineer com alterações prontas para revisão.',
  },
  download: {
    id: 'download',
    tag: 'LOCAL-FIRST · CONTROLE TOTAL',
    title: 'Troque a improvisação por processo real.',
    body: 'Rode localmente na sua máquina, conecte seus provedores ou agentes ACP e opere IA com transparência, versionamento e disciplina de engenharia.',
    button: 'Baixar Lilka',
    docsButton: 'Documentação',
    platformsButton: 'Todas as plataformas',
    docsUrl: 'https://github.com/Lilka-Tech/lilka#readme',
    modal: {
      tag: 'INSTALADOR DESKTOP',
      title: 'Baixar Lilka para sua máquina',
      subtitle: 'Execução local, sem nuvem obrigatória. Escolha o instalador compatível com o seu sistema operacional.',
      recommendedBadge: 'Recomendado',
      closeLabel: 'Fechar janela de downloads',
      footnote: 'Código disponível em Elastic License 2.0. Confira as notas de versão no Changelog antes de atualizar.',
    },
    platforms: {
      mac: {
        name: 'macOS',
        arch: 'Apple Silicon (.dmg)',
        detail: 'Instalador nativo para chips M1, M2, M3 e M4.',
      },
      windows: {
        name: 'Windows',
        arch: 'x64 (.exe)',
        detail: 'Instalador desktop para Windows 10 e 11.',
      },
      linux: {
        name: 'Linux',
        arch: 'AppImage (x86_64)',
        detail: 'Pacote portátil pronto para execução local.',
      },
    },
  },
  footer: {
    copyright: '© 2026 Lilka.tech. Todos os direitos reservados.',
    github: 'GitHub',
    githubUrl: 'https://github.com/Lilka-Tech',
    docs: 'Docs',
    docsUrl: 'https://github.com/Lilka-Tech/lilka#readme',
    changelog: 'Changelog',
    changelogUrl: 'https://github.com/Lilka-Tech/lilka/releases',
    version: 'v1.0',
    legal: {
      company: 'Lilka Tech',
      papers: 'Papers',
      security: 'Segurança',
      privacy: 'Privacidade',
      retention: 'Retenção',
      terms: 'Termos',
      contribute: 'Contribuir',
      contributors: 'Contribuidores',
    },
  },
} as const;

export const landingSectionOrder = [
  landingCopy.hero.id,
  landingCopy.features.id,
  landingCopy.transparency.id,
  landingCopy.tools.id,
  landingCopy.lines.id,
  landingCopy.useCases.id,
  landingCopy.workflowExamples.id,
  landingCopy.dotagents.id,
  landingCopy.download.id,
] as const;
