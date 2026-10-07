# Plano de implementação da engine de memória

Data: 2026-10-05. Estado: núcleo implementado e revisado localmente; gates integrados locais aprovados, entrega Git em andamento e qualidade real do ajuste ainda não verificada.

## Objetivo e ponto de partida

Criar uma engine padrão de memória, configurável e versionada por usuário e projeto, que coordene extração, consolidação, recuperação e manutenção. Separar acontecimentos, aprendizados duráveis e competências de domínio. Permitir que usuário e agente proponham melhorias da engine pelo fluxo já existente no Harness, seguindo sua configuração de aceitação automática ou manual.

Este documento acompanha a implementação autorizada em 2026-10-05. A base é a migração nativa publicada em `codex/native-memory`, commit `b5d4625da35f0351a66e72595edbdf5db17c7302`; confirmar o checkout escolhido antes de iniciar. Não pressupor que essa base já está integrada à branch principal.

Documentos anteriores: [migração nativa](native-memory-migration-plan.md), [validação da migração](native-memory-validation.md) e [validação de UI](native-memory-ui-validation.md).

## Decisões confirmadas

| ID | Decisão | Consequência |
|---|---|---|
| D01 | SQLite é a autoridade; Markdown é projeção portátil | Reutilizar store, revisões, outbox, conflitos e tombstones existentes |
| D02 | PROJECT é compartilhado; USER é privado por conta | Dados, configuração e tools resolvem proprietário no servidor |
| D03 | Principal em `memory/memory.md`; demais documentos em subpastas | Não transformar a principal em arquivo de histórico ou enciclopédia |
| D04 | Principal entra somente pelo toggle USER/PROJECT | Recuperação adicional e extração continuam controladas por hooks |
| D05 | Cópias de projeto acompanham Sincronizar Harness | Usar `.agents` ou a raiz do Harness dedicado; funcionar com sync desligado |
| D06 | Defaults atendem instalações novas e existentes | Preservar hooks personalizados/desativados e decisões explícitas |
| D07 | Engine padrão com configuração por usuário e projeto | Cada escopo pode evoluir independentemente |
| D08 | Melhorias usam a página e o fluxo atuais do Harness | Não criar uma segunda política de aprovação ou toggle de autoaceitação |
| D09 | Usuário e agente podem propor melhorias | Edição, avaliação e ativação usam os mesmos contratos versionados |
| D10 | Skill pertence exclusivamente ao domínio daquele projeto | Sem referência compartilhada ou herança viva entre projetos |
| D11 | Conhecimento e procedimentos de domínio se organizam na skill | Referências, scripts e validações fazem parte do pacote de competência |

As escolhas técnicas seguintes serão concretizadas nas respectivas tasks. Elas não alteram essas decisões de produto.

## Responsabilidades

| Componente | Responsabilidade | Limite |
|---|---|---|
| Histórico/fontes | Evidência autorizada de conversas, execuções e documentos | Não são instruções nem autorização para executar operações |
| Crônica | Acontecimentos, decisões, resultados e pendências organizados no tempo | Artefato derivado local; não é fila de candidatos, memória vigente nem gerenciador de tarefas |
| Candidato | Aprendizado possível com fontes, tipo, destino e justificativa | Não entra no contexto como fato confirmado |
| Memória USER | Preferências e aprendizados pessoais reutilizáveis entre projetos | Não absorver o acervo técnico de um projeto como conhecimento pessoal |
| Memória PROJECT | Decisões, particularidades e aprendizados vigentes do projeto | Conhecimento contextual não vira automaticamente procedimento da skill |
| Skill PROJECT | Competência de domínio: ativação, instruções, referências, scripts e validações | Mudanças no pacote passam por propostas de melhoria |
| Engine | Pipeline e critérios de seleção, consolidação, recuperação e manutenção | Não redefine identidade, permissões ou autoridade das fontes |
| Runtime | Autorização, isolamento, transações, contratos, limites e execução de hooks | Suas garantias não são editáveis por prompts da engine |
| Melhorias do Harness | Propostas, avaliação, aceitação e aplicação de alterações | Reutilizar a política existente; conferir autorização também no servidor |

Crônica e candidatos derivam das mesmas fontes em fluxos independentes. Desativar crônicas não desativa a memória. A consolidação usa evidências originais autorizadas, não exige um resumo intermediário da crônica. Uma tarefa continua sendo a autoridade de seu estado; uma pendência antiga na crônica não reabre a tarefa.

Exemplo CDS/DGO: o procedimento de operação e suas referências pertencem à skill do projeto; o resultado de uma publicação pertence ao histórico/crônica; uma particularidade descoberta entra na memória PROJECT com evidência; um procedimento reutilizável novo gera proposta de melhoria daquela skill. A seleção do domínio não autoriza acesso a outro projeto.

## Contratos propostos

### Engine e vínculo por escopo

- `MemoryEngineDefinition`: identidade, proprietário (`system`, `user` ou `project`) e metadados da engine. Os templates padrão são recursos de sistema; personalizações possuem proprietário explícito.
- `MemoryEngineRevision`: definição imutável após publicação, versão de schema, etapas, prompts, modelos/configuração de execução, estratégias disponíveis e critérios de avaliação referenciados.
- `MemoryEngineBinding`: vínculo USER/PROJECT com engine e revisão ativa exatas, configuração do escopo e revisão otimista do vínculo.
- `MemoryEngineRun`: escopo autorizado, principal iniciador, execução/fonte de origem, snapshot das revisões/configuração efetiva, estado, custos e referências aos resultados.
- Templates USER/PROJECT iniciais compartilham mecanismos e diferem nos critérios de seleção. Nenhuma atualização do template altera silenciosamente um vínculo existente.
- USER resolve a conta ou identidade offline atual. PROJECT resolve o projeto autorizado. Configuração pessoal não sobrescreve configuração compartilhada.
- Edição de uma engine de sistema cria uma personalização; não altera o template global. A execução em andamento mantém seu snapshot; ativação vale para novas execuções.
- Usar etapas declarativas e executores registrados no runtime. Não introduzir JavaScript arbitrário carregado de um campo de configuração. Mudanças no código do executor são trabalho de desenvolvimento, com validação e publicação próprias.

