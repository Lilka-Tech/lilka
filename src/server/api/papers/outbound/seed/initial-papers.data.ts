import type { CreatePaperInput } from '../../domain/dtos/paper.commands';

export const INITIAL_PAPERS: readonly CreatePaperInput[] = [
  {
    slug: 'harness-as-a-model-multiplier',
    locale: 'en',
    translationKey: 'harness-multiplier',
    title: 'Harness as a model multiplier: turning process into rules',
    subtitle:
      'Why reliable agentic engineering comes from moving discipline out of prompts and into executable runtime rules, allowing smaller models to approach frontier quality at better unit cost.',
    summary:
      'A well-designed harness turns process into verifiable rules. With disciplined context, explicit permissions, isolated stations, and deterministic quality gates, economical models can converge on results comparable to frontier models for a fraction of the cost, even when they spend more total tokens or wall-clock time.',
    category: 'Research',
    badge: 'Working Paper · Benchmarks in progress',
    tags: ['Harness', 'Agent Engineering', 'Unit Economics', 'Benchmarks'],
    authors: ['Caleul Raposo', 'Lilka Research'],
    status: 'published',
    featured: true,
    publishedAt: '2026-12-22T12:00:00.000Z',
    bodyMarkdown: `## The problem with treating quality as a model-size problem

Much of the conversation around AI agents still assumes a simple rule: to get reliable results, switch to the most expensive model available. In real engineering, that assumption breaks quickly.

Frontier models write stronger first drafts, yet they still fail in the same ways inside an unstructured chat loop: they drop architectural constraints midway through a task, skip validation, edit files outside the agreed scope, and claim success before running real checks.

What teams often blame on model limits is usually the absence of a system around the model. A smaller model exposes that fragility immediately; a frontier model hides it longer while charging far more per token.

## The core shift: turning process into rules

Lilka starts from a direct thesis: **good process cannot depend on probabilistic goodwill inside a prompt; it must become an enforceable harness rule.**

When a team pastes instructions into one long system prompt ("always run tests", "do not change public contracts", "review your own diff carefully"), the model treats every sentence as a suggestion of equal weight. Over long contexts or multi-file edits, those suggestions decay.

Turning process into rules means moving critical guarantees out of prose and into the runtime itself:

1. **Isolated stations (Lines and Stations):** planning, implementation, validation, and review run in separate stations with clean context and distinct goals. The reviewer never carries the confirmation bias of the author.
2. **Formal handoffs with structured return loops (\`send_task\` and quality gates):** work moves forward only when objective criteria are satisfied. If validation or review rejects the change, the package returns with structured evidence until it passes.
3. **Least-privilege permissions per role:** an investigation or audit station cannot write production files. Real runtime boundaries replace polite requests inside a prompt.
4. **Deterministic hooks and on-demand skills:** critical guards run in code before or after tool calls, while long technical procedures enter context only when relevant.
5. **Versioned in \`.agents/\` inside Git:** the harness stops being an individual local setup and becomes a reviewable artifact shared through pull requests.

> Smaller models fail mostly when one turn has to carry process memory, scope discipline, and self-critique at the same time. When the harness owns the process as rules, the model only has to solve smaller, verifiable steps.

## How smaller models close the gap with frontier runs

A compact or mid-tier model rarely fails because it lacks syntax knowledge. It fails when it loses track inside compound work: mixing diagnosis with edits, missing a lateral regression, or accepting the first plausible patch without checking the contract.

Inside a disciplined harness:

- large problems break into bounded steps with role-specific tools;
- each step output meets deterministic verifiers (typecheck, lint, tests, schema checks);
- failures return focused evidence instead of piling noise into one endless thread;
- no delivery passes just because the model wrote "all tests pass".

The effect is multiplicative. The model gains zero new parameters, yet its verified delivery rate rises closer to frontier single-agent loops.

## The real cost-benefit trade-off

Honesty matters here. A rigorous harness **does not automatically win on wall-clock latency or raw token count**.

| Dimension | Frontier model without harness | Economical model + Lilka Harness |
| --- | --- | --- |
| Price per million tokens | Very high | A fraction of frontier pricing |
| Total tokens and turns | Lower on simple one-shot tasks | Higher due to stations, checks, and review loops |
| End-to-end latency | Faster when right on the first try | Higher when running validation and review gates |
| False-positive completion rate | High without external verifiers | Low because gates demand deterministic evidence |
| Effective cost per verified delivery | High, compounded by human rework | Stronger consolidated unit economics |

Spending more tokens on an economical model that converges with auditable checks can cost less than burning fewer tokens on an expensive model or paying hours of engineering rework.

In production software work, the metric that matters is not turn-1 latency or token count. It is **what it costs, in dollars and human time, to reach a verified change**.

## Experimental design for upcoming benchmarks

We are running a dedicated benchmark campaign to measure this effect rigorously while preventing context leakage or subjective grading.

The protocol compares, under identical tasks and deterministic verifiers:

- **Economical model alone (single-agent baseline):** same prompt, standard loop without structured process rules.
- **Economical model + Lilka Harness (\`Lilka-Line\` and \`Lilka-Meta\`):** process encoded as station boundaries, hooks, tools, and \`quality_gate\`.
- **Frontier model alone (reference ceiling):** same task without multi-station orchestration to calibrate quality and cost.

Numbers will be published below once multi-repeat runs (\`k >= 3\`) are complete, tracking pass rate (\`pass@1\` and \`pass^k\`), effective USD cost with prompt caching, total tokens, and wall-clock latency.`,
    benchmarks: {
      status: 'pending',
      headline: 'Experimental benchmark suite in preparation',
      methodologyNote:
        'Real numbers will be published after the reproducible benchmark run finishes. No synthetic metrics or estimates are shown before multi-repeat runs (k >= 3) record exact USD cost, tokens, and latency.',
      plannedSuites: [
        'Terminal-Bench 2.0 (stratified subset)',
        'SWE-bench Verified',
        'Stateful Multi-Task Sequence',
        'Multi-Constraint Engineering with Invariants',
      ],
      metricsTracked: [
        'pass@1 (completion rate)',
        'pass^k (consistency)',
        'Effective USD cost (with cache)',
        'Total tokens',
        'Wall-clock latency',
        'False-positive rate',
      ],
      entries: [
        {
          model: 'Economical model (baseline)',
          harness: 'Standard single-agent loop',
          suite: 'Combined suite (Layers 1 to 3)',
          score: 'Pending collection',
          costUsd: 'Pending',
          latency: 'Pending',
          tokens: 'Pending',
          notes: 'Reference without harness process rules.',
        },
        {
          model: 'Economical model (same snapshot)',
          harness: 'Lilka Harness (Lines + Gates + Hooks)',
          suite: 'Combined suite (Layers 1 to 3)',
          score: 'Pending collection',
          costUsd: 'Pending',
          latency: 'Pending',
          tokens: 'Pending',
          notes: 'Measures the multiplier effect of turning process into rules.',
        },
        {
          model: 'Frontier model (reference ceiling)',
          harness: 'Standard single-agent loop',
          suite: 'Combined suite (Layers 1 to 3)',
          score: 'Pending collection',
          costUsd: 'Pending',
          latency: 'Pending',
          tokens: 'Pending',
          notes: 'Calibrates target quality and comparative unit cost.',
        },
      ],
    },
  },
  {
    slug: 'processes-and-people-in-the-ai-era',
    locale: 'en',
    translationKey: 'processes-and-people',
    title: 'Processes and people in the AI era: revisiting the 3 Ps of management',
    subtitle:
      'When operating processes becomes accessible through AI, the balance across People, Process, and Product shifts. Leverage moves to people who master their tools, delegate without outsourcing understanding, and remove friction continuously.',
    summary:
      'In the AI era, process becomes managing AI and product becomes the problem that creates affinity to do the work. People sit at the center, yet speed without domain knowledge is a trap: real performance means mastering the domain and available tools, delegating what should be delegated, and redesigning process to cut bottlenecks without fighting yourself.',
    category: 'Perspective',
    badge: 'Essay',
    tags: ['Management', '3 Ps', 'People', 'Performance', 'AI'],
    authors: ['Caleul Raposo', 'Lilka Tech'],
    status: 'published',
    featured: false,
    publishedAt: '2026-12-21T12:00:00.000Z',
    bodyMarkdown: `## The end of process scarcity

For decades, one of the strongest competitive advantages in any company was keeping well-designed processes running at scale. Building repeatable engineering, documentation, QA, support, content, and operations workflows took years of iteration, layers of coordination, and substantial repetitive labor.

AI broke that scarcity.

Today, a small team can stand up a structured, auditable, repeatable operating line in days using well-scoped agents, clear harnesses, and deterministic checks.

When something previously rare and expensive becomes abundant, value does not disappear. It moves.

## Revisiting the 3 Ps of management

The classic **3 Ps** framework organizes healthy companies around **People**, **Process**, and **Product**. Before AI, all three competed almost equally for scarce attention because operational failure killed strong products even with capable teams.

In the AI era, all three still exist, yet their weight and meaning shift sharply:

| Pillar | Pre-AI era | AI era |
| --- | --- | --- |
| **Process** | Expensive operational bottleneck requiring many human layers | **Managing AI and tooling:** designing Lines, rules, permissions, checks, and automations |
| **Product** | Heavy technical barrier taking months or years to build | **The idea and affinity:** the real problem worth solving that attracts people to build |
| **People** | Vital, yet often trapped inside repetitive execution | **The absolute core:** domain mastery, process design, bottleneck removal, courage, and drive |

## Process becomes managing AI

Process did not vanish. Everything is still a process. What changed is who performs repetitive execution and where human leverage lives.

Before, managing process meant chasing steps manually, updating trackers, running status meetings, and hoping nobody skipped a checklist item late on Friday.

Now, process means **managing AI**: translating the right way to work into explicit Lines, bounded tools, objective acceptance gates, and clear human approval points where risk is real.

Because process is now easier to stand up and scale, having a solid process is no longer a rare moat. It is the baseline.

## Product is the idea and the affinity to show up

Prototypes appear in hours. Features are copied in days. The marginal cost of turning a specification into software fell so far that a standalone product idea no longer protects anyone.

The deeper role of product today is different: **it creates the affinity that brings people to the work.** It is the thesis, problem, and mission that make capable builders choose to invest their energy here rather than anywhere else.

Without people who genuinely care about that problem, a product is just a tidy repository nobody fights to finish.

## Separating speed from lack of knowledge

Massive speed gains introduced a common failure mode: people giving up understanding and outsourcing judgment to AI.

Speed without domain mastery is not performance. It is hidden debt waiting for the first production failure to collect interest.

The durable path is the opposite: **build systems that delegate maximum execution and verification to AI and tooling while keeping real domain and technical understanding with the human.** Know what is changing, how it works, and which evidence proves it holds.

| Approach | What the operator does | Practical outcome |
| --- | --- | --- |
| **Speed without understanding** | Delegates blindly and accepts outputs without checking mechanisms | Fragility, silent regressions, and blind dependency |
| **Performance with mastery** | Understands the problem, tools, and boundaries; delegates execution with rigor | High speed with predictability, control, and leverage |

**Performance is knowing the available resources and combining them well.** In software work, that means knowing what belongs in an LLM call, what belongs in deterministic code, and where independent verification must gate progress.

## Removing friction is not laziness

People who delegate heavily to AI and automation are often called lazy. That label confuses manual effort with outcomes. When backed by mastery of the deliverable, eliminating repetitive toil is high performance.

Three examples illustrate the same principle:

1. **Automated test authoring:** having AI write tests, build fixtures, and run verification suites looks like a shortcut only if you skip understanding the contract. When you verify that the tests actually prove behavior, you remove manual drag without lowering quality.
2. **Routing VPNs automatically by domain:** instead of remembering to toggle a VPN client every time you hit an internal service, configuring automatic per-host routing removes recurring friction and preserves focus.
3. **Working with your own rhythm:** fighting human friction with rigid artificial barriers rarely sticks. Redesigning the environment around the real bottleneck solves the problem cleanly.

## People at the center: courage, drive, and speed to adapt

When execution shifts to AI and tooling, the standout operator combines **resource mastery**, **process design**, **courage**, **drive**, and **speed to rebuild their own process** whenever a lower-friction path appears.

> In the AI era, leverage sits on everyone's desk. The people who stand out by orders of magnitude know their resources, delegate without losing understanding, and continuously replace outdated processes without fighting themselves.

## Why this shapes Lilka

This thesis explains why Lilka exists. Defining and operating AI processes should be transparent, editable, and grounded in real technical control, so nobody has to choose between speed and understanding. When mechanical friction disappears, energy stays with people who have the mastery, courage, and drive to solve problems that matter.`,
    benchmarks: null,
  },
  {
    slug: 'harness-como-multiplicador-de-modelos',
    locale: 'pt-BR',
    translationKey: 'harness-multiplier',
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
    locale: 'pt-BR',
    translationKey: 'processes-and-people',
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
