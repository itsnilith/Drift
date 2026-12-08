import sprite from "../../public/provider-icons.svg?raw";
import { IconLayers } from "./icons";
import { Show } from "solid-js";

const symbols = new Set(Array.from(sprite.matchAll(/<symbol\b[^>]*\bid="([^"]+)"/g), (match) => match[1]));

/** Routes that share a mark with another: the sprite holds it once, under that route's id. */
const shared: Record<string, string> = {
    ollama: "ollama-cloud",
    "kimi-code-plan-global": "kimi-for-coding",
    "kimi-code-plan-cn": "kimi-for-coding",
    "alibaba-coding-plan": "alibaba",
    "alibaba-coding-plan-cn": "alibaba-cn",
};

const brandSymbols: Record<string, string> = {
    anthropic: "anthropic",
    claude: "anthropic",
    google: "google",
    gemini: "google",
    vertex: "google-vertex",
    deepseek: "deepseek",
    openai: "openai",
    chatgpt: "openai",
    xai: "xai",
    zai: "zai",
    zhipu: "zhipuai",
    mistral: "mistral",
    meta: "meta",
    llama: "llama",
    moonshot: "moonshotai",
    kimi: "moonshotai",
    qwen: "alibaba",
    alibaba: "alibaba",
    grok: "xai",
    gpt: "openai",
    glm: "zai",
    minimax: "minimax",
    cohere: "cohere",
    command: "cohere",
    nvidia: "nvidia",
    nemotron: "nvidia",
    phi: "azure",
    gemma: "google",
    magistral: "mistral",
    codestral: "mistral",
    devstral: "mistral",
    sonar: "perplexity",
    stepfun: "stepfun",
};

export function ProviderIcon(props: { id?: string; model?: string; family?: string; class?: string }) {
    const symbol = () => {
        const id = props.id?.toLowerCase();
        const tokens = `${props.family ?? ""}/${props.model ?? ""}`
            .toLowerCase()
            .replaceAll("z.ai", "zai")
            .split(/[\s/_.:-]+/);
        const brand = tokens.find((token) => Object.hasOwn(brandSymbols, token));
        if (brand) return brandSymbols[brand];
        if (props.model !== undefined && id)
            return brandSymbols[id] ?? (id === "xcli" || id === "openrouter" ? undefined : (shared[id] ?? id));
        return id ? (shared[id] ?? (id === "xcli" ? "openai" : id)) : "opencode";
    };

    return (
        <Show when={symbols.has(symbol() ?? "")} fallback={<IconLayers class={props.class ?? "size-4"} />}>
            <svg class={props.class ?? "size-4"} viewBox="0 0 40 40" fill="currentColor" aria-hidden="true">
                <use href={`/provider-icons.svg#${symbol()}`} />
            </svg>
        </Show>
    );
}
