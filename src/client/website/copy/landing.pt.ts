export const landingCopy = {
  brand: {
    name: 'Lilka',
    ariaLabel: 'Lilka, início',
  },
  nav: {
    product: 'Produto',
    lines: 'Lines & Stations',
    tools: 'Tools',
    useCases: 'Casos de Uso',
    dotagents: 'dotagents',
    papers: 'Papers',
    download: 'Baixar Lilka',
  },
  // Seção 1: Hero (Dobra Principal)
  hero: {
    id: 'produto',
    eyebrow: 'Runtime agêntico local-first · Padrão dotagents',
    title: 'Um sistema vivo para trabalho real.',
    subtitle:
      'Chega de AI slop e chats caóticos que queimam tokens sem rastreabilidade. O Lilka transforma agentes em linhas de produção transparentes, com um gerenciador visual onde você inspeciona, edita e controla todo o harness do projeto.',
    primaryCta: 'Explorar o Lilka',
    secondaryCta: 'Ver como funciona',
    pillars: [
      {
        title: '100% Transparente',
        detail: 'Zero caixa-preta. Todo o harness visível e auditável.',
      },
      {
        title: 'Controle de Tools',
        detail: 'Permissões reais por estação, scripts e MCPs sob medida.',
      },
      {
        title: 'Padrão .agents/',
        detail: 'Processos versionados e compartilháveis no Git.',
      },
    ],
    visualCaption: ['MODULAR ·', 'ADAPTÁVEL ·', 'CONFIÁVEL'],
    visualAlt: 'Peças arquiteturais modulares de vidro fosco translúcido e metal escuro escovado encaixadas com precisão sobre um grid técnico escuro.',
  },
  // Seção 2: Transparência Total
  transparency: {
    id: 'transparencia',
    tag: 'TRANSPARÊNCIA TOTAL',
    title: 'Transparência absoluta. Você vê tudo o que o agente vê.',
    paragraphs: [
      'Sem prompts escondidos atrás de frameworks nem mágica opaca rodando em segundo plano. No Lilka, você vê e controla todo o harness do projeto por meio de um gerenciador dedicado que dá acesso direto, organizado e objetivo a cada camada da execução.',
      'Em vez de torcer para um prompt dar certo, você inspeciona exatamente qual contexto entrou, quais regras governam o comportamento, quais tools estão habilitadas e cada chamada executada em tempo real. Previsibilidade de engenharia no lugar de sorte.',
    ],
    details: [
      {
        title: 'Gerenciador completo de harness',
        description: 'Visualize e ajuste agentes, prompts, skills, memória e limites em um só lugar, sem garimpar arquivos espalhados.',
      },
      {
        title: 'Trilha auditável em tempo real',
        description: 'Acompanhe cada arquivo lido, decisão tomada e chamada de ferramenta enquanto o agente executa o trabalho.',
      },
    ],
    layers: [
      { id: 'contexto', label: 'Contexto', side: 'left' as const },
      { id: 'regras', label: 'Regras', side: 'right' as const },
      { id: 'tools', label: 'Tools', side: 'left' as const },
      { id: 'permissoes', label: 'Permissões', side: 'right' as const },
    ],
    visualAlt: 'Bloco arquitetural em quatro camadas translúcidas rotuladas como Contexto, Regras, Tools e Permissões, mostrando que nada fica oculto.',
  },
  // Seção 3: Controle e Edição de Tools
  tools: {
    id: 'tools',
    tag: 'CONTROLE DE TOOLS',
    title: 'Você edita as tools. Você define os limites.',
    paragraphs: [
      'Cada agente recebe apenas as ferramentas e o escopo exatos para o papel que desempenha. Uma estação de investigação pode ler código e histórico do Git sem poder alterar arquivos, enquanto a estação de entrega atua estritamente dentro das permissões liberadas.',
      'Você edita tools diretamente em arquivo, adapta scripts do próprio projeto, conecta servidores MCP e exige aprovação humana antes de qualquer ação crítica ou destrutiva.',
    ],
    highlights: [
      {
        id: 'file-edit',
        label: 'Edição direta em arquivo',
        detail: 'Crie, adapte e versione tools em código legível, sem depender de wrappers fechados.',
      },
      {
        id: 'station-perms',
        label: 'Permissões por estação',
        detail: 'Libere ou bloqueie comandos, arquivos, Git e MCPs individualmente em cada papel.',
      },
      {
        id: 'critical-approval',
        label: 'Aprovação em ações críticas',
        detail: 'Exija confirmação humana explícita antes de deploys, escritas sensíveis ou comandos destrutivos.',
      },
    ],
    visualAlt:
      'Conectores e chaves modulares de metal escuro escovado e vidro fosco encaixados em um trilho mecânico de precisão, representando controle explícito de tools.',
  },
  // Seção 4: Linhas de Produção (Lines & Stations)
  lines: {
    id: 'lines',
    tag: 'LINHAS DE PRODUÇÃO',
    title: 'Não é chat de grupo. É linha de produção.',
    subtitle:
      'Chats onde bots conversam entre si desperdiçam contexto e diluem responsabilidade. No Lilka, o trabalho percorre estações isoladas com escopo definido, passagem formal de tarefa e retorno estruturado quando a revisão pede ajuste.',
    returnLoopLabel: 'Retorno para ajuste',
    stations: [
      { index: '01', name: 'Investigação' },
      { index: '02', name: 'Implementação' },
      { index: '03', name: 'Revisão' },
    ],
    concepts: [
      {
        title: 'Line',
        description:
          'O processo completo de ponta a ponta. Define a sequência de estações, os critérios objetivos de passagem e o padrão de entrega do início ao fim.',
        mono: false,
      },
      {
        title: 'Station',
        description:
          'Responsável isolado com instruções, viés de análise e conjunto próprio de tools. Quem revisa o resultado não carrega o viés de quem implementou.',
        mono: false,
      },
      {
        title: 'send_task',
        description:
          'Passagem formal de tarefa e entregáveis entre estações. Se a revisão reprovar, devolve o pacote com achados objetivos para ajuste antes de avançar.',
        mono: true,
      },
    ],
    visualAlt:
      'Trilho horizontal com três estações de vidro fosco em sequência (01 Investigação, 02 Implementação e 03 Revisão) com arco de Retorno para ajuste da estação 03 de volta para a 02.',
  },
  // Seção 5: Casos de Uso Reais
  useCases: {
    id: 'casos-de-uso',
    tag: 'CASOS DE USO',
    title: 'Feito para entregas reais, não demonstrações.',
    lead: 'Projetado para times que precisam de consistência em produção. Cada fluxo combina etapas determinísticas, revisão independente e aprovação humana nos pontos que carregam risco real.',
    items: [
      {
        id: 'pr-review',
        title: 'Revisão & Correção de PRs',
        description:
          'Código validado por uma estação independente que não participou da implementação, cruzando diffs, regras do projeto e testes automáticos integrados.',
      },
      {
        id: 'feature-delivery',
        title: 'Entrega de Features',
        description:
          'Da investigação arquitetural ao código testado, mantendo contexto limpo entre estações para evitar retrabalho, desvios de escopo e alucinações de fluxo.',
      },
      {
        id: 'security-audit',
        title: 'Auditoria & Segurança',
        description:
          'Análise e correções isoladas com escopo restrito de escrita, regras estritas de validação e aprovação humana explícita em cada alteração sensível.',
      },
      {
        id: 'data-pipelines',
        title: 'Processos de Dados',
        description: 'Rotinas de extração, normalização e verificação rigorosa que validam consistência, formato e integridade antes de publicar cada entrega.',
      },
    ],
  },
  // Seção 5B: Lines na Prática (Fluxos Autônomos Detalhados)
  workflowExamples: {
    id: 'fluxos-lines',
    tag: 'USE CASES DETALHADOS · LINES NA PRÁTICA',
    title: 'Do ciclo manual de chat a uma única Line autônoma.',
    paragraphs: [
      'Sem orquestração formal, você vira o mensageiro entre agentes. Pede para um implementar, leva o resultado para outro validar, copia os erros para um revisor e recomeça manualmente o planejamento a cada rodada de ajuste.',
      'Com Lines, todo o ciclo acontece dentro de um único processo rastreável. Cada Station executa seu papel isolado, passa o pacote estruturado via send_task e devolve o trabalho automaticamente para a estação certa até ser aprovado.',
    ],
    comparison: {
      manualLabel: 'Ciclo manual sem Line',
      manualBody: 'Você copia contexto entre conversas, reexplica regras a cada etapa e precisa gerenciar na mão cada ida e volta quando algo falha.',
      lineLabel: 'Fluxo contínuo em uma única Line',
      lineBody: 'Cada Station entrega evidências estruturadas, aciona send_task automaticamente e percorre os ciclos de correção até a aprovação final.',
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
          'Quando um recurso precisa sair pronto de verdade, uma única Line conecta planejamento, código, testes e revisão independente. Se a revisão identificar falhas com base nos dados da validação, a tarefa volta automaticamente para o planejamento desenhar o fix e reexecutar toda a cadeia até passar sem ressalvas.',
        manualContrast: 'Você pede o código, roda outro agente para testar, cola os achados em um revisor e volta manualmente para replanejar o fix.',
        lineContrast:
          'Implementação envia para Validação, que manda achados para Revisão, que devolve dados para Planejamento refazer o plano e reacionar toda a cadeia até aprovar.',
        returnLoop: {
          fromIndex: '04',
          fromName: 'Revisão',
          toIndex: '01',
          toName: 'Planejamento',
          label: 'Devolve dados para replanejar fix',
          summary:
            'Se a Revisão reprovar com base nos achados da Validação, envia via send_task para 01 Planejamento refazer o plano do fix, devolve para 02 Implementação e percorre 02, 03 e 04 novamente até aprovação.',
        },
        outcome: 'Entrega validada ponta a ponta, com plano de correção documentado e zero trabalho manual de ficar costurando respostas entre agentes.',
        stations: [
          {
            index: '01',
            name: 'Planejamento',
            role: 'Station · Planner',
            description:
              'Transforma a demanda em plano técnico claro com arquivos impactados e critérios objetivos. Quando recebe retorno da Revisão, analisa os dados consolidados e redesenha o plano do fix antes de liberar nova execução.',
            scope: 'Leitura do repositório, busca estrutural e histórico Git, sem escrita em código.',
            handoff: 'Envia o plano inicial ou o plano de correção para 02 Implementação.',
            isGate: false,
          },
          {
            index: '02',
            name: 'Implementação',
            role: 'Station · Builder',
            description:
              'Executa o plano recebido, altera o código dentro do escopo combinado e prepara as mudanças. Ao finalizar o trabalho ou o fix replanejado, encaminha o pacote automaticamente para a próxima estação.',
            scope: 'Edição de arquivos do projeto e execução de build local.',
            handoff: 'Finaliza a implementação e envia diff e contexto limpo para 03 Validação.',
            isGate: false,
          },
          {
            index: '03',
            name: 'Validação',
            role: 'Station · QA & Checks',
            description:
              'Executa testes automatizados, typecheck, lint e verificações de regressão em ambiente isolado. Em vez de tentar mascarar erros editando código, coleta todos os achados e evidências objetivas.',
            scope: 'Execução de testes, diagnósticos e leitura de logs, sem alterar código de produção.',
            handoff: 'Reúne falhas, evidências e métricas e envia tudo para 04 Revisão.',
            isGate: false,
          },
          {
            index: '04',
            name: 'Revisão',
            role: 'Station · Reviewer (Gate)',
            description:
              'Avalia o diff junto aos dados recebidos da Validação com olhar independente. Se houver qualquer falha técnica ou desvio de critério, devolve o dossiê completo para o Planejamento refazer o plano do fix; se tudo passar, aprova a entrega.',
            scope: 'Auditoria de diff, regras do projeto e decisão formal de aprovação ou retorno.',
            handoff: 'Aprova a entrega final ou devolve os dados para 01 Planejamento iniciar novo ciclo de fix.',
            isGate: true,
          },
        ],
      },
      {
        id: 'video' as const,
        badge: 'LINE 02 · EDIÇÃO DE VÍDEO AGÊNTICA',
        title: 'Do roteiro e cortes à revisão pontual e pacote completo de SEO',
        summary:
          'Lines não servem apenas para código. Na produção audiovisual, uma única Line organiza criação de roteiro e decupagem, edição prática, revisão com retorno pontual para ajustes cirúrgicos e empacotamento final de SEO, títulos e hashtags.',
        manualContrast: 'Roteiro em um chat, edição manual sem padrão, anotações soltas de revisão e títulos, descrições e hashtags improvisados no fim.',
        lineContrast:
          'Uma Station idealiza roteiro e cortes, outra executa a edição, outra revisa podendo devolver ajustes pontuais e a última gera todo o SEO quando o corte é aprovado.',
        returnLoop: {
          fromIndex: '03',
          fromName: 'Revisão',
          toIndex: '02',
          toName: 'Edição',
          label: 'Volta para edição com ajustes pontuais',
          summary:
            'Se a Revisão apontar ritmo lento, corte fora do tempo ou legenda imprecisa, devolve via send_task para 02 Edição aplicar somente os ajustes pontuais e reenviar para nova checagem.',
        },
        outcome: 'Vídeo editado, revisado com critérios claros e acompanhado do kit completo de publicação, tudo orquestrado sob uma única Line reutilizável.',
        stations: [
          {
            index: '01',
            name: 'Roteiro & Cortes',
            role: 'Station · Creative Director',
            description:
              'Idealiza a estrutura narrativa, define gancho de abertura, ritmo de cenas, marcações exatas de cortes, entradas de B-roll, trilha e textos de tela com base no briefing e no material bruto.',
            scope: 'Briefing, transcrição do bruto, minutagem e guia editorial do canal.',
            handoff: 'Entrega roteiro decupado e plano objetivo de cortes para 02 Edição.',
            isGate: false,
          },
          {
            index: '02',
            name: 'Edição',
            role: 'Station · Video Editor',
            description:
              'Executa os cortes planejados, sincroniza áudio, insere legendas, transições e grafismos e renderiza a prévia. Ao receber um retorno da revisão, aplica apenas os ajustes pontuais sem recomeçar o corte do zero.',
            scope: 'Pipeline de edição, FFmpeg, composição de legendas e biblioteca de assets.',
            handoff: 'Envia o corte renderizado e o resumo do que foi aplicado para 03 Revisão.',
            isGate: false,
          },
          {
            index: '03',
            name: 'Revisão',
            role: 'Station · Quality Gate',
            description:
              'Assiste e inspeciona continuidade, áudio, enquadramento, clareza das legendas e aderência ao roteiro. Pode devolver o corte para ajustes cirúrgicos com timestamps exatos ou aprovar para distribuição.',
            scope: 'Checklist editorial, inspeção técnica de áudio e vídeo e validação de legenda.',
            handoff: 'Devolve ajustes pontuais para 02 Edição ou aprova e envia o corte final para 04 SEO & Distribuição.',
            isGate: true,
          },
          {
            index: '04',
            name: 'SEO & Distribuição',
            role: 'Station · Growth & Packaging',
            description:
              'Recebe o vídeo já aprovado com a transcrição fechada e cria variações de título, descrição orientada a busca, capítulos por tempo, hashtags estratégicas, ganchos de thumbnail e chamadas por plataforma.',
            scope: 'Transcrição final aprovada, posicionamento da marca e requisitos de cada rede.',
            handoff: 'Entrega o pacote completo de publicação sincronizado ao corte final aprovado.',
            isGate: false,
          },
        ],
      },
    ],
  },
  // Seção 6: Compartilhável com dotagents
  dotagents: {
    id: 'dotagents',
    tag: 'DOTAGENTS',
    title: 'Não fica preso no seu PC. Vive no seu Git.',
    paragraphs: [
      'Seus agentes, lines, skills, MCPs e tools não ficam trancados na máquina de um desenvolvedor nem escondidos atrás de um harness proprietário. Com o padrão dotagents, todo o processo do projeto vive na pasta .agents/ dentro do próprio repositório.',
      'Qualquer pessoa do time clona o projeto e passa a operar exatamente a mesma linha de produção, com revisão em Pull Request e histórico completo no Git. Preferências pessoais, memória local e credenciais permanecem separadas na sua máquina, sem misturar o que é individual com o que é do time.',
    ],
    pills: ['Claro', 'Compartilhável', 'Extensível', 'Definível'],
    visualAlt: 'Cartuchos translúcidos rotulados .agents/ conectados em rede por condutos metálicos escuros, simbolizando processos compartilháveis no Git.',
  },
  // Seção 7: CTA Final e Rodapé
  download: {
    id: 'download',
    tag: 'LOCAL-FIRST · CONTROLE TOTAL',
    title: 'Troque a improvisação por processo real.',
    body: 'Rode localmente na sua máquina, conecte seus provedores e agentes ACP e opere IA com a mesma clareza, versionamento e disciplina do restante da sua engenharia.',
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
    version: 'v0.1.0',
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
  landingCopy.transparency.id,
  landingCopy.tools.id,
  landingCopy.lines.id,
  landingCopy.useCases.id,
  landingCopy.workflowExamples.id,
  landingCopy.dotagents.id,
  landingCopy.download.id,
] as const;
