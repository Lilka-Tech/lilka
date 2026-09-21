import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { DataSource } from "typeorm";
import { AgentRepository } from "@/server/lilka/agents/domain/repositories/agent.repository";
import { UpdateAgentUseCase } from "@/server/lilka/agents/domain/use-cases/update-agent.use-case";
import { AgentCompositionSeedService } from "@/server/lilka/agents/outbound/seed/agent-composition-seed.service";
import { CognitiveRuntimeModule } from "@/server/lilka/cognitive-runtime/cognitive-runtime.module";
import { DecisionModelEntity } from "@/server/lilka/cognitive-runtime/domain/entities/decision-model.entity";
import { DecisionModelsSeed } from "@/server/lilka/cognitive-runtime/outbound/seed/decision-models.seed";
import { ModelEntity } from "@/server/lilka/models/domain/entities/model.entity";
import { CreateModelUseCase } from "@/server/lilka/models/domain/use-cases/create-model.use-case";
import { ProjectEntity } from "@/server/lilka/projects/domain/entities/project.entity";
import { ProviderEntity } from "@/server/lilka/providers/domain/entities/provider.entity";
import { CreateProviderUseCase } from "@/server/lilka/providers/domain/use-cases/create-provider.use-case";
import { ProjectRuntimeContextPolicyService } from "@/server/lilka/system-behaviors/application/services/project-runtime-context-policy.service";
import { SystemBehaviorService } from "@/server/lilka/system-behaviors/application/services/system-behavior.service";
import { ProviderName } from "@/server/shared/enums/ai/provider-name.enum";
import { DecisionBackendKind } from "@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum";
import { ExecutionStrategy } from "@/server/shared/enums/cognitive-runtime/execution-strategy.enum";
import type { UUID } from "@/server/shared/types/uuid";
import { configureProjectRuntimeStrategy } from "../../../../fixtures/cognitive-runtime/project-runtime-behaviors";
import { createTestApp, modules } from "../setup";

