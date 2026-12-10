use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

use axum::Json;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use super::error::ApiError;
use crate::Engine;
use crate::config::{self, ProviderConfig, ProviderModel};
use crate::llm::catalog::Catalog;

/// A custom OpenAI-compatible provider shown in Settings > Providers.
#[derive(Clone, Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct CustomProvider {
    pub id: String,
    pub name: Option<String>,
    pub base_url: Option<String>,
    pub api_key_configured: bool,
    pub models: BTreeMap<String, ProviderModel>,
}

#[derive(Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct CustomProviderInput {
    pub name: String,
    pub base_url: String,
    pub models: BTreeMap<String, ProviderModel>,
}

impl CustomProvider {
    fn new(id: String, config: ProviderConfig, api_key_configured: bool) -> Self {
        Self {
            id,
            name: config.name,
            base_url: config.base_url,
            api_key_configured,
            models: config.models,
        }
    }
}

#[utoipa::path(get, path = "/custom-providers", operation_id = "listCustomProviders", responses((status = 200, body = Vec<CustomProvider>)))]
pub(super) async fn list(State(engine): State<Arc<Engine>>) -> Json<Vec<CustomProvider>> {
    let built_in = Catalog::bundled();
    Json(
        config::user_providers()
            .into_iter()
            .filter(|(id, _)| !built_in.providers.contains_key(id))
            .map(|(id, config)| {
                let key_configured = !engine.credentials.accounts(&id).is_empty();
                CustomProvider::new(id, config, key_configured)
            })
            .collect(),
    )
}

#[utoipa::path(put, path = "/custom-providers/{id}", operation_id = "saveCustomProvider", request_body = CustomProviderInput, responses((status = 204), (status = 400), (status = 409)))]
pub(super) async fn save(
    State(engine): State<Arc<Engine>>,
    Path(id): Path<String>,
    Json(input): Json<CustomProviderInput>,
) -> Result<StatusCode, ApiError> {
    let invalid = |message: &str| ApiError::new(StatusCode::BAD_REQUEST, "custom_provider", message);
    if !valid_id(&id) {
        return Err(invalid("Provider ID must use letters, numbers, dashes or underscores."));
    }
    if Catalog::bundled().providers.contains_key(&id) {
        return Err(ApiError::new(
            StatusCode::CONFLICT,
            "custom_provider",
            "That ID belongs to a built-in provider.",
        ));
    }
    let name = input.name.trim();
    if name.is_empty() || name.len() > 80 {
        return Err(invalid("Provider name must be between 1 and 80 characters."));
    }
    let base_url = input.base_url.trim();
    let parsed = reqwest::Url::parse(base_url).map_err(|_| invalid("Enter a valid provider URL."))?;
    if !matches!(parsed.scheme(), "http" | "https")
        || parsed.host_str().is_none()
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return Err(invalid(
            "Provider URL must use HTTP or HTTPS and must not contain credentials.",
        ));
    }
    if input.models.is_empty() || input.models.len() > 100 {
        return Err(invalid("Add between 1 and 100 models."));
    }
    for (model_id, model) in &input.models {
        if model_id.trim().is_empty()
            || model_id.len() > 256
            || model
                .name
                .as_deref()
                .is_none_or(|name| name.trim().is_empty() || name.len() > 120)
            || model.context == 0
            || model.output == 0
            || model.reasoning.len() > 20
            || model.reasoning.iter().any(|level| {
                level.is_empty()
                    || level.len() > 32
                    || !level
                        .chars()
                        .all(|ch| ch.is_ascii_alphanumeric() || ch == '_' || ch == '-')
            })
            || model.reasoning.iter().collect::<BTreeSet<_>>().len() != model.reasoning.len()
        {
            return Err(invalid(
                "Each model needs an ID, display name, context window and output limit. Reasoning levels must be unique words using letters, numbers, dashes or underscores.",
            ));
        }
    }
    let provider = ProviderConfig {
        name: Some(name.to_owned()),
        base_url: Some(base_url.trim_end_matches('/').to_owned()),
        api_key_env: None,
        models: input.models,
        context_limit: None,
    };
    config::set_user_provider(&id, &provider)
        .map_err(|error| ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "config", error.to_string()))?;
    engine.reload_user_provider_catalog();
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(delete, path = "/custom-providers/{id}", operation_id = "removeCustomProvider", responses((status = 204), (status = 404)))]
pub(super) async fn remove(State(engine): State<Arc<Engine>>, Path(id): Path<String>) -> Result<StatusCode, ApiError> {
    if Catalog::bundled().providers.contains_key(&id) || !config::user_providers().contains_key(&id) {
        return Err(ApiError::not_found("custom provider"));
    }
    if !engine.credentials.accounts(&id).is_empty() {
        engine
            .credentials
            .remove(&id)
            .map_err(|error| ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "credentials", error.to_string()))?;
    }
    if !config::remove_user_provider(&id)
        .map_err(|error| ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "config", error.to_string()))?
    {
        return Err(ApiError::not_found("custom provider"));
    }
    engine.reload_user_provider_catalog();
    Ok(StatusCode::NO_CONTENT)
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
}
