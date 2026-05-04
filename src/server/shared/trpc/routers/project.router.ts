import { t, publicProcedure } from "../trpc-instance";
import { ProjectResponseDto } from "@/server/lilka/projects/inbound/response-dtos/project.response-dto";
import { QueryProjectByIdInput, MutationCreateProjectInput, MutationUpdateProjectInput, MutationDeleteProjectInput, MutationLinkAgentInput, MutationUnlinkAgentInput, MutationLinkAgencyInput, MutationUnlinkAgencyInput, MutationAddConversationInput, MutationRemoveConversationInput } from "@/server/lilka/projects/domain/dtos/project.dto";

export const projectRouter = t.router({
  queryProjects: publicProcedure
    .output(ProjectResponseDto.QueryProjectsOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  queryProjectById: publicProcedure
    .input(QueryProjectByIdInput)
    .output(ProjectResponseDto.QueryProjectByIdOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  createProject: publicProcedure
    .input(MutationCreateProjectInput)
    .output(ProjectResponseDto.MutationCreateProjectOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  updateProject: publicProcedure
    .input(MutationUpdateProjectInput)
    .output(ProjectResponseDto.MutationUpdateProjectOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  deleteProject: publicProcedure
    .input(MutationDeleteProjectInput)
    .output(ProjectResponseDto.MutationDeleteProjectOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  linkAgent: publicProcedure
    .input(MutationLinkAgentInput)
    .output(ProjectResponseDto.MutationLinkAgentOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  unlinkAgent: publicProcedure
    .input(MutationUnlinkAgentInput)
    .output(ProjectResponseDto.MutationUnlinkAgentOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  linkAgency: publicProcedure
    .input(MutationLinkAgencyInput)
    .output(ProjectResponseDto.MutationLinkAgencyOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  unlinkAgency: publicProcedure
    .input(MutationUnlinkAgencyInput)
    .output(ProjectResponseDto.MutationUnlinkAgencyOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  addConversation: publicProcedure
    .input(MutationAddConversationInput)
    .output(ProjectResponseDto.MutationAddConversationOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  removeConversation: publicProcedure
    .input(MutationRemoveConversationInput)
    .output(ProjectResponseDto.MutationRemoveConversationOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
