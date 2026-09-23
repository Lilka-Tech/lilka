# Validação

- [x] Testes de unidade do resolver, simulação, preset e snapshot: 45 passaram.
- [x] Testes de unidade da projeção `.agents`/reconciliação: 9 passaram.
- [x] Testes de unidade do importador de marketplace: 18 passaram.
- [x] Typecheck passou.
- [x] E2E de Hooks: 13 passaram, incluindo rascunho não persistido e Action executada em chat.
- [x] E2E específico de criação/reabertura de Agent System 1 e formulário de conexão em largura estreita: 2 passaram.
- [x] E2E de execução real System 1: resposta, rota, efeito terminal e revisão persistidos (1 passou em execução isolada). A primeira tentativa falhou quando o servidor de teste parou de responder; a repetição isolada passou.
- [x] Lint dos arquivos alterados: sem erros, 20 avisos existentes.
- [x] Gate completo do repositório: `bun run check` chegou ao lint e falhou com 6 erros preexistentes fora dos arquivos alterados. A tipagem e o lint do conjunto alterado passaram.
- [ ] Verificação independente depois do commit.

## Resultado

**Em andamento.** A conclusão exige revisão independente e diff final; o gate global segue bloqueado por lint preexistente.
