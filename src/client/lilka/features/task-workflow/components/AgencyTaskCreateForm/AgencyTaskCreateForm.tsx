import {
	type CSSProperties,
	type ReactNode,
	type RefObject,
	useCallback,
	useEffect,
	useId,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import { Button } from "@/client/lilka/components/atoms/Button";
import { Icon } from "@/client/lilka/components/atoms/Icon";
import {
	type AttachmentItem,
	AttachmentPicker,
} from "@/client/lilka/components/molecules/AttachmentPicker";
import { FileAttachmentChip } from "@/client/lilka/components/molecules/FileAttachmentChip";
import { inputStyle } from "@/client/lilka/components/molecules/inputStyle";
import { StatusChip } from "@/client/lilka/components/molecules/StatusChip";
import {
	type TaskLike,
	taskLabel,
	toShortId,
	upsertTaskCache,
} from "@/client/lilka/features/console/views/AgenciesView/execution-helpers";
import { useOptionalAgencyKanban } from "@/client/lilka/hooks/AgencyKanbanContext";
import { useAgencyKanban } from "@/client/lilka/hooks/useAgencyKanban";
import { trpc } from "@/client/lilka/service";
import { estimateCost } from "@/client/lilka/utils/cost";
import { TaskType } from "@/server/shared/enums/workflows/task-type.enum";

type StartMode = "auto" | "manual" | "dependency";

export interface AgencyTaskCreateFormProps {
	agencyId: string;
	projectId?: string | null;
	/** Kept temporarily for callers migrating from task-owned worktrees. */
	repositoryPath?: string | null;
	disabled?: boolean;
	compact?: boolean;
	/** Minimal inline UI for agencies monitor pane — hides preview/metrics and collapses advanced options. */
	chatDock?: boolean;
	/** Alias of `chatDock` for project agencies surfaces. */
	inline?: boolean;
	/** Stacked composer used at the bottom of the Broker agency sidebar. */
	sidebarDock?: boolean;
	textareaRef?: RefObject<HTMLTextAreaElement | null>;
	onLaunchAnimation?: (text: string) => void;
	onCreated?: (
		task: TaskLike,
		options?: { stayOnForm?: boolean; openNewConversation?: boolean },
	) => void;
	onError?: (message: string) => void;
}

const shellStyle: CSSProperties = {
	border: "1px solid var(--lk-border)",
	borderRadius: 8,
	background: "var(--lk-panel)",
	boxShadow: "var(--lk-sh-1)",
	display: "flex",
	flexDirection: "column",
	gap: 12,
};

const fieldGridStyle: CSSProperties = {
	display: "grid",
	gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))",
	gap: 10,
};

const labelTextStyle: CSSProperties = {
	fontSize: 10.5,
	color: "var(--lk-fg-3)",
	fontWeight: 700,
	textTransform: "uppercase",
	lineHeight: 1.35,
};

const helpTextStyle: CSSProperties = {
	fontSize: 11.5,
	lineHeight: 1.45,
	color: "var(--lk-fg-3)",
	overflowWrap: "anywhere",
};

const modeButtonStyle: CSSProperties = {
	flex: 1,
	minWidth: "min(100%, 96px)",
	minHeight: 44,
	padding: "7px 10px",
	border: "1px solid var(--lk-border)",
	borderRadius: 8,
	background: "var(--lk-bg)",
	color: "var(--lk-fg-3)",
	cursor: "pointer",
	fontSize: 12,
	fontWeight: 650,
	fontFamily: "var(--lk-ff)",
	lineHeight: 1.25,
	textAlign: "center",
	overflowWrap: "anywhere",
};

export function AgencyTaskCreateForm({ ...props }: AgencyTaskCreateFormProps) {
	const sharedKanban = useOptionalAgencyKanban();
	if (sharedKanban)
		return <AgencyTaskCreateFormContent {...props} kanban={sharedKanban} />;
	return <StandaloneAgencyTaskCreateForm {...props} />;
}

function StandaloneAgencyTaskCreateForm(props: AgencyTaskCreateFormProps) {
	const kanban = useAgencyKanban(props.agencyId, {
		subscribeToVisibleTasks: false,
	});
	return <AgencyTaskCreateFormContent {...props} kanban={kanban} />;
}

