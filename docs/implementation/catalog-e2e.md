# Catálogo Lilka: validação ponta a ponta

Validação em 9 de setembro de 2026. Código do aplicativo na [PR #42](https://github.com/Lilka-Tech/lilka/pull/42); catálogo e pacotes oficiais atualizados por PRs protegidas. As capturas abaixo vêm de Playwright em navegador real, usando servidor Lilka, SQLite, filesystem e GitHub reais em perfil temporário isolado.

## Causa e correções

O catálogo estava indisponível porque o timestamp assinado expirou em 7 de setembro; a última publicação era manual, em 31 de agosto. A verificação de assinatura estava correta e foi mantida. Também havia divergência arquitetural: o catálogo armazenava payloads, e os fluxos de publicação gratuita variavam por tipo.

- O [catálogo](https://github.com/Lilka-Tech/lilka-marketplace) agora contém apenas metadados e referências imutáveis. Os recursos oficiais ficam em [lilka-packages](https://github.com/Lilka-Tech/lilka-packages); os pacotes de teste ficam em [Caleul/lilka-catalog-e2e](https://github.com/Caleul/lilka-catalog-e2e).
- Cada PR acrescenta um arquivo `catalog/entries/<hash>.json`. O publicador compila índices V2 e assina índices/metadados juntos. Isso eliminou os conflitos entre PRs que antes alteravam os mesmos arrays. Referências fixam SHA completo, caminho, versão e digest; prompts, skills e demais arquivos não entram no catálogo.
- Renovação diária configurada e publicação automática após merge. O fluxo de PR de fork usa `pull_request_target` apenas após merge, com checkout explícito de main e ambiente protegido. Publicação real de fork passou no run [34345589897](https://github.com/Lilka-Tech/lilka-marketplace/actions/runs/34345589897). Nenhuma proteção foi desabilitada.
- O aplicativo publica os oito tipos por GitHub, com commits verificados, diretórios de versão imutáveis e comparação de HEAD. Repetir a mesma versão devolveu `alreadyPublished`, sem novo commit no repositório do autor nem PR duplicada. Conteúdo diferente exige nova versão.
- Descoberta resolve uma revisão imutável para índice e assinatura. Atualizações concorrentes compartilham a mesma operação de refresh; temporários únicos evitam a corrida de gravação reproduzida no cache.
- Skills oficiais que continham erros de shell foram recuperadas com procedência/licença e arquivos auxiliares. O grafo legado de Task Development foi corrigido no pacote, preservando prompts e qualidade, sem afrouxar o importador.
- Instalações de agentes, agências e skills usam identidade persistida; homônimos locais são preservados. Tools de outra origem não são sobrescritas. Packs reutilizam tools sem assumir propriedade exclusiva, inclusive em estados legados.
- Atualização de tema/ícones considera versão e digest. Remoção limpa a instalação e retorna ao padrão se o item estava ativo. Plugins removidos podem ser reinstalados, passando novamente por ativação explícita.
- Referências de tools com `/` são codificadas nas rotas do Workshop. O editor do pack mostra também membros compartilhados. `LILKA_DATA_DIR` isola os arquivos de skills, além do banco.

## Matriz de prova real

| Tipo | Publicação e merge | Instalação e uso observado |
| --- | --- | --- |
| Agente | [PR #9](https://github.com/Lilka-Tech/lilka-marketplace/pull/9) | Writer instalado pela UI, prompt preservado; agente local homônimo intacto; reinstalação idempotente. |
| Agência | [PR #11](https://github.com/Lilka-Tech/lilka-marketplace/pull/11) | Agência instalada pela UI; grafo `Write marker → Completed` e agente importado corretos; homônima local intacta. Task Development oficial também instalado. |
| Skill | [PR #21](https://github.com/Lilka-Tech/lilka-marketplace/pull/21) | Instalação criou recurso separado do homônimo local; SKILL.md, referência e versão conferidos. Remoção limpou pasta/registro; reinstalação pela UI funcionou e nova instalação idêntica manteve o ID. |
| Tema | [PR #8](https://github.com/Lilka-Tech/lilka-marketplace/pull/8), [atualização #18](https://github.com/Lilka-Tech/lilka-marketplace/pull/18) | 1.0.0 instalada; 1.0.1 publicada, descoberta e aplicada no mesmo ID. CSS real `--lk-accent=#22cc88`; remoção voltou ao padrão; reinstalação criou novo ID ativo. |
| Ícones | [PR #22](https://github.com/Lilka-Tech/lilka-marketplace/pull/22) | Publicação inline, instalação e ativação pela UI; remoção e reinstalação com novo ID ativo. |
| Plugin | [PR #20](https://github.com/Lilka-Tech/lilka-marketplace/pull/20) | Diretório nativo publicado; instalação, ativação explícita e projeção da skill verificadas. Remoção apagou a projeção; reinstalação e nova ativação recriaram a skill com `CATALOG_PLUGIN_OK`. |
| Tool | [PR #17](https://github.com/Lilka-Tech/lilka-marketplace/pull/17) | Instalada, capacidades aprovadas e executada pela UI: HTTP 200 do README real do repositório de teste; trace `succeeded`, enforcement `enforced`. |
| Tool pack | [PR #19](https://github.com/Lilka-Tech/lilka-marketplace/pull/19) | Instalado e removido pela UI sem apagar a tool independente. Reinstalação `ready`, mesmo ID/origem da tool; membro visível no editor. |

Todos os 19 pacotes oficiais também foram baixados pelo endpoint real com validação de identidade e digest. Dez aparências foram persistidas; quatro skills foram verificadas com seus arquivos auxiliares. As fixtures usam conteúdo sintético sem credenciais. A execução de prompts por modelo externo não faz parte desta prova: agentes/agências foram validados quanto a publicação, importação, identidade e grafo; a skill do plugin foi verificada como recurso disponível, sem afirmar execução por LLM.

## Evidências visuais

- [Skill importada separadamente do homônimo local](evidence/catalog-e2e/catalog-skill-101-homonym-preserved.png)
- [Skill reinstalada](evidence/catalog-e2e/catalog-skill-101-reinstalled.png)
- [Agente instalado](evidence/catalog-e2e/catalog-consumer-writer-published-installed.png)
- [Agência instalada](evidence/catalog-e2e/catalog-consumer-new-agency-installed.png)
- [Publicação real da atualização de tema](evidence/catalog-e2e/catalog-theme-101-publication-success.png)
- [Tema atualizado e reinstalado](evidence/catalog-e2e/catalog-theme-101-reinstalled.png)
- [Tool executada com HTTP 200](evidence/catalog-e2e/catalog-tool-executed.png)
- [Pack reinstalado e membro disponível](evidence/catalog-e2e/catalog-pack-reinstalled-ready.png)
- [Skill do plugin disponível](evidence/catalog-e2e/catalog-plugin-marker-available.png)
- [Ícones ativos](evidence/catalog-e2e/catalog-icons-installed.png)
- [Catálogo oficial após limpeza](evidence/catalog-e2e/catalog-final-official-agents.png)

Os cards #17–#41 receberam 25 comentários com 37 imagens inline em URLs imutáveis autenticadas do próprio GitHub. A API confirmou as 37 URLs e um navegador autenticado confirmou a renderização no repositório privado.

## Validação automatizada e limites

Commit de implementação: `a4bde9cf`. **150 testes passaram, 764 assertions, em 25 arquivos executados separadamente sob watchdog. Typecheck e build completo (aplicativo, site e runner) passaram após regeneração dos contratos tRPC. Biome terminou sem erros; permanecem warnings não bloqueantes.** Os testes incluem SQLite/filesystem reais, rollback, colisões de identidade, preservação de membros compartilhados, reimportação de plugins removidos, concorrência de cache e contrato de publicação dos oito tipos.

A suíte anterior do serviço central de Marketplace também passou: 228 testes em 51 arquivos. A publicação gratuita pelo serviço central foi desativada; o fluxo pago permaneceu separado.

A versão assinada 21 do catálogo foi verificada pelo verificador real do aplicativo: 28 referências, incluindo nove versões sintéticas dos oito tipos; todos os payloads dessas fixtures estavam no repositório do autor. A [PR de limpeza #23](https://github.com/Lilka-Tech/lilka-marketplace/pull/23) removeu somente essas referências sintéticas. A publicação automática [34349740632](https://github.com/Lilka-Tech/lilka-marketplace/actions/runs/34349740632) passou, e o verificador real confirmou **versão assinada 22, 19 referências oficiais, quatro skills e zero fixtures**, no SHA `004019b93bd08b96e0dff8603c2463add6ce2f4f`. A UI foi recarregada e confirmou a ausência das fixtures. Payloads e PRs de teste permanecem para auditoria.

O aplicativo permanece na PR #42 para revisão; não foi feito merge dessa PR nem executado Electron empacotado. Não houve login Google nem compra: a publicação gratuita foi exercitada com a autenticação GitHub local via `gh`. O workflow automático após merge foi observado; a próxima execução agendada diária ainda não ocorreu durante esta sessão. Não houve uso de base pessoal para os testes. Browsers Playwright e servidores temporários desta validação foram encerrados. A fixture sintética criada inicialmente fora do dataDir foi removida por uma lista exata de arquivos e hashes; os dados de teste restantes estão somente no perfil temporário.
