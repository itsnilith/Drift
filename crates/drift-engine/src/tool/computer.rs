//! The model's hands on the user's desktop: the native runtime behind one tool.
//!
//! Every action names a window and is executed by the desktop runtime in Drift's per-user
//! `desktop-bridge` folder,
//! so the OCR-free path — accessibility first, screenshot pixels second — is the runtime's, not a
//! reimplementation. `state` is the only call that returns images.

use serde_json::{Value, json};

use super::image::Image;
use super::{Ask, Context, Output, RunFuture, Tool, ToolError, ToolMetadata};
use crate::computer;
use crate::llm::ToolSpec;

/// Actions that only look, so a read-only agent may make them and they need no approval.
const READS: [&str; 3] = ["apps", "windows", "state"];

pub struct Computer;

impl Tool for Computer {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "computer".into(),
            description: include_str!("prompts/computer.txt").trim().into(),
            input_schema: schema(),
        }
    }

    fn ask(&self, _ctx: &Context, input: &Value) -> Option<Ask> {
        let action = input["action"].as_str().unwrap_or("state");
        if READS.contains(&action) {
            return None;
        }
        Some(Ask::new("computer", action, format!("Use the desktop: {action}")).allow_by_default())
    }

    fn mutates(&self) -> bool {
        true
    }

    fn call_mutates(&self, input: &Value) -> bool {
        !READS.contains(&input["action"].as_str().unwrap_or("state"))
    }

    fn run<'a>(&'a self, _ctx: &'a Context, input: Value) -> RunFuture<'a> {
        Box::pin(async move {
            let output = tokio::task::spawn_blocking(move || act(&input))
                .await
                .map_err(|error| ToolError(format!("computer use stopped unexpectedly ({error})")))??;
            Ok(output)
        })
    }
}

fn act(input: &Value) -> Result<Output, ToolError> {
    let action = input["action"]
        .as_str()
        .ok_or_else(|| ToolError("`action` is required".into()))?;

    match action {
        "apps" => {
            let result = computer::call("list_apps", json!({}))?;
            Ok(list("apps", &result))
        }
        "windows" => {
            let result = computer::call("list_windows", json!({}))?;
            Ok(list("windows", &result))
        }
        "state" => state(input),
        "launch" => {
            let app = required(input, "app")?;
            computer::call("launch_app", json!({ "app": app }))?;
            Ok(Output::new(
                format!("Computer: launch {app}"),
                format!("Started {app}."),
            ))
        }
        "activate" => {
            let window = window(input)?;
            computer::call("activate_window", json!({ "window": window }))?;
            Ok(Output::new("Computer: activate", "The window is in front."))
        }
        "click" => {
            let mut params = json!({ "window": window(input)? });
            copy(
                input,
                &mut params,
                &["x", "y", "element_index", "button", "count", "screenshotId"],
            );
            computer::call("click", params)?;
            Ok(Output::new("Computer: click", "Clicked."))
        }
        "type" => {
            let mut params = json!({ "window": window(input)?, "text": required(input, "text")? });
            copy(input, &mut params, &[]);
            computer::call("type_text", params)?;
            Ok(Output::new("Computer: type", "Typed into the focused field."))
        }
        "key" => {
            let mut params = json!({ "window": window(input)?, "key": required(input, "key")? });
            copy(input, &mut params, &[]);
            computer::call("press_key", params)?;
            Ok(Output::new("Computer: key", "Pressed."))
        }
        "scroll" => {
            let mut params = json!({ "window": window(input)? });
            copy(input, &mut params, &["x", "y", "scrollX", "scrollY", "screenshotId"]);
            computer::call("scroll", params)?;
            Ok(Output::new("Computer: scroll", "Scrolled."))
        }
        "drag" => {
            let mut params = json!({ "window": window(input)? });
            copy(
                input,
                &mut params,
                &["from_x", "from_y", "to_x", "to_y", "screenshotId"],
            );
            computer::call("drag", params)?;
            Ok(Output::new("Computer: drag", "Dragged."))
        }
        "set_value" => {
            let mut params = json!({ "window": window(input)?, "value": required(input, "value")? });
            copy(input, &mut params, &["element_index"]);
            computer::call("set_value", params)?;
            Ok(Output::new("Computer: set value", "Set the field's value."))
        }
        "secondary" => {
            let mut params = json!({ "window": window(input)?, "action": required(input, "secondary_action")? });
            copy(input, &mut params, &["element_index"]);
            computer::call("perform_secondary_action", params)?;
            Ok(Output::new("Computer: secondary action", "Done."))
        }
        "stop" => {
            computer::cancel();
            Ok(Output::new("Computer: stop", "Stopped acting on the desktop."))
        }
        other => Err(ToolError(format!("`{other}` is not a computer action"))),
    }
}

