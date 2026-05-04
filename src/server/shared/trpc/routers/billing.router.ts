import { t, publicProcedure } from "../trpc-instance";
import { MutationCreateCheckoutSessionInput, CreateCheckoutSessionResponse, CancelSubscriptionResponse } from "@/server/lilka/billing/domain/dtos/billing.dto";

export const billingRouter = t.router({
  createCheckoutSession: publicProcedure
    .input(MutationCreateCheckoutSessionInput)
    .output(CreateCheckoutSessionResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  cancelSubscription: publicProcedure
    .output(CancelSubscriptionResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
