# Cognitive runtime

O runtime de decisões fechado foi substituído por Hooks configuráveis em `src/server/lilka/hooks`. O plano efetivo é resolvido pela precedência User → Project → Agent e cada Action continua sujeita às capabilities, permissões e schemas atuais.

- `system_2_only`: o modelo generativo controla o loop, sem System 1.
- `system_1_first`: System 1 escolhe ações válidas; cognição aberta executa uma etapa no modelo generativo e retorna o controle.
- `system_2_first`: o modelo generativo controla o loop; System 1 pode selecionar a primeira ação como coprocessador.

Sem backend de decisão, o comportamento tradicional permanece. `decisionMode` controla participação (`none`, `shadow`, `authority`); System 1 First precisa de backend habilitado e autoridade para controlar decisões. ACP e Copilot possuem loops externos e informam fallback efetivo quando não suportam o controle solicitado.

`DecisionModelContract` isola implementações como Jev. O runtime materializa somente candidatos atuais e revalida permissões e schemas antes dos efeitos. Timeout, erro, baixa confiança e decisões stale retornam ao modelo configurado no Agent. O fan-out especulativo permanece no backend.

Configuração: Console → Agents → Config → Agent Hooks, ou Project → Harness → Hooks para o escopo do projeto. As configurações legadas permanecem somente como entrada de migração; não existe uma segunda superfície de execução.

Enquanto a migração aceita dados antigos, `bun run test:cognitive-runtime:smoke` valida offline a leitura compatível de `system_2_only`, `system_1_first` e `system_2_first`; esses valores não são opções da nova UI.
