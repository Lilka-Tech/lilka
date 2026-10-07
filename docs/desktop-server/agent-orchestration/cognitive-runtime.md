# Cognitive runtime

O ciclo dos engines Lilka usa a [Action Surface](./action-surface.md): observation → discovery obrigatório → ações limitadas → choice → generate somente no System 2, quando declarado → execução → nova observation.

System 1 executa ações totalmente materializadas. System 2 usa o mesmo conjunto e produz apenas campos geráveis de uma ação já selecionada. Providers conhecem seu domínio; o core e o decision engine permanecem agnósticos. Não existe fallback para tool calling livre nem outro primitive de decisão concorrente.

Hooks configuráveis continuam em `src/server/lilka/hooks`. O plano efetivo é resolvido pela precedência User → Project → Agent. Cada ação permanece sujeita às capabilities, permissões, schemas e hooks atuais; habilitar um provider não amplia essas permissões.

Configurações antigas de cognitive mode, delivery DIRECT/DISCOVERY e grafos de decisão permanecem somente onde necessárias à leitura/migração. O editor explica incompatibilidades e exige restauração explícita para grafos personalizados que não usam choice. Presets históricos exatos recebem migração idempotente.

ACP recebe capabilities Lilka pelo transporte de Action Surface. Capacidades que pertencem internamente a um engine ACP externo permanecem controladas por ele; essa diferença aparece na configuração do Agent.

Configuração: Agent Runtime → Action Surface. Inspeção: atividades de execução → Action Surface. Providers, limites e permissões efetivas são visíveis ao usuário; eventos e resultados permanecem persistidos no fluxo normal de execução.

Validação offline dos engines suportados: `bun run test:cognitive-runtime:smoke`. O smoke executa cenários locais de System 1, SDK do System 2 e transporte ACP/MCP com processo sintético, sem chamada paga de provedor e sem serviço corporativo.