describe("COMP-08 editable project composition seeds", () => {
	let app: Awaited<ReturnType<typeof createTestApp>>["app"];
	let projectId: UUID;
	let modelId: UUID;
	beforeAll(async () => {
		({ app } = await createTestApp([
			modules.agents,
			modules.providers,
			modules.models,
			modules.tools,
			modules.messages,
			CognitiveRuntimeModule,
		]));
		await app.get(DecisionModelsSeed).runPostListenBootstrap();
		const project = await app
			.get(DataSource)
			.getRepository(ProjectEntity)
			.save({ name: "Controlled composition seed test" });
		projectId = project.id as UUID;
		const provider = await app.get(CreateProviderUseCase).execute({
			name: ProviderName.LMSTUDIO,
			baseUrl: "http://127.0.0.1:1234/v1",
			apiKey: "test",
		});
		modelId = (
			await app.get(CreateModelUseCase).execute({
				providerId: provider.id,
				name: "composition-fixture-model",
				supportsTools: true,
			})
		).id as UUID;
	});
	afterAll(async () => {
		await app?.close();
	});

	test("installs real links, preserves edited policy and never selects an unrequested generative provider", async () => {
		const decision = await app
			.get(DataSource)
			.getRepository(DecisionModelEntity)
			.findOneByOrFail({ backendKind: DecisionBackendKind.JEV });
		const installer = app.get(AgentCompositionSeedService);
		const installed = await installer.install({
			projectId,
			decisionEngine: { kind: "decision", id: decision.id },
			generativeEngine: { kind: "model", id: modelId },
		});
		expect(Object.keys(installed.agents).sort()).toEqual([
			"system1First",
			"system1Only",
			"system2First",
			"system2Only",
		]);
		const loaded = await app
			.get(AgentRepository)
			.findAgentById(installed.agents.system1First.id);
		expect(loaded.toolCallPermissions).toHaveLength(1);
		expect(loaded.toolCallPermissions[0]).toMatchObject({
			kind: "advisor",
			advisorAgentId: installed.agents.system2Only.id,
			advisorPolicy: {
				control: "consult",
				context: { includeMemory: false, includeKnowledge: false },
			},
		});
		const reverse = await app
			.get(AgentRepository)
			.findAgentById(installed.agents.system2First.id);
		expect(reverse.toolCallPermissions[0].advisorAgentId).toBe(
			installed.agents.system1Only.id,
		);
		expect(installed.agents.system1Only.toolCallPermissions ?? []).toEqual([]);
		expect(installed.agents.system1Only.cognitivePolicy).toMatchObject({
			controller: "closed",
			preset: ExecutionStrategy.SYSTEM_1_ONLY,
			routes: { loop: { engines: [{ kind: "decision", id: decision.id }] } },
		});
		expect(
			installed.agents.system1Only.cognitivePolicy?.routes.generation,
		).toBeUndefined();
		expect(installed.agents.system2Only.cognitivePolicy).toMatchObject({
			controller: "generative",
			preset: ExecutionStrategy.SYSTEM_2_ONLY,
			routes: { loop: { engines: [{ kind: "model", id: modelId }] } },
		});
		expect(
			installed.missingConfiguration.some((reason) =>
				/configure a (decision|generative) engine|configure the project agent controller/i.test(
					reason,
				),
			),
		).toBe(false);
		await configureProjectRuntimeStrategy(
			app.get(SystemBehaviorService),
			projectId,
			ExecutionStrategy.SYSTEM_1_FIRST,
			{
				modelId,
				decisionId: decision.id,
			},
		);
		const effective = await app
			.get(ProjectRuntimeContextPolicyService)
			.resolveEffectivePolicy(installed.agents.system1First, projectId);
		const effectiveSummary = await app
			.get(ProjectRuntimeContextPolicyService)
			.resolveEffectivePolicySummary(installed.agents.system1First, projectId);
		expect(effective.routes.loop?.engines).toEqual([
			{ kind: "decision", id: decision.id },
		]);
		expect(effective.routes.generation?.engines).toEqual([
			{ kind: "model", id: modelId },
		]);
		expect(effective.routes.loop?.escalateTo).toBe("generation");
		expect(effectiveSummary.effectivePolicyHash).toBe(
			effective.effectivePolicyHash,
		);
		await app.get(UpdateAgentUseCase).execute(installed.agents.system1Only.id, {
			name: "My edited decision agent",
			systemPrompt: "Keep this user instruction",
		});
		const again = await installer.install({ projectId });
		expect(again.agents.system1Only.id).toBe(installed.agents.system1Only.id);
		expect(again.agents.system1Only.name).toBe("My edited decision agent");
		expect(again.agents.system1Only.systemPrompt).toBe(
			"Keep this user instruction",
		);
		expect(again.agents.system1Only.cognitivePolicy).toEqual(
			installed.agents.system1Only.cognitivePolicy,
		);
		await configureProjectRuntimeStrategy(
			app.get(SystemBehaviorService),
			projectId,
			ExecutionStrategy.SYSTEM_1_ONLY,
			{
				modelId,
				decisionId: decision.id,
			},
		);
		const onlyEffective = await app
			.get(ProjectRuntimeContextPolicyService)
			.resolveEffectivePolicy(again.agents.system1Only, projectId);
		expect(onlyEffective.routes.loop?.engines).toEqual([
			{ kind: "decision", id: decision.id },
		]);
		expect(
			(
				await app
					.get(ProjectRuntimeContextPolicyService)
					.resolveEffectivePolicySummary(again.agents.system1Only, projectId)
			).effectivePolicyHash,
		).toBe(onlyEffective.effectivePolicyHash);
		expect(
			await app
				.get(DataSource)
				.query(
					"SELECT COUNT(*) AS total FROM lilka_agent_seed_installation WHERE projectId = ?",
					[projectId],
				),
		).toEqual([{ total: 4 }]);
	});

	test("reruns leave an explicitly edited seeded policy and provider references untouched", async () => {
		const decision = await app
			.get(DataSource)
			.getRepository(DecisionModelEntity)
			.findOneByOrFail({ backendKind: DecisionBackendKind.JEV });
		const installer = app.get(AgentCompositionSeedService);
		const installed = await installer.install({
			projectId,
			decisionEngine: { kind: "decision", id: decision.id },
			generativeEngine: { kind: "model", id: modelId },
		});
		const currentPolicy = installed.agents.system1First.cognitivePolicy;
		expect(currentPolicy).not.toBeNull();
		if (!currentPolicy?.routes.loop) throw new Error("System 1 First seed must expose an explicit loop route");
		const edited = structuredClone(currentPolicy);
		edited.routes.loop.minConfidence = 0.91;
		await app
			.get(DataSource)
			.query("UPDATE agent_entity SET cognitivePolicy = ? WHERE id = ?", [
				JSON.stringify(edited),
				installed.agents.system1First.id,
			]);

		const rerun = await installer.install({
			projectId,
			decisionEngine: { kind: "decision", id: decision.id },
			generativeEngine: { kind: "model", id: modelId },
		});

		expect(rerun.agents.system1First.cognitivePolicy).toEqual(edited);
		expect(rerun.agents.system1First.decisionModelId).toBe(decision.id);
		expect(rerun.agents.system2Only.model?.id).toBe(modelId);
	});

	test("publishes Laya in the custom provider and model catalogs", async () => {
		const dataSource = app.get(DataSource);
		const provider = await dataSource
			.getRepository(ProviderEntity)
			.findOneByOrFail({ name: "laya-local" });
		expect(provider).toMatchObject({
			baseUrl: "http://127.0.0.1:1235/v1",
			billingMode: "local",
			configurationRequired: false,
		});
		const model = await dataSource.getRepository(ModelEntity).findOne({
			where: { name: "laya-typed-decisions" },
			relations: { provider: true },
		});
		expect(model).toMatchObject({
			provider: { id: provider.id },
			supportsTools: false,
			supportsStreaming: false,
			outputModalities: ["decision:choice", "decision:score", "decision:noul"],
		});
		const decision = await dataSource
			.getRepository(DecisionModelEntity)
			.findOneByOrFail({ backendKind: DecisionBackendKind.LAYA });
		expect(decision.providerId).toBe(provider.id);
	});
});
