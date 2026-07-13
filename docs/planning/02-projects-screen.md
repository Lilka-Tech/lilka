# Épico 02 — Tela de Projetos + modal de criação

## Contexto / diagnóstico

Arquivo central: `src/client/lilka/features/projects/ProjectsPage.tsx`.

### Textos do catálogo (a remover para minimalismo)

- Eyebrow "Catálogo · N projeto(s)": `ProjectsPage.tsx:304-307` (usa `PROJECTS_CATALOG_SCOPE_LABEL`
  de `projectWorkspacePresentation.ts:11`).
- Título `<h2>Projetos</h2>`: `ProjectsPage.tsx:308`.
- Descrição "Catálogo global de workspaces. Abra um projeto...": `ProjectsPage.tsx:309-311`.
- Existe `<h1 className="lk-sr-only">Projetos</h1>` (`:265`) que preserva acessibilidade mesmo
  removendo o header textual.
- Estilos órfãos após remoção: `eyebrowStyle`/`titleStyle`/`descriptionStyle` (`:55-78`).

### Botão "Novo projeto" (fundo escuro + acentos azuis)

- Botões: header `:313-315` e empty state `:294-296` (ambos `variant="accent"`, ícone `Plus`).
- `Button` mapeia `variant` → classes `.lk-btn .lk-accent`: `components/atoms/Button/Button.tsx:20-35`.
- Estilo `.lk-accent`: `globals.css:254-261`.
- ATENÇÃO: tokens `--lk-accent*` NÃO são azuis, são neutros (`globals.css:53-57` claro / `135-138`
  escuro). O único azul do projeto é `--lk-info`/`--lk-info-soft` (`globals.css:66-67` / `146-147`).
- NÃO alterar `--lk-accent*` global (usado em muitos lugares); criar variante local para o botão.

### Modal de criação (hoje é INLINE, não flutuante)

- Form renderizado inline via boolean `createOpen`: `ProjectsPage.tsx:318-323` (header) e
  `:289-298` (empty state). `createPanelStyle` é só um card, sem overlay: `:106-113`.
- Form: `components/molecules/ProjectForm/ProjectForm.tsx`. Placeholders/"opcional" a remover:
  - Nome: placeholder "Ex: Planejamento Q3" (`:127`).
  - Pasta local: placeholder "Ex: ~/Projetos/MeuApp" (`:145`) + helper "Opcional. Aceita ~/..." (`:168`).
  - TTL: placeholder "Ex: 30" (`:187`) + helper "Opcional. Quantidade de dias..." (`:193`).
  - Descrição: placeholder "O que esse projeto reúne?" (`:203`) + helper "Opcional. Até 500..." (`:220`).
- Não há `<Modal>` genérico. Melhor precedente para copiar: `NewAgencyDialog.tsx` (backdrop
  `fixed inset-0` z 75, `role=dialog aria-modal`, focus trap, Escape, `var(--lk-sh-pop)`). Outros:
  `ConfirmDialog.tsx`, `FolderPickerDialog.tsx`.

## Tasks

- [ ] 02-T1 Remover eyebrow, `<h2>` e `<p>` de descrição do header (`ProjectsPage.tsx:304-311`);
      manter `sr-only` h1. Limpar estilos órfãos (`:55-78`) e `PROJECTS_CATALOG_SCOPE_LABEL` se
      não usado em outro lugar.
- [ ] 02-T2 Revisar/enxugar a descrição do empty state (`:282-288`) para o tom minimalista.
- [ ] 02-T3 Criar variante de botão "escuro + acento azul" (nova classe ex. `.lk-btn.lk-blue` em
      `globals.css`, fundo `var(--lk-bg-3)`/escuro, borda/ícone/ring com `--lk-info`) e aplicá-la
      aos botões de novo/criar projeto (`:313-315`, `:294-296`). Não tocar tokens `--lk-accent*`.
- [ ] 02-T4 Criar `NewProjectDialog` (modal flutuante) espelhando `NewAgencyDialog` e renderizar
      `<ProjectForm/>` no corpo. `ProjectForm` já expõe `onSubmit`/`onCancel`, encaixa direto.
- [ ] 02-T5 Trocar os blocos inline (`:318-323` e `:289-298`) por `{createOpen && <NewProjectDialog/>}`.
      Remover `createPanelStyle` se não for reutilizado.
- [ ] 02-T6 Remover placeholders e helpers de "opcional"/"o que aceita" do `ProjectForm.tsx`
      (`:127, :145, :168, :187, :193, :203, :220`), mantendo apenas labels e mensagens de erro.

## Testes

- [ ] Unit (RTL) `ProjectsPage`: header minimalista não renderiza textos removidos; botão abre modal.
- [ ] Unit (RTL) `NewProjectDialog`: abre/fecha (Escape, backdrop, cancelar), foco preso, submit chama handler.
- [ ] Unit `ProjectForm`: submissão continua validando nome; ausência de placeholders/helpers.

## Validações

- [ ] `bunx biome check` nos arquivos tocados.
- [ ] Contraste do novo botão (texto/ícone vs fundo escuro) ≥ 4.5:1 (guidance impeccable).
- [ ] Acessibilidade do modal (`role=dialog`, `aria-modal`, foco, Escape) equivalente ao `NewAgencyDialog`.
- [ ] Verificar tema claro e escuro (botão e modal).

## Revisões

- [ ] Revisar se `PROJECTS_CATALOG_SCOPE_LABEL` não é usado em outro ponto antes de remover.
- [ ] Revisar consistência do z-index do modal (existe token `--lk-z-modal`, hoje pouco usado).

## Riscos / Decisões

- Decidir se a variante azul vira classe global reutilizável (`.lk-blue`) ou `className` pontual.
- Confirmar se o botão do empty state também deve receber o novo estilo (assumido: sim).
