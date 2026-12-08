import { createSignal, onCleanup, onMount, Show } from "solid-js";
import { selectedSession } from "../state/selection";
import { ConfirmAction } from "./confirm-action";
import { onKeybind } from "../state/keybinds";
import { IconShieldCheck } from "./icons";
import { useEngine } from "../engine";
import { t } from "../state/i18n";
import { Picker } from "./picker";

const modes = ["ask", "safe", "full"] as const;

export function ComposerApprovals() {
    const engine = useEngine();
    const sessionAutoAccept = () => !!engine.state.sessions[selectedSession() ?? ""]?.autoAccept;
    const selected = () => (sessionAutoAccept() ? "full" : engine.state.approvalMode);
    const [saving, setSaving] = createSignal(false);
    const [error, setError] = createSignal("");
    const [confirm, setConfirm] = createSignal<{ session?: string }>();

    async function save(mode: (typeof modes)[number]) {
        setSaving(true);
        setError("");
        try {
            const id = selectedSession();
            if (id && sessionAutoAccept()) await engine.actions.setAutoAccept(id, false);
            await engine.actions.setApprovalMode(mode);
        } finally {
            setSaving(false);
        }
    }

    const report = (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause));
    function pick(mode: string) {
        if (saving()) return;
        if (mode === "full" && engine.state.approvalMode !== "full") setConfirm({});
        if (mode === "ask" || mode === "safe") void save(mode).catch(report);
    }

    onMount(() =>
        onCleanup(
            onKeybind("autoAccept", () => {
                const session = selectedSession();
                if (!session || saving() || engine.state.autoAcceptAll) return;
                if (sessionAutoAccept()) void engine.actions.setAutoAccept(session, false).catch(report);
                else setConfirm({ session });
            }),
        ),
    );

    function enable() {
        const session = confirm()?.session;
        return session ? engine.actions.setAutoAccept(session, true) : save("full");
    }

    return (
        <>
            <Picker
                label={t("drift.permissions.approvalMode")}
                icon={<IconShieldCheck class="size-3.5 shrink-0" />}
                items={modes.map((mode) => ({
                    id: mode,
                    danger: mode === "full",
                    label: t(`drift.permissions.mode.${mode}`),
                    detail: t(`drift.permissions.mode.${mode}.detail`),
                }))}
                selected={selected()}
                onPick={pick}
            />
            <Show when={error()}>
                <span role="alert" class="text-xs text-danger">
                    {error()}
                </span>
            </Show>
            <Show when={confirm()}>
                <ConfirmAction
                    title={t("drift.permissions.mode.full")}
                    description={t(
                        confirm()?.session ? "drift.permissions.fullConfirmThread" : "drift.permissions.fullConfirm",
                    )}
                    action={t("drift.permissions.fullEnable")}
                    onConfirm={enable}
                    onClose={() => setConfirm(undefined)}
                />
            </Show>
        </>
    );
}
