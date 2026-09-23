# Validação

- [x] Testes de unidade do resolver, simulação, preset e snapshot: 45 passaram.
- [x] Testes de unidade da projeção `.agents`/reconciliação: 9 passaram.
- [x] Testes de unidade do importador de marketplace: 18 passaram.
- [x] Testes de publicação/importação de Marketplace após revisão independente: 24 passaram, incluindo ausência de modelo `choice` antes de escrita.
- [x] E2E de simulação de rascunho e substituição herdada repetidos após os ajustes de fase: 2 passaram.
- [x] Typecheck passou.
- [x] E2E de Hooks: 13 passaram, incluindo rascunho não persistido e Action executada em chat.
- [x] E2E específico de criação/reabertura de Agent System 1 e formulário de conexão em largura estreita: 2 passaram.
- [x] E2E de execução real System 1: resposta, rota, efeito terminal e revisão persistidos (1 passou em execução isolada). A primeira tentativa falhou quando o servidor de teste parou de responder; a repetição isolada passou.
- [x] Lint dos arquivos alterados: sem erros, 20 avisos existentes.
- [x] Gate completo do repositório: `bun run check` chegou ao lint e falhou com 6 erros preexistentes fora dos arquivos alterados. A tipagem e o lint do conjunto alterado passaram.
- [x] Verificação independente depois do primeiro commit encontrou três gaps: ajuda de fase, texto técnico na prévia e exportação do grafo para Marketplace. A segunda leitura de `a8fac8626` confirmou as três correções e repetiu 24 testes de Marketplace (PASS).

## Resultado

**PASS para o escopo da feature.** O gate global segue bloqueado por lint preexistente. Publicação remota em GitHub/Marketplace não foi executada nesta validação local.
