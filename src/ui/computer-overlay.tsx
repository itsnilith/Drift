// The frame over one monitor while Drift is using the computer: a breathing accent aura hugging all
// four edges, the custom pointer in place of the system one, and the stop hint. One window per
// monitor keeps mixed DPI correct; the pointer is only drawn on the screen it is actually on. The
// window is click-through, so nothing here takes input.
import { backendInvoke } from "../backend";
import { createSignal, onCleanup, onMount, Show } from "solid-js";

type Bounds = { x: number; y: number; width: number; height: number };

type OverlayState = {
    active: boolean;
    cursor: [number, number] | null;
    bounds: Bounds;
};

const fallback: Bounds = { x: 0, y: 0, width: 1, height: 1 };

/** The monitor rectangle the shell placed this window on. */
function overlayBounds(): Bounds {
    const configured = (window as { __DRIFT_OVERLAY_BOUNDS__?: Bounds }).__DRIFT_OVERLAY_BOUNDS__;
    if (configured && configured.width > 1 && configured.height > 1) return configured;
    const dpr = window.devicePixelRatio || 1;
    return { x: 0, y: 0, width: Math.round(window.innerWidth * dpr), height: Math.round(window.innerHeight * dpr) };
}

/** The accent the app was left in, as a colour the canvas accepts. */
function accent(): string {
    const style = getComputedStyle(document.documentElement);
    const value = style.getPropertyValue("--accent").trim() || style.getPropertyValue("--custom-accent").trim();
    return value || "#ff6a1a";
}

/** `#rrggbb` to the components the glow maths needs; anything else falls back to the Drift orange. */
function rgb(color: string): [number, number, number] {
    const match = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(color.trim());
    if (!match) return [255, 106, 26];
    return [Number.parseInt(match[1], 16), Number.parseInt(match[2], 16), Number.parseInt(match[3], 16)];
}

