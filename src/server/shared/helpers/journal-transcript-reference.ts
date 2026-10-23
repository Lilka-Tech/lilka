import type { JournalTranscriptReferencePart } from "../types/message-generation.type";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isJournalTranscriptReferencePart(
	value: unknown,
): value is JournalTranscriptReferencePart {
	if (!value || typeof value !== "object" || Array.isArray(value)) return false;
	const part = value as Record<string, unknown>;
	return (
		part.type === "journal-transcript-reference" &&
		part.version === 1 &&
		typeof part.executionId === "string" &&
		uuid.test(part.executionId) &&
		Number.isSafeInteger(part.throughSequence) &&
		Number(part.throughSequence) >= 0 &&
		["conversation", "task", "inline-child"].includes(String(part.ownerKind)) &&
		(part.ownerKind !== "task" ||
			(typeof part.taskInputMessageId === "string" &&
				uuid.test(part.taskInputMessageId))) &&
		Object.keys(part).every((key) =>
			[
				"type",
				"version",
				"executionId",
				"throughSequence",
				"ownerKind",
				...(part.ownerKind === "task" ? ["taskInputMessageId"] : []),
			].includes(key),
		)
	);
}
/** Never interpret malformed/mixed references as an empty legacy transcript. */
export function journalTranscriptReferenceFromParts(
	parts: unknown,
): JournalTranscriptReferencePart | undefined {
	if (!Array.isArray(parts)) return undefined;
	const candidate = parts.find(
		(part) =>
			part &&
			typeof part === "object" &&
			part.type === "journal-transcript-reference",
	);
	if (!candidate) return undefined;
	if (parts.length !== 1 || !isJournalTranscriptReferencePart(candidate))
		throw new Error("JOURNAL_TRANSCRIPT_REFERENCE_INVALID");
	return candidate;
}
