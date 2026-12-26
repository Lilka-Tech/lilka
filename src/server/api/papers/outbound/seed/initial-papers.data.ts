import type { CreatePaperInput } from '../../domain/dtos/paper.commands';

export const INITIAL_PAPERS: readonly CreatePaperInput[] = [
  {
    slug: 'harness-como-multiplicador-de-modelos',
    title: 'Harness como multiplicador de modelos: transformando processo em regra',
    subtitle:
      'Por que o ganho real em engenharia agêntica vem de tirar disciplina do prompt e colocá-la em regras executáveis, permitindo que modelos mais fracos entreguem no nível de modelos de ponta com melhor custo-benefício.',
    summary:
      'Um harness bem projetado transforma processo em regra verificável. Com contexto disciplinado, permissões explícitas, estações isoladas e portões de qualidade determinísticos, modelos que pontuam pouco sozinhos passam a entregar resultados equivalentes aos de modelos de ponta por uma fração do custo, mesmo quando consomem mais tempo ou mais tokens totais.',
    category: 'Pesquisa',
    badge: 'Working Paper · Benchmarks em andamento',
    tags: ['Harness', 'Engenharia de Agentes', 'Custo-benefício', 'Benchmarks'],
    authors: ['Caleul Raposo', 'Lilka Research'],
    status: 'published',
    featured: true,
    publishedAt: '2026-12-22T12:00:00.000Z',
    bodyMarkdown: `## O problema de tratar qualidade como sinônimo de modelo

Boa parte da conversa sobre agentes de IA ainda assume uma conta simples: para conseguir entregas confiáveis, basta trocar para o modelo mais caro da geração atual. Na prática de engenharia, essa premissa falha rápido.

Modelos de ponta erram menos no primeiro rascunho, mas continuam vulneráveis aos mesmos modos de falha quando operam soltos em um chat genérico: esquecem restrições de arquitetura no meio da tarefa, pulam validações, alteram arquivos fora do escopo e declaram sucesso antes de rodar testes reais.

O que normalmente chamamos de "limite do modelo" costuma ser ausência de sistema ao redor dele. Um modelo mais fraco expõe essa fragilidade imediatamente; um modelo frontier apenas esconde o buraco pagando caro por cada token.

## O diferencial central: transformar processo em regra

A tese central do Lilka é direta: **processo bom não pode depender da boa vontade probabilística do modelo; precisa virar regra do harness.**

Quando um time escreve orientações soltas em um prompt gigante ("sempre rode testes", "não altere contratos públicos", "revise seu próprio diff com cuidado"), o modelo trata tudo como sugestão de mesmo peso. Sob contexto longo ou pressão de múltiplos arquivos, a regra se dilui.

Transformar processo em regra significa tirar garantias críticas do texto livre e movê-las para mecanismos estruturais do ambiente de execução:

1. **Estações isoladas (Lines & Stations):** quem planeja, quem implementa, quem valida e quem revisa operam em estações separadas, com contexto limpo e objetivos distintos. Quem revisa não carrega o viés de confirmação de quem escreveu o código.
2. **Passagem formal com retorno (\`send_task\` e Quality Gates):** o trabalho só avança de estação quando atende critérios objetivos. Se a validação ou a revisão encontrarem falhas, o pacote volta automaticamente com evidências estruturadas até passar.
3. **Permissões e tools sob medida por papel:** uma estação de investigação ou auditoria não tem permissão de escrita em produção. Limite real no runtime substitui pedidos educados no prompt.
4. **Hooks determinísticos e skills sob demanda:** verificações críticas rodam em código determinístico antes ou depois das chamadas de ferramenta, enquanto procedimentos longos só entram no contexto quando realmente necessários.
5. **Versionamento em \`.agents/\` no Git:** o harness deixa de ser improviso individual na máquina de alguém e passa a ser um artefato auditável, revisado em Pull Request e compartilhado pelo time inteiro.

> Modelos mais fracos falham principalmente quando precisam carregar sozinhos memória de processo, disciplina de escopo e autocrítica no mesmo turno. Quando o harness assume o processo como regra, o modelo só precisa acertar passos menores e verificáveis.

## Como modelos fracos chegam ao resultado de modelos de ponta

Um modelo compacto ou intermediário raramente erra porque "não conhece a sintaxe". Ele falha porque perde o fio em tarefas compostas: mistura diagnóstico com implementação, ignora uma regressão lateral ou aceita a primeira solução plausível sem contrastá-la com o contrato real.

Quando o mesmo modelo passa a operar dentro de um harness disciplinado:

- o problema grande é quebrado em etapas com escopo fechado e ferramentas específicas;
- a saída de cada etapa é confrontada com verificadores determinísticos (typecheck, lint, testes, contratos de schema);
- o erro descoberto volta com contexto focado em vez de acumular ruído em uma conversa infinita;
- nenhuma entrega é considerada pronta só porque o modelo escreveu "tudo validado".

O resultado prático é um efeito multiplicador. O modelo não ganha parâmetros novos, mas sua taxa de entrega correta sobe até encostar na faixa de modelos frontier operando em loop simples.

## A equação real de custo-benefício

É importante ser honesto sobre o trade-off envolvido. Um harness rigoroso **não vence necessariamente em tempo de relógio nem em menor contagem bruta de tokens**.

| Dimensão | Modelo de ponta sem harness | Modelo econômico + Lilka Harness |
| --- | --- | --- |
| Preço por milhão de tokens | Muito alto | Fração do custo (frequentemente 5x a 20x menor) |
| Volume total de tokens e turnos | Menor em tarefas simples | Maior por causa de estações, checks e ciclos de revisão |
| Latência ponta a ponta | Mais rápida quando acerta de primeira | Maior quando passa por validação e gate de revisão |
| Taxa de falso positivo de conclusão | Alta sem verificadores externos | Baixa por exigir evidência determinística no gate |
| Custo efetivo por entrega aprovada | Alto, agravado por retrabalho humano | Melhor custo-benefício consolidado |

Gastar mais tokens em um modelo barato que converge de forma auditável custa menos do que queimar menos tokens em um modelo caro ou desperdiçar horas de revisão humana corrigindo entregas parcialmente quebradas.

Em ambientes reais de engenharia, a métrica que fecha a conta não é "quantos tokens o turno 1 consumiu" nem "em quantos segundos apareceu a primeira resposta". É **quanto custou, em dólares e tempo humano, chegar a uma entrega verificada em produção**.

## Desenho experimental para os próximos benchmarks

Estamos conduzindo a bateria completa de benchmarks em uma frente dedicada para medir esse efeito com rigor causal, evitando avaliações subjetivas ou vazamento de contexto.

O protocolo compara, sob as mesmas tarefas e verificadores determinísticos:

- **Modelo econômico sozinho (baseline single-agent):** mesmo prompt, loop padrão sem processo estruturado.
- **Modelo econômico + Lilka Harness (\`Lilka-Line\` e \`Lilka-Meta\`):** processo convertido em regras de estação, hooks, tools e \`quality_gate\`.
- **Modelo de ponta sozinho (referência frontier):** mesma tarefa sem harness multi-estação para calibrar o teto de qualidade e custo.

Todos os números serão publicados abaixo assim que as execuções com múltiplas repetições (\`k >= 3\`) forem consolidadas, registrando separadamente taxa de aprovação (\`pass@1\` e \`pass^k\`), custo real em USD (considerando prompt caching), consumo total de tokens e latência wall-clock.`,
    benchmarks: {
      status: 'pending',
      headline: 'Bateria experimental em preparação',
      methodologyNote:
        'Os resultados reais serão preenchidos após a execução da bateria em andamento noutra thread. Nenhuma métrica sintética ou estimativa será publicada aqui antes da coleta reproduzível com múltiplas repetições (k >= 3) e contabilização exata de custo em USD, tokens e latência.',
      plannedSuites: [
        'Terminal-Bench 2.0 (recorte estratificado)',
        'SWE-bench Verified',
        'Sequência Stateful Multi-Tarefa',
        'Engenharia Multi-Restrição com Invariantes',
      ],
      metricsTracked: [
        'pass@1 (taxa de aprovação)',
        'pass^k (consistência)',
        'Custo efetivo em USD (com cache)',
        'Tokens totais',
        'Latência wall-clock',
        'Taxa de falso positivo',
      ],
      entries: [
        {
          model: 'Modelo econômico (baseline)',
          harness: 'Loop single-agent padrão',
          suite: 'Bateria combinada (Camadas 1 a 3)',
          score: 'Aguardando coleta',
          costUsd: 'Aguardando',
          latency: 'Aguardando',
          tokens: 'Aguardando',
          notes: 'Referência sem regras de processo no harness.',
        },
        {
          model: 'Modelo econômico (mesmo snapshot)',
          harness: 'Lilka Harness (Lines + Gates + Hooks)',
          suite: 'Bateria combinada (Camadas 1 a 3)',
          score: 'Aguardando coleta',
          costUsd: 'Aguardando',
          latency: 'Aguardando',
          tokens: 'Aguardando',
          notes: 'Mede o efeito multiplicador de transformar processo em regra.',
        },
        {
          model: 'Modelo de ponta (referência frontier)',
          harness: 'Loop single-agent padrão',
          suite: 'Bateria combinada (Camadas 1 a 3)',
          score: 'Aguardando coleta',
          costUsd: 'Aguardando',
          latency: 'Aguardando',
          tokens: 'Aguardando',
          notes: 'Calibra qualidade alvo e custo-benefício comparativo.',
        },
      ],
    },
  },
  {
    slug: 'processos-e-pessoas-na-era-da-ia',
    title: 'Processos e pessoas na era da IA: revisitando os 3 Ps da gestão',
    subtitle:
      'Quando operacionalizar processos fica acessível com IA, o equilíbrio entre Pessoas, Processos e Produto muda de lugar. O destaque vai para quem domina os recursos, delega ao máximo sem terceirizar conhecimento e remove atrito sem medo de parecer preguiçoso.',
    summary:
      'Na era da IA, processo virou gerenciar IA e produto virou a ideia que cria afinidade para vir trabalhar. Pessoas se tornaram o cerne, mas velocidade sem conhecimento é armadilha: performance pura é dominar o domínio e o ferramental, delegar ao máximo o que faz sentido delegar e mudar o próprio processo para tirar gargalos sem gerar atrito consigo mesmo.',
    category: 'Perspectiva',
    badge: 'Ensaio',
    tags: ['Gestão', '3 Ps', 'Pessoas', 'Performance', 'IA'],
    authors: ['Caleul Raposo', 'Lilka Tech'],
    status: 'published',
    featured: false,
    publishedAt: '2026-12-21T12:00:00.000Z',
    bodyMarkdown: `## O fim da escassez de processo

Durante décadas, uma das maiores vantagens competitivas de uma empresa era conseguir operar processos bem desenhados sem quebrar na escala. Estruturar fluxos de engenharia, documentação, QA, atendimento, conteúdo e operações exigia anos de tentativa e erro, camadas de coordenação e muita mão de obra repetitiva.

A IA quebrou essa escassez.

Hoje, montar um processo estruturado, auditável e repetível deixou de ser privilégio de organizações gigantes. Com bons harnesses, agentes bem delimitados e regras claras, uma equipe pequena consegue colocar de pé em dias uma linha operacional que antes exigia trimestres de esforço manual.

Quando algo que antes era caro e raro fica fácil e abundante, o valor não some; ele se desloca.

## Revisitando os 3 Ps da gestão

O modelo clássico dos **3 Ps da gestão** organiza qualquer negócio saudável em torno de três pilares: **Pessoas**, **Processos** e **Produto**. No mundo pré-IA, esses três pilares disputavam atenção quase em pé de igualdade, porque falhar em operacionalizar processos matava bons produtos mesmo com times capazes.

Na era da IA, os três Ps continuam existindo, mas o peso e o significado de cada um mudaram radicalmente:

| Pilar | Mundo pré-IA | Era da IA |
| --- | --- | --- |
| **Processo** | Gargalo operacional caro; manter consistência exigia muitas camadas humanas | **Gerenciar IA e ferramental:** desenhar linhas, regras, permissões, verificações e automações |
| **Produto** | Barreira técnica pesada; tirar uma ideia do papel custava meses ou anos | **A ideia e a afinidade:** o problema que faz sentido resolver e atrai quem quer construir aquilo |
| **Pessoas** | Importante, mas frequentemente preso em execução repetitiva | **O cerne absoluto:** domínio técnico, definição de processo, remoção de gargalos, coragem e vontade |

## Processo virou gerenciar IA

Processo não desapareceu. Tudo continua sendo processo. O que mudou é quem carrega a execução repetitiva e onde está o trabalho humano de maior valor.

Antes, gerir processo significava cobrar manualmente cada etapa, preencher planilhas, sincronizar pessoas em reuniões infinitas e torcer para ninguém pular um passo no cansaço da sexta-feira.

Agora, processo virou **gerenciar IA**: traduzir o jeito certo de trabalhar em linhas claras, ferramentas bem delimitadas, critérios objetivos de aprovação e pontos explícitos de decisão humana onde existe risco real.

Justamente por ficar mais fácil de operar e escalar, ter um bom processo deixou de ser o grande diferencial raro; virou linha de base.

## Produto é apenas a ideia e a afinidade para vir trabalhar

Isso pode soar provocativo para quem passou anos tratando código ou backlog como fosso defensivo, mas a velocidade de execução atual deixou a realidade exposta: **uma ideia de produto isolada já não protege ninguém.**

Protótipos saem em horas. Funcionalidades são copiadas em dias. O custo marginal de transformar especificação em software caiu a ponto de o produto, sozinho, ser apenas o ponto de partida.

O papel mais importante do produto hoje é outro: **ele é aquilo que cria afinidade para vir trabalhar.** É a tese, o problema real e o propósito que fazem pessoas boas olharem para aquela missão e decidirem colocar sua energia ali em vez de em qualquer outro lugar.

Sem pessoas com brilho no olho por aquele problema, o produto vira só mais um repositório bem organizado que ninguém defende até o fim.

## Separar velocidade de falta de conhecimento

Com o aumento brutal de velocidade na era da IA, apareceu um erro muito comum: pessoas passando a abrir mão de conhecimento e delegando o próprio entendimento para a IA.

Isso está errado. Velocidade sem domínio não é performance; é dívida escondida esperando a primeira falha real para cobrar juros.

O caminho certo é exatamente o inverso: **construir sistemas onde delegamos o máximo possível para a IA e para o ferramental, mas sempre a partir de domínio real do negócio e da técnica.** Saber o que está sendo feito, como está sendo feito e qual evidência comprova o resultado.

| Abordagem | O que a pessoa faz | Resultado prático |
| --- | --- | --- |
| **Velocidade sem conhecimento** | Entrega a tarefa no escuro, aceita o que a IA devolveu sem entender o mecanismo | Fragilidade, regressões silenciosas e dependência cega |
| **Performance com domínio** | Conhece o problema, os recursos e os limites; delega ao máximo execução e verificação com critério | Alta velocidade com previsibilidade, controle e escala real |

**Performance é conhecer os recursos disponíveis e saber combiná-los da melhor maneira.** No contexto de IA e engenharia, isso significa ter profundidade técnica suficiente para saber exatamente o que faz sentido delegar para a IA, o que deve virar script ou automação determinística e onde precisa haver validação rigorosa.

## Remover atrito não é preguiça, é performance pura

Quem delega ao máximo para IA e ferramental frequentemente ouve o rótulo de "preguiçoso". Esse julgamento confunde esforço braçal com resultado. Quando existe domínio do que está sendo entregue, eliminar trabalho repetitivo e remover atrito não é preguiça; é o próprio desenho de alta performance.

Três exemplos deixam essa diferença clara, dentro e fora da IA:

1. **Na IA, a "preguiça de testar":** pedir para a IA escrever os testes, montar fixtures e rodar toda a bateria de verificação. Muita gente enxerga isso como atalho preguiçoso. Não é, desde que você entenda o contrato do sistema e garanta que os testes realmente provam o funcionamento. Você tirou o peso braçal sem abrir mão da qualidade.
2. **Na computação, automatizar VPN por destino:** em vez de lembrar de abrir cliente de VPN toda vez que precisa acessar um serviço interno, você configura a conexão automática por site ou domínio (algo que o próprio macOS permite estruturar e que conectores de acesso automatizam). De fora, parece preguiça de dar dois cliques. Na prática, conhecer esse recurso elimina um gargalo recorrente sem quebrar o foco da tarefa principal.
3. **Fora da computação, resolver o problema sem criar barreira:** imagine alguém que não gosta de sair do computador durante o dia, passa horas sem comer e à noite devora três pizzas de fome acumulada. O conselho convencional manda impor uma trava nova ("force pausas fixas na rotina"). A abordagem performática olha para o atrito real: trazer comida e guardanapo para perto resolve a fome no ritmo natural da pessoa, sem criar uma barreira artificial contra si mesma.

A lógica nos três casos é idêntica: **em vez de lutar contra o próprio fluxo ou romantizar trabalho manual, você usa conhecimento sobre os recursos disponíveis para eliminar o gargalo sem gerar atrito consigo mesmo.**

## Pessoas no cerne: coragem, vontade e velocidade para mudar

Se tudo é processo e a execução do processo passou para a IA e para o ferramental, o que passa a ser valorizado em pessoas fica cristalino.

A pessoa ideal na era da IA não é a que faz mais trabalho repetitivo no braço. É quem combina **domínio dos recursos**, **capacidade de definir processo e tirar gargalos**, **coragem**, **vontade** e **velocidade para mudar** mesmo que de fora chamem de preguiça.

> Na era da IA, a alavanca está na mesa de todo mundo. Quem se destaca em ordens de grandeza é quem conhece os recursos, delega sem terceirizar o entendimento e tem coragem de mudar o próprio processo o tempo todo sem criar atrito consigo mesmo.

Essa mentalidade de reconstruir o próprio processo continuamente aparece em operadores obcecados por eficiência. Elon Musk fala abertamente sobre viver mudando seus próprios processos para conseguir melhorar, questionando cada etapa e eliminando etapas desnecessárias justamente por conhecer a fundo os recursos e os gargalos reais do sistema.

Na prática, o perfil que se multiplica hoje reúne quatro traços claros:

- **Saber definir processo:** transformar trabalho solto em fluxo claro, automatizável e verificável, em vez de carregar tudo no improviso.
- **Conhecer os recursos disponíveis:** entender IA, sistema operacional, ferramentas, scripts e limites técnicos o bastante para delegar ao máximo com segurança.
- **Coragem para mudar sem medo do rótulo:** descartar um método tradicional assim que existe uma forma com menos atrito, mesmo que outros chamem isso de preguiça.
- **Vontade genuína de construir:** cuidar do resultado real, aprender continuamente e ir até o fim do problema em vez de apenas cumprir tabela.

Antes, alguém com coragem, domínio e vontade esbarrava no limite físico de quantas horas tinha no dia para codar, revisar, testar, documentar e operar tudo manualmente. Hoje, essa pessoa converte cada gargalo em processo operado por IA e ferramental. A distância entre quem apenas cumpre etapas manuais e quem domina seus recursos não dobrou; multiplicou-se em outra ordem de grandeza.

## O que isso significa para como construímos o Lilka

Essa visão explica diretamente por que o Lilka existe.

Queremos que definir e gerenciar processos com IA seja transparente, editável e sob controle técnico real, para que ninguém precise escolher entre velocidade e entendimento. Tirando o atrito mecânico do caminho, sobra energia para o que realmente move o ponteiro: pessoas com conhecimento, coragem e vontade trabalhando em problemas pelos quais têm afinidade real.`,
    benchmarks: null,
  },
];