### Candidatos e memória consolidada

- `MemoryCandidate`: ID estável, escopo, execução de origem, fontes, afirmações, tipo, domínio/skill do mesmo projeto quando aplicável, justificativa, estado e deduplicação.
- Tipos de candidato: preferência, conhecimento contextual, decisão, procedimento e correção. Estado de trabalho continua no mecanismo de tarefas/sessões; sua ocorrência pode ser registrada na crônica.
- Estados: pendente, consolidado, descartado ou aguardando resolução. Resultado válido de extração pode ser vazio.
- Consolidação retorna operações tipadas: criar, atualizar, relacionar, substituir, descartar ou propor melhoria. Referenciar revisões observadas e fontes de cada afirmação relevante.
- Acrescentar às memórias tipo, vínculos de domínio, estado (vigente, substituído, em revisão), última verificação e relações de substituição. Preservar IDs, conteúdo e revisões da base nativa.
- Distinguir observação, declaração do usuário, decisão e hipótese. Uma hipótese não ganha status de fato por repetição ou por leitura posterior do texto gerado.
- Agrupar páginas por assunto; preservar proveniência por afirmação quando uma página reunir fontes diferentes. Não reconstruir conteúdo removido a partir de filas, caches ou revisões de candidatos.

### Skills e domínio

- Domínio é uma classificação interna ao projeto, vinculável a uma ou mais skills do próprio projeto. Validar os vínculos na criação e na aplicação de propostas.
- `SKILL.md` concentra ativação e procedimento. Referências maiores, exemplos e scripts ficam em arquivos do pacote, carregados progressivamente.
- Memória contextual pode vincular uma skill, mas não modifica seus arquivos durante a extração/consolidação comum.
- Promoção para skill exige proposta com evidência, diferença proposta, revisão-base e validação. Reaproveitar o alvo `skill` das melhorias.
- Aplicar uma melhoria da skill registra o vínculo do aprendizado com a nova versão; evita duplicar instruções divergentes na principal. Memória de origem conserva contexto/proveniência pertinente.
- Correção de skill não apaga acontecimentos antigos nem os apresenta como se a nova regra já existisse à época.

### Melhorias da engine

- Acrescentar `memory_engine` como alvo do sistema existente de propostas. Identificar owner USER/PROJECT, engine, revisão-base, revisão candidata e avaliação correspondente.
- Reutilizar a aceitação automática/manual efetiva do Harness. Não introduzir preferência paralela por engine. A ativação exige avaliação aplicável e autorização server-side nos dois modos.
- Ciclo: rascunho → revisão avaliada → proposta existente → aplicação/ativação. Modificar o rascunho invalida sua avaliação anterior.
- Fixtures e critérios de aceitação são versionados separadamente da revisão candidata. A candidata não pode editar os critérios usados para aprovar a si mesma.
- Modelos podem propor correções de prompts, critérios de classificação, organização e estratégias registradas. Não podem ampliar acessos, conceder permissões ou alterar os controles da própria aprovação.
- Ativação usa CAS da revisão-base, é idempotente e registra antes/depois. Se o resultado de uma aplicação for incerto, reconciliar o estado antes de repetir.
- Rollback seleciona uma revisão anterior da engine. Reavaliar ou desfazer memórias produzidas por outra revisão é uma operação separada, com proveniência e proteção contra perda de mudanças posteriores.

### Tools e interface

Tools propostas: `memory_engine_read`, `memory_engine_create_draft`, `memory_engine_update_draft`, `memory_engine_evaluate` e `memory_engine_propose_activation`. Ativação aplica a proposta pelo fluxo existente; rollback também deve respeitar suas regras. Se houver aliases `memory_engine_activate`/`memory_engine_rollback`, eles delegam a esse fluxo, sem atalhos de aprovação.

Tools de leitura/edição de memória existentes continuam separadas das de engine. Todas recebem contexto capturado pelo servidor; parâmetros da LLM não escolhem outro proprietário. Propagar o vínculo em modelo, System1, ACP, subagentes e advisors, inclusive sessões reutilizadas.

UI: memória USER/PROJECT mostra engine/revisão ativa, configuração efetiva, candidatos e vínculos de domínio. O editor de engine permite rascunho, comparação e avaliação. A página Melhorias do Harness mostra propostas de engine e skill com seus resultados. Não duplicar seu controle de aceitação.

### Persistência, projeção e compatibilidade

SQLite armazena definições, vínculos, candidatos, execuções, avaliações e propostas. Projetar apenas configuração compartilhável da engine PROJECT pelo mecanismo do Harness, em recurso próprio fora de `memory/`; fechar path/schema no contrato portátil da fase 1. USER permanece particionado por principal.

Não exportar fontes privadas, candidatos com evidência privada, fixtures de avaliação privadas ou identificadores locais de conta. Uma definição de engine portátil referencia recursos exportáveis ou apresenta dependências não resolvidas explicitamente.

Reutilizar resolução da raiz, revisões, importação, conflitos, outbox e tombstones. Sincronizar Harness desligado não impede o funcionamento SQLite. Não manter dois mecanismos de sincronização nem dois writers de memória durante o corte.

## Fluxo padrão

```mermaid
flowchart LR
    F[Fontes autorizadas] --> C[Crônica independente]
    F --> E[Extração após resposta]
    E --> Q[Candidatos persistidos]
    Q --> K[Consolidação]
    K --> M[Memória vigente SQLite]
    M --> P[Projeção Markdown]
    M --> R[Recuperação por hook/tool]
    K --> S[Proposta de melhoria da skill]
    M --> V[Manutenção]
    V --> K
    V --> I[Proposta de melhoria da engine]
    I --> H[Melhorias do Harness]
    S --> H
```