/** Our pointer skin: the familiar arrow, drawn with an accent halo behind it. */
function drawCursor(context: CanvasRenderingContext2D, x: number, y: number, color: string, alpha: number) {
    const [r, g, b] = rgb(color);
    const halo = context.createRadialGradient(x, y, 0, x, y, 34);
    halo.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${0.4 * alpha})`);
    halo.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    context.fillStyle = halo;
    context.beginPath();
    context.arc(x, y, 34, 0, Math.PI * 2);
    context.fill();

    context.save();
    context.translate(x, y);
    context.scale(1.45, 1.45);
    context.beginPath();
    context.moveTo(0, 0);
    context.lineTo(0, 18);
    context.lineTo(4.6, 13.6);
    context.lineTo(7.6, 20.2);
    context.lineTo(10.4, 18.9);
    context.lineTo(7.4, 12.4);
    context.lineTo(13.2, 12.2);
    context.closePath();
    context.fillStyle = "#ffffff";
    context.shadowColor = `rgba(${r}, ${g}, ${b}, 0.9)`;
    context.shadowBlur = 10;
    context.fill();
    context.shadowBlur = 0;
    context.lineWidth = 1.15;
    context.strokeStyle = `rgba(18, 18, 22, 0.85)`;
    context.stroke();
    context.restore();
}

export function ComputerOverlay() {
    const bounds = overlayBounds();
    let canvas!: HTMLCanvasElement;
    let frame = 0;
    let timer = 0;
    let state: OverlayState = { active: true, cursor: null, bounds };
    const [inside, setInside] = createSignal(false);

    const paint = (time: number) => {
        const dpr = window.devicePixelRatio || 1;
        const width = window.innerWidth;
        const height = window.innerHeight;
        if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
            canvas.width = Math.round(width * dpr);
            canvas.height = Math.round(height * dpr);
        }
        const context = canvas.getContext("2d");
        if (!context) return;
        context.setTransform(dpr, 0, 0, dpr, 0, 0);
        context.clearRect(0, 0, width, height);

        const color = accent();
        const [r, g, b] = rgb(color);
        // A slow breath, so the frame reads as alive without flashing.
        const breath = 0.55 + 0.45 * Math.sin((time / 1000) * 1.5);
        const edge = Math.max(48, Math.min(96, Math.min(width, height) * 0.085));

        // Per-edge gradients, additive, so each display gets its own four-sided aura and the
        // corners collect the most light, the way a real glow would.
        context.globalCompositeOperation = "lighter";
        const edges: Array<[number, number, number, number, number, number, number, number]> = [
            [0, 0, width, 0, 0, 0, 0, edge],
            [0, height, width, height, 0, height, 0, height - edge],
            [0, 0, 0, height, 0, 0, edge, 0],
            [width, 0, width, height, width, 0, width - edge, 0],
        ];
        for (const [x0, y0, x1, y1, gx0, gy0, gx1, gy1] of edges) {
            const gradient = context.createLinearGradient(gx0, gy0, gx1, gy1);
            gradient.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${0.38 * breath})`);
            gradient.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, ${0.12 * breath})`);
            gradient.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
            context.fillStyle = gradient;
            context.fillRect(
                Math.min(x0, x1),
                Math.min(y0, y1),
                Math.max(Math.abs(x1 - x0), 1),
                Math.max(Math.abs(y1 - y0), 1),
            );
        }

        // Corner blooms, which is where the edge gradients overlap.
        for (const [cx, cy] of [
            [0, 0],
            [width, 0],
            [0, height],
            [width, height],
        ]) {
            const corner = context.createRadialGradient(cx, cy, 0, cx, cy, edge * 1.4);
            corner.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${0.22 * breath})`);
            corner.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
            context.fillStyle = corner;
            context.fillRect(cx - edge * 1.4, cy - edge * 1.4, edge * 2.8, edge * 2.8);
        }

        // The filament on the very edge, layered for bloom, exactly on this monitor's border.
        context.globalCompositeOperation = "source-over";
        for (const [inset, line, alpha] of [
            [1, 7, 0.1],
            [1.5, 2.4, 0.34],
            [1.5, 1, 0.82],
        ] as const) {
            context.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha * breath})`;
            context.lineWidth = line;
            context.strokeRect(inset, inset, width - inset * 2, height - inset * 2);
        }

        const cursor = state.cursor;
        if (cursor && inside()) {
            const dpr = window.devicePixelRatio || 1;
            const x = (cursor[0] - state.bounds.x) / dpr;
            const y = (cursor[1] - state.bounds.y) / dpr;
            if (x >= 0 && y >= 0 && x <= width && y <= height) {
                drawCursor(context, x, y, color, breath);
            }
        }

        frame = requestAnimationFrame(paint);
    };

    const poll = async () => {
        try {
            const invoke = backendInvoke();
            if (!invoke) return;
            state = await invoke<OverlayState>("computer_overlay_state");
            const cursor = state.cursor;
            const bounds = state.bounds ?? fallback;
            setInside(
                !!cursor &&
                    cursor[0] >= bounds.x &&
                    cursor[1] >= bounds.y &&
                    cursor[0] < bounds.x + bounds.width &&
                    cursor[1] < bounds.y + bounds.height,
            );
        } catch {
            // The shell is going away; keep the last frame rather than blinking out.
        }
    };

    onMount(() => {
        // The transparent window is only transparent if the page behind it is.
        document.documentElement.style.setProperty("--bg", "transparent");
        document.documentElement.style.background = "transparent";
        document.body.style.background = "transparent";
        const root = document.getElementById("root");
        if (root) root.style.background = "transparent";

        if (!getComputedStyle(document.documentElement).getPropertyValue("--accent").trim()) {
            document.documentElement.style.setProperty("--accent", accent());
        }

        void poll();
        timer = window.setInterval(() => void poll(), 100);
        frame = requestAnimationFrame(paint);
    });

    onCleanup(() => {
        cancelAnimationFrame(frame);
        clearInterval(timer);
    });

    return (
        <div class="pointer-events-none fixed inset-0 select-none overflow-hidden">
            <canvas ref={canvas} class="h-full w-full" />
            <Show when={inside()}>
                <div class="absolute bottom-8 left-1/2 -translate-x-1/2">
                    <div
                        class="flex items-center gap-3 rounded-full border px-4 py-2 text-[12px] shadow-2xl backdrop-blur-md"
                        style={{
                            "border-color": "color-mix(in srgb, var(--accent) 45%, transparent)",
                            "background-color": "rgba(12, 12, 14, 0.82)",
                            color: "rgba(255, 255, 255, 0.92)",
                            "box-shadow": "0 12px 40px rgba(0, 0, 0, 0.45)",
                        }}
                    >
                        <span
                            class="inline-block h-2 w-2 animate-pulse rounded-full"
                            style={{ "background-color": "var(--accent)" }}
                        />
                        <span class="font-medium">Drift is using your computer</span>
                        <span class="text-white/55">—</span>
                        <span class="text-white/70">Esc to cancel</span>
                    </div>
                </div>
            </Show>
        </div>
    );
}

/** Renders the frame into the overlay window's root. */
export function mountOverlay(root: HTMLElement) {
    root.replaceChildren();
    import("solid-js/web").then(({ render }) => render(() => <ComputerOverlay />, root));
}
