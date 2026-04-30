import { z } from 'zod';
import { ModelResponseDto } from '@/server/lilka/models/inbound/response-dtos/model.response-dto';

export namespace AgentResponseDto {
  export const ToolPermissionResponse = z.object({
    agentId: z.string(),
    toolId: z.string(),
  });

  export const McpPermissionResponse = z.object({
    agentId: z.string(),
    mcpId: z.string(),
  });

  export const SkillRef = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string(),
  });

  export const AgentResponse = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string(),
    emoji: z.string().nullable().optional(),
    systemPrompt: z.string(),
    temperature: z.number().nullable().optional(),
    maxTokens: z.number().nullable().optional(),
    topP: z.number().nullable().optional(),
    presencePenalty: z.number().nullable().optional(),
    frequencyPenalty: z.number().nullable().optional(),
    model: ModelResponseDto.ModelResponse.nullable().optional(),
    skills: z.array(SkillRef).optional(),
    toolPermissions: z.array(ToolPermissionResponse).optional(),
    mcpPermissions: z.array(McpPermissionResponse).optional(),
    inputModalities: z.array(z.string()).nullable().optional(),
    outputModalities: z.array(z.string()).nullable().optional(),
  });

  export const AgentListResponse = z.array(AgentResponse);

  export const MutationCreateAgentOutput = AgentResponse;
  export const MutationUpdateAgentOutput = AgentResponse.nullable();
  export const MutationDeleteAgentOutput = z.void();
  export const MutationExecuteAgentOutput = z.string();
  export const QueryAgentsOutput = AgentListResponse;
  export const QueryAgentByIdOutput = AgentResponse.nullable();
}

export type AgentResponse = z.infer<typeof AgentResponseDto.AgentResponse>;
