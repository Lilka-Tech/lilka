import { t, publicProcedure } from "../trpc-instance";
import { LspSessionOutput, StartLspSessionInput, LspSendInput, LspMessageOutput } from "@/server/lilka/lsp/inbound/dtos/lsp.dtos";
import { LspDestroyInput, LspSubscribeInput } from "@/server/lilka/lsp/inbound/routers/lsp.router";
import { z } from "zod";

export const lspRouter = t.router({
  listSessions: publicProcedure
    .output(z.array(LspSessionOutput))
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  startSession: publicProcedure
    .input(StartLspSessionInput)
    .output(LspSessionOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  send: publicProcedure
    .input(LspSendInput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  destroySession: publicProcedure
    .input(LspDestroyInput)
    .output(z.object({ success: z.boolean() }))
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  subscribe: publicProcedure
    .input(LspSubscribeInput)
    .output(LspMessageOutput)
    .subscription(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
