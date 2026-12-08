import { activateModal, closeOnBackdropPointerDown } from "./modal";
import { createSignal, onCleanup, onMount, Show } from "solid-js";
import { Portal } from "solid-js/web";
import { t } from "../state/i18n";

export function ConfirmAction(props: {
    title: string;
    description: string;
    action: string;
    onConfirm: () => Promise<void>;
    onClose: () => void;
}) {
    const [busy, setBusy] = createSignal(false);
    const [error, setError] = createSignal("");
    let dialog!: HTMLDivElement;
    const close = () => {
        if (!busy()) props.onClose();
    };
    onMount(() => onCleanup(activateModal(dialog, close)));

    async function confirm() {
        if (busy()) return;
        setBusy(true);
        setError("");
        try {
            await props.onConfirm();
            props.onClose();
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : String(cause));
        } finally {
            setBusy(false);
        }
    }

    return (
        <Portal>
            <div
                data-modal-layer
                class="fixed inset-0 z-[80] grid place-items-center bg-black/55 p-4"
                onPointerDown={(event) => closeOnBackdropPointerDown(event, close, dialog)}
            >
                <div
                    ref={dialog}
                    role="dialog"
                    aria-modal="true"
                    aria-label={props.title}
                    tabIndex={-1}
                    class="fade-up w-full max-w-sm rounded-xl border border-edge bg-overlay p-5 shadow-2xl"
                >
                    <h2 class="text-sm font-semibold text-ink">{props.title}</h2>
                    <p class="mt-2 break-words text-sm text-ink-muted">{props.description}</p>
                    <Show when={error()}>
                        <p role="alert" class="mt-2 text-xs text-danger">
                            {error()}
                        </p>
                    </Show>
                    <div class="mt-5 flex flex-wrap justify-end gap-2">
                        <button
                            type="button"
                            disabled={busy()}
                            onClick={close}
                            class="rounded-md border border-edge px-3 py-2 text-sm hover:bg-raised disabled:opacity-50"
                        >
                            {t("common.cancel")}
                        </button>
                        <button
                            type="button"
                            disabled={busy()}
                            onClick={() => void confirm()}
                            class="rounded-md border border-danger/50 bg-danger/15 px-3 py-2 text-sm font-semibold text-danger hover:bg-danger/25 disabled:opacity-50"
                        >
                            {busy() ? t("common.loading") : props.action}
                        </button>
                    </div>
                </div>
            </div>
        </Portal>
    );
}
