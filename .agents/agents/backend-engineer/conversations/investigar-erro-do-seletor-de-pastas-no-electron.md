---
id: 11111111-1111-4111-8111-111111111102
title: Investigar erro do seletor de pastas no Electron
created_at: 2026-12-12T17:00:07.000Z
updated_at: 2026-12-15T15:43:35.379Z
---

# Investigar erro do seletor de pastas no Electron

## User

Ao adicionar um projeto no Electron, o app diz que precisa abrir pelo desktop app.

## Assistant

<thinking>
Verificando por que `window.electronAPI` estava `undefined` no dev server do Electron.
</thinking>

**Tool Call: read_file**
Status: Completed

```json
{
  "bug": "bun build inlines __dirname; dist-electron-dev missed"
}
```

## Assistant

Identifiquei duas causas raiz:
1. `bun build` fazia inline de `__dirname` sem checar `dist-electron-dev`.
2. Um processo antigo do Electron segurava `app.requestSingleInstanceLock()`.

Ambos foram corrigidos em `resolve-electron-companion-path.ts` e `start-electron-dev.mjs`.
