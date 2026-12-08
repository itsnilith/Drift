import { createEffect, createResource, createSignal, Show } from "solid-js";
import { IconEye, IconEyeOff } from "./icons";
import { shellInvoke } from "../shell";
import { t } from "../state/i18n";

export function ProviderKeyField(props: {
    provider?: string;
    revision?: number;
    value: string | undefined;
    onInput: (value: string) => void;
    onEnter?: () => void;
    placeholder: string;
}) {
    const [visible, setVisible] = createSignal(false);
    const [revealed, setRevealed] = createSignal("");
    let request = 0;
    const [mask] = createResource(
        () => (props.provider ? { provider: props.provider, revision: props.revision } : undefined),
        async ({ provider }) =>
            (await shellInvoke()?.<string | null>("provider_key_display", { provider, reveal: false })) ?? "",
    );
    createEffect(() => {
        void props.provider;
        void props.revision;
        request++;
        setVisible(false);
        setRevealed("");
    });

    async function toggle() {
        const current = ++request;
        if (visible()) {
            setVisible(false);
            setRevealed("");
            return;
        }
        if (props.value === undefined && props.provider) {
            const key = await shellInvoke()?.<string | null>("provider_key_display", {
                provider: props.provider,
                reveal: true,
            });
            if (current !== request || !key) return;
            setRevealed(key);
        }
        setVisible(true);
    }

    return (
        <div class="flex min-w-0 flex-1 items-center rounded-md border border-edge bg-raised/45 focus-within:border-accent">
            <input
                class="inline-search h-9 min-w-0 flex-1 bg-transparent px-2.5 text-sm outline-none"
                aria-label={props.placeholder}
                type={visible() || props.value === undefined ? "text" : "password"}
                value={props.value ?? (visible() ? revealed() : (mask.latest ?? ""))}
                placeholder={props.placeholder}
                autocomplete="new-password"
                spellcheck={false}
                onFocus={(event) => {
                    if (props.value === undefined) event.currentTarget.select();
                }}
                onInput={(event) => {
                    const input = event.currentTarget;
                    props.onInput(
                        props.value === undefined && !visible() ? input.value.replaceAll("•", "") : input.value,
                    );
                }}
                onKeyDown={(event) => {
                    if (event.key === "Enter" && props.onEnter) {
                        event.preventDefault();
                        props.onEnter();
                    }
                }}
            />
            <button
                type="button"
                disabled={!props.value && !mask.latest}
                class="grid size-9 shrink-0 place-items-center rounded-md text-ink-muted hover:bg-raised disabled:opacity-40"
                aria-label={t(visible() ? "drift.provider.key.hide" : "drift.provider.key.show")}
                aria-pressed={visible()}
                onClick={() => void toggle().catch(() => setVisible(false))}
            >
                <Show when={visible()} fallback={<IconEye class="size-4" />}>
                    <IconEyeOff class="size-4" />
                </Show>
            </button>
        </div>
    );
}
