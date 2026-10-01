# Skills

## 1. Propósito

Gerencia **skills procedurais** — pacotes com `SKILL.md` e scripts, instalados localmente ou do marketplace cloud. Expõe `read_skill`, `execute_skill_script`, `search_skills` por discovery obrigatório na Action Surface.

## 2. Entidades principais

- **`SkillEntity`** — `id`, `name`, `description`, paths, validity flags
- **`SkillFileEntity`** — arquivos do skill
- **`SkillGroupEntity`** — agrupamento UI

## 3. Procedures tRPC

Routers: `SkillRouter`, `SkillGroupRouter`.

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `querySkills` | Query | Lista skills |
| `querySkillById` | Query | Detalhe |
| `findOnlineSkills` | Query | Busca online (GitHub) |
| `searchSkillCatalog` | Query | Catálogo cloud |
| `readSkillCatalogFile` | Query | Lê arquivo do catálogo |
| `installCatalogSkill` / `saveRemoteSkill` | Mutation | Instala do cloud |
| `executeSkillCatalogScript` | Mutation | Executa script remoto |
| `createSkill` / `updateSkill` / `deleteSkill` | Mutation | CRUD local |
| `installSkill` | Mutation | Instala de repo Git |
| `querySkillFiles` / `createSkillFile` / `updateSkillFile` / `deleteSkillFile*` | Query/Mutation | Arquivos |
| `querySkillGroups` / `createSkillGroup` / `updateSkillGroup` / `deleteSkillGroup` | Query/Mutation | Grupos |

## 4. Fluxos de execução

1. **Discovery obrigatório** — `search_skills` revela as skills autorizadas relevantes. O agente não começa com todos os corpos de skills no contexto.
2. **Seleção e materialização** — escolher uma skill revela arquivos e scripts declarados. Os IDs e paths ficam fixos na ação; apenas entradas geráveis de scripts são produzidas depois da escolha, pelo System 2.
3. **Marketplace** — download via cloud `skill-catalog`, registro local + `marketplace-catalog`.
4. **Compatibilidade** — `injectSkillMarkdown` permanece no contrato legado; os engines Lilka carregam o conteúdo de skills através das ações de leitura e mostram esse fluxo na inspeção.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Agents | relação M:N |
| Messages | execução e contexto |
| Marketplace Catalog | instalações |
| Cloud Skill Catalog | browse/download/publish |
| Tools | runtime skill tools |

## 6. Arquivos-chave

- `src/server/lilka/skills/skills.module.ts`
- `src/server/lilka/skills/inbound/routers/skill.router.ts`
- `src/server/lilka/skills/domain/entities/skill.entity.ts`
