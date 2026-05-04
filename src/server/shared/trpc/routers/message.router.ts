import { t, publicProcedure } from "../trpc-instance";
import { SubscriptionStreamInput } from "@/server/lilka/messages/domain/dtos/messages.dto";

export const messageRouter = t.router({
  stream: publicProcedure
    .input(SubscriptionStreamInput)
    .subscription(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