A principal entra pelo toggle, fora da recuperação secundária. Os hooks são responsáveis por disparar extração, recuperação e manutenção; a engine define como executar cada operação. Consolidação drena candidatos fora do caminho da resposta com fila durável, limites, retries e checkpoint. Manutenção pode ser acionada explicitamente ou por configuração de hook; não criar coleta externa ou agendamento oculto.

## Fases e tasks

As tabelas abaixo preservam o escopo e as dependências originais. O estado atual de cada ID está na matriz de execução ao fim deste documento; implementação, validação local, qualidade do modelo e publicação Git são evidências distintas. Uma fase só termina quando seu critério de saída estiver demonstrado.

### Fase 0 — Contratos e baseline

| Task | Entrega | Depende de |
|---|---|---|
| ME0.1 | Confirmar branch/base, reproduzir checks relevantes e mapear consumidores, hooks, agências e configuração efetiva de melhorias | — |
| ME0.2 | Fechar schemas, estados, ownership, classificação de domínio e operações; resolver path/schema portátil da engine | ME0.1 |
| ME0.3 | Preparar fixtures autorizadas para USER, PROJECT, CDS ilustrativo, contradição, correção, ausência de aprendizado e isolamento | ME0.2 |

Saída: contratos revisáveis e baseline registrado. Fixtures de domínio são sintéticas/sanitizadas; nenhuma operação CDS real é necessária para planejar ou testar a engine.

### Fase 1 — Registro, revisões e configuração

| Task | Entrega | Depende de |
|---|---|---|
| ME1.1 | Migrações aditivas para definições, revisões, vínculos e execuções; CAS e auditoria | ME0.2 |
| ME1.2 | Templates USER/PROJECT e defaults idempotentes; resolver revisão por escopo sem alterar personalizações | ME1.1 |
| ME1.3 | Contrato portátil, projeção/importação e conflitos da configuração PROJECT; isolamento da configuração USER | ME1.1, ME0.2 |

Saída: dois escopos podem selecionar configurações independentes; revisão ativa e configuração efetiva são inspectáveis. Reabrir o banco preserva vínculos; atualização do template não troca revisão ativa.

### Fase 2 — Extração, candidatos e consolidação

| Task | Entrega | Depende de |
|---|---|---|
| ME2.1 | Fila de candidatos com dedupe, fontes, transições, remoção e retomada após reinício | ME1.1, ME0.3 |
| ME2.2 | Fazer o hook resolver vínculo e capturar snapshot da engine; retirar autoridade dos IDs fixos de agência sem perder escolhas existentes | ME1.2, ME2.1 |
| ME2.3 | Executores padrão de extração/consolidação, operações tipadas e metadados da memória; conflitos e substituição | ME2.2 |
| ME2.4 | Separar execução/checkpoints da crônica; propagar exclusão e reavaliação de fontes a candidatos e derivados | ME2.3 |

Saída: resposta → candidato → consolidação → SQLite → projeção demonstrados; repetir evento não duplica efeitos. Crônica desligada não bloqueia memória. Ausência de aprendizado não fabrica registro. Remoção de fonte não reaparece por retry ou replay.

### Fase 3 — Domínio e skills do projeto

| Task | Entrega | Depende de |
|---|---|---|
| ME3.1 | Vínculos domínio/skill/memória com escopo PROJECT; pacote e referências carregados progressivamente | ME0.2, ME2.3 |
| ME3.2 | Gerar propostas de melhoria de skill com fontes, revisão-base e exemplos de validação | ME3.1 |
| ME3.3 | Aplicação idempotente, versionamento/proveniência e reconciliação da memória contextual após promoção | ME3.2 |

Saída: um procedimento aprendido gera proposta da skill correta e respeita aceitação manual/automática existente; nenhum projeto lê ou altera skill de outro. Episódio isolado não vira regra universal.

### Fase 4 — Recuperação e manutenção

| Task | Entrega | Depende de |
|---|---|---|
| ME4.1 | Recuperação declarativa por hooks/tools, filtros de escopo/domínio/validade e orçamento; principal permanece pelo toggle | ME2.3, ME3.1 |
| ME4.2 | Consolidação da principal/catálogo e vínculos entre registros; leitura progressiva e detalhes sob demanda | ME4.1 |
| ME4.3 | Manutenção explícita: duplicatas, contradições, obsolescência, referências quebradas e propostas de correção | ME4.2, ME2.4 |

Saída: casos conhecidos recuperam conhecimento pertinente; candidatos/hipóteses não são injetados como fatos e registros substituídos não passam por vigentes. Não há recuperação secundária automática fora dos hooks/tools.

### Fase 5 — Evolução da engine pelas Melhorias do Harness

| Task | Entrega | Depende de |
|---|---|---|
| ME5.1 | Alvo `memory_engine`, ownership USER/PROJECT e validação server-side no fluxo existente de propostas/aplicação | ME1.1, ME0.1 |
| ME5.2 | Runner de avaliação isolado com comparação ativo/candidato, proveniência e relatório; invalidar avaliação ao editar | ME0.3, ME2.3, ME4.1 |
| ME5.3 | Tools de leitura/rascunho/avaliação/proposta e propagação do contexto capturado em todos os caminhos | ME5.1, ME5.2 |
| ME5.4 | Ativação/rollback com CAS e política atual; replay, retries e snapshot das execuções em andamento | ME5.3 |

Saída: humano e LLM conseguem propor a mesma mudança; manual fica pendente e automático aplica somente quando autorizado e avaliado. Troca de conta, revisão obsoleta ou edição posterior bloqueiam aplicação incorreta. Sem segundo toggle de aprovação.

