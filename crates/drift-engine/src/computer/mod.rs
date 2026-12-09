//! Desktop control for Drift: screen, windows and input, behind one small line protocol.
//!
//! Drift does not reimplement screen capture or input: the adapter in `bridge.mjs` talks to the
//! desktop runtime, and this module speaks to it one JSON line at a time. The runtime drives the
//! real desktop with pointer, keyboard and window accessibility, and its helper watches the
//! physical Escape key, so a user can always stop it. While a call runs [`active`] is true and the
//! shell shows its frame; a stop makes every later call fail with [`check`].

use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// Drift's adapter, run by the desktop runtime. It is Drift's own code and travels with the engine,
/// so the runtime folder only ever holds the runtime itself.
const BRIDGE: &str = include_str!("bridge.mjs");
/// How long the frame stays up after the last action, so a pause between calls does not blink it.
const IDLE_MS: u64 = 8_000;

static ACTIVE_UNTIL: AtomicU64 = AtomicU64::new(0);
static CANCELLED: AtomicBool = AtomicBool::new(false);
static BRIDGE_PROCESS: OnceLock<Mutex<Option<Bridge>>> = OnceLock::new();

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| u64::try_from(elapsed.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

/// Marks the desktop in use, so the shell shows the frame, and clears a previous stop.
pub fn begin() {
    CANCELLED.store(false, Ordering::SeqCst);
    ACTIVE_UNTIL.store(now_ms().saturating_add(IDLE_MS), Ordering::SeqCst);
}

/// Ends the session early; the next action starts a fresh one.
pub fn end() {
    ACTIVE_UNTIL.store(0, Ordering::SeqCst);
}

/// The user asked to stop: every action from now on fails, with the reason the model reads.
pub fn cancel() {
    CANCELLED.store(true, Ordering::SeqCst);
    ACTIVE_UNTIL.store(0, Ordering::SeqCst);
}

/// Whether the frame belongs on screen right now.
pub fn active() -> bool {
    now_ms() < ACTIVE_UNTIL.load(Ordering::SeqCst)
}

/// Whether the user stopped this session.
pub fn cancelled() -> bool {
    CANCELLED.load(Ordering::SeqCst)
}

/// Fails the call when the user stopped the session, so no further input reaches the desktop.
pub fn check() -> Result<(), String> {
    if cancelled() {
        Err("the user stopped computer use; stop acting on the desktop".into())
    } else {
        Ok(())
    }
}

/// The folder holding the desktop runtime.
///
/// Drift keeps it in one permanent per-user folder, `%LOCALAPPDATA%\Drift\desktop-bridge`, shared by
/// the installed app (whose per-user install root is `%LOCALAPPDATA%\Drift`) and a development
/// build, so there is a single copy on the machine. `DRIFT_DESKTOP_HOME` overrides it; otherwise the
/// folder is looked up beside the executable and up to three levels above, which covers packaged
/// layouts that keep resources next to the binary.
pub fn home() -> Result<PathBuf, String> {
    if let Some(configured) = std::env::var_os("DRIFT_DESKTOP_HOME") {
        let configured = PathBuf::from(configured);
        if holds_runtime(&configured) {
            return Ok(configured);
        }
    }

    if let Some(local) = local_app_data() {
        let candidate = local.join("Drift").join("desktop-bridge");
        if holds_runtime(&candidate) {
            return Ok(candidate);
        }
    }

    let mut roots = Vec::new();
    if let Ok(executable) = std::env::current_exe() {
        let mut current = executable.parent().map(Path::to_path_buf);
        for _ in 0..4 {
            let Some(directory) = current else { break };
            roots.push(directory.clone());
            current = directory.parent().map(Path::to_path_buf);
        }
    }
    if let Ok(directory) = std::env::current_dir() {
        roots.push(directory);
    }

    for root in roots {
        let candidate = root.join("desktop-bridge");
        if holds_runtime(&candidate) {
            return Ok(candidate);
        }
    }
    Err("the desktop runtime is not installed".into())
}

/// Whether a folder actually contains the runtime, not just an empty stub.
fn holds_runtime(directory: &Path) -> bool {
    directory.join("runtime").join("node.exe").is_file()
}

/// The per-user local application data root (`%LOCALAPPDATA%`).
fn local_app_data() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("USERPROFILE").map(|home| PathBuf::from(home).join("AppData").join("Local")))
}

/// The app-server the runtime's helper starts. An installed copy is reused when present; a custom
/// one can be pointed at with `DRIFT_DESKTOP_SERVER`.
fn app_server(home: &Path) -> Option<PathBuf> {
    let local = home.join("codex.exe");
    if local.is_file() {
        return Some(local);
    }
    if let Some(configured) = std::env::var_os("DRIFT_DESKTOP_SERVER") {
        let configured = PathBuf::from(configured);
        if configured.is_file() {
            return Some(configured);
        }
    }

    let packages = PathBuf::from(r"C:\Program Files\WindowsApps");
    let mut candidates: Vec<(SystemTime, PathBuf)> = std::fs::read_dir(packages)
        .ok()?
        .flatten()
        .filter_map(|entry| {
            let path = entry.path().join("app").join("resources").join("codex.exe");
            let modified = std::fs::metadata(&path).ok()?.modified().ok()?;
            Some((modified, path))
        })
        .collect();
    candidates.sort_by_key(|(modified, _)| *modified);
    candidates.pop().map(|(_, path)| path)
}

