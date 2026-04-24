# models

## Purpose
Catalogar modelos LLM disponíveis (nome, provider, capabilities) e fornecê-los como opções ao usuário.

## Responsibilities
- CRUD de models
- Seeds de modelos default
- Associar model ↔ provider
- Guardar preço opcional por milhão de tokens de entrada/saída

## Domain Rules
- Um model pertence a um provider
- Modelos podem ser marcados como capabilities (vision, tools, etc.)
- Custo de execução só é calculado quando o modelo tem preço configurado

## User Stories
TBD: user stories ainda não formalizadas para este módulo.