### Fase 6 — UI e migração das configurações existentes

| Task | Entrega | Depende de |
|---|---|---|
| ME6.1 | UI USER/PROJECT: engine ativa, configuração efetiva, candidatos, tipos e vínculos com skills | ME1.2, ME2.3, ME3.1 |
| ME6.2 | Editor de rascunho, comparação/avaliação e novas propostas na página Melhorias existente | ME5.4 |
| ME6.3 | Migrar bindings a partir das agências/prompts/hooks atuais com preview/checkpoints; não reprocessar todo histórico | ME2.4, ME6.1 |
| ME6.4 | Importação/sync visíveis, requisitos de modelo/recursos e conflitos; validação real de UI | ME1.3, ME6.2, ME6.3 |

Saída: escolhas atuais e opt-outs preservados. Customização incompatível apresenta resolução explícita em vez de substituição silenciosa. Projeto sem sync funciona; projeto com Harness dedicado usa a raiz correta. UI prova leitura e escrita no escopo esperado.

### Fase 7 — Revisão integrada e entrega

| Task | Entrega | Depende de |
|---|---|---|
| ME7.1 | Revisar contratos, ownership, propostas, fontes, concorrência, orçamento e privacidade de exportação | Fases 1–6 |
| ME7.2 | Executar testes integrados, regressões de memória/histórico/hooks/skills/melhorias/Harness e checks estáticos/build | ME7.1 |
| ME7.3 | Reconciliar documentação/manifestos, registrar evidências e limitações; commit/push da feature branch após autorização de implementação | ME7.2 |

Saída: relatório separa inspeção, testes, persistência, UI, build e CI; commit e SHA remoto confirmados. PR, merge e deploy dependem de escopo próprio. Nenhuma task é marcada concluída somente por ter código escrito.

## Ordem de execução e frentes

Sequência principal: fase 0 → fase 1 → fase 2 → fase 3 → fase 4 → fase 5 → fase 6 → fase 7. Dentro dela, ME1.3 pode avançar após os contratos; ME5.1 pode avançar após a persistência; a UI pode iniciar pelos contratos estáveis. Integração e ativação dependem das fases indicadas.

Frentes utilizadas na execução com subagentes: (A) dados/configuração/projeção; (B) hooks/curadoria/recuperação; (C) skills/melhorias/avaliação; (D) UI/migração. Delimitar arquivos e contratos antes de delegar. Revisão integrada acompanha cada saída de fase, não apenas o fim.

## Matriz mínima de validação

| Cenário | Evidência exigida |
|---|---|
| USER A → troca para B durante execução/avaliação | Sem leitura, escrita ou ativação na partição errada; snapshot original preservado |
| PROJECT A tenta vincular skill/engine privada de B | Rejeição server-side, sem depender do controle da UI |
| Replay de hook e crash após cada etapa | Mesmos IDs/checkpoints; sem efeitos duplicados ou perda silenciosa |
| Correção de afirmação antiga | Registro vigente atualizado; histórico e proveniência preservados |
| Fontes contraditórias ou insuficientes | Revisão explícita ou descarte; sem afirmação inventada |
| Nenhum aprendizado útil | Extração vazia válida; crônica pode registrar o acontecimento |
| Crônica desligada / principal desligada / hook desligado | Controles independentes, com efeito exato e inspectável |
| Movimento e recriação no path antigo | Auditoria segue ID; nova geração não é removida por limpeza antiga |
| Fonte apagada/reavaliada | Candidatos, caches e derivações não restauram conteúdo removido |
| Promoção memória → skill | Proposta e aplicação usam o projeto correto e a aprovação já configurada |
| Candidata editada após avaliação | Relatório invalidado; ativação exige nova avaliação |
| Avaliação de engine | Nenhuma escrita no acervo real nem operação de domínio externo |
| Autoaceitação/manual | Política atual aplicada, avaliação/autoridade conferidas e retries idempotentes |
| Ativação/rollback concorrentes | CAS impede atualização perdida; runs ativos mantêm sua revisão |
| Sync desligado, clone fresco, Harness dedicado, edição externa | SQLite funcional; projeção correta; conflitos sem sobrescrita silenciosa |
| Exportação | Sem conteúdo USER, fontes ou fixtures privadas em bundle PROJECT |

Métricas: acerto de recuperação nos casos rotulados, duplicação, suporte por fonte, tratamento de correções, violações de escopo, custo/latência e volume de candidatos descartados. Fechar critérios mensuráveis na ME0.3; não permitir autoativação enquanto esse contrato não estiver definido. Sinais de autoavaliação da LLM complementam testes e evidência externa, sem substituí-los.

## Compatibilidade, corte e limites

- Implementar schema aditivo e preservar IDs/revisões existentes. Registros antigos recebem classificação neutra/pendente quando necessário; não inventar fontes, datas de verificação ou domínio.
- Migrar defaults e personalizações com checkpoints. Não reativar hooks desativados nem duplicar escrita da curadoria antiga com a nova engine.
- Confirmar semântica de importação de configuração antes de atualizar o binding ativo; dependências não disponíveis devem aparecer no status.
- Retenção de candidatos/execuções é explícita e não autoriza apagar fontes ou memórias consolidadas. Revisões históricas continuam sujeitas à exclusão autorizada de conteúdo privado.
- Preservar orçamento de contexto e a política de projeção nativos. Não reintroduzir ai-memory, recuperação implícita ou compartilhamento entre skills de projetos diferentes.
- A migração anterior registrou seis falhas de testes e 31 erros de lint herdados. Revalidar o baseline na ME0.1; não presumir que continuam iguais nem declarar qualidade global verde ignorando-os.
- Fora desta etapa: fine-tuning, novos provedores de captura externa, execução arbitrária de extensões, instalação de hooks em harness externo e alterações operacionais reais no CDS.

