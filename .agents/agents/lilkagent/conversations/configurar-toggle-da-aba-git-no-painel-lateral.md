---
id: 11111111-1111-4111-8111-111111111104
title: Configurar toggle da aba Git no painel lateral
created_at: 2026-12-08T22:00:07.000Z
updated_at: 2026-12-15T15:41:19.971Z
---

# Configurar toggle da aba Git no painel lateral

## User

Adicione em Appearance uma opção para mostrar ou ocultar a aba Git no painel direito do projeto.

## Assistant

<thinking>
Conectando `workShowGitTab` ao `showChangesOption` em `ProjectWorkPage.tsx`.
</thinking>

Adicionada a preferência `workShowGitTab` em `WorkspacePreferencesContext` e o controle em **Settings → Appearance**.
