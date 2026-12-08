import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show, untrack, type JSX } from "solid-js";
import { actionFailed, archiveFailed, WorkspaceIcon } from "./workspaces";
import { activateModal, closeOnBackdropPointerDown } from "./modal";
import { IconRestore, IconTrash, IconX } from "./icons";
import { selectSession } from "../state/selection";
import { ConfirmAction } from "./confirm-action";
import { Portal } from "solid-js/web";
import { useEngine } from "../engine";
import { t } from "../state/i18n";
import {
    archivedSessions,
    deleteArchivedSession,
    removedWorkspaces,
    restoreWorkspace,
    selectWorkspace,
    unarchiveSession,
    workspaces,
} from "../state/workspaces";

import type { Workspace } from "../state/store";

const purgeAge = 7 * 24 * 60 * 60 * 1000;

export function ArchiveModal(props: { onClose: () => void; threadsOnly?: boolean; onChange?: () => void }) {
    const engine = useEngine();
    let dialog!: HTMLDivElement;
    const allWorkspaces = () => [...workspaces(), ...removedWorkspaces()];
    const [deleting, setDeleting] = createSignal<string>();
    const [restoring, setRestoring] = createSignal<string>();
    const threads = createMemo(() => {
        const entries = new Map(archivedSessions().map((entry) => [entry.sessionId, entry]));
        for (const session of Object.values(engine.state.sessions)) {
            if (session.archivedAt && !entries.has(session.id)) {
                entries.set(session.id, {
                    sessionId: session.id,
                    workspaceId: session.workspaceId,
                    archivedAt: session.archivedAt,
                });
            }
        }
        return [...entries.values()].sort((a, b) => b.archivedAt - a.archivedAt);
    });
    const threadTitle = (id: string) => engine.state.sessions[id]?.title || t("drift.thread.untitled");
    async function deleteThread(id: string) {
        const result = await deleteArchivedSession(id, (sessionId) =>
            engine.actions.purgeArchivedSession(sessionId, true),
        );
        if (result === "failed") throw new Error(t("drift.thread.deleteFailed"));
        props.onChange?.();
    }
    onMount(() => onCleanup(activateModal(dialog, props.onClose)));
    createEffect(() => {
        if (engine.state.connection !== "online") return;
        untrack(() => void engine.actions.loadAllSessions());
    });

    async function restore(workspace: Workspace) {
        try {
            await restoreWorkspace(workspace);
            return true;
        } catch (cause) {
            actionFailed(engine, t("drift.sidebar.addWorkspace"), cause);
            return false;
        }
    }

    async function restoreThread(sessionId: string, workspaceId: string) {
        if (restoring()) return;
        setRestoring(sessionId);
        try {
            await unarchiveSession(sessionId, engine.actions.setArchived);
        } catch (cause) {
            return archiveFailed(engine, cause);
        } finally {
            setRestoring(undefined);
        }
        props.onChange?.();
        const workspace = allWorkspaces().find((entry) => entry.id === workspaceId);
        if (workspace?.removedAt) {
            if (!(await restore(workspace))) return;
        } else if (workspace && !props.threadsOnly) selectWorkspace(workspace.id);
        if (props.threadsOnly) return;
        selectSession(sessionId);
        props.onClose();
    }

    return (
        <Portal>
            <div
                data-modal-layer
                class="fixed inset-0 z-40 flex items-center justify-center bg-black/50"
                onPointerDown={(event) => closeOnBackdropPointerDown(event, props.onClose, dialog)}
            >
                <div
                    ref={dialog}
                    role="dialog"
                    aria-modal="true"
                    aria-label={t("drift.sidebar.archived")}
                    tabIndex={-1}
                    class="fade-up flex max-h-[70vh] w-[32rem] flex-col overflow-hidden rounded-xl border border-edge bg-overlay shadow-2xl shadow-black/40"
                    onClick={(event) => event.stopPropagation()}
                >
                    <div class="flex items-center justify-between border-b border-edge px-4 py-3">
                        <div>
                            <div class="text-sm font-semibold text-ink">{t("drift.sidebar.archived")}</div>
                            <div class="mt-0.5 text-xs text-ink-faint">{t("drift.archive.retention")}</div>
                        </div>
                        <button
                            title={t("common.close")}
                            class="flex size-7 items-center justify-center rounded-md text-ink-faint transition-colors hover:bg-raised hover:text-ink"
                            onClick={() => props.onClose()}
                        >
                            <IconX />
                        </button>
                    </div>
                    <div class="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
                        <Show when={!props.threadsOnly && removedWorkspaces().length > 0}>
                            <ArchiveSection title={t("drift.sidebar.workspaces")}>
                                <For each={removedWorkspaces()}>
                                    {(workspace) => (
                                        <ArchiveRow
                                            title={workspace.name}
                                            detail={`${workspace.path} · ${expiry(workspace.removedAt)}`}
                                            icon={<WorkspaceIcon workspace={workspace} />}
                                            onRestore={() =>
                                                void restore(workspace).then((ok) => ok && props.onClose())
                                            }
                                        />
                                    )}
                                </For>
                            </ArchiveSection>
                        </Show>
                        <Show when={threads().length > 0}>
                            <ArchiveSection title={t("drift.archive.threads")}>
                                <For each={threads()}>
                                    {(entry) => {
                                        const workspace = () =>
                                            allWorkspaces().find((item) => item.id === entry.workspaceId);
                                        return (
                                            <ArchiveRow
                                                title={threadTitle(entry.sessionId)}
                                                detail={`${workspace()?.name ?? t("drift.archive.unknownWorkspace")} · ${expiry(entry.archivedAt)}`}
                                                onRestore={() => void restoreThread(entry.sessionId, entry.workspaceId)}
                                                disabled={!!restoring()}
                                                onDelete={() => setDeleting(entry.sessionId)}
                                            />
                                        );
                                    }}
                                </For>
                            </ArchiveSection>
                        </Show>
                        <Show when={(props.threadsOnly || removedWorkspaces().length === 0) && threads().length === 0}>
                            <div class="py-10 text-center text-sm text-ink-faint">{t("drift.archive.empty")}</div>
                        </Show>
                    </div>
                </div>
            </div>
            <Show when={deleting()}>
                {(id) => (
                    <ConfirmAction
                        title={t("drift.thread.delete")}
                        description={t("drift.thread.deleteConfirm", { title: threadTitle(id()) })}
                        action={t("drift.thread.delete")}
                        onClose={() => setDeleting(undefined)}
                        onConfirm={() => deleteThread(id())}
                    />
                )}
            </Show>
        </Portal>
    );
}

