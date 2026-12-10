use serde::de::DeserializeOwned;
use serde::Serialize;
use wasm_bindgen::JsError;

pub fn parse<T: DeserializeOwned>(text: &str) -> Result<T, JsError> {
    serde_json::from_str(text).map_err(|e| JsError::new(&e.to_string()))
}

pub fn named<T: DeserializeOwned>(text: &str) -> Result<T, JsError> {
    serde_json::from_str(text)
        .or_else(|_| serde_json::from_value(serde_json::Value::String(text.to_string())))
        .map_err(|e| JsError::new(&e.to_string()))
}

pub fn write<T: Serialize + ?Sized>(value: &T) -> Result<String, JsError> {
    serde_json::to_string(value).map_err(|e| JsError::new(&e.to_string()))
}
