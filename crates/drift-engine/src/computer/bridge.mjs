// Drift's adapter for the desktop runtime.
//
// The runtime is loaded from `%LOCALAPPDATA%\Drift\desktop-bridge\runtime`.
// This file is Drift's own code: it speaks one JSON object per line on stdin/stdout, forwards the
// call to the runtime, and reports activity so the shell can show its frame.
import { sky } from "desktop-runtime";
import readline from "node:readline";

const write = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

/** A window screenshot as the runtime returns it: a data URL plus its region. */
function imageFrom(screenshot) {
    const url = String(screenshot.url ?? "");
    const comma = url.indexOf(",");
    const header = comma >= 0 ? url.slice(5, comma) : "";
    return {
        id: String(screenshot.id ?? ""),
        mime: header.split(";")[0] || "image/png",
        base64: comma >= 0 ? url.slice(comma + 1) : "",
        width: screenshot.width ?? null,
        height: screenshot.height ?? null,
        originX: screenshot.originX ?? null,
        originY: screenshot.originY ?? null,
        zIndex: screenshot.zIndex ?? 0,
    };
}

const methods = {
    list_windows: () => sky.list_windows(),
    list_apps: () => sky.list_apps(),
    get_window: (params) => sky.get_window(params),
    launch_app: (params) => sky.launch_app(params),
    activate_window: (params) => sky.activate_window(params),
    get_window_state: async (params) => {
        const state = await sky.get_window_state(params);
        return {
            window: state.window,
            accessibility: state.accessibility,
            screenshots: (state.screenshots ?? []).map(imageFrom),
        };
    },
    click: (params) => sky.click(params),
    type_text: (params) => sky.type_text(params),
    press_key: (params) => sky.press_key(params),
    scroll: (params) => sky.scroll(params),
    drag: (params) => sky.drag(params),
    set_value: (params) => sky.set_value(params),
    perform_secondary_action: (params) => sky.perform_secondary_action(params),
    // The runtime's helper watches the physical Escape key itself; this is the programmatic path.
    cancel: async () => {
        const cancel = sky.desktop_cancel ?? sky.cancel;
        if (typeof cancel === "function") {
            await cancel.call(sky, {});
            return { cancelled: true };
        }
        return { cancelled: false };
    },
    close: async () => {
        process.nextTick(() => process.exit(0));
        return { closed: true };
    },
};

// One call at a time: the runtime holds a single helper session and is not re-entrant.
let queue = Promise.resolve();
function enqueue(task) {
    const next = queue.then(task, task);
    queue = next.then(
        () => undefined,
        () => undefined,
    );
    return next;
}

const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
lines.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let request;
    try {
        request = JSON.parse(trimmed);
    } catch {
        write({ ok: false, error: "request was not valid JSON" });
        return;
    }
    const id = request.id;
    const method = String(request.method ?? "");
    const handler = methods[method];
    if (!handler) {
        write({ id, ok: false, error: `unknown method \`${method}\`` });
        return;
    }
    if (method !== "close") write({ event: "activity", active: true, method });
    void enqueue(async () => {
        try {
            const result = await handler(request.params ?? {});
            write({ id, ok: true, result: result ?? null });
        } catch (error) {
            write({ id, ok: false, error: String(error?.message ?? error) });
        } finally {
            if (method !== "close") write({ event: "activity", active: false, method });
        }
    });
});

lines.on("close", () => {
    // The parent went away; finish what it already asked for, then let the helper exit with us.
    void queue.then(() => process.exit(0));
});