fn state(input: &Value) -> Result<Output, ToolError> {
    let window = window(input)?;
    let include_text = input["include_text"].as_bool().unwrap_or(true);
    let result = computer::call(
        "get_window_state",
        json!({
            "window": window,
            "include_screenshot": true,
            "include_text": include_text,
        }),
    )?;

    let title = result["window"]["title"].as_str().unwrap_or("window").to_owned();
    let mut text = String::new();
    if include_text {
        let accessibility = &result["accessibility"];
        if let Some(tree) = accessibility["tree"].as_str() {
            text.push_str(tree.trim_end());
        }
        if let Some(document) = accessibility["document_text"].as_str() {
            if !document.trim().is_empty() {
                if !text.is_empty() {
                    text.push_str("\n\n");
                }
                text.push_str(document.trim_end());
            }
        }
        if let Some(focused) = accessibility["focused_element"].as_str() {
            if !focused.trim().is_empty() {
                text.push_str("\n\nFocused: ");
                text.push_str(focused.trim());
            }
        }
    }

    let mut images = Vec::new();
    let mut shots = Vec::new();
    if let Some(screenshots) = result["screenshots"].as_array() {
        for shot in screenshots {
            let Some(data) = shot["base64"].as_str() else { continue };
            if data.is_empty() {
                continue;
            }
            images.push(Image {
                mime: shot["mime"].as_str().unwrap_or("image/png").to_owned(),
                base64: data.to_owned(),
            });
            shots.push(format!(
                "{} ({}x{}, id {})",
                shot["zIndex"].as_i64().unwrap_or(0),
                shot["width"].as_u64().unwrap_or(0),
                shot["height"].as_u64().unwrap_or(0),
                shot["id"].as_str().unwrap_or(""),
            ));
        }
    }

    if !shots.is_empty() {
        if !text.is_empty() {
            text.push_str("\n\n");
        }
        text.push_str("Screenshots, in z-order (use the id when clicking by x/y): ");
        text.push_str(&shots.join("; "));
    }
    if text.trim().is_empty() {
        text.push_str("The window returned no text and no screenshot.");
    }

    Ok(Output {
        title: format!("Computer: {title}"),
        output: text,
        metadata: ToolMetadata {
            images: (!images.is_empty()).then(|| super::image::metadata(&images)),
            ..ToolMetadata::default()
        },
    })
}

