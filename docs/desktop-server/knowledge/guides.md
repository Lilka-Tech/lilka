# Guides

`src/server/lilka/guides` registra instruções e runbooks reutilizáveis no harness do projeto. `GuideRouter` expõe catálogo, tipos, edição e bindings; `GuideService` persiste revisões e sincroniza o conteúdo com o portable root. `GuideResolverService` seleciona o contexto a partir de matchers e bindings do Agent, e as tools de leitura registram o conteúdo consultado.

A tela Harness → Guides permite criar, filtrar e editar conteúdo e tipos. O snapshot preserva origem, caminho, conteúdo, matchers e vínculos. A configuração legada `required-on-match` é normalizada para `on-match` na importação.
