# Cognitive Runtime configurável — relatório de entrega

Estado: implementação e gates finais concluídos. Verificação independente T31 em andamento; seu resultado será reconciliado antes da entrega.

## Arquitetura e decisões

O Agent mantém sua identidade e usa uma `CognitivePolicy` opcional, estrita e versionada. A policy referencia engines já cadastrados, por operação; os adapters de modelos, decision engines e ACP reutilizam providers, credenciais e infraestrutura existentes. O runtime continua construindo o espaço autorizado de ações e validando estado, schemas, permissões, transições e efeitos no mesmo loop de execução.

Os quatro modos são presets editáveis: System 2 Only, System 2 First, System 1 First e System 1 Only. O label do preset é proveniência, não uma restrição de comportamento. Uma policy customizada pode usar controlador fechado com writer específico, ou controlador generativo com outro engine para coding e seleção de Knowledge, sem criar outro tipo de Agent.

As rotas cobrem loop, reasoning, generation, coding, tool selection/arguments, memory selection/write, Knowledge/context selection, subagents e workflow transitions. Engines são escolhidos por capacidade disponível, não por nome comercial. Selection, ranking, structured output, generation, reasoning e coding são suportados conforme o adapter; confidence e speculative fan-out dependem do backend. Tool calling e vision reutilizam metadata dos modelos. Não se atribui confidence fictícia nem se anuncia validação real de vision.

Fallback exige motivo autorizado e destino configurado. Escalação entre operações exige destino explícito. Cancellation não faz fallback; uma execução que já publicou efeitos não é repetida em outro engine. Ausência de capacidade gera erro identificável. Chamadas auxiliares e modelos em cache respeitam o mesmo limite de invocação e as proibições ancestrais.

ACP controla um loop externo: Lilka pode preparar memória, Knowledge e contexto, mas não inserir funções cognitivas internas que esse transporte não executa. A UI e o runtime rejeitam essas combinações antes do processo externo. Escrita de memória desabilitada remove tools gerenciadas pelo Lilka e é checada novamente antes do efeito.

## Compatibilidade e uso

A migration local idempotente `202609191800-cognitive-policy-v1` adiciona a coluna nullable; não reescreve Agents antigos. Policy ausente/null mantém a interpretação dos campos e a execução legados. Clone, snapshot, portable e harness Git preservam referências distintas; importações exigem bindings explícitos quando um engine não existe no destino. Credenciais não são exportadas.

Na configuração do Agent, escolha um preset e abra a customização de operações. Selecione engines, ordem, motivos de fallback, deadlines, retries e eventual escalação; ajuste scopes/recuperação/escrita de memória e seleção de Knowledge. A configuração persiste pela API existente. O [guia](../../../docs/cognitive-runtime.md) contém uma policy JSON válida e explica cada controle.

Named children mantêm sua própria configuração, inclusive o caminho legado. Dynamic children usam um snapshot explícito da policy do parent. Denies do parent restringem descendentes. Um child fechado sem resposta textual retorna JSON dos resultados reais e correlacionados de suas tools; o parent recebe esses valores na próxima decisão sem geração adicional.

Para policies explícitas, resumo automático de status e compressão por modelo global ficam desabilitados; compaction manual mantém checkpoints determinísticos. Isso impede que preferências globais introduzam engines fora da policy. Agents legados mantêm o comportamento anterior.

## Execução real e cenários

| Prova | Execução e resultado |
| --- | --- |
| Legacy, quatro presets e custom | Nest/SQLite/API/shared executor com policy salva e recarregada. Modelo local Qwen3 4B via LM Studio valida legacy, S2 Only, S2 First, S1 First e custom fechado; transporte fechado determinístico valida S1 Only sem provider generativo. |
| Engines reais | LM Studio Qwen3 4B, Cursor ACP e Kiro ACP executados. Closed decisions model-backed, generation/coding e fallback foram exercitados. Cursor/Kiro mantêm configurações legadas, preset e custom salvas. |
| Memória | Trigger e Task de curadoria reais criam e atualizam memória através de tools, audit e ai-memory. Restart/reabertura do backend e uma conversa posterior recuperam dois fatos; o valor antigo não reaparece. Consolidação semântica usa substituição de página autorizada. |
| Knowledge | Ingestão/publicação/binding e retrieval reais alimentam o Agent. Marcador desconhecido é respondido corretamente com citações; conteúdo não vinculado/irrelevante é excluído. Policies com selector, sem selector e skip são verificadas. |
| Tools | Seleção, execução, argumentos fechados/abertos/mistos, schema atualizado, permissão revogada, indisponibilidade, falhas e ausência de geração são cobertos pelo executor real e regressões de adapter. |
| Subagents | Parent com dois children em paralelo e sequência, próprias policies/modelos, fallback legado, denies ancestrais e retorno de UUIDs reais persistidos; zero geração nos cenários totalmente fechados. |
| Agency | Cinco passos reais com transições, loopback, recuperação e conclusão; eventos e resultados persistidos preservam a policy de cada Agent. |
| Falhas | Erro de engine, deadline, cancellation, stale candidates, invalid configuration/capability, fallback habilitado/desabilitado e inválido semanticamente verificados antes de efeitos. |
| UI → API → runtime | Firefox real edita/salva/reabre quatro presets e custom, executa Qwen, inspeciona eventos/engine/fallback e recarrega histórico. System 1 Only rejeita trabalho aberto; retorno a Legacy settings é exercitado. |
| Execução → telemetry → UI | Eventos com IDs estáveis preservam ordem, identidade do engine/Agent, fonte da policy e razões no stream, persistência, journal e debugger. Arguments autoritativos substituem drafts também após reload. |

