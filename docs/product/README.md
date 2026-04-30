# Product Documentation

Business-facing descriptions of every server module and client feature — what each thing does, for whom, and the rules it enforces. No implementation details live here.

## Servers

- [lilka](server/lilka/overview.md) — core backend (agents, skills, tools, filesystem, terminal, MCP, providers)
- [marketplace](server/marketplace/overview.md) — marketplace listings and user publications

### lilka modules
- [agencies](server/lilka/agencies/doc.md)
- [agents](server/lilka/agents/doc.md)
- [appearance](server/lilka/appearance/doc.md)
- [commands](server/lilka/commands/doc.md)
- [filesystem](server/lilka/filesystem/doc.md)
- [mcp](server/lilka/mcp/doc.md)
- [messages](server/lilka/messages/doc.md)
- [models](server/lilka/models/doc.md)
- [packages](server/lilka/packages/doc.md)
- [providers](server/lilka/providers/doc.md)
- [skills](server/lilka/skills/doc.md)
- [steps](server/lilka/steps/doc.md)
- [tasks](server/lilka/tasks/doc.md)
- [terminal](server/lilka/terminal/doc.md)
- [tools](server/lilka/tools/doc.md)
- [triggers](server/lilka/triggers/doc.md)
- [user-profile](server/lilka/user-profile/doc.md)
- [user-settings](server/lilka/user-settings/doc.md)

### marketplace modules
- [listings](server/marketplace/listings/doc.md)
- [users](server/marketplace/users/doc.md)

## Clients

- [lilka](client/lilka/overview.md) — React workspace

### lilka features
- [chat](client/lilka/chat/doc.md)
- [code](client/lilka/code/doc.md)
- [cowork](client/lilka/cowork/doc.md)
- [management](client/lilka/management/doc.md)

## TODO
Features/modules without dedicated docs: none currently. New modules and features must add a `doc.md` here (see `references/docs-templates.md` in the monorepo-architecture skill).