function AgencyTaskCreateFormContent({
	agencyId,
	projectId,
	repositoryPath: _repositoryPath,
	disabled = false,
	compact = false,
	chatDock = false,
	inline = false,
	sidebarDock = false,
	textareaRef,
	onLaunchAnimation,
	onCreated,
	onError,
	kanban,
}: AgencyTaskCreateFormProps & { kanban: ReturnType<typeof useAgencyKanban> }) {
	const isInlineDock = chatDock || inline || sidebarDock;
	const formId = useId();
	const utils = trpc.useUtils();
	const {
		agencyName,
		currentVersionLabel,
		tasks,
		steps,
		running,
		done,
		errored,
		refetch,
	} = kanban;
	const [input, setInput] = useState("");
	const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
	const [startMode, setStartMode] = useState<StartMode>("manual");
	const [dependsOnTaskId, setDependsOnTaskId] = useState("");
	const [targetStepId, setTargetStepId] = useState("");
	const [startStepId, setStartStepId] = useState("");
	const [localError, setLocalError] = useState<string | null>(null);
	const [configurationOpen, setConfigurationOpen] = useState(false);
	const [configurationStyle, setConfigurationStyle] =
		useState<CSSProperties | null>(null);
	const worktrees = trpc.worktreeRouter.listProjectWorktrees.useQuery(
		{ projectId: projectId ?? "00000000-0000-0000-0000-000000000000" },
		{ enabled: Boolean(projectId), staleTime: 5_000 },
	).data;
	const [workspacePaths, setWorkspacePaths] = useState<Record<string, string>>(
		{},
	);
	const composerRef = useRef<HTMLDivElement | null>(null);
	const configurationTriggerRef = useRef<HTMLButtonElement | null>(null);

	useEffect(() => {
		if (!worktrees?.repositories.length) return;
		setWorkspacePaths((current) =>
			Object.fromEntries(
				worktrees.repositories.map((repository) => [
					repository.repositoryPath,
					current[repository.repositoryPath] ??
						worktrees.selection?.members.find(
							(member) => member.repositoryPath === repository.repositoryPath,
						)?.worktreePath ??
						repository.worktrees.find((entry) => entry.isMain)?.worktreePath ??
						repository.worktrees[0]?.worktreePath ??
						"",
				]),
			),
		);
	}, [worktrees]);

	const updateConfigurationPosition = useCallback(() => {
		const composer = composerRef.current;
		if (!composer) return;
		const rect = composer.getBoundingClientRect();
		const edge = 10;
		const gap = 8;
		const width = Math.min(380, window.innerWidth - edge * 2);
		const maxHeight = Math.max(
			260,
			Math.min(520, window.innerHeight - edge * 2),
		);
		const fitsRight = rect.right + gap + width <= window.innerWidth - edge;
		const left = fitsRight
			? rect.right + gap
			: Math.max(edge, rect.left - gap - width);
		const top = Math.min(
			Math.max(edge, rect.top),
			Math.max(edge, window.innerHeight - maxHeight - edge),
		);
		setConfigurationStyle({
			position: "fixed",
			left,
			top,
			width,
			maxHeight,
			zIndex: 140,
		});
	}, []);

	useLayoutEffect(() => {
		if (!configurationOpen || !sidebarDock) {
			setConfigurationStyle(null);
			return;
		}
		updateConfigurationPosition();
		window.addEventListener("resize", updateConfigurationPosition);
		window.addEventListener("scroll", updateConfigurationPosition, true);
		return () => {
			window.removeEventListener("resize", updateConfigurationPosition);
			window.removeEventListener("scroll", updateConfigurationPosition, true);
		};
	}, [configurationOpen, sidebarDock, updateConfigurationPosition]);

	const createTask = trpc.taskRouter.createTask.useMutation({
		onSuccess: (task, variables) => {
			if (task) {
				const nextTask = task as unknown as TaskLike;
				upsertTaskCache(utils, agencyId, nextTask);
				onCreated?.(nextTask, {
					stayOnForm: (variables as Record<string, unknown>).stayOnForm as
						| boolean
						| undefined,
					openNewConversation: (variables as Record<string, unknown>)
						.openNewConversation as boolean | undefined,
				});
			}
			setInput("");
			setAttachments([]);
			setStartMode("manual");
			setDependsOnTaskId("");
			setTargetStepId("");
			setStartStepId("");
			setLocalError(null);
			void refetch();
		},
		onError: (err) => {
			const message = err.message ?? "Erro ao criar tarefa";
			setLocalError(message);
			onError?.(message);
		},
	});

	const dependencyOptions = useMemo(() => tasks.slice(0, 20), [tasks]);
	const selectedDependency =
		dependencyOptions.find((task) => task.id === dependsOnTaskId) ?? null;
	const selectedTargetStep =
		steps.find((step) => step.id === targetStepId) ?? null;
	const selectedInitialStep =
		steps.find((step) => step.id === startStepId) ?? null;
	const canCreate =
		!disabled &&
		!createTask.isPending &&
		(startMode !== "dependency" || Boolean(dependsOnTaskId));
	const hasDraft = Boolean(
		input.trim() ||
			attachments.length > 0 ||
			dependsOnTaskId ||
			targetStepId ||
			startStepId ||
			startMode !== "manual",
	);
	const controlsDisabled = disabled || createTask.isPending;
	const inputHelpId = `${formId}-input-help`;
	const errorId = `${formId}-error`;
	const dependencyHelpId = `${formId}-dependency-help`;
	const targetStepHelpId = `${formId}-target-step-help`;
	const initialStepHelpId = `${formId}-initial-step-help`;

	const submit = async (
		autoStart: boolean,
		options: { stayOnForm?: boolean; openNewConversation?: boolean } = {},
	) => {
		if (!canCreate) return;
		setLocalError(null);
		if (isInlineDock && autoStart && onLaunchAnimation) {
			onLaunchAnimation(input);
		}
		const selectedWorkspaceMembers =
			worktrees?.repositories
				.map((repository) =>
					repository.worktrees.find(
						(entry) =>
							entry.worktreePath === workspacePaths[repository.repositoryPath],
					),
				)
				.filter(Boolean) ?? [];
		const workspaceSelection = selectedWorkspaceMembers.length
			? { version: 1 as const, members: selectedWorkspaceMembers }
			: undefined;
		const newWorktreeBaseBranches = worktrees?.repositories.reduce<
			Record<string, string>
		>((result, repository) => {
			const value = workspacePaths[repository.repositoryPath] ?? "";
			if (value.startsWith("__new__:"))
				result[repository.repositoryPath] = value.slice("__new__:".length);
			return result;
		}, {});
		createTask.mutate({
			type: TaskType.AGENCY,
			agencyId,
			projectId: projectId || undefined,
			input: input.trim() || undefined,
			attachments: attachments.map((a) => ({
				path:
					a.path || (a.file as { path?: string } | undefined)?.path || a.name,
				mimeType: a.mimeType,
			})),
			autoStart,
			dependsOnTaskId: startMode === "dependency" ? dependsOnTaskId : undefined,
			targetStepId:
				startMode === "dependency" && targetStepId ? targetStepId : undefined,
			startStepId: startStepId || undefined,
			workspaceSelection,
			newWorktreeBaseBranches:
				newWorktreeBaseBranches && Object.keys(newWorktreeBaseBranches).length
					? newWorktreeBaseBranches
					: undefined,
			...options,
		} as Parameters<typeof createTask.mutate>[0] & {
			stayOnForm?: boolean;
			openNewConversation?: boolean;
		});
	};

	const reset = () => {
		setInput("");
		setAttachments([]);
		setStartMode("manual");
		setDependsOnTaskId("");
		setTargetStepId("");
		setStartStepId("");
		setLocalError(null);
	};

	const isDock = isInlineDock || compact;
	const showHeaderMetrics = !isDock;
	const showPreviewCard = !isDock;
	const showCostEstimate = !isDock;

	return (
		<div
			ref={composerRef}
			style={{
				...shellStyle,
				minWidth: 0,
				padding: isInlineDock ? 0 : 14,
				border: isInlineDock ? "none" : shellStyle.border,
				background: isInlineDock ? "transparent" : shellStyle.background,
				boxShadow: isInlineDock ? "none" : shellStyle.boxShadow,
				opacity: disabled ? 0.65 : 1,
			}}
			aria-busy={createTask.isPending}
		>
			{!isInlineDock && (
				<div style={{ display: "flex", alignItems: "center", gap: 8 }}>
					<div style={{ minWidth: 0, flex: 1 }}>
						<div
							style={{
								fontSize: 12.5,
								fontWeight: 750,
								color: "var(--lk-fg)",
								overflow: "hidden",
								textOverflow: "ellipsis",
								whiteSpace: "nowrap",
							}}
						>
							{agencyName || "Agência"}
						</div>
						<div
							style={{
								fontSize: 10.5,
								color: "var(--lk-fg-3)",
								overflow: "hidden",
								textOverflow: "ellipsis",
								whiteSpace: "nowrap",
							}}
						>
							Fluxo · {currentVersionLabel}
						</div>
					</div>
					{showHeaderMetrics && (
						<>
							<Metric label="Exec." value={running} />
							<Metric label="Feitas" value={done} />
							<Metric label="Erro" value={errored} />
						</>
					)}
				</div>
			)}

			{worktrees?.repositories.length ? (
				<div
					style={{
						display: "grid",
						gap: 5,
						padding: "8px 10px",
						border: "1px solid var(--lk-border)",
						borderRadius: 7,
						background: "var(--lk-bg-2)",
					}}
				>
					<strong style={{ fontSize: 11, color: "var(--lk-fg)" }}>
						Onde executar esta task
					</strong>
					<span style={{ fontSize: 10, color: "var(--lk-fg-3)" }}>
						Use um checkout existente ou crie uma worktree isolada com branch
						própria.
					</span>
					{worktrees.repositories.map((repository) => (
						<label
							key={repository.repositoryPath}
							style={{
								display: "grid",
								gridTemplateColumns: "minmax(70px, 1fr) minmax(150px, 2fr)",
								alignItems: "center",
								gap: 6,
								fontSize: 11,
								color: "var(--lk-fg-3)",
							}}
						>
							<span>{repository.repositoryRelativePath}:</span>
							<select
								value={workspacePaths[repository.repositoryPath] ?? ""}
								disabled={controlsDisabled}
								onChange={(event) =>
									setWorkspacePaths((current) => ({
										...current,
										[repository.repositoryPath]: event.target.value,
									}))
								}
								aria-label={`Workspace da task em ${repository.repositoryRelativePath}`}
								style={{ color: "var(--lk-fg)", fontSize: 11 }}
							>
								{repository.worktrees.map((worktree) => (
									<option
										key={worktree.worktreePath}
										value={worktree.worktreePath}
									>
										{worktree.branch || "detached"}
										{worktree.isMain ? " · principal" : ""}
										{worktree.assignedTo.length
											? ` · em uso por ${worktree.assignedTo.length}`
											: ""}
									</option>
								))}
								{[
									...new Set(
										repository.worktrees
											.map((worktree) => worktree.branch)
											.filter(Boolean),
									),
								].map((branch) => (
									<option key={`new:${branch}`} value={`__new__:${branch}`}>
										Nova worktree + branch · base {branch}
									</option>
								))}
							</select>
						</label>
					))}
				</div>
			) : null}

			<label
				style={{
					display: "flex",
					flexDirection: isInlineDock && !sidebarDock ? "row" : "column",
					gap: sidebarDock ? 8 : isInlineDock ? 10 : 6,
					alignItems: isInlineDock ? "stretch" : undefined,
				}}
			>
				{!isInlineDock && <span style={labelTextStyle}>Entrada principal</span>}
				<textarea
					ref={textareaRef}
					value={input}
					onChange={(event) => setInput(event.target.value)}
					placeholder={
						isInlineDock
							? "Descreva a task para a agência…"
							: "Contexto, comando ou dados para a tarefa"
					}
					disabled={controlsDisabled}
					aria-describedby={
						localError ? `${inputHelpId} ${errorId}` : inputHelpId
					}
					style={{
						...inputStyle,
						flex: isInlineDock && !sidebarDock ? 1 : undefined,
						height: "auto",
						minHeight: sidebarDock
							? 132
							: isInlineDock
								? 44
								: compact
									? 88
									: 112,
						padding: "9px 10px",
						lineHeight: 1.45,
						resize: isInlineDock ? "none" : "vertical",
					}}
				/>
				{isInlineDock && !sidebarDock && (
					<Button
						variant="primary"
						size="sm"
						disabled={!canCreate}
						onClick={() => submit(true)}
						aria-describedby={localError ? errorId : undefined}
						style={{ alignSelf: "stretch", minWidth: 132 }}
					>
						<Icon name="Play" size="sm" />{" "}
						{createTask.isPending ? "Executando..." : "Executar task"}
					</Button>
				)}
				{!isInlineDock && (
					<span id={inputHelpId} style={helpTextStyle}>
						Pode ficar vazio; nesse caso a tarefa começa com o contexto da
						agência e da coluna selecionada.
					</span>
				)}
				{!isInlineDock && attachments.length > 0 && (
					<div
						style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 4 }}
					>
						{attachments.map((a) => (
							<FileAttachmentChip
								key={a.id}
								name={a.name}
								extension={a.extension}
								onRemove={() =>
									setAttachments((atts) => atts.filter((x) => x.id !== a.id))
								}
							/>
						))}
					</div>
				)}
				{!isInlineDock && (
					<div style={{ marginTop: 4 }}>
						<AttachmentPicker
							filesOnly
							disabled={controlsDisabled}
							onAttachmentsSelected={(next) =>
								setAttachments((prev) => [...prev, ...next])
							}
						/>
					</div>
				)}
			</label>

			{sidebarDock ? (
				<>
					<Button
						ref={configurationTriggerRef}
						variant="default"
						size="sm"
						onClick={() => setConfigurationOpen((open) => !open)}
						aria-haspopup="dialog"
						aria-expanded={configurationOpen}
						style={{ width: "100%", justifyContent: "flex-start" }}
					>
						<Icon name="Settings" size="sm" /> Configurar execução e anexos
					</Button>
					{configurationOpen &&
						createPortal(
							<>
								<button
									type="button"
									aria-label="Fechar configurações da task"
									onClick={() => setConfigurationOpen(false)}
									style={{
										position: "fixed",
										inset: 0,
										zIndex: 139,
										border: 0,
										padding: 0,
										background: "transparent",
										cursor: "default",
									}}
								/>
								<div
									role="dialog"
									aria-label="Configurar execução e anexos"
									onKeyDown={(event) => {
										if (event.key === "Escape") {
											event.stopPropagation();
											setConfigurationOpen(false);
											configurationTriggerRef.current?.focus();
										}
									}}
									style={{
										...configurationStyle,
										visibility: configurationStyle ? "visible" : "hidden",
										overflowY: "auto",
										display: "flex",
										flexDirection: "column",
										gap: 12,
										padding: 14,
										background: "var(--lk-panel)",
										border: "1px solid var(--lk-border)",
										borderRadius: 10,
										boxShadow: "var(--lk-sh-pop, var(--lk-sh-3))",
									}}
								>
									<div
										style={{
											fontSize: 13,
											fontWeight: 700,
											color: "var(--lk-fg)",
										}}
									>
										Execução e anexos
									</div>
									{attachments.length > 0 && (
										<div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
											{attachments.map((attachment) => (
												<FileAttachmentChip
													key={attachment.id}
													name={attachment.name}
													extension={attachment.extension}
													onRemove={() =>
														setAttachments((items) =>
															items.filter((item) => item.id !== attachment.id),
														)
													}
												/>
											))}
										</div>
									)}
									<AttachmentPicker
										filesOnly
										disabled={controlsDisabled}
										onAttachmentsSelected={(next) =>
											setAttachments((current) => [...current, ...next])
										}
									/>
									<AdvancedTaskOptions
										formId={formId}
										startMode={startMode}
										setStartMode={setStartMode}
										dependsOnTaskId={dependsOnTaskId}
										setDependsOnTaskId={setDependsOnTaskId}
										targetStepId={targetStepId}
										setTargetStepId={setTargetStepId}
										startStepId={startStepId}
										setStartStepId={setStartStepId}
										controlsDisabled={controlsDisabled}
										dependencyOptions={dependencyOptions}
										steps={steps}
										agencyName={agencyName || "Agência"}
										dependencyHelpId={dependencyHelpId}
										targetStepHelpId={targetStepHelpId}
										initialStepHelpId={initialStepHelpId}
									/>
								</div>
							</>,
							document.body,
						)}
				</>
			) : isInlineDock ? (
				<details
					style={{
						fontSize: 12,
						color: "var(--lk-fg-3)",
						border: "1px solid var(--lk-border)",
						borderRadius: 8,
						background: "var(--lk-bg)",
					}}
				>
					<summary
						style={{
							cursor: "pointer",
							fontWeight: 650,
							color: "var(--lk-fg-2)",
							padding: "9px 11px",
						}}
					>
						Configurar execução e anexos
					</summary>
					<div
						style={{
							display: "flex",
							flexDirection: "column",
							gap: 10,
							padding: "2px 11px 11px",
						}}
					>
						{attachments.length > 0 && (
							<div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
								{attachments.map((a) => (
									<FileAttachmentChip
										key={a.id}
										name={a.name}
										extension={a.extension}
										onRemove={() =>
											setAttachments((atts) =>
												atts.filter((x) => x.id !== a.id),
											)
										}
									/>
								))}
							</div>
						)}
						<AttachmentPicker
							filesOnly
							disabled={controlsDisabled}
							onAttachmentsSelected={(next) =>
								setAttachments((prev) => [...prev, ...next])
							}
						/>
						<AdvancedTaskOptions
							formId={formId}
							startMode={startMode}
							setStartMode={setStartMode}
							dependsOnTaskId={dependsOnTaskId}
							setDependsOnTaskId={setDependsOnTaskId}
							targetStepId={targetStepId}
							setTargetStepId={setTargetStepId}
							startStepId={startStepId}
							setStartStepId={setStartStepId}
							controlsDisabled={controlsDisabled}
							dependencyOptions={dependencyOptions}
							steps={steps}
							agencyName={agencyName || "Agência"}
							dependencyHelpId={dependencyHelpId}
							targetStepHelpId={targetStepHelpId}
							initialStepHelpId={initialStepHelpId}
						/>
					</div>
				</details>
			) : (
				<AdvancedTaskOptions
					formId={formId}
					startMode={startMode}
					setStartMode={setStartMode}
					dependsOnTaskId={dependsOnTaskId}
					setDependsOnTaskId={setDependsOnTaskId}
					targetStepId={targetStepId}
					setTargetStepId={setTargetStepId}
					startStepId={startStepId}
					setStartStepId={setStartStepId}
					controlsDisabled={controlsDisabled}
					dependencyOptions={dependencyOptions}
					steps={steps}
					agencyName={agencyName || "Agência"}
					dependencyHelpId={dependencyHelpId}
					targetStepHelpId={targetStepHelpId}
					initialStepHelpId={initialStepHelpId}
				/>
			)}

			{sidebarDock && (
				<Button
					variant="primary"
					size="sm"
					disabled={!canCreate}
					onClick={() => submit(true)}
					aria-describedby={localError ? errorId : undefined}
					style={{ width: "100%", justifyContent: "center" }}
				>
					<Icon name="Play" size="sm" />{" "}
					{createTask.isPending ? "Executando..." : "Executar task"}
				</Button>
			)}

			{showPreviewCard && (
				<div
					style={{
						border: "1px solid var(--lk-border)",
						borderRadius: 8,
						background: "var(--lk-bg)",
						boxShadow:
							"inset 0 0 0 1px color-mix(in oklab, var(--lk-accent) 18%, transparent)",
						padding: 10,
					}}
				>
					<div style={{ display: "flex", alignItems: "center", gap: 8 }}>
						<Icon
							name={startMode === "dependency" ? "Git" : "Clock"}
							size="sm"
						/>
						<div style={{ flex: 1, minWidth: 0 }}>
							<div
								style={{
									fontSize: 12.5,
									fontWeight: 750,
									color: "var(--lk-fg)",
									overflow: "hidden",
									textOverflow: "ellipsis",
									whiteSpace: "nowrap",
								}}
							>
								{input.trim() || "Tarefa sem entrada explícita"}
							</div>
							<div
								style={{
									marginTop: 4,
									display: "flex",
									alignItems: "center",
									gap: 6,
									flexWrap: "wrap",
									fontSize: 10.5,
									color: "var(--lk-fg-3)",
								}}
							>
								<span>{startModeLabel(startMode)}</span>
								{selectedDependency && (
									<span>depende de {toShortId(selectedDependency.id)}</span>
								)}
								{selectedTargetStep && (
									<span>até {selectedTargetStep.name}</span>
								)}
								{selectedInitialStep && (
									<span>coluna {selectedInitialStep.name}</span>
								)}
							</div>
						</div>
						<span style={{ flexShrink: 0 }}>
							<StatusChip status="queued" />
						</span>
					</div>
				</div>
			)}

			{(localError ||
				(startMode === "dependency" && dependencyOptions.length === 0)) && (
				<div
					id={errorId}
					role="alert"
					style={{
						color: localError ? "var(--lk-err)" : "var(--lk-fg-2)",
						fontSize: 12,
						lineHeight: 1.45,
						overflowWrap: "anywhere",
					}}
				>
					{localError ??
						"Não há tarefas anteriores para aguardar. Crie uma tarefa sem dependência primeiro."}
				</div>
			)}

			{!inline && (
				<div
					style={{
						display: "flex",
						alignItems: "center",
						justifyContent: isInlineDock ? "flex-end" : "space-between",
						gap: 8,
						flexWrap: "wrap",
					}}
				>
					{showCostEstimate && (
						<div
							style={{
								display: "flex",
								alignItems: "center",
								fontSize: 11.5,
								color: "var(--lk-fg-3)",
								background: "var(--lk-bg)",
								padding: "4px 8px",
								borderRadius: 6,
								border: "1px solid var(--lk-border)",
							}}
						>
							<Icon
								name="Dollar"
								size="sm"
								style={{ marginRight: 4, opacity: 0.7 }}
							/>
							Est. Max Cost:{" "}
							<strong
								style={{
									color: "var(--lk-fg)",
									marginLeft: 4,
									fontWeight: 700,
								}}
							>
								{estimateCost(input.length, "gpt-4o")}
							</strong>
						</div>
					)}
					<div
						style={{
							display: "flex",
							justifyContent: "flex-end",
							gap: 8,
							flexWrap: "wrap",
						}}
					>
						{!isInlineDock && (
							<Button
								size="sm"
								disabled={disabled || !hasDraft || createTask.isPending}
								onClick={reset}
							>
								Limpar
							</Button>
						)}
						{!isInlineDock && (
							<Button
								variant="ghost"
								size="sm"
								disabled={!canCreate}
								onClick={() => submit(false)}
								aria-describedby={localError ? errorId : undefined}
							>
								<Icon name="Plus" size="sm" />{" "}
								{createTask.isPending ? "Criando..." : "Criar task"}
							</Button>
						)}
						{!isInlineDock && (
							<Button
								variant="primary"
								size="sm"
								disabled={!canCreate}
								onClick={() => submit(true)}
								aria-describedby={localError ? errorId : undefined}
							>
								<Icon name="Play" size="sm" />{" "}
								{createTask.isPending ? "Executando..." : "Executar task"}
							</Button>
						)}
					</div>
				</div>
			)}
		</div>
	);
}