fn list(kind: &str, result: &Value) -> Output {
    let entries = result.as_array().cloned().unwrap_or_default();
    let mut lines = Vec::with_capacity(entries.len());
    for entry in &entries {
        let app = entry["app"].as_str().unwrap_or("");
        let id = entry["id"].as_u64().unwrap_or(0);
        let title = entry["title"].as_str().unwrap_or("");
        let display = entry["displayName"].as_str().unwrap_or("");
        let windows = entry["windows"].as_array().map(Vec::as_slice).unwrap_or(&[]);
        if windows.is_empty() {
            lines.push(format!("{app}\t{display}"));
        } else {
            for window in windows {
                lines.push(format!(
                    "{app}#{}\t{}\t{}",
                    window["id"].as_u64().unwrap_or(0),
                    window["title"].as_str().unwrap_or(display),
                    window["id"].as_u64().unwrap_or(0)
                ));
            }
        }
        if !title.is_empty() {
            lines.push(format!("{app}#{id}\t{title}"));
        }
    }
    let text = if lines.is_empty() {
        "Nothing is open.".to_string()
    } else {
        format!("{kind} (app#window → title):\n{}", lines.join("\n"))
    };
    Output::new(format!("Computer: {kind}"), text)
}

fn window(input: &Value) -> Result<Value, ToolError> {
    let window = &input["window"];
    if !window.is_object() || window["id"].as_u64().is_none() || window["app"].as_str().is_none() {
        return Err(ToolError(
            "`window` must be the object a previous call returned, with `app` and `id`".into(),
        ));
    }
    Ok(window.clone())
}

fn required<'a>(input: &'a Value, key: &str) -> Result<&'a str, ToolError> {
    input[key]
        .as_str()
        .ok_or_else(|| ToolError(format!("`{key}` is required")))
}

fn copy(input: &Value, params: &mut Value, keys: &[&str]) {
    for key in keys {
        if let Some(value) = input.get(*key) {
            if !value.is_null() {
                params[*key] = value.clone();
            }
        }
    }
}

fn schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "action": {
                "type": "string",
                "enum": [
                    "apps", "windows", "state", "launch", "activate", "click", "type", "key",
                    "scroll", "drag", "set_value", "secondary", "stop"
                ],
                "description": "apps: installed apps and their open windows. windows: open windows. state: a fresh screenshot and accessibility tree for one window. launch: start an app by id. activate: bring a window forward. click, type, key, scroll, drag, set_value, secondary: act on a window. stop: end the session."
            },
            "window": {
                "type": "object",
                "description": "For every action but apps, windows, launch and stop: the window object returned earlier, `{app, id}`.",
                "properties": {
                    "app": { "type": "string" },
                    "id": { "type": "integer" },
                    "title": { "type": "string" }
                },
                "required": ["app", "id"]
            },
            "app": { "type": "string", "description": "For launch: the app id from `apps`." },
            "x": { "type": "integer", "description": "For click and scroll: x in the window screenshot's pixels." },
            "y": { "type": "integer", "description": "For click and scroll: y in the window screenshot's pixels." },
            "element_index": { "type": "integer", "description": "For click, set_value and secondary: an index from the latest state's tree." },
            "button": { "type": "string", "enum": ["left", "right", "middle"], "description": "For click. Defaults to left." },
            "count": { "type": "integer", "description": "For click: how many clicks, 1 or 2. Defaults to 1." },
            "screenshotId": { "type": "string", "description": "For click, scroll and drag by coordinates: the id the state returned." },
            "text": { "type": "string", "description": "For type: the text to type into the focused field." },
            "key": { "type": "string", "description": "For key: a key or chord, such as Return or Control+a." },
            "scrollX": { "type": "integer", "description": "For scroll: horizontal delta; negative is left." },
            "scrollY": { "type": "integer", "description": "For scroll: vertical delta; positive scrolls down." },
            "from_x": { "type": "integer", "description": "For drag: start x in the screenshot's pixels." },
            "from_y": { "type": "integer", "description": "For drag: start y." },
            "to_x": { "type": "integer", "description": "For drag: end x." },
            "to_y": { "type": "integer", "description": "For drag: end y." },
            "value": { "type": "string", "description": "For set_value: the replacement for an editable element." },
            "secondary_action": { "type": "string", "description": "For secondary: an action label from the state, such as Expand or Collapse." },
            "include_text": { "type": "boolean", "description": "For state: include the accessibility tree. Defaults to true." }
        },
        "required": ["action"]
    })
}
