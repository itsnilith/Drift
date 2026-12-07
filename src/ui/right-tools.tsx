import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";
import { IconFolder, IconPanelRight, IconSearch } from "./icons";
import { SidePanel } from "./side-panel";
import { FileIcon } from "./file-icon";
import { activeWorkspace } from "../state/workspaces";
import { openFilePreview } from "../state/file-preview";
import { toolsPaneOpen, setToolsPaneOpen } from "../state/tools-pane";
import { useEngine } from "../engine";
import { t } from "../state/i18n";
import { selectedSession } from "../state/selection";
import { collapseBrowserPane } from "../state/browser-pane";

/** Workspace files, using the engine's ignore-aware index and Drift's existing preview. */
export function RightToolsPanel() {
    const engine = useEngine();
    const [query, setQuery] = createSignal("");
    const [files, setFiles] = createSignal<string[]>([]);
    const [loading, setLoading] = createSignal(false);
    let generation = 0;

    createEffect(() => {
        if (!toolsPaneOpen()) return;
        const workspace = activeWorkspace();
        const text = query().trim();
        const current = ++generation;
        if (!workspace) {
            setFiles([]);
            return;
        }
        setLoading(true);
        const timer = window.setTimeout(() => {
            void engine.actions
                .findFiles(text, 200)
                .then((result) => {
                    if (current === generation) setFiles(result);
                })
                .catch(() => {
                    if (current === generation) setFiles([]);
                })
                .finally(() => {
                    if (current === generation) setLoading(false);
                });
        }, 140);
        onCleanup(() => window.clearTimeout(timer));
    });

    return (
        <Show when={toolsPaneOpen()}>
            <SidePanel
                name="workspace-files"
                defaultWidth={360}
                title={<span class="min-w-0 flex-1 truncate text-sm font-medium">{t("drift.tools.files")}</span>}
                onClose={() => setToolsPaneOpen(false)}
            >
                <div class="flex min-h-0 flex-1 flex-col p-3">
                    <label class="flex h-9 shrink-0 items-center gap-2 rounded-lg border border-edge bg-surface px-2.5 text-ink-faint focus-within:border-accent/60">
                        <IconSearch class="size-3.5" />
                        <input
                            class="min-w-0 flex-1 border-0 bg-transparent text-sm text-ink outline-none placeholder:text-ink-faint focus-visible:shadow-none"
                            value={query()}
                            placeholder={t("drift.tools.searchFiles")}
                            onInput={(event) => setQuery(event.currentTarget.value)}
                        />
                    </label>
                    <div class="mt-3 min-h-0 flex-1 overflow-y-auto">
                        <Show
                            when={activeWorkspace()}
                            fallback={<p class="p-3 text-xs text-ink-faint">{t("drift.tools.noWorkspace")}</p>}
                        >
                            <Show
                                when={!loading()}
                                fallback={<p class="p-3 text-xs text-ink-faint">{t("common.loading")}</p>}
                            >
                                <For
                                    each={files()}
                                    fallback={<p class="p-3 text-xs text-ink-faint">{t("drift.tools.noFiles")}</p>}
                                >
                                    {(entry) => {
                                        const directory = entry.endsWith("/");
                                        const path = entry.replace(/\/$/, "");
                                        return (
                                            <button
                                                class="flex w-full min-w-0 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-ink-muted transition-colors hover:bg-raised hover:text-ink focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent"
                                                title={entry}
                                                onClick={() => {
                                                    if (directory) setQuery(path + "/");
                                                    else {
                                                        const workspace = activeWorkspace();
                                                        if (workspace)
                                                            openFilePreview({ path, directory: workspace.path });
                                                    }
                                                }}
                                            >
                                                <Show
                                                    when={directory}
                                                    fallback={<FileIcon path={path} class="size-4 shrink-0" />}
                                                >
                                                    <IconFolder class="size-4 shrink-0 text-accent" />
                                                </Show>
                                                <span class="truncate">{entry}</span>
                                            </button>
                                        );
                                    }}
                                </For>
                            </Show>
                        </Show>
                    </div>
                    <div class="mt-2 border-t border-edge/70 pt-2 text-[length:calc(0.7rem*var(--ui-text-scale,1))] text-ink-faint">
                        {t("drift.tools.filesHint")}
                    </div>
                </div>
            </SidePanel>
        </Show>
    );
}

export function RightToolsToggle() {
    const show = () => {
        const next = !toolsPaneOpen();
        setToolsPaneOpen(next);
        if (next && selectedSession()) collapseBrowserPane(selectedSession()!);
    };
    return (
        <button
            class="flex size-7 shrink-0 items-center justify-center rounded-md text-ink-faint transition-colors hover:bg-raised hover:text-ink"
            title={t(toolsPaneOpen() ? "drift.tools.collapse" : "drift.tools.expand")}
            aria-label={t(toolsPaneOpen() ? "drift.tools.collapse" : "drift.tools.expand")}
            aria-pressed={toolsPaneOpen()}
            onClick={show}
        >
            <IconPanelRight class="size-4" />
        </button>
    );
}