function AdvancedTaskOptions({
	formId,
	startMode,
	setStartMode,
	dependsOnTaskId,
	setDependsOnTaskId,
	targetStepId,
	setTargetStepId,
	startStepId,
	setStartStepId,
	controlsDisabled,
	dependencyOptions,
	steps,
	agencyName,
	dependencyHelpId,
	targetStepHelpId,
	initialStepHelpId,
}: {
	formId: string;
	startMode: StartMode;
	setStartMode: (mode: StartMode) => void;
	dependsOnTaskId: string;
	setDependsOnTaskId: (value: string) => void;
	targetStepId: string;
	setTargetStepId: (value: string) => void;
	startStepId: string;
	setStartStepId: (value: string) => void;
	controlsDisabled: boolean;
	dependencyOptions: TaskLike[];
	steps: Array<{ id: string; name: string; order: number }>;
	agencyName: string;
	dependencyHelpId: string;
	targetStepHelpId: string;
	initialStepHelpId: string;
}) {
	return (
		<section
			style={{
				border: "1px solid var(--lk-border)",
				borderRadius: 8,
				background: "var(--lk-bg-2)",
				padding: 11,
				display: "flex",
				flexDirection: "column",
				gap: 12,
			}}
		>
			<div>
				<div style={{ fontSize: 12.5, fontWeight: 750, color: "var(--lk-fg)" }}>
					Configuração de execução
				</div>
				<div style={{ ...helpTextStyle, marginTop: 2 }}>
					Defina quando a task começa e em qual coluna entra no fluxo.
				</div>
			</div>
			<fieldset style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
				<legend style={{ ...labelTextStyle, marginBottom: 6 }}>
					Quando iniciar
				</legend>
				<div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
					<ModeButton
						label="Iniciar normalmente"
						active={startMode === "manual"}
						disabled={controlsDisabled}
						onClick={() => setStartMode("manual")}
					/>
					<ModeButton
						label="Após outra task"
						active={startMode === "dependency"}
						disabled={controlsDisabled}
						onClick={() => setStartMode("dependency")}
					/>
				</div>
			</fieldset>

			<div style={fieldGridStyle}>
				{startMode === "dependency" && (
					<>
						<Field
							label="Esperar tarefa"
							htmlFor={`${formId}-dependency`}
							help="A nova tarefa só começa depois desta referência."
							helpId={dependencyHelpId}
						>
							<select
								id={`${formId}-dependency`}
								value={dependsOnTaskId}
								onChange={(event) => setDependsOnTaskId(event.target.value)}
								disabled={controlsDisabled || dependencyOptions.length === 0}
								aria-describedby={dependencyHelpId}
								style={inputStyle}
							>
								<option value="">
									{dependencyOptions.length === 0
										? "Nenhuma tarefa disponível"
										: "Selecione uma tarefa"}
								</option>
								{dependencyOptions.map((task) => (
									<option key={task.id} value={task.id}>
										{toShortId(task.id)} ·{" "}
										{taskLabel(task, agencyName || "Tarefa")}
									</option>
								))}
							</select>
						</Field>
						<Field
							label="Condição"
							htmlFor={`${formId}-target-step`}
							help="Sem coluna marcada, a dependência espera a tarefa terminar."
							helpId={targetStepHelpId}
						>
							<select
								id={`${formId}-target-step`}
								value={targetStepId}
								onChange={(event) => setTargetStepId(event.target.value)}
								disabled={controlsDisabled || !dependsOnTaskId}
								aria-describedby={targetStepHelpId}
								style={inputStyle}
							>
								<option value="">Tarefa concluída</option>
								{steps.map((step) => (
									<option key={step.id} value={step.id}>
										Etapa #{step.order} · {step.name}
									</option>
								))}
							</select>
						</Field>
					</>
				)}
				<Field
					label="Coluna inicial"
					htmlFor={`${formId}-initial-step`}
					help="Escolha uma coluna para iniciar fora da primeira etapa."
					helpId={initialStepHelpId}
				>
					<select
						id={`${formId}-initial-step`}
						value={startStepId}
						onChange={(event) => setStartStepId(event.target.value)}
						disabled={controlsDisabled}
						aria-describedby={initialStepHelpId}
						style={inputStyle}
					>
						<option value="">Primeira coluna do fluxo</option>
						{steps.map((step) => (
							<option key={step.id} value={step.id}>
								Etapa #{step.order} · {step.name}
							</option>
						))}
					</select>
				</Field>
			</div>
		</section>
	);
}

