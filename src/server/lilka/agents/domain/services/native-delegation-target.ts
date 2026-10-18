import type { DataSource } from "typeorm";
import { AgentEntity } from "../entities/agent.entity";
import { ModelEntity } from "@/server/lilka/models/domain/entities/model.entity";
import { AcpProviderEntity } from "@/server/lilka/acps/domain/entities/acp-provider.entity";
/** Match the hydrated execution sequence: missing refs cannot disguise an ACP fallback as native. */
export async function readNativeDelegationTarget(
	db: DataSource,
	id: string,
): Promise<AgentEntity | null> {
	const agent = await db
		.getRepository(AgentEntity)
		.findOneBy({ id: id as never });
	if (!agent) return null;
	for (const entry of agent.executionSequence ?? []) {
		if (entry.type === "acp") {
			if (
				await db
					.getRepository(AcpProviderEntity)
					.existsBy({ id: entry.id as never })
			)
				return null;
		} else {
			const model = await db
				.getRepository(ModelEntity)
				.findOne({ where: { id: entry.id as never }, relations: ["provider"] });
			if (model) {
				if (!model.provider) return null;
				agent.model = model;
				agent.resolvedExecutionSequence = [
					{ type: "model", id: entry.id, entity: model },
				];
				return agent;
			}
		}
	}
	return null;
}
