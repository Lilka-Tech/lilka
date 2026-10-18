# Improvements

## 1. Propósito

Propostas de **melhoria assistida** — agentes sugerem mudanças (tools, agents, etc.) que o usuário aprova ou rejeita antes de aplicar.

## 2. Entidades principais

**`ImprovementProposalEntity`** (`improvements/domain/entities/improvement-proposal.entity.ts`):

- `id`, `status` (pending/applied/rejected)
- `targetType`, `targetId`, `diff` ou payload de mudança
- Metadados de origem (tool `propose_improvement`)

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryProposals` | Query | Lista propostas |
| `getProposal` | Query | Detalhe |
| `createProposal` | Mutation | Cria (via tool ou UI) |
| `applyProposal` | Mutation | Aplica mudança |
| `rejectProposal` | Mutation | Rejeita |

## 4. Fluxos de execução

1. Tool `improvement` cria proposal durante chat.
2. Usuário revisa no Console Updates ou inline.
3. `applyProposal` executa mutação no target (agent, tool config, etc.).

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Tools | `improvement.tools.ts` |
| Agents / Tools | targets de mudança |
| Client Console | section `updates` |

## 6. Arquivos-chave

- `src/server/lilka/improvements/improvements.module.ts`
- `src/server/lilka/improvements/inbound/routers/improvement.router.ts`
- `src/server/lilka/tools/outbound/tools/lilka/improvement.tools.ts`


## 7. Aprendizado de métodos e organização de skills

O Improvement Manager aprende procedimentos demonstrados em trabalhos bem executados, métodos ensinados explicitamente e correções ou falhas. Uma orientação completa pode justificar uma proposta a partir de uma única mensagem. Cargo, elogio ou uma execução isolada não demonstram, por si só, um método reutilizável.

Skills orientam como trabalhar. Elas descrevem atividade, gatilho, entradas, fontes, decisões, exceções, validação e entrega. Scripts são opcionais. A organização usa domínio e atividade: investigação de incidentes de suporte, validação de regressão de QA e implementação com verificação de contratos são exemplos de recortes, não procedimentos presumidos do usuário.

O agente deve atualizar uma skill adequada antes de criar outra. A separação exige atividades independentes; a consolidação exige sobreposição real. As propostas preservam arquivos complementares e referências. Não há arquivamento, exclusão, desativação ou aposentadoria automática por idade ou falta de uso.

Fatos, preferências e observações datadas continuam no fluxo separado de curadoria de memória. O contexto de memória pode ser consultado conforme o escopo autorizado, mas não deve ser duplicado em skills. Procedimentos específicos de um projeto ou cliente não precisam ter utilidade global e não podem ser promovidos para outros escopos sem autoridade.

### Revisão após inatividade

O hook existente de melhoria de projeto é adiado por 15 minutos de inatividade, usando a manutenção do worker de hooks. O agente não cria cron nem outro agendador. Novas atividades adiam revisões pendentes e cancelam a execução em andamento por sinal de cancelamento. Título de conversa e curadoria de memória mantêm seus fluxos próprios.

Antes de executar, o runtime relê os hooks e verifica o escopo atual. Propostas seguem as políticas existentes de revisão, aprovação e aplicação; a revisão não edita diretamente skills. A fila de espera é local ao processo: fechar o servidor descarta revisões pendentes, sem reproduzir contextos antigos na próxima inicialização. Uma conversa retomada agenda uma nova revisão ao concluir a interação.

### Atualização dos padrões existentes

A versão do prompt nativo passa para `2026-10-18.domain-skills.v7`. O bootstrap atualiza o prompt nativo anterior e mantém prompts personalizados. Hooks anteriores são migrados apenas quando definição, ação, template e condições correspondem ao padrão intacto. Hooks personalizados, desabilitados ou removidos pelo usuário são preservados; executar o bootstrap novamente não duplica hooks nem aumenta suas revisões sem mudança.
