import { activeWorkspace, pickWorkspace, workspaces, workspacesReady } from "../state/workspaces";
import { openSettings } from "../state/settings";
import { needsProvider } from "../engine/store";
import { IconCode, IconFolder, IconPlus, IconPlug, IconSparkles } from "./icons";
import { actionFailed } from "./workspaces";
import { Match, Switch, type JSX } from "solid-js";
import { useEngine } from "../engine";
import { DriftLogo } from "./logo";
import { t } from "../state/i18n";

/** A calm first screen that keeps the next useful action above the existing composer. */
export function EmptyState() {
    const engine = useEngine();
    const firstRun = () => workspacesReady() && workspaces().length === 0;
    const noModel = () => !!activeWorkspace() && needsProvider(engine.state);
    const add = () =>
        void pickWorkspace().catch((cause: unknown) => actionFailed(engine, t("drift.sidebar.addWorkspace"), cause));

    return (
        <section class="welcome-state flex min-h-full flex-1 flex-col items-center justify-center px-5 py-8 text-center select-none">
            <DriftLogo class="welcome-jelly size-20 text-accent" label="Drift" />
            <div class="welcome-copy mt-5 max-w-2xl">
                <h1 class="welcome-title font-sans text-4xl font-extrabold text-ink sm:text-5xl">
                    {t("drift.chat.empty.welcome")}
                </h1>
                <p class="mt-3 text-base leading-relaxed text-ink-muted sm:text-lg">
                    {t("drift.chat.empty.welcomeSubtitle")}
                </p>
            </div>

            <div class="welcome-features mt-9 grid w-full max-w-3xl grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-3">
                <Feature icon={<IconCode class="size-7" />} label={t("drift.chat.empty.featureCode")} delay={0} />
                <Feature
                    icon={<IconFolder class="size-7" />}
                    label={t("drift.chat.empty.featureProjects")}
                    delay={45}
                />
                <Feature icon={<IconSparkles class="size-7" />} label={t("drift.chat.empty.featureBuild")} delay={90} />
            </div>

            <Switch>
                <Match when={firstRun()}>
                    <button
                        type="button"
                        class="welcome-primary mt-8 inline-flex items-center gap-3 rounded-2xl bg-accent px-7 py-4 font-sans text-base font-bold text-accent-ink shadow-lg shadow-accent/15 transition-[transform,box-shadow,filter] duration-200 hover:-translate-y-0.5 hover:shadow-xl hover:shadow-accent/20 active:translate-y-0 active:scale-[0.98]"
                        onClick={add}
                    >
                        <IconPlus class="size-5" />
                        <span>{t("drift.sidebar.addWorkspace")}</span>
                    </button>
                </Match>
                <Match when={noModel()}>
                    <button
                        type="button"
                        class="welcome-primary mt-8 inline-flex items-center gap-3 rounded-2xl bg-accent px-7 py-4 font-sans text-base font-bold text-accent-ink shadow-lg shadow-accent/15 transition-[transform,box-shadow,filter] duration-200 hover:-translate-y-0.5 hover:shadow-xl hover:shadow-accent/20 active:translate-y-0 active:scale-[0.98]"
                        onClick={() => openSettings("Providers")}
                    >
                        <IconPlug class="size-5" />
                        <span>{t("drift.chat.empty.connectModel")}</span>
                    </button>
                </Match>
                <Match when={!activeWorkspace()}>
                    <p class="mt-8 max-w-sm text-sm leading-relaxed text-ink-muted">
                        {t("drift.chat.empty.noWorkspace")}
                    </p>
                </Match>
            </Switch>
        </section>
    );
}

function Feature(props: { icon: JSX.Element; label: string; delay: number }) {
    return (
        <div
            class="welcome-feature fade-up flex min-h-20 items-center gap-4 rounded-2xl border border-edge bg-raised/75 px-5 py-4 text-left shadow-sm shadow-black/10"
            style={{ "animation-delay": `${props.delay}ms` }}
        >
            <span class="welcome-feature-icon grid size-8 shrink-0 place-items-center text-accent">{props.icon}</span>
            <span class="min-w-0 text-sm font-medium leading-snug text-ink text-wrap:balance sm:text-base">
                {props.label}
            </span>
        </div>
    );
}
