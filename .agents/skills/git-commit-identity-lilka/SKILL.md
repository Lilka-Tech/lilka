---
name: git-commit-identity-lilka
description: "Identidade Git para Lilka; orientação restrita a este projeto, com referências locais filtradas e sem dados de outros clientes."
---

## Uso no Lilka

Escopo: Lilka. Origem: `/Users/caleul/.codex/skills/git-commit-identity`. Importação em 18/10/2026.

Este pacote preserva procedimentos e recursos da origem; ele não autoriza executar scripts, publicar textos, criar automações ou alterar serviços. Use o Access Broker para serviços externos e mantenha a aprovação do usuário antes de publicar mensagens/comentários. Não copie credenciais.

Nomes de ferramentas de Codex/Cursor/Kiro no texto original não significam que existam aqui. Descubra as ferramentas Lilka; use Lilka Workspace Manager para configurar skills/agentes, ferramentas locais para arquivos e spawn_subagent_team para delegação. Não chame APIs de uma plataforma ausente como se fossem nativas do Lilka.

Observações: Variante filtrada para este projeto. Não contém configurações de clientes alheios.

# Compatibilidade e escopo no Lilka

Esta cópia pertence somente ao projeto **Lilka**. Ela deriva de `/Users/caleul/.codex/skills/git-commit-identity/SKILL.md`; o arquivo original não foi alterado. A seleção de cliente e os exemplos abaixo foram filtrados para este projeto. Não extrapole a autorização da tarefa nem crie ou troque de branch sem pedido do usuário. As instruções atuais do usuário e do projeto prevalecem sobre exemplos históricos.

Toda operação Git ou de serviço que dependa de rede deve passar pelo **Access Broker MCP já conectado**: descubra `list_integrations`, leia `list_tools(integration)` e execute `call_tool(integration, tool, arguments)` com os contratos atuais. Exemplos de `git fetch`, `git pull`, `git push`, `git ls-remote`, HTTP ou outros clientes de rede neste material são referências históricas do procedimento; **não os execute diretamente no shell**. Preserve a identidade, a assinatura e a rota configuradas pelo repositório dentro da integração do Broker. Comandos exclusivamente locais de inspeção, preparação de commit e validação continuam locais conforme a autorização da tarefa.

Não instale MCPs extras nem copie credenciais, cookies, arquivos privados ou variáveis de ambiente por causa desta skill. Dependências ausentes devem ser informadas. Scripts preservados são referências para manutenção, sem execução automática ou concessão implícita de ferramenta.


# Git Commit Identity

Apply this skill before any `git commit`, `git commit --amend`, `git rebase --continue` that creates a commit, or `git push`.

The repository's live top-level path and its remotes are the source of truth for classifying the client. Do not rely on the current directory name alone. Inspect, without changing configuration:

```sh
repo_root=$(git rev-parse --show-toplevel)
git -C "$repo_root" remote -v
git -C "$repo_root" config --get user.name || true
git -C "$repo_root" config --get user.email || true
git -C "$repo_root" config --get user.signingkey || true
```

## Client mapping

Choose exactly one row. Match on the checked-out repository's canonical path and remote organization/name. If there is any ambiguity, stop and ask; never silently use the default account for a known client.

| Client/repository family | Commit email | Expected SSH route | Commit signature |
| --- | --- | --- | --- |
| Any other repository | `caleul.caixeta@gmail.com` | Preserve the repository's configured remote route | Do not sign |

Do not change global Git configuration. Do not persistently alter repository-local configuration merely to make one commit. Supply the selected identity for the command using `git -c user.email=...`; retain the repository's configured `user.name` if present. If no user name is configured, use the user-authorized fallback `Caleul Caixeta` as a command-scoped setting with `git -c user.name='Caleul Caixeta'`. Never persist this fallback in Git configuration.

## Branch naming

Use `feature/` for new feature branches and reuse a relevant existing feature branch. Do not use the `codex/` prefix. Follow any exact branch name explicitly requested by the user.

## Respect the configured SSH route

