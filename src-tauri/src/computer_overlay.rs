//! The frame that tells the user Drift is driving the desktop.
//!
//! A glow hugging every screen's edges and a custom pointer, drawn by Drift itself: one click-through
//! window per monitor (so each display keeps its own DPI and its own four edges), with the theme's
//! accent as the glow colour.
//!
//! It follows `drift_engine::computer::active()`: the engine raises the flag on every desktop action
//! and drops it when the runtime reports the session stopped, so the frame never outlives the work.

use drift_engine::computer;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};

/// A monitor rectangle in physical pixels of the virtual desktop.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct Rect {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

/// Where each overlay window sits, keyed by its label.
#[derive(Default)]
pub(crate) struct Layout(Mutex<HashMap<String, Rect>>);

fn label(index: usize) -> String {
    format!("computer-overlay-{index}")
}

/// Every display, in the order Windows reports them.
fn monitors(app: &AppHandle) -> Vec<Rect> {
    app.available_monitors()
        .map(|list| {
            list.iter()
                .filter_map(|monitor| {
                    let size = monitor.size();
                    let origin = monitor.position();
                    (size.width > 0 && size.height > 0).then_some(Rect {
                        x: origin.x,
                        y: origin.y,
                        width: size.width,
                        height: size.height,
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

fn signature(rects: &[Rect]) -> String {
    let mut parts = Vec::with_capacity(rects.len());
    for rect in rects {
        parts.push(format!("{},{},{},{}", rect.x, rect.y, rect.width, rect.height));
    }
    parts.join("|")
}

/// The pointer position, so each frame can draw its custom cursor over the real one.
#[cfg(windows)]
fn pointer() -> Option<(i32, i32)> {
    use windows_sys::Win32::Foundation::POINT;
    use windows_sys::Win32::UI::WindowsAndMessaging::GetCursorPos;

    let mut point = POINT { x: 0, y: 0 };
    // SAFETY: GetCursorPos writes to the POINT it is given.
    (unsafe { GetCursorPos(&mut point) } != 0).then_some((point.x, point.y))
}

#[cfg(not(windows))]
fn pointer() -> Option<(i32, i32)> {
    None
}

/// What an overlay webview asks for on every poll.
#[derive(Serialize)]
pub(crate) struct OverlayState {
    active: bool,
    cursor: Option<(i32, i32)>,
    bounds: Rect,
}

#[tauri::command]
pub(crate) fn computer_overlay_state(window: tauri::WebviewWindow, layout: tauri::State<'_, Layout>) -> OverlayState {
    let bounds = layout
        .0
        .lock()
        .ok()
        .and_then(|map| map.get(window.label()).copied())
        .unwrap_or(Rect {
            x: 0,
            y: 0,
            width: 1,
            height: 1,
        });
    OverlayState {
        active: computer::active(),
        cursor: pointer(),
        bounds,
    }
}

/// The stop hint calls this; the runtime also stops itself when the physical Escape key is pressed.
#[tauri::command]
pub(crate) fn computer_overlay_stop() {
    computer::cancel();
}

/// One click-through, always-on-top, transparent window covering a single monitor.
fn create(app: &AppHandle, index: usize, rect: Rect) -> Option<tauri::WebviewWindow> {
    let script = format!(
        "Object.defineProperty(window, '__DRIFT_COMPUTER_OVERLAY__', {{ value: true }});\
         window.__DRIFT_OVERLAY_BOUNDS__ = {{ x: {}, y: {}, width: {}, height: {} }};",
        rect.x, rect.y, rect.width, rect.height
    );
    let overlay = WebviewWindowBuilder::new(app, label(index), WebviewUrl::App("index.html".into()))
        .initialization_script(&script)
        .title("Drift computer use")
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .focusable(false)
        .visible(false)
        .build()
        .ok()?;

    // The user's pointer must keep reaching whatever Drift is driving, so the frame never takes it.
    let _ = overlay.set_ignore_cursor_events(true);
    let _ = overlay.set_position(PhysicalPosition::new(rect.x, rect.y));
    let _ = overlay.set_size(PhysicalSize::new(rect.width, rect.height));
    let _ = overlay.hide();
    Some(overlay)
}

/// Brings the set of overlay windows in line with the monitors that exist right now.
fn sync(app: &AppHandle, layout: &Layout) {
    let rects = monitors(app);
    let wanted: std::collections::HashSet<String> = (0..rects.len()).map(label).collect();

    if let Ok(mut map) = layout.0.lock() {
        let existing: Vec<String> = map.keys().cloned().collect();
        for old in existing {
            if !wanted.contains(&old) {
                if let Some(window) = app.get_webview_window(&old) {
                    let _ = window.destroy();
                }
                map.remove(&old);
            }
        }
        for (index, rect) in rects.iter().enumerate() {
            let name = label(index);
            let current = map.get(&name).copied();
            if current == Some(*rect) {
                continue;
            }
            if let Some(window) = app.get_webview_window(&name) {
                let _ = window.set_position(PhysicalPosition::new(rect.x, rect.y));
                let _ = window.set_size(PhysicalSize::new(rect.width, rect.height));
            } else if create(app, index, *rect).is_none() {
                continue;
            }
            map.insert(name, *rect);
        }
    }
}

/// Creates one frame per monitor, but only once Drift actually drives the desktop, and starts
/// following the engine's activity flag. Building the frames lazily keeps startup free of extra
/// webviews: creating them while the main window is still initialising can block the shell.
pub(crate) fn install(app: &AppHandle) {
    app.manage(Layout::default());

    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut shown = false;
        let mut last = signature(&monitors(&handle));
        let mut ticks: u32 = 0;
        loop {
            tokio::time::sleep(std::time::Duration::from_millis(120)).await;

            let active = computer::active();

            // While a frame is up, keep it aligned with the monitors that exist right now.
            if active {
                ticks = ticks.wrapping_add(1);
                if ticks % 16 == 0 {
                    let current = signature(&monitors(&handle));
                    if current != last {
                        last = current;
                        let worker = handle.clone();
                        let _ = handle.run_on_main_thread(move || {
                            let layout = worker.state::<Layout>();
                            sync(&worker, &layout);
                        });
                    }
                }
            }

            if active == shown {
                continue;
            }
            shown = active;

            // The frames are made and shown on the main thread, after the app has finished starting.
            let worker = handle.clone();
            let _ = handle.run_on_main_thread(move || {
                let layout = worker.state::<Layout>();
                if active {
                    sync(&worker, &layout);
                }
                let names: Vec<String> = worker
                    .webview_windows()
                    .keys()
                    .cloned()
                    .filter(|name| name.starts_with("computer-overlay-"))
                    .collect();
                for name in names {
                    let Some(window) = worker.get_webview_window(&name) else {
                        continue;
                    };
                    if active {
                        if let Ok(map) = layout.0.lock() {
                            if let Some(rect) = map.get(&name) {
                                let _ = window.set_position(PhysicalPosition::new(rect.x, rect.y));
                                let _ = window.set_size(PhysicalSize::new(rect.width, rect.height));
                            }
                        }
                        let _ = window.show();
                        let _ = window.set_always_on_top(true);
                    } else {
                        let _ = window.hide();
                    }
                }
            });
        }
    });
}
