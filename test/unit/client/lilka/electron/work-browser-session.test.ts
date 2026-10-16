import { describe, expect, it } from "bun:test";
import type { Session, WebContents } from "electron";
import {
	rememberWorkBrowserSession,
	workBrowserContentsPartition,
} from "@/client/lilka/electron/work-browser-session";

describe("work browser session identity", () => {
	it("remembers attachment parameters without relying on a Session.partition property", () => {
		const session = {} as Session;
		rememberWorkBrowserSession(
			session,
			"persist:lilka-project-browser:project-a",
		);
		expect(workBrowserContentsPartition({ session })).toBe(
			"persist:lilka-project-browser:project-a",
		);
	});

	it("rejects another session even when it advertises the same partition string", () => {
		const session = {} as Session;
		rememberWorkBrowserSession(
			session,
			"persist:lilka-project-browser:project-a",
		);
		const other = {
			partition: "persist:lilka-project-browser:project-a",
		} as unknown as Session;
		expect(workBrowserContentsPartition({ session: other })).toBe("");
	});

	it("ignores unrelated profiles and supports legacy work browser profiles", () => {
		const session = {} as Session;
		rememberWorkBrowserSession(session, "persist:acp-login");
		expect(
			workBrowserContentsPartition({ session } as Pick<WebContents, "session">),
		).toBe("");
		rememberWorkBrowserSession(session, "persist:lilka-browser-project-a");
		expect(workBrowserContentsPartition({ session })).toBe(
			"persist:lilka-browser-project-a",
		);
	});
});
