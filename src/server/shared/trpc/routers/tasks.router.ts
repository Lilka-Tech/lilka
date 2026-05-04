import { t, publicProcedure } from "../trpc-instance";
import { QueryTasksInput, QueryTaskByIdInput, QueryTasksByAgencyInput, QueryTasksByStatusInput, MutationCreateTaskInput, MutationCreateTasksInput, MutationUpdateTaskInput, MutationDeleteTaskInput, MutationRetryTaskInput, MutationCancelTaskInput, MutationStartTaskInput, QueryAgentUsageInput, QueryAgentUsageOutput, SubscriptionTasksUpdatedInput, SubscriptionTaskProgressInput } from "@/server/lilka/tasks/domain/dtos/task.dto";
import { TaskResponseDto } from "@/server/lilka/tasks/inbound/response-dtos/task.response-dto";

export const tasksRouter = t.router({
  queryTasks: publicProcedure
    .input(QueryTasksInput)
    .output(TaskResponseDto.QueryTasksOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  queryTaskById: publicProcedure
    .input(QueryTaskByIdInput)
    .output(TaskResponseDto.QueryTaskByIdOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  queryTasksByAgency: publicProcedure
    .input(QueryTasksByAgencyInput)
    .output(TaskResponseDto.QueryTasksByAgencyOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  queryTasksByStatus: publicProcedure
    .input(QueryTasksByStatusInput)
    .output(TaskResponseDto.QueryTasksByStatusOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  createTask: publicProcedure
    .input(MutationCreateTaskInput)
    .output(TaskResponseDto.MutationCreateTaskOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  createTasks: publicProcedure
    .input(MutationCreateTasksInput)
    .output(TaskResponseDto.MutationCreateTasksOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  updateTask: publicProcedure
    .input(MutationUpdateTaskInput)
    .output(TaskResponseDto.MutationUpdateTaskOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  deleteTask: publicProcedure
    .input(MutationDeleteTaskInput)
    .output(TaskResponseDto.MutationDeleteTaskOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  retryTask: publicProcedure
    .input(MutationRetryTaskInput)
    .output(TaskResponseDto.MutationRetryTaskOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  cancelTask: publicProcedure
    .input(MutationCancelTaskInput)
    .output(TaskResponseDto.MutationCancelTaskOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  startTask: publicProcedure
    .input(MutationStartTaskInput)
    .output(TaskResponseDto.MutationStartTaskOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  queryAgentUsage: publicProcedure
    .input(QueryAgentUsageInput)
    .output(QueryAgentUsageOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  subscribeToTasks: publicProcedure
    .input(SubscriptionTasksUpdatedInput)
    .output(TaskResponseDto.TaskResponse)
    .subscription(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  subscribeToTaskProgress: publicProcedure
    .input(SubscriptionTaskProgressInput)
    .output(TaskResponseDto.TaskProgressResponse)
    .subscription(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
