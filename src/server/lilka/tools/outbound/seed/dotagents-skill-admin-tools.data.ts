export type SkillAdminToolSpec = {
  slug: string;
  description: string;
  parameters: Record<string, unknown>;
  /** Statements executed inside `execute(input, context)`. */
  body: string;
  readOnly?: boolean;
};

export const SKILL_ADMIN_TOOL_SPECS: readonly SkillAdminToolSpec[] = [
  {
    slug: 'list_skills',
    readOnly: true,
    description:
      'Retrieve a list of all currently installed skills in the workspace. Returns a summary including ID, name, description, and organizational group. Skills act as reusable brain modules that can be hot-swapped between agents.',
    parameters: { type: 'object', properties: {} },
    body: '  return context.lilka.skills_admin.list();',
  },
  {
    slug: 'list_skill_groups',
    readOnly: true,
    description:
      'List all available skill categories (groups). Returns the ID, name, description and visual icon for each group. Use groups to organize a large library of skills into logical domains.',
    parameters: { type: 'object', properties: {} },
    body: '  return context.lilka.skills_admin.groups();',
  },
  {
    slug: 'create_skill',
    description:
      'Create a new skill from scratch. A skill consists of a main instruction file (SKILL.md), a manifest (manifest.json) for scripts, and optional supporting files. Use it to encapsulate workflows, few-shot examples or domain knowledge multiple agents can reuse.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Unique and descriptive skill name (e.g., "ReactComponentGenerator", "SecurityAuditExpert")' },
        description: { type: 'string', description: 'Brief explanation of what this skill enables an agent to do.' },
        groupId: { type: 'string', description: 'Optional: ID of the skill group to categorize this skill.' },
        content: { type: 'string', description: 'Optional: primary instructions, saved as SKILL.md. A default template is used when omitted.' },
        files: {
          type: 'array',
          description: 'Optional: additional files to create within the skill package.',
          items: {
            type: 'object',
            properties: { path: { type: 'string' }, content: { type: 'string' } },
            required: ['path', 'content'],
          },
        },
      },
      required: ['name', 'description'],
    },
    body: `  const skill = (await context.lilka.skills_admin.create({ ...input, projectId: context.projectId })) as { id: string | null; name: string | null };
  return { success: true, entity: 'skill', action: 'created', ...skill };`,
  },
  {
    slug: 'update_skill',
    description:
      'Update the metadata of an existing skill: name, description or organizational group. To update file content (like SKILL.md), use file-level tools.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The unique identifier (UUID) of the skill to update.' },
        name: { type: 'string', description: 'Updated display name.' },
        description: { type: 'string', description: 'Updated description.' },
        groupId: { type: 'string', description: 'ID of the new group (pass null to remove the skill from any group).' },
      },
      required: ['id'],
    },
    body: `  const skill = (await context.lilka.skills_admin.update(input)) as { id: string | null; name: string | null };
  return { success: true, entity: 'skill', action: 'updated', ...skill };`,
  },
  {
    slug: 'delete_skill',
    description:
      'Permanently delete a skill and all its associated files (SKILL.md, manifest, scripts, etc.). Destructive: agents using this skill lose those instructions.',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string', description: 'The unique identifier of the skill to be destroyed.' } },
      required: ['id'],
    },
    body: `  const skill = (await context.lilka.skills_admin.delete(String(input.id ?? ''))) as { id: string; name: string | null };
  return { success: true, entity: 'skill', action: 'deleted', ...skill };`,
  },
  {
    slug: 'attach_skill_to_agent',
    description:
      'Grant an installed skill to an agent so its instructions become available during that agent sessions. Use after creating or updating a skill when the target agent should adopt the procedure.',
    parameters: {
      type: 'object',
      properties: {
        agentId: { type: 'string', description: 'UUID of the agent that should receive the skill.' },
        skillId: { type: 'string', description: 'UUID of the installed skill to attach.' },
      },
      required: ['agentId', 'skillId'],
    },
    body: `  try {
    const result = (await context.lilka.skills_admin.attach(String(input.agentId ?? ''), String(input.skillId ?? ''))) as {
      permissionId: string;
      skillName: string;
      agentName: string;
    };
    return { success: true, entity: 'skill_permission', action: 'attached', id: result.permissionId, name: result.skillName, agentName: result.agentName };
  } catch (error) {
    const agentMissing = error instanceof Error && error.message.includes('ATTACH_SKILL_AGENT');
    const code = agentMissing ? 'ATTACH_SKILL_AGENT_NOT_FOUND' : 'ATTACH_SKILL_SKILL_NOT_FOUND';
    return {
      success: false,
      error: agentMissing ? 'Agent ' + String(input.agentId) + ' not found' : 'Skill ' + String(input.skillId) + ' not found',
      code,
    };
  }`,
  },
  {
    slug: 'detach_skill_from_agent',
    description: 'Remove a skill attachment from an agent. The skill package remains installed; only the agent permission is revoked.',
    parameters: {
      type: 'object',
      properties: {
        agentId: { type: 'string', description: 'UUID of the agent to update.' },
        skillId: { type: 'string', description: 'UUID of the skill to detach.' },
      },
      required: ['agentId', 'skillId'],
    },
    body: `  const result = (await context.lilka.skills_admin.detach(String(input.agentId ?? ''), String(input.skillId ?? ''))) as {
    agentId: string;
    skillId: string;
  };
  return { success: true, entity: 'skill_permission', action: 'detached', agentId: result.agentId, skillId: result.skillId };`,
  },
];
