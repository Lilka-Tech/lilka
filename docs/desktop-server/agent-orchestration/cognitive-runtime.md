# Cognitive runtime

`src/server/lilka/cognitive-runtime` monta decisões fechadas a partir das capabilities, permissões, schemas e estado atuais. O mesmo Agent configura `executionStrategy` e usa o loop de execução existente:

- `system_2_only`: o modelo generativo controla o loop, sem System 1.
- `system_1_first`: System 1 escolhe ações válidas; cognição aberta executa uma etapa no modelo generativo e retorna o controle.
- `system_2_first`: o modelo generativo controla o loop; System 1 pode selecionar a primeira ação como coprocessador.

Sem backend de decisão, o comportamento tradicional permanece. `decisionMode` controla participação (`none`, `shadow`, `authority`); System 1 First precisa de backend habilitado e autoridade para controlar decisões. ACP e Copilot possuem loops externos e informam fallback efetivo quando não suportam o controle solicitado.

`DecisionModelContract` isola implementações como Jev. O runtime materializa somente candidatos atuais e revalida permissões e schemas antes dos efeitos. Timeout, erro, baixa confiança e decisões stale retornam ao modelo configurado no Agent. O fan-out especulativo permanece no backend.

Configuração: Console → Agents → Config, estratégia de execução e backend System 1. Teste offline reproduzível: `bun run test:cognitive-runtime:smoke`. O fixture usa HTTP local, SQLite e efeito real em arquivo temporário; não exige credenciais Jev.