## Referências de implementação

- `src/server/lilka/memories/domain/services/history-curation.service.ts`: execução de memória/crônica e IDs de agência atualmente fixos.
- `src/server/lilka/memories/domain/entities/chronicle.entity.ts` e `chronicle-content.ts`: crônica local, entradas e fontes.
- `src/server/lilka/memories/domain/services/native-memory-*.service.ts`: store, projeção, migração e worker atuais.
- `src/server/lilka/messages/outbound/adapters/hook-lifecycle-action.executor.ts` e `hooks/application/reactions/typeorm-reaction.executor.ts`: snapshot e dispatch de extração.
- `src/server/lilka/skills/domain/entities/skill.entity.ts` e `skill-file.entity.ts`: ownership/origem e arquivos do pacote.
- `src/server/lilka/improvements/domain/entities/improvement-proposal.entity.ts`: campos atuais de proposta; ampliar owner/revisões/avaliação sem perder propostas existentes.
- `src/server/lilka/improvements/domain/use-cases/create-improvement-proposal.use-case.ts` e `apply-improvement-proposal.use-case.ts`: aceitação/aplicação existentes.
- `src/server/lilka/improvements/domain/services/improvement-approval-policy.service.ts` e `improvement-project-scope.service.ts`: autorização a fortalecer para os novos alvos/escopos.

## Registro de execução

| Data | Marco | Estado/evidência |
|---|---|---|
| 2026-10-05 | Plano criado e decisões reconciliadas | Implementação de ponta a ponta autorizada; frentes delegadas e integração conduzida pelo agente principal |
| 2026-10-05 | ME0.1 baseline isolado no commit base | Typecheck passou em checkout temporário de HEAD; lint global reproduziu 31 erros existentes. Regressão inicial melhorias/API nativa: 27 testes, 74 asserts, sem falha |
| 2026-10-05 | Contratos e frentes em execução | Store/SQLite/projeção: memory_store; pipeline/domínio/skills/recuperação: memory_runtime; UI/migração/contexto: memory_ui; melhorias/avaliação/tools/revisão/entrega: principal |

### Marcos integrados de 2026-10-05

| Marco | Resultado observado | Limite ou próxima ação |
|---|---|---|
| Registro/configuração/projeção, runtime e Melhorias integrados | Contratos nativos, candidatos, domínios, recuperação/manutenção, tools, rascunhos e ativação implementados; revisão integrada corrigiu ownership, CAS, exclusão de fontes e races de principal | Preservar a separação entre aprovação de código e qualidade do executor/modelo |
| UI e migração revisadas | `typecheck` e `generate:ci` passaram; gate UI/migração/contexto: 44 testes, 172 assertions; `git diff --check` limpo | Documentação detalhada em [validação da UI](memory-engine-ui-validation.md) |
| Firefox com Nest/TRPC/SQLite isolados | USER: avaliação sintética aprovada → proposta na página Melhorias → aplicação manual → binding personalizado → rollback como novo rascunho. PROJECT: configuração própria, checkpoint e domínio; sincronização desligada | Transporte sintético comprova integração, não qualidade de LLM real. Electron, conflitos de arquivo e retry de candidato não foram exercitados nesse navegador |
| Prévia de migração em SQLite real | Agência canônica com três passos executáveis e terminais final/fail não exige revisão; desvio de estágio exige. `originProjectId` só vale sem `projectId` apontando para outro projeto | Customizações continuam inspecionáveis; hooks customizados/desativados não são reescritos; nenhum replay de todo histórico |
| Primeira avaliação PROJECT com modelo real | `gemini-3.1-flash-lite`: 5/8 casos de extração e 3/3 de recuperação; relatório reprovado e ativação bloqueada | Prompt de consolidação e envelope ajustados; a repetição via OpenRouter falhou com `ECONNRESET` após cerca de 80 segundos. Qualidade do ajuste não verificada; não liberar essa candidata |
| Gates integrados finais | 204 arquivos: 1.024 testes passaram, 2 ignorados, 0 falhas, 3.378 assertions; build Vite do cliente e runtime policy passaram; Biome dos 79 arquivos alterados: 0 erros | Lint global mantém 31 erros do baseline; sem evidência de CI/merge/deploy |
| Entrega da feature branch | Reconciliação documental em execução e núcleo congelado para os gates finais | Commit/push e SHA remoto ainda dependem da conclusão pelo agente principal; sem PR, merge ou deploy nesta entrega |

### Estado das 27 tasks

**Legenda:** “implementada / validada localmente” significa código e evidência local disponíveis; não implica CI, publicação ou qualidade de modelo real. Os testes listados são arquivos permanentes no repositório. Gates consolidados, riscos herdados e qualquer repetição posterior ficam registrados em [validação integrada](memory-engine-validation.md); a evidência de navegador fica em [validação da UI](memory-engine-ui-validation.md).

