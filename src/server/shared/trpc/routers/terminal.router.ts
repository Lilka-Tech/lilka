import { t, publicProcedure } from "../trpc-instance";
import { TerminalResponseDto } from "@/server/lilka/terminal/inbound/response-dtos/terminal.response-dto";
import { CreateTerminalInput, TerminalWriteInput, TerminalResizeInput, TerminalDestroyInput, TerminalSubscribeInput } from "@/server/lilka/terminal/domain/dtos/terminal.dto";
import { z } from "zod";

export const terminalRouter = t.router({
  listSessions: publicProcedure
    .output(TerminalResponseDto.TerminalSessionListResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  createSession: publicProcedure
    .input(CreateTerminalInput)
    .output(TerminalResponseDto.TerminalSessionResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  write: publicProcedure
    .input(TerminalWriteInput)
    .output(z.object({ success: z.boolean() }))
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  resize: publicProcedure
    .input(TerminalResizeInput)
    .output(z.object({ success: z.boolean() }))
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  destroySession: publicProcedure
    .input(TerminalDestroyInput)
    .output(z.object({ success: z.boolean() }))
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  subscribe: publicProcedure
    .input(TerminalSubscribeInput)
    .subscription(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  subscribeSessions: publicProcedure
    .output(TerminalResponseDto.TerminalSessionListResponse)
    .subscription(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
