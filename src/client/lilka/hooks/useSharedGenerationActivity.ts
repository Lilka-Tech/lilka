import { useEffect, useMemo, useRef, useState } from "react";
import { trpcClient } from "@/client/lilka/service";
import { SharedGenerationActivityManager } from "./shared-generation-activity.manager";
const EMPTY: ReadonlySet<string> = new Set();
export const sharedGenerationActivity = new SharedGenerationActivityManager(
	async (ids, signal) => {
		const result =
			await trpcClient.messageRouter.queryActiveConversationGenerations.query(
				{ conversationIds: ids },
				{ signal },
			);
		return result.conversationIds.map(String);
	},
);
export function useSharedGenerationActivity(
	ids: string[],
	enabled: boolean,
): ReadonlySet<string> {
	const [snapshot, setSnapshot] = useState<{
		key: string;
		ids: ReadonlySet<string>;
	}>({ key: "", ids: EMPTY });
	const snapshotRef = useRef(snapshot);
	snapshotRef.current = snapshot;
	const key = useMemo(
		() => [...new Set(ids.filter(Boolean))].sort().join(","),
		[ids],
	);
	useEffect(() => {
		if (!enabled || !key) return;
		return sharedGenerationActivity.subscribe(
			key.split(","),
			(value) =>
				setSnapshot((previous) =>
					previous.key === key &&
					previous.ids.size === value.size &&
					[...value].every((id) => previous.ids.has(id))
						? previous
						: { key, ids: value },
				),
			snapshotRef.current.ids,
		);
	}, [key, enabled]);
	return useMemo(() => {
		if (snapshot.key === key) return snapshot.ids;
		const selected = new Set(key ? key.split(",") : []);
		return new Set([...snapshot.ids].filter((id) => selected.has(id)));
	}, [snapshot, key]);
}
