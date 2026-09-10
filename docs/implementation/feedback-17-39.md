# Feedback de produto #17–#39

> Registro da primeira entrega. A validação posterior, incluindo Playwright funcional e #40/#41, está em [feedback-17-41-smoke.md](feedback-17-41-smoke.md).

Implementação sobre `c2370d1fb665d1dc485486d1d8c76f29c145aa4b`, em 08/09/2026. Os cards preservam o refinamento original; este documento registra a entrega e os limites da validação para a revisão independente. Não representa aceite de QA.

| Cards | Entrega |
| --- | --- |
| #17–#19 | Lista única de projetos; painéis Arquivos/Terminais em todos os projetos e Diff exceto no default; remoção da faixa e preferência legada de foco. |
| #20 | Estado ACP ocupado preservado, identidade de warm session inclui backend efetivo e recuperação apresenta diagnóstico sanitizado. |
| #21–#24 | Agente selecionável após envio, proveniência da resposta preservada, fallback compacto, remoção da toolbar, ordem original de raciocínio/tools/resposta e explicação dos modos de apresentação. |
| #25–#28 | Remoção da prévia sem efeito, criação/edição/publicação de tema pelo seletor, tools no catálogo por projeto e Memory acessível nas configurações pessoais. |
| #29–#31 | Gerenciamento por agência explicado no Harness; compressão com agente fixo e prompt único por projeto; revisão otimista, migração e tools de leitura/edição com escopo servidor; seed de Self Improvement atualizado sem sobrescrever customizações. |
| #32–#33 | Mensagens fixas ou geradas por agente auxiliar, fallback e limites de geração; rotação a cada 12 segundos, animação mais curta e respeito a movimento reduzido. |
| #34 | Skills disponíveis globalmente, grupos Sistema/Baixadas/pessoais, origem de instalação explícita e migração conservadora. Permissões e fronteiras de arquivos continuam independentes da disponibilidade. |
| #35 | Seleção ocupa toda a linha da conversa; borda de execução independe da seleção e termina com a execução. |
| #36–#38 | Falha operacional diferenciada de conteúdo incompatível; mapeamento ACP local por usuário/registry; consentimento único de compartilhamento, sem gates por recurso/digest e com validação estrutural preservada. |
| #39 | Comportamentos somente no Harness por projeto; migração dos valores efetivos, referências portáveis, merge/import/export e limpeza de configuração na exclusão. |

Prompts legados divergentes podem ser recuperados no editor de compressão do Harness e salvos com a revisão atual. A importação captura conta e mapeamentos ACP uma vez por operação, evitando mistura durante troca de perfil.

## Validação executada

Rodada final: **119 testes passaram em 25 arquivos, zero falhas**. Geração tRPC, TypeScript, Biome nos 109 arquivos TypeScript alterados e build do cliente passaram. Typecheck e build usaram watchdog com teto de 4 GiB após o limite padrão de 2 GiB ser excedido; o build mantém avisos de chunks grandes.

As suítes focadas usam `bun run test:bounded -- bun test ...`. Cobrem DOM, serviços, SQLite real, Git/filesystem nativo, migrações repetidas, isolamento entre projetos/contas, concorrência de prompts, sessões ACP e projeção Harness. Os testes DOM com mocks globais de módulos foram executados isoladamente.

- Chat/projetos: 26 testes passaram, incluindo persistência do seletor, ordem da apresentação, proveniência, matriz de painéis e linha selecionada/em execução.
- Catálogo/skills/temas: suítes de navegação, DTO, resolução de diretivas, grupos, lifecycle, cópia de agente, migração de origem e DOM de criação/publicação passaram. Publicação de tema foi validada com doubles, sem publicação externa.
- ACP/Harness: suíte de 61 testes passou, incluindo SQLite, filesystem/Git real e consentimento sem consulta aos gates legados.
- Comportamentos: testes de migração SQLite, conflitos de revisão, auxiliares/tools, compactação, YAML e exclusão transacional de projeto passaram.
- Merge de snapshots: quatro testes passaram, incluindo requisitos ACP e conflitos de comportamentos.
- Servidor fonte em perfil temporário, sem `.env` pessoal: banco novo pronto em 1,82s e reinício pronto em 1,55s. Seeds mantidos: 1 projeto, 3 skills, 8 agentes, 5 agências. Coluna de origem de skill presente, zero gerações e processos encerrados.
- Cursor real: `initialize` e `session/new` passaram em pasta temporária, sem prompt nem execução de tools. Processo encerrado.

## Limites para o revisor

Não foi reproduzida a falha histórica de Cursor nem a causa específica do screenshot de Harness incompatível. Foram corrigidos defeitos demonstráveis de estado/classificação e testada a disponibilidade atual. Não confundir esse resultado com reprodução e correção da causa original.

Não houve validação visual no Electron empacotado, conversa com modelo real, publicação real no Marketplace ou smoke de arquivo/terminal no projeto pessoal `mcp-of-mcps`. Esses cenários continuam como validação de revisão. A inicialização real acima comprova integração de serviços/seeds, não todos os fluxos interativos.

Mensagens geradas usam o fato persistido de execução ativa, sem conteúdo de conversa nem fase inventada; fases factuais continuam no stream. Requisição auxiliar tem timeout de cinco segundos e descarta resposta de execução cancelada; o cancelamento principal não interrompe imediatamente uma requisição já enviada ao provider. Configuração ausente usa frases fixas. Não foi adicionado provider hospedado implicitamente.

Os agentes fixos de compressão preservam o modelo já usado por cada caminho de compactação. A troca de agente durante uma execução afeta mensagens seguintes; não altera retroativamente a autoria. Dados históricos sem autoria não recebem uma autoria inventada.
