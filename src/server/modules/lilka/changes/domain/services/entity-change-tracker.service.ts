import { Injectable, type OnModuleInit } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';

export type EntityType =
  | 'agent'
  | 'agency'
  | 'skill'
  | 'trigger'
  | 'command'
  | 'task'
  | 'step'
  | 'mcp'
  | 'filesystem';

@Injectable()
export class EntityChangeTrackerService implements OnModuleInit {
  private readonly versions = new Map<string, number>();

  onModuleInit() {
    const now = Date.now();
    const entityTypes: EntityType[] = ['agent', 'agency', 'skill', 'trigger', 'command', 'task', 'step', 'mcp', 'filesystem'];
    for (const type of entityTypes) {
      this.versions.set(type, now);
    }
  }

  notifyChange(entityType: EntityType): void {
    this.versions.set(entityType, Date.now());
  }

  getChanges(since: number): Record<string, number> {
    const result: Record<string, number> = {};
    for (const [key, ts] of this.versions) {
      if (ts > since) {
        result[key] = ts;
      }
    }
    return result;
  }

  getCurrentVersions(): Record<string, number> {
    return Object.fromEntries(this.versions);
  }

  // --- Agent events ---
  @OnEvent('agent.created')
  onAgentCreated() {
    this.notifyChange('agent');
  }

  @OnEvent('agent.updated')
  onAgentUpdated() {
    this.notifyChange('agent');
  }

  @OnEvent('agent.deleted')
  onAgentDeleted() {
    this.notifyChange('agent');
  }

  // --- Agency events ---
  @OnEvent('agency.created')
  onAgencyCreated() {
    this.notifyChange('agency');
  }

  @OnEvent('agency.updated')
  onAgencyUpdated() {
    this.notifyChange('agency');
  }

  @OnEvent('agency.deleted')
  onAgencyDeleted() {
    this.notifyChange('agency');
  }

  // --- Skill events ---
  @OnEvent('skill.created')
  onSkillCreated() {
    this.notifyChange('skill');
  }

  @OnEvent('skill.updated')
  onSkillUpdated() {
    this.notifyChange('skill');
  }

  @OnEvent('skill.deleted')
  onSkillDeleted() {
    this.notifyChange('skill');
  }

  // --- Trigger events (already emitted by TriggerService) ---
  @OnEvent('trigger.created')
  onTriggerCreated() {
    this.notifyChange('trigger');
  }

  @OnEvent('trigger.updated')
  onTriggerUpdated() {
    this.notifyChange('trigger');
  }

  @OnEvent('trigger.deleted')
  onTriggerDeleted() {
    this.notifyChange('trigger');
  }

  // --- Command events ---
  @OnEvent('command.created')
  onCommandCreated() {
    this.notifyChange('command');
  }

  @OnEvent('command.updated')
  onCommandUpdated() {
    this.notifyChange('command');
  }

  @OnEvent('command.deleted')
  onCommandDeleted() {
    this.notifyChange('command');
  }

  // --- Task events (already emitted by TaskExecutionService) ---
  @OnEvent('task.updated')
  onTaskUpdated() {
    this.notifyChange('task');
  }

  @OnEvent('task.completed')
  onTaskCompleted() {
    this.notifyChange('task');
  }

  @OnEvent('task.failed')
  onTaskFailed() {
    this.notifyChange('task');
  }

  @OnEvent('task.created')
  onTaskCreated() {
    this.notifyChange('task');
  }

  // --- Step events ---
  @OnEvent('step.created')
  onStepCreated() {
    this.notifyChange('step');
  }

  @OnEvent('step.updated')
  onStepUpdated() {
    this.notifyChange('step');
  }

  @OnEvent('step.deleted')
  onStepDeleted() {
    this.notifyChange('step');
  }

  // --- MCP events ---
  @OnEvent('mcp.created')
  onMcpCreated() {
    this.notifyChange('mcp');
  }

  @OnEvent('mcp.updated')
  onMcpUpdated() {
    this.notifyChange('mcp');
  }

  @OnEvent('mcp.deleted')
  onMcpDeleted() {
    this.notifyChange('mcp');
  }

  // --- Filesystem events ---
  @OnEvent('filesystem.updated')
  onFilesystemUpdated() {
    this.notifyChange('filesystem');
  }

  @OnEvent('filesystem.deleted')
  onFilesystemDeleted() {
    this.notifyChange('filesystem');
  }
}