function ArchiveSection(props: { title: string; children: JSX.Element }) {
    return (
        <section>
            <div class="mb-1.5 text-[length:calc(0.68rem*var(--ui-text-scale,1))] tracking-wider text-ink-faint uppercase">
                {props.title}
            </div>
            <div class="space-y-1">{props.children}</div>
        </section>
    );
}

function ArchiveRow(props: {
    title: string;
    detail: string;
    icon?: JSX.Element;
    onRestore: () => void;
    onDelete?: () => void;
    disabled?: boolean;
}) {
    return (
        <div class="flex items-center gap-3 rounded-lg border border-transparent px-3 py-2.5 hover:border-edge hover:bg-raised/50">
            {props.icon}
            <div class="min-w-0 flex-1">
                <div class="truncate text-sm text-ink">{props.title}</div>
                <div class="truncate text-xs text-ink-faint">{props.detail}</div>
            </div>
            <button
                title={t("drift.titlebar.restore")}
                aria-label={t("drift.titlebar.restore")}
                disabled={props.disabled}
                class="flex size-8 shrink-0 items-center justify-center rounded-md text-ink-faint transition-colors hover:bg-overlay hover:text-ink"
                onClick={() => props.onRestore()}
            >
                <IconRestore />
            </button>
            <Show when={props.onDelete}>
                <button
                    title={t("drift.thread.delete")}
                    aria-label={t("drift.thread.delete")}
                    disabled={props.disabled}
                    class="flex size-8 shrink-0 items-center justify-center rounded-md text-danger transition-colors hover:bg-danger/10 disabled:opacity-40"
                    onClick={() => props.onDelete?.()}
                >
                    <IconTrash class="size-4" />
                </button>
            </Show>
        </div>
    );
}

function expiry(timestamp?: number) {
    if (!timestamp) return t("drift.archive.deletesSoon");
    const days = Math.max(1, Math.ceil((timestamp + purgeAge - Date.now()) / (24 * 60 * 60 * 1000)));
    return t("drift.archive.deletesInDays", { days });
}
