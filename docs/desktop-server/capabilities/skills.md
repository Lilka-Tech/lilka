# Skills

## 1. Propósito

Gerencia **skills procedurais** — pacotes com `SKILL.md` e scripts, instalados localmente ou do marketplace cloud. Expõe `read_skill`, `execute_skill_script`, `search_skills` conforme modo do agente.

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

1. **Direct mode** — metadata injetado no system prompt; `read_skill` + `execute_skill_script` scoped.
2. **Discovery mode** — `search_skills` + proxies de leitura/execução.
3. **Marketplace** — download via cloud `skill-catalog`, registro local + `marketplace-catalog`.
4. **`injectSkillMarkdown`** — quando off, só name/description no contexto.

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
