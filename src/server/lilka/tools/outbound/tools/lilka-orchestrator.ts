import { Injectable } from '@nestjs/common';
import { AcpProviderTools } from './lilka/acp-provider.tools';
import { AgencyTools } from './lilka/agency.tools';
import { AgencyVersionTools } from './lilka/agency-version.tools';
import { AgentTools } from './lilka/agent.tools';
import { AgentMigrationTools } from './lilka/agent-migration.tools';
import { CommandTools } from './lilka/command.tools';
import { ConversationTools } from './lilka/conversation.tools';
import { ConversationProcessingTools } from './lilka/conversation-processing.tools';
import { HarnessTools } from './lilka/harness.tools';
import { HookTools } from './lilka/hook.tools';
import { ImprovementTools } from './lilka/improvement.tools';
import { KnowledgeLabTools } from './lilka/knowledge-lab.tools';
import { McpTools } from './lilka/mcp.tools';
import { MemoryTools } from './lilka/memory.tools';
import { MemoryEngineTools } from './lilka/memory-engine.tools';
import { ModelTools } from './lilka/model.tools';
import { NotificationTools } from './lilka/notification.tools';
import { ProjectTools } from './lilka/project.tools';
import { RemoteAdministrationTools } from './lilka/remote-administration.tools';
import { ScheduleTools } from './lilka/schedule.tools';
import { SkillTools } from './lilka/skill.tools';
import { StepTools } from './lilka/step.tools';
import { TaskTools } from './lilka/task.tools';
import { TriggerTools } from './lilka/trigger.tools';
import { UserHookTools } from './lilka/user-hook.tools';
import { ValidationTools } from './lilka/validation.tools';

@Injectable()
export class LilkaToolsOrchestrator {
  constructor(
    private readonly remoteAdministrationTools: RemoteAdministrationTools,
    private readonly agencyTools: AgencyTools,
    private readonly conversationProcessingTools: ConversationProcessingTools,
    private readonly agentMigrationTools: AgentMigrationTools,
    private readonly agentTools: AgentTools,
    private readonly modelTools: ModelTools,
    private readonly projectTools: ProjectTools,
    private readonly stepTools: StepTools,
    private readonly commandTools: CommandTools,
    private readonly skillTools: SkillTools,
    private readonly mcpTools: McpTools,
    private readonly acpProviderTools: AcpProviderTools,
    private readonly memoryTools: MemoryTools,
    private readonly memoryEngineTools: MemoryEngineTools,
    private readonly notificationTools: NotificationTools,
    private readonly triggerTools: TriggerTools,
    private readonly scheduleTools: ScheduleTools,
    private readonly taskTools: TaskTools,
    private readonly conversationTools: ConversationTools,
    private readonly improvementTools: ImprovementTools,
    private readonly knowledgeLabTools: KnowledgeLabTools,
    private readonly validationTools: ValidationTools,
    private readonly hookTools: HookTools,
    private readonly harnessTools: HarnessTools,
    private readonly agencyVersionTools: AgencyVersionTools,
    private readonly userHookTools: UserHookTools,
  ) {}

  registerAll(): void {
    this.remoteAdministrationTools.registerAll();
    this.agencyTools.registerAll();
    this.conversationProcessingTools.registerAll();
    this.agentMigrationTools.registerAll();
    this.agentTools.registerAll();
    this.modelTools.registerAll();
    this.projectTools.registerAll();
    this.stepTools.registerAll();
    this.commandTools.registerAll();
    this.skillTools.registerAll();
    this.mcpTools.registerAll();
    this.memoryTools.registerAll();
    this.acpProviderTools.registerAll();
    this.memoryEngineTools.registerAll();
    this.notificationTools.registerAll();
    this.triggerTools.registerAll();
    this.scheduleTools.registerAll();
    this.taskTools.registerAll();
    this.conversationTools.registerAll();
    this.improvementTools.registerAll();
    this.knowledgeLabTools.registerAll();
    this.validationTools.registerAll();
    this.hookTools.registerAll();
    this.harnessTools.registerAll();
    this.agencyVersionTools.registerAll();
    this.userHookTools.registerAll();
  }
}
