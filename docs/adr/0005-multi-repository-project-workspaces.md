# ADR 0005: Multi-repository project workspaces

Status: accepted for the first implementation phase

## Context

`ProjectEntity.localFolderPath` is the hard filesystem boundary used by Code, Files, search, terminal, ACP sessions, and project-scoped tools. Historically the same path was also required to be the canonical root of one Git repository. That coupled the project boundary to the repository boundary.

The Git status surface already discovers and aggregates descendant repositories, while conversation worktrees, immutable revisions, review comments, and promotion are modeled around exactly one repository lineage.

## Decision

A local project folder can be one of:

- `home`: the existing default home project;
- `single_repository`: the canonical root of one Git repository;
- `repository_container`: a non-Git directory containing at least one descendant Git repository.

A repository container is a logical Lilka workspace. Lilka does not run `git init` in the container, add `.gitmodules`, rewrite remotes, or otherwise modify repository topology.

Single-repository projects retain conversation-owned worktrees, immutable task revisions, review comments, and automatic promotion.

Repository-container projects initially execute in the shared project folder. Code and Files remain bounded to the container and Git status is aggregated across its descendant repositories. Conversation-specific changes and automatic promotion are disabled because the current lineage model cannot truthfully attribute or atomically promote changes across multiple repositories.

## Why not a parent Git repository

Initializing the container would create nested repositories with ambiguous parent status and would mutate a user-owned folder merely to satisfy Lilka's internal model.

## Why not Git submodules

Submodules are a source-control relationship with pinned commits, `.gitmodules`, clone/update semantics, and parent commits. Converting independent repositories into submodules changes their operational contract and must remain an explicit user-owned Git decision.

Existing submodules inside a selected repository remain part of that repository's normal Git topology; Lilka does not convert or flatten them.

## Consequences and follow-up

- Workspace kind and repository roots are inspected from current disk state and exposed through the project API.
- Repository discovery is bounded to 24 repositories and six directory levels, with a short cache.
- A selected subdirectory of a repository remains invalid; users must select that repository root.
- The next isolation phase requires a multi-lineage conversation model: one conversation workspace manifest, one worktree and revision stream per repository, repository-qualified review comments, and coordinated but independently recoverable promotion.
