# messages

## Purpose
Orquestrar conversas entre usuário e agentes: histórico, execução de subagentes, aprovação de ferramentas e streaming.

## Responsibilities
- Persistir histórico de mensagens
- Executar subagentes com tool-set dinâmico
- Gerenciar aprovação de chamadas de ferramenta
- Construir conjuntos de ferramentas por agente
- Converter prompts multimodais em partes aceitas pelo AI SDK

## Domain Rules
- Chamadas de ferramenta podem exigir aprovação do usuário antes de executar
- Histórico é preservado por sessão/tarefa
- Imagens são enviadas como partes nativas quando disponíveis
- Arquivos não-imagem entram como texto estruturado com nome, MIME e preview limitado

## User Stories
TBD: user stories ainda não formalizadas para este módulo.
