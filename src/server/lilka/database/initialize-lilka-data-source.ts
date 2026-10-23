import { admissionJournalFor } from "@/server/lilka/messages/domain/services/admission-journal";
import {
	migrateDiagnosticStorageBudget,
	reconcileCanonicalTranscriptBudget,
} from "@/server/lilka/execution-traces/application/services/diagnostic-storage-budget";
import { DataSource, type DataSourceOptions } from "typeorm";
import { runSerializedTransaction } from "@/server/shared/helpers/sqlite-write-coordinator.helper";
import {
	installSkillStartupObservability,
	withSkillStartupPhase,
} from "@/server/shared/helpers/skill-startup-observability";

export const CUSTOM_MODELS_SCHEMA_MIGRATION_ID =
	"202610180001-custom-model-routes-provider-credentials";

export const SKILL_FILE_LOOKUP_MIGRATION_ID = "202610210001-skill-file-lookup";

export async function migrateSkillFileLookupSchema(
	dataSource: DataSource,
): Promise<void> {
	if (dataSource.options.type !== "sqlite") return;
	await runSerializedTransaction(dataSource, async (manager) => {
		const [table] = await manager.query(
			"SELECT name FROM sqlite_master WHERE type='table' AND name='skill_file_entity'",
		);
		if (!table) return;
		await manager.query(
			'CREATE INDEX IF NOT EXISTS "IDX_skill_file_entity_skillId" ON "skill_file_entity" ("skillId")',
		);
		await manager.query(
			"INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)",
			[
				SKILL_FILE_LOOKUP_MIGRATION_ID,
				JSON.stringify({
					kind: "additive-index",
					table: "skill_file_entity",
					column: "skillId",
				}),
			],
		);
	});
}

export async function migrateMessageHistoryLookupSchema(
	dataSource: DataSource,
): Promise<void> {
	if (dataSource.options.type !== "sqlite") return;
	await runSerializedTransaction(dataSource, async (manager) => {
		const [table] = await manager.query(
			"SELECT name FROM sqlite_master WHERE type='table' AND name='message_entity'",
		);
		if (!table) return;
		await manager.query(
			'CREATE INDEX IF NOT EXISTS "IDX_message_conversation_created_id" ON message_entity(conversationId,createdAt,id)',
		);
		await manager.query(
			'CREATE INDEX IF NOT EXISTS "IDX_message_task_created_id" ON message_entity(taskId,createdAt,id)',
		);
		await manager.query(
			'CREATE INDEX IF NOT EXISTS "IDX_message_conversation_context_created" ON message_entity(conversationId,contextExcluded,createdAt,id)',
		);
	});
}

export const EXECUTION_REPLAY_LOOKUP_MIGRATION_ID =
	"202610210003-execution-replay-event-lookup";

export const CANONICAL_TRANSCRIPT_BATCH_MIGRATION_ID =
	"202610210005-private-canonical-transcript-batches";

/** Additive and deliberately without a redacted-to-raw backfill. Old batches
 * cannot claim original canonical fidelity they never stored. */
export async function migrateCanonicalTranscriptBatchSchema(
	dataSource: DataSource,
): Promise<void> {
	if (dataSource.options.type !== "sqlite") return;
	await runSerializedTransaction(dataSource, async (manager) => {
		const columns: Array<{ name: string }> = await manager.query(
			'PRAGMA table_info("response_part_batch_entity")',
		);
		if (!columns.length) return;
		for (const [name, type] of [
			["canonicalBody", "TEXT"],
			["canonicalDigest", "varchar"],
			["canonicalByteLength", "INTEGER"],
		] as const) {
			if (!columns.some((column) => column.name === name))
				await manager.query(
					`ALTER TABLE response_part_batch_entity ADD COLUMN "${name}" ${type}`,
				);
		}
		await reconcileCanonicalTranscriptBudget(dataSource);
		await manager.query(
			"CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)",
		);
		await manager.query(
			"INSERT OR IGNORE INTO lilka_schema_migration(id,appliedAt,metadata) VALUES (?,CURRENT_TIMESTAMP,?)",
			[
				CANONICAL_TRANSCRIPT_BATCH_MIGRATION_ID,
				JSON.stringify({
					kind: "additive-private-canonical-batches",
					rawBackfilledFromRedacted: false,
				}),
			],
		);
	});
}

export async function migrateExecutionReplayLookupSchema(
	dataSource: DataSource,
): Promise<void> {
	if (dataSource.options.type !== "sqlite") return;
	await runSerializedTransaction(dataSource, async (manager) => {
		const columns = (await manager.query(
			'PRAGMA table_info("response_part_batch_entity")',
		)) as Array<{ name: string }>;
		if (!columns.some((column) => column.name === "eventId")) return;
		await manager.query(
			'CREATE INDEX IF NOT EXISTS "IDX_response_part_batch_eventId" ON "response_part_batch_entity" ("eventId")',
		);
		await manager.query(
			"CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)",
		);
		await manager.query(
			"INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)",
			[
				EXECUTION_REPLAY_LOOKUP_MIGRATION_ID,
				JSON.stringify({
					kind: "additive-index",
					table: "response_part_batch_entity",
					column: "eventId",
				}),
			],
		);
	});
}

/** Runs before Nest receives the DataSource, so eager providers and lifecycle hooks can query the new columns. */
export async function migrateCustomModelSchema(
	dataSource: DataSource,
): Promise<void> {
	if (dataSource.options.type !== "sqlite") return;
	await runSerializedTransaction(dataSource, async (manager) => {
		const additions = [
			{ table: "model_entity", column: "executionSequence" },
			{ table: "model_entity", column: "routerConfig" },
			{ table: "provider_entity", column: "credentials" },
		] as const;
		for (const { table, column } of additions) {
			const columns = (await manager.query(
				`PRAGMA table_info("${table}")`,
			)) as Array<{ name: string }>;
			// A new installation is created by synchronize during initialize(). Never rebuild an existing table.
			if (
				columns.length &&
				!columns.some((candidate) => candidate.name === column)
			) {
				await manager.query(
					`ALTER TABLE "${table}" ADD COLUMN "${column}" text`,
				);
			}
		}
		await manager.query(
			"CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)",
		);
		await manager.query(
			"INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)",
			[
				CUSTOM_MODELS_SCHEMA_MIGRATION_ID,
				JSON.stringify({
					kind: "additive",
					columns: additions,
					preservesExistingCredentials: true,
				}),
			],
		);
	});
}

export async function initializeLilkaDataSource(
	options?: DataSourceOptions,
): Promise<DataSource> {
	if (!options) throw new Error("Lilka database options are required");
	const dataSource = new DataSource(options);
	installSkillStartupObservability(dataSource);
	await withSkillStartupPhase(dataSource, "database-initialize", () =>
		dataSource.initialize(),
	);
	try {
		await withSkillStartupPhase(dataSource, "database-migrations", async () => {
			await migrateCustomModelSchema(dataSource);
			await migrateSkillFileLookupSchema(dataSource);
			await migrateMessageHistoryLookupSchema(dataSource);
			await migrateExecutionReplayLookupSchema(dataSource);
			await migrateCanonicalTranscriptBatchSchema(dataSource);
			await migrateDiagnosticStorageBudget(dataSource);
			await admissionJournalFor(dataSource)?.initialize();
		});
		return dataSource;
	} catch (error) {
		await dataSource.destroy();
		throw error;
	}
}
