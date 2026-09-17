import { createHash } from "node:crypto";
import {
	mkdir,
	mkdtemp,
	readdir,
	readFile,
	rm,
	stat,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as tar from "tar";
import { parseDocument } from "yaml";
import type {
	CloudRuntimeSnapshot,
	CloudRuntimeStep,
} from "@/server/shared/cloud/cloud-runtime-snapshot.types";
import {
	PortableAgencyCodec,
	PortableAgentCodec,
} from "@/server/shared/portable/portable-resource.codecs";
import {
	assertManifestResourcePaths,
	assertSafeHarnessRelativePath,
	extractHarnessTarArchive,
} from "./safe-harness-tar";

export const CLOUD_LILKA_BUNDLE_FORMAT = "lilka-harness-v1" as const;
export const CLOUD_LILKA_BUNDLE_ENCODING = "tar+gzip" as const;
export const CLOUD_LILKA_BUNDLE_MIME =
	"application/vnd.lilka.harness+tar.gz" as const;

export interface CloudLilkaBundleRef {
	format: typeof CLOUD_LILKA_BUNDLE_FORMAT;
	encoding: typeof CLOUD_LILKA_BUNDLE_ENCODING;
	objectKey: string;
	checksum: string;
	size: number;
}

type HarnessFileMap = Map<string, Buffer>;

const BUNDLE_PATH = /(^|[\s"'])(~\/|file:\/\/|\.\.\/|\/[A-Za-z0-9_.-])/;

export function bundleChecksum(bytes: Uint8Array): string {
	return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

async function packToBuffer(
	options: Parameters<typeof tar.c>[0],
	paths: string[],
): Promise<Buffer> {
	const workspace = await mkdtemp(join(tmpdir(), "lilka-bundle-pack-"));
	const archive = join(workspace, "bundle.tar.gz");
	try {
		await tar.c({ ...options, file: archive }, paths);
		const bytes = await readFile(archive);
		if (!bytes.length) throw new Error("Harness bundle archive is empty");
		return bytes;
	} finally {
		await rm(workspace, { recursive: true, force: true });
	}
}

export async function packHarnessDirectory(
	harnessRoot: string,
): Promise<Buffer> {
	return packToBuffer(
		{
			gzip: true,
			cwd: harnessRoot,
			portable: true,
			filter: (path) => {
				const normalized = path.replace(/^\.\//, "");
				return normalized !== ".runtime" && !normalized.startsWith(".runtime/");
			},
		},
		["."],
	);
}

/** Runtime/configuration bundle; unlimited journals travel as integrity-addressed files separately. */
export async function packPortableRuntimeDirectory(
	portableRoot: string,
): Promise<Buffer> {
	return packToBuffer(
		{
			gzip: true,
			cwd: portableRoot,
			portable: true,
			filter: (path) => {
				const normalized = path.replace(/^\.\//, "");
				return !["conversations", "agency-tasks"].some(
					(directory) =>
						normalized === directory || normalized.startsWith(`${directory}/`),
				);
			},
		},
		["."],
	);
}

export async function packHarnessDirectoryFromFileList(
	harnessRoot: string,
	relativePaths: string[],
): Promise<Buffer> {
	for (const relativePath of relativePaths) {
		const normalized = relativePath.replace(/\\/g, "/");
		if (normalized.includes("..") || normalized.startsWith("/"))
			throw new Error(`Harness path is not portable: ${relativePath}`);
		const info = await stat(join(harnessRoot, normalized));
		if (!info.isFile())
			throw new Error(`Harness bundle source is not a file: ${relativePath}`);
	}
	return packToBuffer(
		{ gzip: true, cwd: harnessRoot, portable: true },
		relativePaths,
	);
}

async function readHarnessTree(
	root: string,
	prefix = "",
): Promise<HarnessFileMap> {
	const files: HarnessFileMap = new Map();
	const directory = prefix ? join(root, prefix) : root;
	for (const entry of await readdir(directory, { withFileTypes: true })) {
		const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
		if (entry.isDirectory()) {
			for (const [path, body] of await readHarnessTree(root, relative))
				files.set(path, body);
			continue;
		}
		if (entry.isFile())
			files.set(
				relative.replace(/\\/g, "/"),
				await readFile(join(root, relative)),
			);
	}
	return files;
}

export async function unpackHarnessBundle(
	bytes: Uint8Array,
): Promise<HarnessFileMap> {
	const workspace = await mkdtemp(join(tmpdir(), "lilka-bundle-"));
	const archive = join(workspace, "bundle.tar.gz");
	const root = join(workspace, "root");
	try {
		await writeFile(archive, bytes, { mode: 0o600 });
		await mkdir(root, { recursive: true });
		await extractHarnessTarArchive(archive, root);
		const files = await readHarnessTree(root);
		if (!files.size)
			throw new Error("Harness bundle archive contains no files");
		return files;
	} finally {
		await rm(workspace, { recursive: true, force: true });
	}
}

export function assertValidHarnessBundle(files: HarnessFileMap): void {
	if (!files.has("manifest.yaml") && !files.has("lilka.json"))
		throw new Error("Harness bundle is missing manifest.yaml or lilka.json");
	for (const [path, body] of files) {
		assertSafeHarnessRelativePath(path);
		if (BUNDLE_PATH.test(path))
			throw new Error(`Harness bundle path is not portable: ${path}`);
		if (body.includes(0))
			throw new Error(`Harness bundle contains binary file: ${path}`);
	}
	if (files.has("manifest.yaml"))
		assertManifestResourcePaths(readYaml(files, "manifest.yaml"));
	else {
		const source = files.get("lilka.json");
		if (!source) throw new Error("Harness bundle is missing lilka.json");
		const manifest = JSON.parse(source.toString("utf8")) as {
			schemaVersion?: unknown;
		};
		if (manifest.schemaVersion !== 1)
			throw new Error(
				"Portable Harness bundle uses an unsupported lilka.json schema",
			);
	}
}

export function resolveRuntimeFromHarnessBundle(
	files: HarnessFileMap,
	target: { kind: "agent" | "agency"; id: string },
): CloudRuntimeSnapshot {
	assertValidHarnessBundle(files);
	if (files.has("lilka.json")) return resolvePortableRuntime(files, target);
	if (target.kind === "agent") return resolveAgentRuntime(files, target.id);
	return resolveAgencyRuntime(files, target.id);
}

function resolvePortableRuntime(
	files: HarnessFileMap,
	target: { kind: "agent" | "agency"; id: string },
): CloudRuntimeSnapshot {
	const normalize = (value: string) =>
		(value.includes(":")
			? value.slice(value.indexOf(":") + 1)
			: value
		).toLocaleLowerCase();
	const agents = new Map<string, ReturnType<typeof PortableAgentCodec.parse>>();
	for (const [path, body] of files) {
		if (!/^lilka-agents\/[^/]+\/agent\.md$/.test(path)) continue;
		const document = PortableAgentCodec.parse(body.toString("utf8"));
		agents.set(normalize(document.metadata.id), document);
	}
	if (target.kind === "agent") {
		const agent = agents.get(normalize(target.id));
		if (!agent)
			throw new Error(
				`Portable Harness bundle does not contain agent target: ${target.id}`,
			);
		const prompt = agent.systemPrompt.trim();
		if (!prompt)
			throw new Error(
				"Portable Harness bundle agent is missing a system prompt",
			);
		return {
			kind: "agent",
			systemPrompt: prompt,
			steps: [
				{
					id: target.id,
					prompt,
					agentRef: target.id,
					allowedToolRefs: agent.config.toolRefs,
					modelRequirement:
						agent.config.modelRequirements[0] ??
						agent.config.backendRequirements[0],
				},
			],
		};
	}
	let agency: ReturnType<typeof PortableAgencyCodec.parse> | undefined;
	for (const [path, body] of files) {
		if (!/^agencies\/[^/]+\/agency\.md$/.test(path)) continue;
		const candidate = PortableAgencyCodec.parse(body.toString("utf8"));
		if (normalize(candidate.metadata.id) === normalize(target.id))
			agency = candidate;
	}
	if (!agency)
		throw new Error(
			`Portable Harness bundle does not contain agency target: ${target.id}`,
		);
	if (!agency.config.entryStepId)
		throw new Error("Portable Harness bundle agency is missing an entry step");
	const steps: CloudRuntimeStep[] = agency.config.steps.map((step) => {
		if (step.subAgencyRef)
			throw new Error(
				"Portable Harness bundle contains unsupported sub-agency steps for cloud runtime",
			);
		if (step.parentId)
			throw new Error(
				"Portable Harness bundle contains unsupported parallel steps for cloud runtime",
			);
		const agent = step.agentRef
			? agents.get(normalize(step.agentRef))
			: undefined;
		const prompt =
			step.description?.trim() || agent?.systemPrompt.trim() || step.name;
		return {
			id: step.id,
			prompt,
			agentRef: step.agentRef ?? undefined,
			agentSystemPrompt: agent?.systemPrompt.trim() || undefined,
			allowedToolRefs: agent?.config.toolRefs,
			modelRequirement:
				agent?.config.modelRequirements[0] ??
				agent?.config.backendRequirements[0],
			allowedNextStepIds: [...step.allowedNextStepIds].sort(),
			stepKind: normalizeStepKind(step.kind),
			maxAttempts: Math.max(1, step.maxRetries + 1),
			numberOfReexecutions: 1,
		};
	});
	return {
		kind: "agency",
		systemPrompt: agency.metadata.description,
		entryStepId: agency.config.entryStepId,
		steps: steps.sort((left, right) => left.id.localeCompare(right.id)),
	};
}

function parseYamlDocument(
	source: string,
	label: string,
): Record<string, unknown> {
	const document = parseDocument(source, { prettyErrors: true, strict: true });
	if (document.errors.length)
		throw new Error(
			`${label}: ${document.errors.map((error) => error.message).join("; ")}`,
		);
	const value = document.toJS({ maxAliasCount: 0 });
	if (!value || typeof value !== "object" || Array.isArray(value))
		throw new Error(`${label} must be an object`);
	return value as Record<string, unknown>;
}

function readYaml(
	files: HarnessFileMap,
	path: string,
): Record<string, unknown> {
	const body = files.get(path);
	if (!body) throw new Error(`Harness bundle resource is missing: ${path}`);
	return parseYamlDocument(body.toString("utf8"), path);
}

function agencyDocument(
	files: HarnessFileMap,
	agencyId: string,
): Record<string, unknown> {
	const manifest = readYaml(files, "manifest.yaml");
	const agencies =
		(
			manifest.resources as
				| { agency?: Array<{ id: string; path: string }> }
				| undefined
		)?.agency ?? [];
	const match = agencies.find((entry) => {
		const document = readYaml(files, entry.path);
		return document.ref === agencyId;
	});
	if (!match)
		throw new Error(
			`Harness bundle does not contain agency target: ${agencyId}`,
		);
	return readYaml(files, match.path);
}

function agentDocuments(
	files: HarnessFileMap,
): Map<string, Record<string, unknown>> {
	const manifest = readYaml(files, "manifest.yaml");
	const agents =
		(
			manifest.resources as
				| { agent?: Array<{ id: string; path: string }> }
				| undefined
		)?.agent ?? [];
	const byRef = new Map<string, Record<string, unknown>>();
	for (const entry of agents) {
		const document = readYaml(files, entry.path);
		if (typeof document.ref === "string") byRef.set(document.ref, document);
	}
	return byRef;
}

function resolveAgentRuntime(
	files: HarnessFileMap,
	agentId: string,
): CloudRuntimeSnapshot {
	const agent = agentDocuments(files).get(agentId);
	if (!agent)
		throw new Error(`Harness bundle does not contain agent target: ${agentId}`);
	const systemPrompt =
		typeof agent.systemPrompt === "string"
			? agent.systemPrompt
			: typeof agent.description === "string"
				? agent.description
				: undefined;
	if (!systemPrompt?.trim())
		throw new Error("Harness bundle agent is missing a portable system prompt");
	const prompt = systemPrompt.trim();
	return {
		kind: "agent",
		systemPrompt: prompt,
		steps: [{ id: agentId, prompt, agentRef: agentId }],
	};
}

function resolveAgencyRuntime(
	files: HarnessFileMap,
	agencyId: string,
): CloudRuntimeSnapshot {
	const agency = agencyDocument(files, agencyId);
	const agents = agentDocuments(files);
	const systemPrompt =
		typeof agency.description === "string"
			? agency.description
			: typeof agency.name === "string"
				? agency.name
				: undefined;
	if (!systemPrompt?.trim())
		throw new Error("Harness bundle agency is missing a portable description");
	const rawSteps = Array.isArray(agency.steps) ? agency.steps : [];
	if (!rawSteps.length)
		throw new Error("Harness bundle agency does not contain steps");
	for (const raw of rawSteps) {
		const step = raw as Record<string, unknown>;
		if (typeof step.subAgencyRef === "string" && step.subAgencyRef.trim()) {
			throw new Error(
				"Harness bundle agency contains unsupported sub-agency steps for cloud runtime",
			);
		}
		if (typeof step.parentRef === "string" && step.parentRef.trim()) {
			throw new Error(
				"Harness bundle agency contains unsupported parallel steps for cloud runtime",
			);
		}
	}
	const entryStepRef =
		typeof agency.entryStepRef === "string" ? agency.entryStepRef : null;
	if (!entryStepRef)
		throw new Error("Harness bundle agency is missing entryStepRef");
	const steps: CloudRuntimeStep[] = rawSteps.map((raw) => {
		const step = raw as Record<string, unknown>;
		const ref = typeof step.ref === "string" ? step.ref : undefined;
		if (!ref) throw new Error("Harness bundle agency step is missing ref");
		const agentRef =
			typeof step.agentRef === "string" ? step.agentRef : undefined;
		const agent = agentRef ? agents.get(agentRef) : undefined;
		const prompt =
			typeof step.description === "string" && step.description.trim()
				? step.description.trim()
				: typeof agent?.systemPrompt === "string" && agent.systemPrompt.trim()
					? agent.systemPrompt.trim()
					: typeof step.name === "string"
						? step.name
						: undefined;
		if (!prompt)
			throw new Error(`Harness bundle agency step is missing prompt: ${ref}`);
		const allowedNextStepRefs = Array.isArray(step.allowedNextStepRefs)
			? step.allowedNextStepRefs.filter(
					(item): item is string => typeof item === "string",
				)
			: [];
		const stepKind = normalizeStepKind(step.stepKind);
		const maxRetries =
			typeof step.maxRetries === "number" && Number.isFinite(step.maxRetries)
				? Math.max(1, step.maxRetries + 1)
				: 1;
		const numberOfReexecutions =
			typeof step.numberOfReexecutions === "number" &&
			Number.isFinite(step.numberOfReexecutions)
				? Math.max(1, step.numberOfReexecutions)
				: 1;
		const agentSystemPrompt =
			typeof agent?.systemPrompt === "string" && agent.systemPrompt.trim()
				? agent.systemPrompt.trim()
				: undefined;
		const allowedToolRefs = readStringArray(agent?.toolPermissionRefs);
		const modelRequirement = resolveAgentModelRequirement(agent);
		return {
			id: ref,
			prompt,
			agentRef,
			agentSystemPrompt,
			allowedToolRefs,
			modelRequirement,
			allowedNextStepIds: [...allowedNextStepRefs].sort(),
			stepKind,
			maxAttempts: maxRetries,
			numberOfReexecutions,
		};
	});
	const byId = new Map(steps.map((step) => [step.id, step]));
	if (!byId.has(entryStepRef))
		throw new Error(
			`Harness bundle agency entry step not found: ${entryStepRef}`,
		);
	return {
		kind: "agency",
		systemPrompt: systemPrompt.trim(),
		entryStepId: entryStepRef,
		steps: [...steps].sort((left, right) => left.id.localeCompare(right.id)),
	};
}

function normalizeStepKind(value: unknown): CloudRuntimeStep["stepKind"] {
	if (
		value === "final" ||
		value === "fail" ||
		value === "quality_gate" ||
		value === "normal"
	)
		return value;
	if (value === undefined || value === null || value === "standard")
		return "normal";
	throw new Error(
		`Harness bundle step kind is not supported: ${String(value)}`,
	);
}

function readStringArray(value: unknown): string[] | undefined {
	if (!Array.isArray(value)) return undefined;
	const items = value.filter(
		(item): item is string =>
			typeof item === "string" && item.trim().length > 0,
	);
	return items.length ? [...new Set(items)].sort() : undefined;
}

function resolveAgentModelRequirement(
	agent: Record<string, unknown> | undefined,
): string | undefined {
	if (!agent) return undefined;
	const sequence = Array.isArray(agent.executionSequence)
		? agent.executionSequence
		: [];
	for (const entry of sequence) {
		if (!entry || typeof entry !== "object") continue;
		const record = entry as Record<string, unknown>;
		if (
			record.type === "model" &&
			typeof record.name === "string" &&
			record.name.trim()
		)
			return record.name.trim();
		if (typeof record.modelRef === "string" && record.modelRef.trim())
			return record.modelRef.trim();
	}
	if (typeof agent.modelRef === "string" && agent.modelRef.trim())
		return agent.modelRef.trim();
	return undefined;
}
