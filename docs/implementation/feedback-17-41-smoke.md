# Feedback #17–#41: implementação e smoke para revisão

Complementa a entrega inicial #17–#39, inclui #40/#41 e registra o smoke funcional solicitado em 08/09/2026. PR: [#42](https://github.com/Lilka-Tech/lilka/pull/42), mesma branch `codex/lilka-feedback-17-39`. Evidência de desenvolvimento, não aceite de produção.

## Ambiente e método

Playwright CLI com Chrome real, interface Vite e servidor Lilka reais, SQLite e pastas temporários. Fluxos iniciados pela interface e conferidos por reload, estado persistido, arquivos/Git ou resposta do executor. Nenhuma interceptação de requests substituiu os fluxos do aplicativo.

A API de Marketplace também foi executada localmente com identidade de teste e sessão autenticada emitida pelo serviço; publicação e instalação atingiram essa API e seus bancos. Não houve publicação no marketplace público nem validação do login Google. Cursor instalado executou respostas reais via ACP. Cenários que exigiam eventos previsíveis usaram processos ACP ou servidor HTTP de modelo **controlados**, identificados abaixo; não são prova da qualidade de um modelo real.

## Cobertura por card

| Card | Implementação e validação |
| --- | --- |
| #17 | Página Projects em inglês, lista única com busca; projetos Git e Plain criados pela interface, sem filtros Meus/Participo. |
| #18 | Arquivos e terminal disponíveis com Git, sem Git e no Default; Default sem Changes. Editado `smoke.txt` no Monaco, salvo por atalho, conteúdo conferido no disco e adição mostrada no diff. Terminal executou `pwd` e marcador nos três contextos. Testes negativos bloqueiam pasta irmã e escape por symlink. |
| #19 | Faixa/botão de foco ausentes no Work; preferência legada não oculta os painéis. Smoke visual e contrato DOM. |
| #20 | Draft com ACP real chegou a Session ready antes do envio; resposta real recebida. Corrigido prewarm que exigia conversa persistida; execução definitiva continua exigindo conversa válida. |
| #21 | Seletor permaneceu após resposta; troca de agente persistiu após reload. Metadados da resposta anterior mantiveram o agente original. |
| #22 | Primeiro ACP controlado falhou; fallback para Cursor real respondeu `FALLBACK_OK`. Nota compacta de fallback presente, toolbar antiga ausente. |
| #23 | Processo ACP controlado emitiu pensamento e resposta nessa ordem; UI e reload conservaram Reasoning antes de Response. Cursor real não emitiu raciocínio para o prompt mínimo. |
| #24 | Dropdown real alternou Detailed/Summary; raciocínio apareceu/desapareceu mantendo respostas. Texto explica tools bem-sucedidas, erros e ações. Toggle de toolcalls coberto adicionalmente por DOM. |
| #25 | Configuração/prévia de leitura sem efeito removida; inspeção da página de aparência e teste do fluxo de tema. |
| #26 | Criado, salvo e publicado Smoke Theme pela UI; catálogo real local listou o tema; Install terminou Active. Banco manteve a identidade original sem duplicata. Tema claro aplicado; editor validado em janela estreita. |
| #27 | Criada tool no Workshop; catálogo global mostrou proprietário Smoke Git; Open in project abriu a tool correta. Não foi executada requisição da tool HTTP de exemplo. |
| #28 | Intelligence sem Memory; rota legada redirecionou a Settings/Memory e mostrou memória pessoal. |
| #29 | Painéis do Harness explicam gestão por agência e recomendação default; links abrem configuração de agência. |
| #30 | Prompt único editado e preservado após reload/reinício; isolamento entre projetos e Restore confirmados. Compress now pela UI chamou modelo HTTP controlado e persistiu checkpoint: 103→12 tokens. |
| #31 | Agente com exatamente as duas tools permitidas executou leitura da revisão e edição do prompt pelo pipeline real; Harness após navegação mostrou o texto persistido. Revisão antiga rejeitada com HTTP 409 e mensagem em inglês, sem alteração. Modelo HTTP controlado; testes adicionais cobrem escopo, migração e preservação de customizações. Seed de Self Improvement atualizado conservadoramente. |
| #32 | Modo gerado e prompt salvos por UI; execução real do pipeline chamou modelo auxiliar HTTP controlado e exibiu a frase devolvida; modo fixo continua disponível. Link de configuração agora aponta ao agente fixo exato. |
| #33 | Frase fixa permaneceu inicialmente; frase gerada apareceu no intervalo de 12 segundos durante geração de 20 segundos. Animação/reduced-motion cobertos também por DOM/CSS. |
| #34 | Criada skill global sem seletor de projeto, criado grupo e salvo vínculo; reload preservou grupo. Sistema é grupo, sem submenus Sistema/Baixadas. Migração de origem e agrupamento de downloads testados. |
| #35 | Mesmo run controlado: linha selecionada e depois não selecionada conservaram borda animada; ao concluir não havia linha running. Capturas e computed style confirmaram animação de 2,8s. |
| #36 | Harness normal materializou e reconciliou sem incompatibilidade; testes distinguem erro operacional de formato inválido. A causa histórica da captura original não foi reproduzida. |
| #37 | Perfil mapeou registry Codex para Cursor; agente configurado com backend incapaz de responder (/usr/bin/false) recebeu resposta real REGISTRY_MAPPING_OK via mapeamento. Repetido em projeto sem Git com resposta PLAIN_REGISTRY_OK; escopo persistido e rótulo Smoke Cursor · Session ready corretos. Resolução e isolamento entre usuários/projetos também testados; backend efetivo integra a identidade da sessão. |
| #38 | Consentimento único Yes habilitou compartilhamento e gerou manifest v2; reload preservou; Validate/reconcile funcionou sem decisão por recurso/digest. Validação estrutural permanece. |
| #39 | Comportamentos apenas no Harness do projeto; edição, recuperação e isolamento exercitados. Migração SQLite, import/export/merge e exclusão transacional testados. |
| #40 | Controle compacto 44px; hover/foco revela Git; teclado/portal/reduced-motion verificados. Branch inválida rejeitada. Branch explícita `codex/chat40-preserved` criou worktree real com HEAD esperado, seguida de resposta ACP real. |
| #41 | Catálogo inglês com 3.647 entradas geradas e chaves fundamentais; locale explícito, interpolação/plurais/fallback. Emojis de entidades removidos de colunas/DTO/forms/render/export, legado aceito sem reintroduzir atributo. Importação/exportação real em projeto temporário aceitou emoji legado e o removeu dos atributos, preservando nomes/descrições com emoji e o prompt exatamente. Migração preserva conteúdo personalizado. Smoke em tema claro/escuro e 760×900, criação/edição de agência preservando nome/descrição pessoais em português com emoji após reload e zero controles de emoji. Auditoria AST, testes de catálogo e baseline que rejeita novas strings JSX visíveis fora da camada de tradução. |