| Task | Estado | Implementação / evidência | Pendência ou risco remanescente |
|---|---|---|---|
| ME0.1 | Concluída localmente | Base `b5d4625da35f0351a66e72595edbdf5db17c7302`; baseline isolado `typecheck`; lint reproduziu 31 erros; regressão inicial 27 testes/74 assertions | Baseline herdado não equivale a lint global aprovado; acompanhar comparação final |
| ME0.2 | Implementada / revisada | `memory-engine.types.ts`, `memory-candidate.types.ts`, `memory-engine-access.service.ts`; contrato PROJECT `memory-engines/active.json` | Contratos portáveis referenciam dependências que precisam ser resolvidas antes da execução |
| ME0.3 | Implementada / validada localmente | `memory-engine-evaluation-fixtures.ts`, suite `memory-engine-acceptance-2`; testes de avaliação isolada | Casos rotulados são sintéticos; primeira avaliação real PROJECT reprovou e a repetição do ajuste falhou no transporte |
| ME1.1 | Implementada / validada localmente | `memory-engine-store.service.ts`; `memory-engine-registry.integration.test.ts`; transações, CAS, snapshots e revisões | Revalidar migração em bancos distribuídos por CI/rollout quando esse escopo for autorizado |
| ME1.2 | Implementada / validada localmente | Templates e bindings no store; teste registry e UI USER/PROJECT | Atualização de template não modifica bindings existentes; personalizações precisam do fluxo de revisão |
| ME1.3 | Implementada / validada localmente | `native-memory-projection.service.ts`; testes registry/projeção, imports configuration-only e draft para alterações semânticas | Conflito externo `active.json` coberto por testes, sem reprodução de navegador nesta rodada; USER não é exportado |
| ME2.1 | Implementada / validada localmente | `memory-candidate.service.ts`, `memory-candidate-worker.service.ts`; `memory-engine-pipeline.integration.test.ts` | Retry preserva fontes/revisões e pode exigir resolução explícita; conteúdo excluído não pode ressurgir |
| ME2.2 | Implementada / validada localmente | `memory-engine-execution-snapshot.service.ts`, `history-curation.service.ts`, `frozen-memory-agency.ts`; testes pipeline/runtime | Engine executa snapshot capturado; grafos incompatíveis falham explicitamente em vez de escolher outro executor |
| ME2.3 | Implementada / validada localmente | `memory-engine-pipeline.service.ts`, `memory-candidate-policy.ts`, metadados no store nativo; testes pipeline/runtime | Qualidade da seleção/consolidação com provedor real continua não verificada após reprovação e `ECONNRESET` na repetição |
| ME2.4 | Implementada / validada localmente | Checkpoints independentes de crônica e candidates; serviços de exclusão/reavaliação; teste pipeline | Regressões de privacidade/exclusão continuam parte do gate integrado; não inferir limpeza de backups externos |
| ME3.1 | Implementada / validada localmente | `memory-domain.service.ts`; validação de ownership das skills; teste runtime e criação de domínio PROJECT no navegador | UI expõe somente skills do projeto; dependência portátil ausente requer resolução |
| ME3.2 | Implementada / validada localmente | `memory-skill-promotion.service.ts`; propostas `skill` com fontes/base/validação; testes runtime/pipeline | Aprendizado contextual não publica procedimento automaticamente sem a política existente |
| ME3.3 | Implementada / validada localmente | Aplicação da promoção e proveniência; `memory-skill-harness-export-guard.integration.test.ts` | Bundle PROJECT precisa conservar guards contra referências/conteúdo privado; nenhum pacote externo publicado |
| ME4.1 | Implementada / validada localmente | `memory-engine-retrieval.service.ts`, hooks/tools; testes runtime e avaliação isolada | Principal continua pelo toggle; recuperação secundária depende de hook/tool. Modelo real: recuperação passou 3/3, sem aprovação global |
| ME4.2 | Implementada / validada localmente | Store/catálogo e política de candidatos; testes pipeline/runtime | Proveniência e revisão vigente são necessárias para contexto; candidatos não são fatos confirmados |
| ME4.3 | Implementada / validada localmente | `memory-engine-maintenance.service.ts`; execução explícita e propostas de correção; testes runtime | Não há agendamento oculto nem operação externa; qualidade das sugestões não é garantia de aprovação |
| ME5.1 | Implementada / validada localmente | `memory-engine-evolution.service.ts`, resolver de alvo e fluxo existente de Melhorias; `memory-engine-evolution.integration.test.ts` | UI não substitui autorização server-side; revisão aplica política atual, sem segundo toggle |
| ME5.2 | Implementada / integração validada; qualidade real pendente | `memory-engine-isolated-evaluator.service.ts`, fixtures acceptance-2; `memory-engine-isolated-evaluation.integration.test.ts`; relatório com executor/modelo/proveniência | Primeira execução real PROJECT: extração 5/8, recuperação 3/3, ativação bloqueada. Repetição do ajuste de prompt/envelope: `ECONNRESET` via OpenRouter em ~80 s; qualidade do ajuste não verificada, sem ativação |
| ME5.3 | Implementada / validada localmente | `memory-engine.tools.ts`, tool-set e propagação de projeto/task/principal; `tool-set-builder.adapter.test.ts` | Argumentos do modelo não escolhem proprietário; caminhos de contexto permanecem no gate de regressão |
| ME5.4 | Implementada / validada localmente | Store/evolution: CAS, ativação idempotente, snapshot e rollback como draft; teste evolution e navegador real | Rollback de engine não desfaz memórias produzidas; restauração exige avaliação/proposta |
| ME6.1 | Implementada / validada localmente | `MemoryEnginePanel.tsx`, `MemoryScopePanel.tsx`; DOM e Firefox USER/PROJECT | Retry/discard de candidato têm teste runtime/DOM; candidato awaiting-resolution não foi usado na sessão de navegador |
| ME6.2 | Implementada / validada localmente | Editor/diff/avaliação; `ImprovementsView.tsx` e diálogo atual; DOM e fluxo sintético completo em Firefox | A avaliação deve corresponder ao digest/revisão exatos; edição posterior bloqueia proposta |
| ME6.3 | Implementada / validada localmente | `memory-engine-migration.service.ts`; `memory-engine-migration.test.ts`, SQLite real e checkpoint de navegador | Configuração incompatível permanece pendente; decisões e hooks desativados são preservados; sem replay histórico |
| ME6.4 | Implementada / validada localmente | Router/DTO engine, status/conflitos/modelos/dependências; geração tRPC e navegador isolado | Electron e consumidor externo de Harness não exercitados; conflitos de arquivo possuem cobertura automatizada |
| ME7.1 | Revisão local realizada | Revisões cruzadas de store/runtime/router/evolution/UI; correções de races, source tombstones, ownership portátil, terminal graph e DTO snapshots | Aprovação do código não aprova a primeira avaliação de modelo real; conservar guards fail-closed |
| ME7.2 | Gates integrados locais concluídos | 204 arquivos: 1.024 pass / 2 skip / 0 fail / 3.378 assertions; `typecheck`, `generate:ci`, build Vite cliente e runtime policy passaram; Biome 79 arquivos alterados sem erros; [validação integrada](memory-engine-validation.md) | Lint global: 31 erros herdados. Sem gate CI/merge/deploy. Repetição com modelo real falhou no transporte, sem comprovar qualidade do ajuste |
| ME7.3 | Entrega da implementação confirmada | Commit `60b7926663e7a2408a5b9eb6825f0bf931f668c2` publicado pelo Access Broker; SHA remoto confirmado em `codex/native-memory`; documentação reconciliada | Sem PR, merge ou deploy; qualidade real do prompt ajustado continua pendente como registrado em ME5.2 |

