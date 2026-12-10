import { createEffect, createResource, createSignal, For, Index, Show } from "solid-js";
import { ProviderKeyField } from "./provider-key-field";
import { ConfirmAction } from "./confirm-action";
import { IconPlus, IconTrash } from "./icons";
import { useEngine } from "../engine";
import { t } from "../state/i18n";
import { Picker } from "./picker";

import type { CustomProviderConfig, CustomProviderInput, CustomProviderModel } from "../engine/native/client";
import type { ProviderNotice } from "./settings-providers";

type ModelDraft = {
    id: string;
    name: string;
    context: string;
    output: string;
    reasoning: string;
    images: boolean | null;
    pdf: boolean | null;
};
const newProvider = Symbol();

const inputClass =
    "h-9 min-w-0 rounded-md border border-edge bg-raised/45 px-2.5 text-sm text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-accent";
const fieldClass = "flex min-w-0 flex-col gap-1.5 text-xs font-medium text-ink-muted";
const blankModel = (): ModelDraft => ({
    id: "",
    name: "",
    context: "",
    output: "",
    reasoning: "",
    images: null,
    pdf: null,
});

function modelCatalog(models: ModelDraft[]): Record<string, CustomProviderModel> {
    const catalog: Record<string, CustomProviderModel> = Object.create(null);
    for (const model of models) {
        const id = model.id.trim();
        const name = model.name.trim();
        const context = Number(model.context);
        const output = Number(model.output);
        if (
            !id ||
            !name ||
            !Number.isSafeInteger(context) ||
            context < 1 ||
            !Number.isSafeInteger(output) ||
            output < 1
        ) {
            throw new Error(t("drift.provider.custom.modelError"));
        }
        if (catalog[id]) throw new Error(t("drift.provider.custom.duplicateModel"));
        const reasoning = model.reasoning
            .split(";")
            .map((level) => level.trim().toLowerCase())
            .filter(Boolean);
        if (new Set(reasoning).size !== reasoning.length)
            throw new Error(t("drift.provider.custom.duplicateReasoning"));
        catalog[id] = { name, context, output, reasoning, images: model.images, pdf: model.pdf };
    }
    return catalog;
}

