import { z } from "zod";
export const SKILL_STARTUP_PHASES = [
	"bootstrap-pre-listen",
	"bootstrap-deferred",
	"database-initialize",
	"database-migrations",
	"skill-revisions",
	"skill-catalog",
	"skill-source-review",
	"skill-materialization",
	"legacy-skills",
] as const;
const count = z.number().nonnegative();
export const SkillStartupDiagnosticsSchema = z.object({
	available: z.boolean(),
	bootId: z.string().nullable(),
	clockDomain: z.literal("process-performance-now"),
	sqlClassification: z.literal("conservative-skill-content-projection"),
	sqlCoverage: z.literal(
		"typeorm-query-runner; native-connect-pragmas-excluded",
	),
	contentByteCoverage: z.literal("known-column-aliases-only"),
	phases: z.array(
		z.object({
			phase: z.enum(SKILL_STARTUP_PHASES),
			invocations: count,
			active: count,
			firstStartedAtMs: count,
			lastEndedAtMs: count,
			elapsedMs: count,
			failed: count,
			sqlStatements: count,
			sqlInFlight: count,
			sqlFailed: count,
			sqlRows: count,
			contentSelects: count,
			metadataSelects: count,
			contentBytes: count,
			contentUnknownRows: count,
			countersSaturated: z.boolean(),
			fsContentReads: count,
			fsContentReadBytes: count,
			fsContentWrites: count,
			fsContentWriteBytes: count,
			fsCacheReads: count,
			fsCacheWrites: count,
			fsMetadataOperations: count,
			fsInFlight: count,
			fsFailed: count,
			packagesSkipped: count,
			packagesRebuilt: count,
			packagesFailed: count,
			instrumentationFailed: count,
		}),
	),
});
export type SkillStartupDiagnostics = z.infer<
	typeof SkillStartupDiagnosticsSchema
>;