As decisões D01–D11 permanecem válidas. Esta matriz registra o corte de implementação; ela não transforma um gate pendente em sucesso nem substitui os relatórios de validação e os SHAs de entrega.

Entrega: implementação `60b7926663e7a2408a5b9eb6825f0bf931f668c2` confirmada no remoto pelo Access Broker em 2026-10-05. O commit documental posterior registra esta confirmação e integra a mesma branch.

## Robustez da avaliação e integração no workspace atual — 2026-10-05

Autorização adicional: incorporar a engine em `feature/action-surface`, preservando as alterações locais, e melhorar fixtures/prompts/critérios; validar pelo ACP com modelo **Auto**. A integração aplica as alterações dos commits da memória sobre o ancestral comum e o conteúdo atual, sem trocar a branch. Foram resolvidas duas sobreposições localizadas, mantendo os demais trabalhos. Backup dos arquivos sobrepostos foi guardado fora do repositório.

| Task | Entrega | Estado |
|---|---|---|
| MR1 | Integrar memória nativa e engine na branch atual; preservar alterações locais e resolver sobreposições | Concluída; integração preservou mudanças locais; typecheck e geração tRPC passaram |
| MR2 | Evidência por caso, IDs explícitos, episódios independentes, memória existente contextualizada e skill autorizada | Implementada em acceptance-3 |
| MR3 | Avaliar fatos e relações com gramática fechada para este benchmark; aceitar paráfrases suportadas; preservar negação/valores/escopo/fontes/CAS | Concluída; controles adversariais passaram |
| MR4 | Prompts de extração/consolidação e instruções por estágio; rejeitar saída operacional inválida antes da chamada de resumo | Concluída; smoke do SDK e regressão passaram |
| MR5 | Teste ACP real Auto, modo Ask, sem tools/MCPs/arquivos; deadlines/cancelamento/erro de provedor e relatório sem credenciais | Concluída: saídas reais USER 4/4 e PROJECT 13/13 no grader final; recuperação 3/3 cada. PROJECT reavaliado sem nova chamada, original preservado |
| MR6 | Smoke/regressão de memória e dos pontos de integração com a branch atual; typecheck/build e evidências | Concluída para os gates selecionados: 1.053 pass / 2 skip; 207 arquivos; limites na validação |

