import { t, publicProcedure } from "../trpc-instance";
import { SkillGroupResponseDto } from "@/server/lilka/skills/inbound/response-dtos/skill-group.response-dto";
import { CreateSkillGroupSchema, UpdateSkillGroupSchema, MutationDeleteSkillGroupInput } from "@/server/lilka/skills/domain/dtos/skill-group.dto";

export const skillGroupRouter = t.router({
  querySkillGroups: publicProcedure
    .output(SkillGroupResponseDto.QuerySkillGroupsOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  createSkillGroup: publicProcedure
    .input(CreateSkillGroupSchema)
    .output(SkillGroupResponseDto.SkillGroupResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  updateSkillGroup: publicProcedure
    .input(UpdateSkillGroupSchema)
    .output(SkillGroupResponseDto.SkillGroupResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  deleteSkillGroup: publicProcedure
    .input(MutationDeleteSkillGroupInput)
    .output(SkillGroupResponseDto.MutationDeleteSkillGroupOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
