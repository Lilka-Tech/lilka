import { t, publicProcedure } from "../trpc-instance";
import { UserProfileResponseDto } from "@/server/lilka/user-profile/inbound/response-dtos/user-profile.response-dto";
import { MutationLinkProfileInput } from "@/server/lilka/user-profile/domain/dtos/user-profile.dto";

export const userProfileRouter = t.router({
  queryProfile: publicProcedure
    .output(UserProfileResponseDto.QueryProfileResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  linkProfile: publicProcedure
    .input(MutationLinkProfileInput)
    .output(UserProfileResponseDto.MutationLinkProfileResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  queryPlanQuota: publicProcedure
    .output(UserProfileResponseDto.QueryPlanQuotaResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  unlinkProfile: publicProcedure
    .output(UserProfileResponseDto.MutationUnlinkProfileResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