A revisão independente final não encontrou outro achado causal. Relatórios originais/reavaliados e comandos estão na [validação](memory-engine-validation.md#integração-na-branch-atual-e-robustez--2026-10-05).

O grader é um benchmark sintético fechado, não um interpretador semântico universal. As regras e controles adversariais pertencem ao runtime; uma engine candidata não pode editar o exame. Auto identifica a escolha do Harness e não promete um modelo físico imutável entre chamadas. O ensaio ACP é diagnóstico isolado, sem ativar uma revisão nem alterar a configuração real das contas.


## Proposta: aprendizado e melhorias orientadas por feedback — 2026-10-05

Estado: **desenho proposto, sem implementação desta extensão**. Pedido do usuário: skills devem orientar o trabalho por domínio/atividade, podendo incluir scripts; a engine deve analisar feedback/reclamações e encaminhar sugestões para memória, skill, prompt de agente, agência ou a própria engine. Esta seção complementa o plano e não reabre as tarefas já entregues.

### Estado atual e pendências

A base nativa e a engine passaram pelos gates selecionados documentados em `memory-engine-validation.md`. Isso não equivale a 100% da experiência em execução: faltam revalidar Electron e a UI integrada nesta branch, o consumidor externo de Harness, a suite global (três exclusões históricas e dois skips) e um ciclo real completo de hooks → consolidação → projeção → retomada → proposta/aplicação → nova execução. As últimas alterações nesta branch estão locais; CI/publicação não fazem parte dos gates concluídos.

O módulo Melhorias já tem alvos `memory`, `memory_engine`, `agent_prompt`, `skill`, `agency`, criação/atualização de skill e arquivos associados. A agência Self Improvement já coleta evidências, classifica e trata skills/prompts/agências. Porém:

- A promoção gerada pela memória requer skill existente e propõe substituir `SKILL.md` pelo conteúdo do candidato, preservando os demais arquivos existentes. Não cobre criação de nova skill nem geração/validação de novos scripts; deve preservar o procedimento anterior por diff fundamentado, evitando substituir uma skill rica por uma nota de aprendizado.
- O gate atual exige que conteúdo proposto corresponda exatamente às claims. Um procedimento novo e seus scripts precisam de uma etapa distinta de síntese e validação, com cada alteração vinculada a evidência e testes; não remover esse gate para aceitar código arbitrário.
- Não há nesta engine um contrato geral de feedback que selecione todos os alvos de Melhorias. Os prompts existentes separam memória e autoaperfeiçoamento; reutilizar suas responsabilidades com encaminhamento explícito.
- O prompt do Improvement Manager exige evitar skills especulativas e no-op, mas também determina que todo workflow tenha uma skill. Reconciliar essa contradição para evitar sugestões redundantes.
- O vínculo/ativação de skill deve ser explícito no projeto/domínio e validado na execução. A criação genérica hoje pode associar a skill a um agente; isso não comprova exclusividade por projeto nem acionamento contextual como CDS/DGO.
- A política genérica de autoaprovação para projetos compartilhados ainda pressupõe autorização do toggle na UI. Antes de ampliar aplicação automática para novos alvos, confirmar autorização server-side por conta/projeto/target, como exigido nas revisões de engine.

### Responsabilidades propostas

Usar uma camada comum de **aprendizado** para classificar sinais e encaminhar executores especializados. Memória permanece responsável por conhecimento durável; o executor de Melhorias aplica mudanças em instruções/fluxos pela política existente. Uma mesma entrada pode produzir memória e uma proposta relacionada, sem duplicar o fato nem ampliar o acesso das tools de memória.

| Destino | Responsabilidade | Exemplo de encaminhamento |
|---|---|---|
| Crônica/evidência | Registrar episódio, resultado e origem; alimentar análise | Usuário aponta que a publicação terminou sem conferir a página |
| Memória USER/PROJECT | Preferência, fato, decisão, correção ou contexto durável | Endpoint correto ou preferência de apresentação, no proprietário adequado |
| Skill do projeto/domínio | Quando aplicar, procedimento, fontes prioritárias, exemplos, scripts e validação | Ao publicar CDS/DGO, seguir a skill e executar sua verificação |
| Prompt de agente | Responsabilidade e comportamento geral daquele agente | Investigar evidência antes de concluir; não embutir procedimento CDS no prompt |
| Agência | Fluxo executável: passos, responsáveis, handoffs, retries e gates | Tornar a verificação posterior obrigatória antes de encerrar uma publicação |
| Engine | Política de seleção/consolidação/recuperação/avaliação | Melhorar detecção de correções e deduplicação, com avaliação separada |

Fluxo proposto: mensagem/conclusão/execução → sinal com origem e escopo → causa e evidência → destino(s) → consulta de recursos existentes → candidato ou diff → validação específica → proposta em Melhorias → aprovação manual/automática já configurada → aplicação com revisão-base → observação do próximo uso.

Detectar reclamação é um sinal, não prova da causa ou da solução. Uma correção explícita fundamenta um candidato; procedimentos inferidos precisam de suporte independente. Solicitação explícita de criar procedimento pode gerar draft, mas não comprova eficácia nem permite autoaplicar scripts sem validação. Não produzir uma melhoria por resposta como obrigação. Deduplicar por problema/target/revisão; alterações, notificações e auditorias produzidas pela própria engine não disparam ciclos recursivos.

Uma skill deve declarar domínio/projeto, condições de uso, quando não aplicar, prioridades de fontes, passos, scripts com entrada/saída/efeitos conhecidos e critérios de sucesso. Seleção e leitura precedem a execução do trabalho. Conhecimento novo atualiza memória; procedimento reutilizável fundamenta mudança na skill. Scripts não ganham permissões apenas por constarem na skill.

### Fases e tasks propostas

| Fase | Task | Entrega e critério de aceitação |
|---|---|---|
| F1 — Fechar validação atual | AP1 | Ciclo real no app: hook, SQLite, projeção/importação, reinício e isolamento entre contas/projetos; evidências de cada etapa |
| F1 | AP2 | Reproduzir as três exclusões e os dois skips com limites adequados; resolver ou registrar indisponibilidade precisa; smoke do Harness consumidor e Electron |
| F2 — Contratos e encaminhamento | AP3 | Schema de sinal de feedback: origem, episódio, escopo, evidência, problema observado, causa confirmada/hipotética, target, revisão-base, fingerprint e estado |
| F2 | AP4 | Classificador comum para memória/skill/prompt/agência/engine/no-op; fluxo de Melhorias atual como executor; hooks configuráveis preservando customizações/desativação |
| F2 | AP5 | Reconciliar prompts Self Improvement/curador; preservar autorização server-side, isolamento USER/PROJECT e regras de aprovação existentes |
| F3 — Skills orientam execução | AP6 | Vínculo exclusivo projeto/domínio e condições de uso; seleção → leitura → aplicação da skill no trabalho correspondente; resolver sobreposição de skills explicitamente |
| F3 | AP7 | Sugestão de criação e edição de skill por diff, conservando conteúdo útil e arquivos; evidência vinculada; draft pendente quando faltar suporte |
| F3 | AP8 | Scripts como artefatos de skill: revisão dos efeitos, teste/smoke isolado e resultados; aplicação não implica execução ou concessão automática de acesso |
| F4 — Melhorias integradas | AP9 | Propostas de memória, skill, prompt, agência e engine com evidência/revisão/validação por alvo; suportar propostas relacionadas sem aplicar parcialmente um grupo dependente |
| F4 | AP10 | Idempotência, no-op, limite por ciclo, rejeição/pós-aplicação observável, rollback por alvo e bloqueio de autoalimentação |
| F5 — Validação final | AP11 | Fixture realista CDS/DGO: feedback por verificação ausente → identificar skill/fluxo → proposta → política de aprovação → nova execução lendo skill e verificando resultado |
| F5 | AP12 | Regressão de reclamação vaga, pedido pontual, correção, hipótese, skill existente/ausente, script inválido, conflito de revisão, troca de conta e projeto compartilhado; benchmark ACP Auto e smoke integrado |

As fases AP3–AP12 são propostas adicionais; não estão implementadas nem autorizadas apenas pelo desenho. Recomendação: primeiro fechar AP1/AP2, depois implementar o encaminhamento comum e o ciclo completo de skills antes de ampliar os demais alvos.
