# Composição de agentes e processamento de conversas

No Workshop de um projeto, abra **Seeds** para instalar os quatro agentes iniciais ou a agência **Conversation Processing**. A instalação cria agentes e agência comuns, editáveis. Não ativa processamento nem percorre o histórico. Escolha as engines disponíveis; configurações ausentes aparecem como pendências, sem substituição automática de provedor.

No agente, **Configuração** define a engine principal, modelo e políticas. **Ferramentas / agentes auxiliares** define quem pode ser chamado, finalidade, entrada, resultado, contexto compartilhado, ferramentas e limites. Consulta devolve o controle ao principal. Transferência encerra a continuação do principal quando o destinatário conclui com sucesso. O nome do seed registra apenas a composição inicial: adicionar um auxiliar a um “only” é permitido.

Os quatro pontos de partida usam o mesmo runtime:

| Seed | Engine principal | Auxiliar inicial |
| --- | --- | --- |
| System 1 only | Decisória | Nenhum |
| System 1 first | Decisória | Generativo |
| System 2 first | Generativa | Decisório |
| System 2 only | Generativa | Nenhum |

Uma decisão pode terminar com resultado estruturado, candidatos, evidências e medidas identificadas. Probabilidade de escolha, confiança e score mantêm significados separados. Não se chama um modelo adicional apenas para formatar a conclusão.

Em **Conversation Processing → Regras**, escolha participantes, instruções, assuntos, avaliações, critérios, destinos e limites. A agência usa uma ferramenta explícita de processamento e o gráfico de etapas existente. O Jev avalia perguntas independentes; o escritor configurado recebe um handoff com a evidência e produz texto quando necessário. Remover esse participante produz uma pendência clara nas consequências que exigem redação.

O teste manual aceita uma conversa do mesmo projeto. Seu histórico mostra os acontecimentos, evidências, interpretações, encaminhamentos e resultado de cada destino. Um caminho concluído permanece registrado quando outro falha; repetir a execução retoma efeitos pendentes. Assunto mencionado não implica memória: relevância, consequência e novidade são avaliações distintas.

A catalogação começa automática dentro de uma execução autorizada. Memória do projeto e instruções chegam a **Melhorias**, com evidência, motivo, alvo, conteúdo e versão esperada. Conhecimento usa a revisão de notas do Knowledge Lab configurado. Aplicar uma proposta atualiza o recurso efetivamente consumido pelo agente; alterações posteriores no alvo bloqueiam uma proposta desatualizada. Ao reprocessar uma conversa com contexto ou política alterados, propostas pendentes da interpretação anterior ficam bloqueadas para reconciliação, mesmo quando a avaliação atual não gera consequência. O conteúdo antigo permanece visível e pode ser rejeitado; ele não é reescrito silenciosamente. Aplicação automática exige política explícita por destino e autorização do projeto.

Para processamento futuro automático, habilite a política e o gatilho de fim de conversa nos controles existentes. Ambos começam inativos. A proteção existente de execuções puramente decisórias ainda suprime gatilhos automáticos nesse contexto; use teste manual para essa origem. Instalar ou reabrir um seed não ativa efeitos.

Configurações antigas sem política são migradas preservando referências de engine, ferramentas e participação shadow. Policies já editadas permanecem intactas. Comandos ACP antigos são registrados mantendo comando, argumentos e ambiente; formatos que não podem ser representados com segurança ficam pendentes para revisão. A composição explícita usa compactação determinística, evitando geração global oculta. Campos antigos são mantidos para compatibilidade de importação, sem governar agentes já migrados.

Os vínculos de auxiliares viajam nos snapshots e documentos portáveis com referência remapeada, permissões e limites. Reinstalar os seeds preserva personalizações. As versões do seed permanecem identificadas separadamente da configuração editada.

ACPs têm capacidades distintas: auxiliares ACP usam workspace temporário sem ferramentas ou contexto implícito; uma concessão de ferramentas incompatível falha explicitamente. Seu protocolo não oferece limite nativo equivalente de tokens de saída, portanto o adaptador aplica um teto conservador em bytes e cancela a execução. Modelos SDK usam o limite nativo de saída.

Enriquecimento síncrono antes do modelo principal usa hooks **`turn-enrichment`** no Harness (command/MCP com `additionalContext`). Filtro de ferramentas por projeto fica nos prompts de **`tool-routing`** (`deniedToolNames` / `allowedToolNames`); roteamento dinâmico continua via JEV/`tool_selection` quando configurado. Alias **`@jev`** nos prompts resolve para o decision model seedado.

A evidência de testes fica em `.specs/features/agent-composition/`. Testes com respostas controladas do Jev não comprovam sua interpretação real.

Integrações reais (opt-in, separadas dos fixtures):

| Motor | Variáveis | Comando resumido |
| --- | --- | --- |
| Jev | `LILKA_COMPOSITION_REAL_JEV=1` e `TYPESAFE_API_KEY` (ou chave no provedor Jev); opcional `LILKA_JEV_MODEL` | `bun run test:bounded -- bun test test/integration/server/lilka/composition/real-jev-decisions.integration.test.ts` |
| Cursor/Kiro ACP | `LILKA_COGNITIVE_REAL_ENGINES=1`; `cursor-agent` / `kiro-cli` autenticados | `bun run test:bounded -- bun test test/integration/server/lilka/composition/real-advisor-acp.integration.test.ts` |

Sem `TYPESAFE_API_KEY` no ambiente do servidor (e sem chave no provedor), o suite Jev falha com erro explícito — não há PASS fabricado. LM Studio, Kiro e Cursor têm resultados próprios registrados em `validation.md`; autenticação ou HTTP bem-sucedido não substituem inferência concluída.
