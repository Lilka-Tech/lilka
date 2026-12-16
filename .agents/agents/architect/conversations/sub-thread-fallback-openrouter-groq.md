---
id: 11111111-1111-4111-8111-111111111203
title: "Sub-thread: Fallback OpenRouter / Groq"
parent_conversation: 11111111-1111-4111-8111-111111111202
created_at: 2026-12-12T20:52:07.000Z
updated_at: 2026-12-12T20:55:07.000Z
---

# Sub-thread: Fallback OpenRouter / Groq

## User

Como fica a ordem de fallback quando um provedor gratuito atinge rate limit?

## Assistant

<thinking>
Checando a política de rotação do `Lilka Free` em `freeSetupRouter`.
</thinking>

O roteador avança automaticamente para o próximo backend saudável (**OAuth → API Key gratuita → ACP local**) preservando o histórico.
