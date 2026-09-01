import { createHash, randomUUID } from "node:crypto";
import { BadRequestException, Injectable } from "@nestjs/common";
import { loadJsZip } from "@/server/shared/helpers/jszip-runtime.helper";
import { canonicalToolArtifactValue } from "@/server/shared/schemas/custom-tool.schema";
import type { MarketplacePackageSubmissionEntity } from "../entities/marketplace.entities";

@Injectable()
export class MarketplaceGitPublicationService {
	private readonly repository =
		process.env.LILKA_MARKETPLACE_GITHUB_REPOSITORY ??
		"Lilka-Tech/lilka-marketplace";
	private readonly token = process.env.LILKA_MARKETPLACE_GITHUB_APP_TOKEN;

	async createProposal(
		submission: MarketplacePackageSubmissionEntity,
		archive: Uint8Array,
	): Promise<string> {
		if (!this.token)
			throw new BadRequestException(
				"Marketplace GitHub App token is not configured",
			);
		if (
			submission.artifactType !== "tool" &&
			submission.artifactType !== "toolPack"
		)
			throw new BadRequestException(
				"Git tool publication requires a tool artifact",
			);
		const slug = submission.artifactRef
			.replace(/[^a-zA-Z0-9._-]/g, "-")
			.toLowerCase();
		const directory =
			submission.artifactType === "tool"
				? `packages/free/tools/${slug}`
				: `packages/free/tool-packs/${slug}`;
		const JSZip = await loadJsZip();
		const zip = await JSZip.loadAsync(archive, { checkCRC32: true });
		const files = Object.values(zip.files).filter((entry) => !entry.dir);
		const packageEntry = files.find(
			(entry) =>
				entry.name === "package.json" ||
				entry.name === "tool.json" ||
				entry.name === "tool-pack.json",
		);
		if (!packageEntry)
			throw new BadRequestException(
				"Public Marketplace archives must include package.json, tool.json or tool-pack.json at their root",
			);
		const manifest = JSON.parse(await packageEntry.async("text")) as Record<
			string,
			unknown
		>;
		const publicManifest = (
			manifest.artifact && typeof manifest.artifact === "object"
				? manifest.artifact
				: manifest
		) as Record<string, unknown>;
		const packageJson = {
			...publicManifest,
			type: submission.artifactType,
			version: submission.version,
		};
		const packageBytes = Buffer.from(
			`${JSON.stringify(packageJson, null, 2)}\n`,
		);
		const packageDigest = createHash("sha256")
			.update(JSON.stringify(canonicalToolArtifactValue(packageJson)))
			.digest("hex");
		const base = await this.github<{ object: { sha: string } }>(
			"GET",
			`/git/ref/heads/main`,
		);
		const branch = `submission/${slug}-${submission.version.replace(/[^a-zA-Z0-9._-]/g, "-")}-${randomUUID().slice(0, 8)}`;
		await this.github("POST", "/git/refs", {
			ref: `refs/heads/${branch}`,
			sha: base.object.sha,
		});
		for (const entry of files) {
			const path = entry.name.replaceAll("\\", "/");
			if (
				path.startsWith("/") ||
				path.startsWith("../") ||
				path.includes("/../")
			)
				throw new BadRequestException(`Unsafe archive path: ${entry.name}`);
			if (entry === packageEntry) continue;
			await this.putContent(
				`${directory}/${path}`,
				await entry.async("base64"),
				branch,
				`feat(marketplace): add ${submission.artifactRef} ${submission.version}`,
			);
		}
		await this.putContent(
			`${directory}/package.json`,
			packageBytes.toString("base64"),
			branch,
			`feat(marketplace): add ${submission.artifactRef} ${submission.version}`,
		);
		const catalog = await this.getJson<{
			schemaVersion: 1;
			entries: Record<string, unknown>[];
		}>("catalog/tools.json", "main");
		catalog.value.entries = catalog.value.entries.filter(
			(entry) =>
				`${entry.id}@${entry.version}` !== `${slug}@${submission.version}`,
		);
		catalog.value.entries.push({
			id: slug,
			name: String(publicManifest.name ?? submission.artifactRef),
			description: String(publicManifest.description ?? ""),
			type: submission.artifactType,
			repository: this.repository,
			path: directory,
			commit: base.object.sha,
			digest: `sha256:${packageDigest}`,
			version: submission.version,
			downloads: 0,
			tags: Array.isArray(publicManifest.tags) ? publicManifest.tags : [],
			publishedAt: new Date().toISOString(),
		});
		await this.putContent(
			"catalog/tools.json",
			Buffer.from(`${JSON.stringify(catalog.value, null, 2)}\n`).toString(
				"base64",
			),
			branch,
			`feat(catalog): propose ${submission.artifactRef}`,
			catalog.sha,
		);
		// biome-ignore lint/style/useNamingConvention: GitHub REST response field.
		const pr = await this.github<{ html_url: string }>("POST", "/pulls", {
			title: `feat(marketplace): publish ${submission.artifactRef}@${submission.version}`,
			head: branch,
			base: "main",
			body: `Automated free ${submission.artifactType} submission.\n\nDigest: ${submission.declaredDigest}\nSubmission: ${submission.id}`,
		});
		return pr.html_url;
	}

	async verifyMergedPublication(
		submission: MarketplacePackageSubmissionEntity,
		commitSha: string,
	): Promise<void> {
		if (!this.token)
			throw new BadRequestException(
				"Marketplace GitHub App token is not configured",
			);
		const comparison = await this.github<{ status: string }>(
			"GET",
			`/compare/${commitSha}...main`,
		);
		if (!["ahead", "identical"].includes(comparison.status))
			throw new BadRequestException(
				"Publication commit is not reachable from marketplace main",
			);
		const slug = submission.artifactRef
			.replace(/[^a-zA-Z0-9._-]/g, "-")
			.toLowerCase();
		const directory =
			submission.artifactType === "tool"
				? `packages/free/tools/${slug}`
				: `packages/free/tool-packs/${slug}`;
		await this.github("GET", `/contents/${directory}?ref=${commitSha}`);
	}

	private async getJson<T>(
		path: string,
		ref: string,
	): Promise<{ value: T; sha: string }> {
		const response = await this.github<{ content: string; sha: string }>(
			"GET",
			`/contents/${path}?ref=${encodeURIComponent(ref)}`,
		);
		return {
			value: JSON.parse(
				Buffer.from(response.content.replace(/\s/g, ""), "base64").toString(
					"utf8",
				),
			) as T,
			sha: response.sha,
		};
	}

	private putContent(
		path: string,
		content: string,
		branch: string,
		message: string,
		sha?: string,
	) {
		return this.github(
			"PUT",
			`/contents/${path.split("/").map(encodeURIComponent).join("/")}`,
			{ message, content, branch, ...(sha ? { sha } : {}) },
		);
	}

	private async github<T = unknown>(
		method: string,
		path: string,
		body?: unknown,
	): Promise<T> {
		const response = await fetch(
			`https://api.github.com/repos/${this.repository}${path}`,
			{
				method,
				headers: {
					authorization: `Bearer ${this.token}`,
					accept: "application/vnd.github+json",
					"x-github-api-version": "2022-11-28",
				},
				body: body === undefined ? undefined : JSON.stringify(body),
			},
		);
		if (!response.ok)
			throw new Error(
				`GitHub publication failed: ${response.status} ${(await response.text()).slice(0, 500)}`,
			);
		return (response.status === 204 ? undefined : await response.json()) as T;
	}
}