Os [resultados de engines](real-engine-evidence.md), [browser real](browser-validation.md), [regressão browser](browser-regression-evidence.md) e [mutação nativa](native-mutation-evidence.md) distinguem fontes de evidência e condições ambientais.

## Gates e regressões

A suíte geral final passou **1.169/1.169 batches**, cobrindo **1.263 arquivos**, sem batches com falha ou pulados. As condições de plataforma/provider dentro dos arquivos permanecem explícitas; opt-ins reais foram executados separadamente. O slice cognitivo passou 812 testes/2.779 assertions; DOM ACP, 13/78. Após a revisão final de children/Copilot, o gate afetado passou 60 testes/284 assertions. Cursor/Kiro reais passaram 10/90 na última repetição e o lifecycle completo de memória Qwen passou 1/22 após a correção do writer. Stryker passou com 64,50% (mínimo 61%). Mutação Rust passou com 50,84% (mínimo 49%): 433 mutantes, 213 detectados, 206 sobreviventes no baseline permitido e 14 erros legítimos de compilação; zero crashes/timeouts. Os 30 mutantes viáveis do decoder coberto foram detectados. Nenhum limite foi reduzido.

`bun run check`, `bun run generate:check` e builds do Client, website e runner passaram. O gate inclui typecheck, Biome, Knip, dependências e o ratchet de qualidade; warnings existentes e 83 findings específicos revisados estão documentados, sem reduzir limites.

A suíte Chromium teve 223 casos diretos e um caso que passou na repetição; a investigação encontrou edição concorrente de tradução/HMR durante debounce. Repetições sem edição passaram sem retry: Firefox 12/12, ACP UI 2/2 e o caso Chromium 3/3. Isso está registrado como instabilidade observada, não como 224 casos limpos na primeira tentativa.

[REG-026–040](regressions.md) registram correções e reproduções: invocação de child legado, descarte de argumentos fechados stale, fallback semântico do writer, geração global fora da policy, proveniência de memória, ordem dos eventos, deadlines de presets, permissões de children, perda de resultados fechados, auxiliares ACP inexequíveis e escrita de memória indevida no bridge. Falhas de runner/configuração e mutação também foram corrigidas e repetidas.

## Limitações verificadas

- Não havia credencial live de Jev. O adapter HTTP e seus contratos foram exercitados com transporte determinístico; qualidade/latência e fan-out remoto de Jev continuam sem prova real.
- Knowledge foi validado com o retrieval lexical FTS5 disponível. Retrieval vetorial não foi validado porque não havia endpoint de embeddings operacional nessa execução.
- ACP-backed children e operações auxiliares dentro do loop ACP são explicitamente unsupported. A policy não controla o storage privado do produto ACP nem MCPs externos não gerenciados pelo Lilka.
- A assinatura GitHub Copilot continua no SDK legado. Seus modelos são diagnosticados como transporte externo indisponível para rotas explícitas; isso evita enviá-los por engano a um endpoint OpenAI-compatible. O SDK foi validado com fixture de sessão, sem chamada autenticada ao serviço GitHub.
- Não foi executada uma API paga externa nem uma tarefa de vision. Capabilities anunciadas por metadata não equivalem a qualidade comprovada do modelo.
- O backend operacional usado suporta substituição de página; merge semântico foi validado por esse caminho. A operação interna de consolidação com LLM própria do provider não é chamada implicitamente.
- O browser registrou conexão recusada ao serviço Cloud opcional em `3001` e warnings React de componentes existentes. Os cenários locais passaram; isso não prova a integração Cloud opcional.

Próximos passos de cobertura ambiental: executar Jev com credencial autorizada, retrieval vetorial com embeddings disponível e vision com modelo compatível. Publicação/remoto não fazem parte das mudanças locais efetuadas.