/// One running adapter process, with its line-delimited request channel.
struct Bridge {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    next_id: u64,
}

impl Bridge {
    fn start() -> Result<Self, String> {
        let home = home()?;
        let runtime = home.join("runtime");
        let node = runtime.join("node.exe");
        if !node.is_file() {
            return Err(format!("{} is missing", node.display()));
        }
        let bridge = runtime.join("bridge.mjs");
        std::fs::write(&bridge, BRIDGE)
            .map_err(|error| format!("the desktop bridge could not be prepared ({error})"))?;

        let mut command = Command::new(&node);
        command
            .arg(&bridge)
            .current_dir(&runtime)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .env("CODEX_HOME", codex_home());
        if let Some(server) = app_server(&home) {
            command.env("CODEX_CLI_PATH", server);
        }

        let mut child = command
            .spawn()
            .map_err(|error| format!("the desktop runtime could not start ({error})"))?;
        let stdin = child.stdin.take().ok_or("the desktop runtime has no input")?;
        let stdout = child.stdout.take().ok_or("the desktop runtime has no output")?;
        Ok(Self {
            child,
            stdin,
            stdout: BufReader::new(stdout),
            next_id: 1,
        })
    }

    fn request(&mut self, method: &str, params: Value) -> Result<Value, String> {
        let id = self.next_id;
        self.next_id += 1;
        let line = json!({ "id": id, "method": method, "params": params }).to_string();
        writeln!(self.stdin, "{line}")
            .and_then(|()| self.stdin.flush())
            .map_err(|error| format!("the desktop runtime closed its input ({error})"))?;

        let mut buffer = String::new();
        loop {
            buffer.clear();
            let read = self
                .stdout
                .read_line(&mut buffer)
                .map_err(|error| format!("the desktop runtime could not be read ({error})"))?;
            if read == 0 {
                return Err("the desktop runtime exited".into());
            }
            let trimmed = buffer.trim();
            if trimmed.is_empty() {
                continue;
            }
            let Ok(message) = serde_json::from_str::<Value>(trimmed) else {
                continue;
            };

            if message.get("event").and_then(Value::as_str) == Some("activity") {
                if message["active"].as_bool() == Some(true) {
                    begin();
                }
                continue;
            }
            if message.get("id").and_then(Value::as_u64) != Some(id) {
                continue;
            }
            if message["ok"].as_bool() == Some(true) {
                return Ok(message.get("result").cloned().unwrap_or(Value::Null));
            }
            let error = message["error"].as_str().unwrap_or("computer use failed").to_owned();
            if error.contains("physical Escape key") {
                cancel();
            }
            return Err(error);
        }
    }
}

impl Drop for Bridge {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// Where the helper keeps its turn state.
fn codex_home() -> PathBuf {
    if let Some(configured) = std::env::var_os("CODEX_HOME") {
        return PathBuf::from(configured);
    }
    std::env::var_os("USERPROFILE")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".codex")
}

/// Runs one runtime method and returns its result.
pub fn call(method: &str, params: Value) -> Result<Value, String> {
    check()?;
    begin();

    let mutex = BRIDGE_PROCESS.get_or_init(|| Mutex::new(None));
    let mut guard = mutex
        .lock()
        .map_err(|_| "the desktop runtime lock was poisoned".to_string())?;
    if guard.is_none() {
        *guard = Some(Bridge::start()?);
    }

    let first = guard
        .as_mut()
        .ok_or("the desktop runtime did not start")?
        .request(method, params.clone());
    match first {
        Ok(result) => Ok(result),
        Err(error) => {
            // A dead helper is worth one fresh start; a refusal from the runtime is not.
            let transport =
                error.contains("exited") || error.contains("closed its input") || error.contains("could not be read");
            *guard = None;
            if transport && !cancelled() {
                *guard = Some(Bridge::start()?);
                guard
                    .as_mut()
                    .ok_or("the desktop runtime did not restart")?
                    .request(method, params)
            } else {
                Err(error)
            }
        }
    }
}

/// Stops the runtime process, if one is running.
pub fn shutdown() {
    end();
    if let Some(mutex) = BRIDGE_PROCESS.get() {
        if let Ok(mut guard) = mutex.lock() {
            *guard = None;
        }
    }
}

/// Reads the whole of one screenshot the model has already been given, for its own records.
pub fn png_bytes(image: &crate::tool::image::Image) -> Result<Vec<u8>, String> {
    use base64::Engine as _;
    base64::engine::general_purpose::STANDARD
        .decode(&image.base64)
        .map_err(|error| format!("the screenshot could not be decoded ({error})"))
}

/// A short pause helper used by the tool between an action and the state that verifies it.
pub fn settle() {
    std::thread::sleep(Duration::from_millis(250));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_stop_makes_every_action_fail_until_the_next_begin() {
        begin();
        assert!(active());
        assert!(check().is_ok());

        cancel();
        assert!(!active());
        assert!(check().is_err());

        begin();
        assert!(active());
        assert!(check().is_ok());
        end();
        assert!(!active());
    }

    #[test]
    fn the_desktop_runtime_resolves_when_installed() {
        // The runtime is a local, per-user dependency; when present it must be complete.
        if let Ok(home) = home() {
            assert!(home.join("runtime").join("node.exe").is_file());
        }
    }
}