For every Git network operation—fetch, pull, submodule update, LFS access, push, or remote query—start from the repository's configured remote URL. Client-specific host aliases can select the correct identity through `~/.ssh/config` and may use a host-specific 1Password `IdentityAgent`.

Inspect the route without changing configuration:

```sh
remote_url=$(git remote get-url <remote>)
ssh_host=$(printf '%s\n' "$remote_url" | sed -E 's#^[^@]+@([^:]+):.*#\1#; s#^ssh://([^@]+@)?([^/:]+).*#\2#')
ssh -G "$ssh_host" | rg '^(hostname|user|identityfile|identitiesonly|identityagent) '
```

Do not treat `ssh-add -l` against the shell's default agent as definitive. A host alias can resolve to a different `IdentityAgent`, including the 1Password agent. Do not require or inspect private-key contents when the configured host route works.

Validate the effective route with a minimal real Git operation before a fetch or push when authentication is uncertain:

```sh
git ls-remote <remote> HEAD
```

If that succeeds, use ordinary Git network commands so the remote alias and resolved SSH configuration remain in effect:

```sh
git fetch <remote>
git push <remote> <branch>
```

Only use a command-scoped `GIT_SSH_COMMAND='ssh -i <key> -o IdentitiesOnly=yes'` fallback when the configured remote has no client-specific route or the user explicitly requests a local key. Before using a fallback, require a readable, non-empty, valid private-key file belonging to the mapped client. Never select an empty placeholder belonging to another client, HTTPS credentials, or a persistent Git/SSH configuration change.

If a configured 1Password route fails with an agent communication, signing, lock, or approval error, retry the same minimal `git ls-remote <remote> HEAD` once because unlocking or approving 1Password can clear the transient failure. Do not change identities during the retry. If it still fails, stop and report the exact non-sensitive error and ask the user to unlock or approve 1Password.

For a mapped client, verify that the remote host alias is consistent with the selected client before trusting the route. If the repository uses a generic host and the effective account is ambiguous, stop and ask instead of guessing.

## Commit procedure

1. Check the exact staged diff (`git diff --cached --check` and `git diff --cached`) and confirm the target branch/repository.
2. Build the final commit message before committing. It must contain no `Co-authored-by:` trailer, in any capitalization, for any person or tool. Do not add Cursor, Claude, Codex, ChatGPT, AI, or any other agent as a co-author. If a generated message has one, remove it entirely rather than rewriting it.
3. Use the mapped email as a command-scoped Git setting. Never substitute the email based on an AI tool's profile or the current shell account.
5. For this project, create unsigned commits using command-scoped `-c commit.gpgsign=false` or `--no-gpg-sign`, even when inherited configuration enables signing. Never use `-S` for these clients. Do not change persistent Git configuration.
6. After creation (or amend/rebase continuation), inspect the resulting commit before pushing:

```sh
git show -s --format='fuller%n%G? %GK%n%B' HEAD
git show -s --format=%B HEAD | rg -i '^co-authored-by:'
```

The second command must produce no output. A non-empty result is a hard stop: amend the message to remove all co-author trailers before any push. For this project, verify signature status `N` (unsigned).

## Safe command patterns

Unsigned commit for this project (include the command-scoped fallback name when the repository has no configured `user.name`):

```sh
git -c user.name='Caleul Caixeta' -c user.email='<mapped-email>' -c commit.gpgsign=false commit -m '<message>'
```

Mapped-client push through the repository's configured SSH route:

```sh
git push <remote> <branch>
```

When the commit needs a different message editor, use a temporary message file or the editor, then run the same co-author check before finalizing. Never place `Co-authored-by:` trailers in a commit message.

## Fail closed

Stop rather than committing or pushing when any of these is true:

- client classification is unclear;
- the configured SSH route and its one allowed retry both fail, or the effective client identity is ambiguous;
- the configured name is absent and the command-scoped fallback `Caleul Caixeta` was not applied;
- the final message or the created commit contains a co-author trailer;
- the effective author email does not match the mapping.

Report the project, repository root, selected email, configured remote host alias, command attempted, and exact non-sensitive error. Do not print private-key contents, passphrases, tokens, agent socket paths, or credential material.
