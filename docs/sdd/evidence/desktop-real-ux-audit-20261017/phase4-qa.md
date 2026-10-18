# Phase 4 — QA independente de interface e revisão de voz

## Ambiente e método

Firefox headless via Playwright CLI, sessão separada `phase4-independent`, Vite `http://localhost:5176` e backend de QA do agente responsável `127.0.0.1:56765`. Navegação somente leitura: nenhum login, download, mudança de preferência, criação de recurso ou uso de credencial pessoal. O perfil não reutilizou sessão pessoal. O backend compartilhado não foi encerrado.

## Navegação e teclado verificados

As seis áreas pessoais abriram por foco no botão e tecla Enter: Account, Appearance, Notifications, Voice, My memory e Hooks. Cada destino exibiu heading correspondente e query `view=settings&section=...`. A sequência real de Tab foi Account → Appearance → Notifications → Voice → My memory → Hooks. Nos destinos amostrados, nenhum input de texto visível estava sem label, aria-label ou aria-labelledby. Isso não é auditoria completa de acessibilidade.

As 13 categorias do Console abriram por teclado: Intelligence, Knowledge, Plugins, MCP, ACP, Models, Providers, OAuth, Usage and costs, Computer Use, Transcription, Execution e Updates. Os headings renderizaram, incluindo os nomes específicos Configured providers, Transcription runtime e Execution and recovery. Nenhuma ação mutante foi executada dentro dessas páginas.

OAuth exibiu duas cards reais sem conexão; a busca por OpenAI reduziu para uma card e Tab após busca focou Connect account. Nenhum botão de autenticação foi acionado. A fixture sem conexão não permite exercitar os estados Replace account/Cancel pelo navegador sem criar uma conexão; esses estados foram validados pelo DOM e pela jornada HTTP/SQLite de OAuth descrita em `phase4-oauth.md`.

## Achados e resolução

1. **Mistura de idiomas nas cards OAuth**: UI inglesa exibia nomes de assinatura em português fornecidos pelo catálogo. Após autorização do agente raiz, o ajuste usa chaves EN/PT/ES por identificador dos dois provedores conhecidos e preserva nomes literais de outros vendors. Reteste Firefox: `OpenAI (ChatGPT subscription)` e `GitHub Copilot (subscription)`, busca/teclado preservados. Teste DOM: 2 testes, 12 assertions, zero falhas, incluindo vendor literal.
2. **Voice na fixture Vite sem encaminhamento REST**: health e models solicitaram `localhost:5176/api/audio-prompts/*`, recebendo fallback Vite/304; a UI mostrou erro de conexão e não ofereceu download sem catálogo. O agente raiz confirmou a rota REST real encaminhada ao backend e validou Voice. Classificação: limite da fixture sem proxy REST, não falha comprovada no desktop. A captura independente preserva honestamente o erro anterior; não representa o resultado do smoke do raiz.
3. **Custo de cache Whisper corrompido**: revisão somente leitura identificou que checksum negativo de arquivo estável não era memoizado; polling a cada 1,5s poderia reler arquivo grande corrompido continuamente. Achado enviado ao owner para corrigir e testar, sem edição concorrente deste agente. O memo de checksum válido e a deduplicação por caminho/alias já estavam presentes.

## Revisão técnica de voz

O store limita modelo ao catálogo fixo, valida SHA-256, não segue symlink no checkpoint, baixa para arquivo temporário exclusivo, publica por hard link sem sobrescrever checkpoint existente, limita bytes e duração, remove parcial e permite cancelamento com AbortController. O comando Whisper recebe o caminho local verificado, output directory/formato, idioma opcional e timeout; não foi observado download implícito no caminho de transcrição. Cancelamento durante a janela final de fsync/publicação é best effort: pode terminar com um checkpoint íntegro já instalado. Não foi reproduzida corrupção ou sobrescrita de cache nesta revisão. Não se baixou checkpoint real nem se executou transcrição pessoal.

## Artefatos e limites

- `output/playwright/phase4-independent-oauth.png`: cards localizadas após correção.
- `output/playwright/phase4-independent-voice.png`: erro de encaminhamento da fixture sem proxy REST.
- Sem teste OAuth externo nesta navegação, sem comprovação de leitor de tela, sem teste de todas as combinações de cada formulário e sem instalação de checkpoint de vários GB. Essas verificações não são equivalentes à navegação de todas as funcionalidades do aplicativo.

## Final global validation

The global i18n suite passed 9 tests and 23,440 assertions after correcting visible EN/PT/ES copies and missing keys without changing its baseline. Final isolated regression: 123 files, 872 tests, zero failures. The final rebuilt packaged application passed the real voice preference/transcription smoke. See `docs/sdd/desktop-quality-closure-20261018.md` for the integrated acceptance, external gates and credential-preservation evidence.
