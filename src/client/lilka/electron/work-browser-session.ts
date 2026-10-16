import type { Session, WebContents } from "electron";
import { isWorkBrowserPartition } from "../features/projects/views/browser/workBrowserPartition";

// Electron Session has no public `partition` property. Remember the trusted
// attachment parameters by Session identity before the guest is created.
const partitions = new WeakMap<Session, string>();

export function rememberWorkBrowserSession(
	session: Session,
	partition: string,
): void {
	if (isWorkBrowserPartition(partition)) partitions.set(session, partition);
}

export function workBrowserContentsPartition(
	contents: Pick<WebContents, "session">,
): string {
	return partitions.get(contents.session) ?? "";
}