## Correções encontradas pelo smoke

- Prewarm ACP rejeitava identificador de draft ainda não persistido.
- Confirmação de novo chat apagava a branch escolhida antes de criar a worktree.
- Links de comportamentos omitiam o agente fixo ou abriam área operacional no lugar da configuração.
- Instalar o próprio tema recém-publicado conflitou por nome: reconciliação agora exige conteúdo visual idêntico, preserva descrição local e rejeita conteúdo diferente/outra origem.
- Terminal e criação de conversa sem Git/Default passavam indevidamente pela exigência de repositório. Listagem de worktrees admite resultado vazio nesses contextos; terminal usa exclusivamente a pasta real configurada.
- Strings de interface e rótulos de seed remanescentes foram traduzidos; migração limitada a defaults antigos exatos. Ajustada quebra de palavras no menu estreito.

## Validação automatizada

- Rodada consolidada: **188 testes passaram em 43 arquivos após a atualização das dependências, zero falhas**, cada arquivo em processo isolado sob watchdog (evita vazamento de mocks globais).
- Suíte de Marketplace/Cloud usada pela CI: **249 testes passaram em 54 arquivos, 840 assertions**. Atualizado o contrato de interface que ainda buscava textos literais em português; ações de cancelar/repetir e aviso de segredo continuam verificados.
- Regressão adicional de Worktree/Terminal: **13 testes, 62 assertions**, Git/filesystem reais.
- Geração dos contratos tRPC, TypeScript completo, Biome dos arquivos alterados e build Vite do aplicativo passaram. Build mantém aviso de chunks grandes; Biome terminou sem erros, com warnings de código preexistentes; teto do watchdog de 4 GiB usado para build/typecheck.
- Auditoria de produção encontrou [GHSA-j95f-988m-3j2f](https://github.com/advisories/GHSA-j95f-988m-3j2f) no Tiptap preexistente. Família Tiptap alinhada em 3.30.5, ProseMirror deduplicado e lockfile atualizado; auditoria sem achados high/critical, sem desligar o gate. Dois testes dos parsers Markdown cobrem as entradas patológicas completas com limite de tempo; typecheck/build repetidos.
- Smoke Playwright adicional após atualizar Tiptap: editor Word de produção preservou negrito, dividiu parágrafos e criou lista ordenada; Save persistiu DOCX (XML com texto, formatação e numeração), reload/reabrir Edit preservou tudo. Cache Vite reotimizado após troca do lockfile; sem aviso de ProseMirror duplicado ou erros na rodada final.
- Testes de aparência usam SQLite real; migração de emoji é idempotente; falhas de revisão e fronteira de pasta têm verificações negativas.

Comandos-base: `bun run test:bounded -- bun test <arquivo>`, `bun run generate:ci`, `bun run typecheck`, `bunx biome check --config-path src/infrastructure/repo/biome.json <arquivos>`, `bunx vite build --config src/client/lilka/vite.config.ts` (com watchdog nas operações longas).

## Evidência visual versionada

Capturas do runtime real em [evidence/feedback-17-41](evidence/feedback-17-41), incluindo controle de chat, worktree, fallback, ordem do raciocínio, execução selecionada/não selecionada, frase gerada, terminal sem Git/Default, tema instalado, Settings/editor estreitos, Harness, skills e tools. As imagens são documentação do teste; fixtures não são conteúdo de produção.

## Limites explícitos para a revisão

Não foi executado o Electron empacotado nem publicação pública/login Google. O catálogo Git externo estava indisponível no ambiente isolado; o catálogo publicado local funcionou. Não se afirma que todos os providers/registries externos foram validados. As operações de compressão/status controladas comprovam integração do pipeline, não qualidade de geração.

O shell herdou uma mensagem de inicialização do Kiro sobre limite de caminho do socket na pasta temporária longa; `pwd` e os comandos seguintes funcionaram. Erros transitórios durante reinícios deliberados/HMR não representam a rodada final. A pasta pessoal do projeto mcp-of-mcps não foi alterada. Não há garantia de ausência absoluta de defeitos: os cards ficam disponíveis para revisão independente, sem merge nem fechamento como Done.


## Complemento: catálogo público real

A validação posterior concluiu publicação GitHub, PR/merge, importação e instalação dos oito tipos, atualização de tema e remoção/reinstalação. Veja [relatório completo do catálogo](catalog-e2e.md), com capturas e limites explícitos. Essa prova substitui a limitação anterior de publicação apenas na API isolada para o fluxo gratuito.
