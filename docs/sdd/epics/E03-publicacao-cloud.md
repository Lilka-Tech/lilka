# E03 — Publicação e deployment cloud

## Objetivo

Converter agentes e agências em artefatos imutáveis, inspecionáveis e executáveis fora do computador do autor.

## Resultado esperado

Um cliente publica uma versão, vê suas capacidades, cria um deployment fixado em digest e consegue promover ou fazer rollback sem mutar versões anteriores.

## Decisões

- catálogo e deployment são conceitos separados;
- uma run sempre referencia `deploymentRevision` e `artifactDigest` exatos;
- pacote declara network, secrets, tools, filesystem e duração;
- recursos locais incompatíveis falham no preflight, não durante produção;
- snapshots incluem identidade Lilka de agentes/agências, skills, prompts, tools e modelos, mas nunca secrets.

## Cards

[CLOUD-020–025](../cards/E03-publicacao-cloud-cards.md)

## Critério de conclusão

Um artefato de agência é publicado, validado, implantado, executado e depois substituído/rollbackado sem alterar runs históricas.