function Field({
	label,
	htmlFor,
	help,
	helpId,
	children,
}: {
	label: string;
	htmlFor: string;
	help: string;
	helpId: string;
	children: ReactNode;
}) {
	return (
		<div
			style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}
		>
			<label htmlFor={htmlFor} style={labelTextStyle}>
				{label}
			</label>
			{children}
			<span id={helpId} style={helpTextStyle}>
				{help}
			</span>
		</div>
	);
}

function ModeButton({
	label,
	active,
	disabled,
	onClick,
}: {
	label: string;
	active: boolean;
	disabled: boolean;
	onClick: () => void;
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			disabled={disabled}
			aria-pressed={active}
			style={{
				...modeButtonStyle,
				borderColor: active ? "var(--lk-accent)" : "var(--lk-border)",
				background: active ? "var(--lk-accent-soft)" : "var(--lk-bg)",
				color: active ? "var(--lk-fg)" : "var(--lk-fg-3)",
				cursor: disabled ? "not-allowed" : "pointer",
				opacity: disabled ? 0.72 : 1,
			}}
		>
			{label}
		</button>
	);
}

function Metric({ label, value }: { label: string; value: number }) {
	return (
		<div
			style={{
				display: "flex",
				flexDirection: "column",
				alignItems: "flex-end",
				minWidth: 34,
			}}
		>
			<span style={{ fontSize: 10, color: "var(--lk-fg-4)" }}>{label}</span>
			<span style={{ fontSize: 13, fontWeight: 800, color: "var(--lk-fg)" }}>
				{value}
			</span>
		</div>
	);
}

function startModeLabel(mode: StartMode): string {
	if (mode === "dependency") return "Aguardando dependência";
	return "Sem dependência";
}