export function CustomProviderSection(props: {
    onNotice: (notice: ProviderNotice) => void;
    onProviders: (ids: string[]) => void;
}) {
    const engine = useEngine();
    const [providers, { mutate, refetch }] = createResource(() => engine.actions.customProviders());
    const [editing, setEditing] = createSignal<string | typeof newProvider | null>(null);
    const [providerId, setProviderId] = createSignal("");
    const [name, setName] = createSignal("");
    const [baseUrl, setBaseUrl] = createSignal("");
    const [savedKey, setSavedKey] = createSignal(false);
    const [apiKey, setApiKey] = createSignal<string>();
    const [models, setModels] = createSignal<ModelDraft[]>([blankModel()]);
    const [pending, setPending] = createSignal(false);
    const [error, setError] = createSignal("");
    const [removing, setRemoving] = createSignal<CustomProviderConfig>();

    createEffect(() => props.onProviders((providers() ?? []).map((provider) => provider.id)));

    function reset(provider?: CustomProviderConfig) {
        setEditing(provider?.id ?? newProvider);
        setProviderId(provider?.id ?? "");
        setName(provider?.name ?? "");
        setBaseUrl(provider?.baseUrl ?? "");
        setSavedKey(provider?.apiKeyConfigured ?? false);
        setApiKey(undefined);
        setModels(
            provider
                ? Object.entries(provider.models).map(([id, model]) => ({
                      id,
                      name: model.name ?? id,
                      context: String(model.context || ""),
                      output: String(model.output || ""),
                      images: model.images ?? null,
                      pdf: model.pdf ?? null,
                      reasoning: (model.reasoning ?? []).join(";"),
                  }))
                : [blankModel()],
        );
        setError("");
    }

    function updateModel(index: number, patch: Partial<ModelDraft>) {
        setModels((previous) => previous.map((model, at) => (at === index ? { ...model, ...patch } : model)));
    }

    async function save(event: SubmitEvent) {
        event.preventDefault();
        if (pending() || providers.loading || providers.error) return;
        const id = providerId().trim();
        const normalizedId = id.toLowerCase();
        if (!/^[a-z0-9_-]{1,64}$/.test(normalizedId)) {
            setError(t("drift.provider.custom.idError"));
            return;
        }
        if (editing() !== normalizedId && providers()?.some((item) => item.id === normalizedId)) {
            setError(t("drift.provider.custom.idTaken"));
            return;
        }
        setPending(true);
        setError("");
        try {
            const input: CustomProviderInput = {
                name: name().trim(),
                baseUrl: baseUrl().trim(),
                models: modelCatalog(models()),
            };
            if (!input.name || !input.baseUrl) throw new Error(t("drift.provider.custom.requiredError"));
            const enteredKey = apiKey();
            const key = enteredKey === undefined ? undefined : enteredKey.trim() || (savedKey() ? null : undefined);
            await engine.actions.saveCustomProvider(normalizedId, input, key);
            await refetch();
            setEditing(null);
            setApiKey(undefined);
            props.onNotice({
                tone: "success",
                text: t("drift.provider.custom.saved", { name: input.name }),
                customProvider: normalizedId,
            });
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : String(cause));
        } finally {
            setPending(false);
        }
    }

    async function remove(provider: CustomProviderConfig) {
        setPending(true);
        try {
            await engine.actions.removeCustomProvider(provider.id);
            mutate((current) => current?.filter((entry) => entry.id !== provider.id));
            if (editing() === provider.id) {
                setEditing(null);
                setApiKey(undefined);
            }
            props.onNotice({
                tone: "success",
                text: t("drift.provider.custom.removed", { name: provider.name ?? provider.id }),
            });
        } finally {
            setPending(false);
        }
    }

    return (
        <div class="mb-3 space-y-2">
            <div class="flex items-center justify-between gap-3 px-1">
                <div class="min-w-0">
                    <div class="text-sm font-medium text-ink">{t("drift.provider.custom.title")}</div>
                    <div class="mt-0.5 text-xs text-ink-faint">{t("drift.provider.custom.description")}</div>
                </div>
                <button
                    type="button"
                    class="flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-edge bg-raised/45 px-2.5 text-xs font-medium text-ink transition-colors hover:bg-raised"
                    disabled={pending() || providers.loading || !!providers.error}
                    onClick={() => reset()}
                >
                    <IconPlus class="size-3.5" />
                    {t("drift.provider.custom.add")}
                </button>
            </div>
            <Show when={providers()?.length}>
                <div class="space-y-1">
                    <For each={providers()}>
                        {(provider) => (
                            <div>
                                <div class="flex items-center gap-2 rounded-lg border border-edge/75 bg-raised/20 px-3 py-2">
                                    <Show when={engine.state.connected.includes(provider.id)}>
                                        <span
                                            class="size-1.5 shrink-0 rounded-full bg-ok"
                                            title={t("mcp.status.connected")}
                                        />
                                    </Show>
                                    <span class="min-w-0 flex-1 truncate text-sm font-medium text-ink">
                                        {provider.name || provider.id}
                                        <span class="ml-2 text-xs font-normal text-ink-faint">{provider.id}</span>
                                    </span>
                                    <span class="text-xs text-ink-faint">
                                        {t("drift.provider.custom.modelCount", {
                                            count: Object.keys(provider.models).length,
                                        })}
                                    </span>
                                    <button
                                        type="button"
                                        class="rounded-md px-2 py-1 text-xs text-ink-muted transition-colors hover:bg-raised hover:text-ink"
                                        aria-expanded={editing() === provider.id}
                                        onClick={() => (editing() === provider.id ? setEditing(null) : reset(provider))}
                                        disabled={pending()}
                                    >
                                        {t("common.edit")}
                                    </button>
                                    <button
                                        type="button"
                                        class="flex size-7 items-center justify-center rounded-md text-ink-faint transition-colors hover:bg-danger/10 hover:text-danger"
                                        title={t("common.remove")}
                                        aria-label={t("common.remove")}
                                        disabled={pending()}
                                        onClick={() => setRemoving(provider)}
                                    >
                                        <IconTrash class="size-3.5" />
                                    </button>
                                </div>
                                <Show when={editing() === provider.id}>{editor()}</Show>
                            </div>
                        )}
                    </For>
                </div>
            </Show>
            <Show when={editing() === newProvider}>{editor()}</Show>
            <Show when={removing()}>
                {(provider) => (
                    <ConfirmAction
                        title={t("common.remove")}
                        description={t("drift.provider.custom.removeConfirm", {
                            name: provider().name ?? provider().id,
                        })}
                        action={t("common.remove")}
                        onConfirm={() => remove(provider())}
                        onClose={() => setRemoving(undefined)}
                    />
                )}
            </Show>
        </div>
    );

    function editor() {
        return (
            <form
                class="fade-up mt-2 space-y-3 rounded-xl border border-edge bg-raised/25 p-3"
                onSubmit={(event) => void save(event)}
            >
                <div class="flex items-center justify-between gap-3">
                    <div class="text-sm font-semibold text-ink">
                        {editing() === newProvider
                            ? t("drift.provider.custom.addTitle")
                            : t("drift.provider.custom.editTitle")}
                    </div>
                    <button
                        type="button"
                        class="rounded-md px-2 py-1 text-xs text-ink-faint transition-colors hover:bg-raised hover:text-ink"
                        onClick={() => setEditing(null)}
                        disabled={pending()}
                    >
                        {t("common.cancel")}
                    </button>
                </div>
                <div class="grid grid-cols-2 gap-2.5">
                    <label class={fieldClass}>
                        {t("drift.provider.custom.id")}
                        <input
                            class={inputClass}
                            value={providerId()}
                            readOnly={editing() !== newProvider}
                            onInput={(event) => setProviderId(event.currentTarget.value)}
                            required
                        />
                    </label>
                    <label class={fieldClass}>
                        {t("drift.provider.custom.name")}
                        <input
                            class={inputClass}
                            value={name()}
                            onInput={(event) => setName(event.currentTarget.value)}
                            required
                        />
                    </label>
                </div>
                <label class={fieldClass}>
                    {t("drift.provider.custom.url")}
                    <input
                        type="url"
                        class={inputClass}
                        value={baseUrl()}
                        onInput={(event) => setBaseUrl(event.currentTarget.value)}
                        required
                    />
                </label>
                <div class={fieldClass}>
                    {t("drift.provider.custom.apiKey")}
                    <ProviderKeyField
                        provider={savedKey() ? providerId() : undefined}
                        placeholder={t(
                            savedKey() && apiKey() === undefined
                                ? "drift.provider.custom.savedKeyHint"
                                : "drift.provider.custom.apiKeyHint",
                        )}
                        value={apiKey()}
                        onInput={setApiKey}
                    />
                </div>
                <div class="space-y-2">
                    <div class="flex items-center justify-between gap-2">
                        <div class="text-xs font-medium text-ink-muted">{t("drift.provider.custom.models")}</div>
                        <button
                            type="button"
                            class="flex h-7 items-center gap-1 rounded-md px-2 text-xs text-ink-muted transition-colors hover:bg-raised hover:text-ink"
                            onClick={() => setModels((current) => [...current, blankModel()])}
                        >
                            <IconPlus class="size-3" />
                            {t("drift.provider.custom.addModel")}
                        </button>
                    </div>
                    <Index each={models()}>
                        {(model, index) => (
                            <div class="rounded-lg border border-edge/75 bg-surface/45 p-2.5">
                                <div class="grid grid-cols-2 gap-2">
                                    <input
                                        aria-label={t("drift.provider.custom.modelId")}
                                        class={inputClass}
                                        placeholder={t("drift.provider.custom.modelId")}
                                        value={model().id}
                                        onInput={(event) => updateModel(index, { id: event.currentTarget.value })}
                                        required
                                    />
                                    <input
                                        aria-label={t("drift.provider.custom.modelName")}
                                        class={inputClass}
                                        placeholder={t("drift.provider.custom.modelName")}
                                        value={model().name}
                                        onInput={(event) => updateModel(index, { name: event.currentTarget.value })}
                                        required
                                    />
                                    <input
                                        aria-label={t("drift.provider.custom.context")}
                                        class={inputClass}
                                        type="number"
                                        min="1"
                                        placeholder={t("drift.provider.custom.context")}
                                        value={model().context}
                                        onInput={(event) => updateModel(index, { context: event.currentTarget.value })}
                                        required
                                    />
                                    <div class="flex min-w-0 gap-1.5">
                                        <input
                                            aria-label={t("drift.provider.custom.output")}
                                            class={`${inputClass} flex-1`}
                                            type="number"
                                            min="1"
                                            placeholder={t("drift.provider.custom.output")}
                                            value={model().output}
                                            onInput={(event) =>
                                                updateModel(index, { output: event.currentTarget.value })
                                            }
                                            required
                                        />
                                        <button
                                            type="button"
                                            class="flex size-9 shrink-0 items-center justify-center rounded-md text-ink-faint transition-colors hover:bg-danger/10 hover:text-danger disabled:opacity-40"
                                            aria-label={t("common.remove")}
                                            disabled={models().length < 2}
                                            onClick={() =>
                                                setModels((current) => current.filter((_, at) => at !== index))
                                            }
                                        >
                                            <IconTrash class="size-3.5" />
                                        </button>
                                    </div>
                                    <input
                                        aria-label={t("drift.provider.custom.reasoning")}
                                        class={`${inputClass} col-span-2`}
                                        placeholder={t("drift.provider.custom.reasoningHint")}
                                        value={model().reasoning}
                                        onInput={(event) =>
                                            updateModel(index, { reasoning: event.currentTarget.value })
                                        }
                                    />
                                    <For each={["images", "pdf"] as const}>
                                        {(kind) => (
                                            <label class={fieldClass}>
                                                {t(
                                                    kind === "pdf"
                                                        ? "drift.model.details.pdfs"
                                                        : "drift.model.details.images",
                                                )}
                                                <Picker
                                                    floating
                                                    bordered
                                                    chevronAtEnd
                                                    label={t(
                                                        kind === "pdf"
                                                            ? "drift.model.details.pdfs"
                                                            : "drift.model.details.images",
                                                    )}
                                                    selected={model()[kind] === null ? "auto" : String(model()[kind])}
                                                    items={[
                                                        {
                                                            id: "auto",
                                                            label: t("drift.provider.custom.capabilityAuto"),
                                                        },
                                                        { id: "true", label: t("drift.provider.custom.capabilityYes") },
                                                        { id: "false", label: t("drift.provider.custom.capabilityNo") },
                                                    ]}
                                                    onPick={(value) => {
                                                        updateModel(index, {
                                                            [kind]: value === "auto" ? null : value === "true",
                                                        });
                                                    }}
                                                />
                                            </label>
                                        )}
                                    </For>
                                </div>
                            </div>
                        )}
                    </Index>
                </div>
                <Show when={error()}>
                    <div class="rounded-md border border-danger/35 bg-danger/10 px-2.5 py-2 text-xs text-danger">
                        {error()}
                    </div>
                </Show>
                <button
                    class="h-9 w-full rounded-md bg-accent px-3 text-sm font-medium text-accent-ink transition-colors hover:brightness-105 disabled:opacity-50"
                    type="submit"
                    disabled={pending()}
                >
                    {pending() ? t("drift.provider.custom.saving") : t("drift.provider.custom.save")}
                </button>
            </form>
        );
    }
}
